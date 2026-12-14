import { prisma, type SettlementRecord } from "@payrecon/db";

// Called only for a single occurrence of this gateway ID in the upload.
export async function resolveDelay(record: SettlementRecord, actor: string) {
  const paymentEventId = record.paymentEventId;
  if (!paymentEventId || record.matchStatus !== "MATCHED" || record.amount <= 0) return;
  await prisma.$transaction(async (tx) => {
    const candidate = await tx.paymentEvent.findUnique({
      where: { id: paymentEventId },
      select: { orderId: true },
    });
    const orderId = candidate?.orderId;
    if (!orderId) return;
    // Same lock order as the reconciliation worker and refund path.
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { status: true, amount: true, currency: true, createdAt: true },
    });
    if (
      !order ||
      order.status !== "CREATED" ||
      order.amount !== record.amount ||
      order.currency !== record.currency ||
      record.settledAt < order.createdAt ||
      record.settledAt > record.createdAt
    )
      return;
    const event = await tx.paymentEvent.findFirst({
      where: {
        id: paymentEventId,
        orderId,
        gatewayEventId: record.gatewayEventId,
        amount: record.amount,
        currency: record.currency,
        gatewayStatus: "SUCCESS",
        reconciliationState: "MISMATCHED",
      },
      select: { mismatches: { take: 2 } },
    });
    const issue = event?.mismatches[0];
    if (!issue || event?.mismatches.length !== 1 || issue.reason !== "DELAYED_WEBHOOK") return;
    if (
      await tx.paymentEvent.findFirst({
        where: { orderId, id: { not: paymentEventId }, gatewayStatus: { in: ["SUCCESS", "REFUNDED"] } },
        select: { id: true },
      })
    )
      return;
    if (
      await tx.settlementRecord.findFirst({
        where: { gatewayEventId: record.gatewayEventId, id: { not: record.id } },
        select: { id: true },
      })
    )
      return;
    if (
      await tx.ledgerEntry.findFirst({
        where: { OR: [{ orderId }, { paymentEventId }] },
        select: { id: true },
      })
    )
      return;
    // A comment, investigation or reopen takes precedence, even during upload.
    const claimed = await tx.mismatch.updateMany({
      where: { id: issue.id, reviewStatus: "OPEN", revision: 0 },
      data: { reviewStatus: "RESOLVED", revision: { increment: 1 } },
    });
    if (!claimed.count) return;
    await tx.order.update({ where: { id: orderId }, data: { status: "PAID" } });
    await tx.paymentEvent.update({
      where: { id: paymentEventId },
      data: { reconciliationState: "MATCHED", processedAt: new Date() },
    });
    const entry = {
      orderId,
      paymentEventId,
      amount: record.amount,
      currency: record.currency,
      status: "SETTLED" as const,
      settledAt: record.settledAt,
      settlementRecordId: record.id,
    };
    await tx.ledgerEntry.createMany({
      data: [
        { ...entry, accountType: "GATEWAY_RECEIVABLE", direction: "DEBIT" },
        { ...entry, accountType: "MERCHANT_PAYABLE", direction: "CREDIT" },
      ],
    });
    await tx.auditEntry.create({
      data: {
        subject: "MISMATCH",
        subjectId: issue.id,
        actor: "system",
        action: "AUTO_RESOLVE",
        previous: "OPEN",
        current: "RESOLVED",
        note: `Delayed success verified against order ${orderId} and settlement record ${record.id} in batch ${record.settlementBatchId} uploaded by ${actor}.`,
      },
    });
  });
}
