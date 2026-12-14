import type { FastifyInstance } from "fastify";
import { prisma, Prisma } from "@payrecon/db";
import { z } from "zod";

const input = z
  .object({
    orderId: z.string().uuid(),
    amount: z.number().int().positive().max(2147483647),
    reason: z.string().trim().min(1).max(200),
    requestId: z.string().uuid(),
  })
  .strict();
const fields = { gatewayEventId: true, orderId: true, amount: true, currency: true, receivedAt: true };
const matched = { gatewayStatus: "REFUNDED", reconciliationState: "MATCHED" } as const;

export async function refundRoutes(app: FastifyInstance) {
  app.get("/refunds", async () => {
    const history = await prisma.paymentEvent.findMany({
      where: matched,
      select: fields,
      orderBy: { receivedAt: "desc" },
      take: 50,
    });
    const orders = await prisma.order.findMany({
      where: {
        status: "PAID",
        paymentEvents: { some: { gatewayStatus: "SUCCESS", reconciliationState: "MATCHED" } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        amount: true,
        currency: true,
        paymentEvents: { where: matched, select: { amount: true } },
      },
    });
    return {
      history,
      orders: orders.map(({ paymentEvents, ...order }) => ({
        ...order,
        remaining: order.amount - paymentEvents.reduce((sum, e) => sum + e.amount, 0),
      })),
    };
  });
  app.post("/refunds", async (req, reply) => {
    const parsed = input.safeParse(req.body);
    if (!parsed.success)
      return reply
        .code(400)
        .send({ message: "Provide an order, positive integer amount, reason and request UUID." });
    const { orderId, amount, reason, requestId } = parsed.data;
    const gatewayEventId = "refund-" + requestId;
    const actor = (req.user as { sub: string }).sub;
    try {
      const result = await prisma.$transaction(async (tx) => {
        // Serialize the balance check and booking with all other writers for this order.
        await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
        const previous = await tx.paymentEvent.findUnique({
          where: { gatewayEventId },
          select: { ...fields, rawPayload: true },
        });
        if (previous) {
          const { rawPayload, ...record } = previous;
          const meta = rawPayload as Prisma.JsonObject | null;
          if (
            record.orderId !== orderId ||
            record.amount !== amount ||
            meta?.reason !== reason ||
            meta?.actor !== actor
          )
            return null;
          return { status: 200, record };
        }
        const order = await tx.order.findUnique({ where: { id: orderId } });
        if (order?.status !== "PAID") return null;
        const payment = await tx.paymentEvent.findFirst({
          where: {
            orderId,
            gatewayStatus: "SUCCESS",
            reconciliationState: "MATCHED",
            amount: order.amount,
            currency: order.currency,
          },
        });
        if (!payment) return null;
        const refunds = await tx.paymentEvent.aggregate({
          where: { orderId, ...matched },
          _sum: { amount: true },
        });
        const remaining = order.amount - (refunds._sum.amount ?? 0);
        if (amount > remaining) return null;
        const currency = order.currency;
        const event = await tx.paymentEvent.create({
          data: {
            ...matched,
            orderId,
            amount,
            currency,
            gatewayEventId,
            idempotencyKey: gatewayEventId,
            processedAt: new Date(),
            rawPayload: { actor, reason, originalPaymentId: payment.id },
          },
          select: { ...fields, id: true },
        });
        const { id: paymentEventId, ...record } = event;
        const entry = { paymentEventId, orderId, amount, currency };
        await tx.ledgerEntry.createMany({
          data: [
            { ...entry, accountType: "MERCHANT_PAYABLE", direction: "DEBIT" },
            { ...entry, accountType: "GATEWAY_RECEIVABLE", direction: "CREDIT" },
          ],
        });
        if (amount === remaining)
          await tx.order.update({ where: { id: orderId }, data: { status: "REFUNDED" } });
        await tx.auditEntry.create({
          data: {
            actor,
            subject: "REFUND",
            subjectId: gatewayEventId,
            action: "REFUND_RECORDED",
            note: orderId + " · " + amount + " " + currency + " minor units · " + reason,
          },
        });
        return { status: 201, record };
      });
      if (!result) return reply.code(409).send({ message: "Check the available balance and request ID." });
      return reply.code(result.status).send(result.record);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
        return reply.code(409).send({ message: "Request ID already used." });
      throw error;
    }
  });
}
