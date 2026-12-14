// The demo runs in a separate page load. It never creates an API session.
export const demoMode = new URLSearchParams(window.location.search).get("demo") === "1";
const midnight = Date.parse(new Date().toISOString().slice(0, 10));
const at = (hours: number) => new Date(midnight - hours * 3600000).toISOString();
const currency = "USD";
const orders = Array.from({ length: 90 }, (_, i) => {
  const id = (1000000000 + i * 79191239).toString(16) + "-demo-" + (900 - i);
  const createdAt = at(i * 8 + 1);
  const amount = 2500 + ((i * 1347 + i * i * 83) % 35000);
  const status = [0, 11, 32].includes(i) ? "CREATED" : i === 6 || i === 43 ? "REFUNDED" : "PAID";
  return { id, createdAt, updatedAt: createdAt, amount, currency, status };
});
const payments = orders
  .filter((o) => o.status !== "CREATED")
  .map((o, i) => ({
    amount: o.amount,
    currency,
    orderId: o.id,
    gatewayEventId: "evt-" + o.id,
    receivedAt: o.createdAt,
    gatewayStatus: "SUCCESS",
    settled: i >= 3,
  }));
const refunds = orders
  .filter((o) => o.status === "REFUNDED")
  .map((o) => ({
    amount: o.amount,
    currency,
    orderId: o.id,
    gatewayEventId: "ref-" + o.id,
    receivedAt: new Date(Date.parse(o.createdAt) + 3600000).toISOString(),
    gatewayStatus: "REFUNDED",
    settled: true,
  }));
const booked = [...payments, ...refunds].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
const days = Array.from({ length: 30 }, (_, i) => {
  const day = at(24 * i).slice(0, 10);
  const sum = (events: typeof booked) =>
    events.reduce((n, e) => n + (e.receivedAt.startsWith(day) ? e.amount : 0), 0);
  return { day, currency, payments: sum(payments), refunds: sum(refunds) };
});
const entries = booked.flatMap((e) =>
  ["GATEWAY_RECEIVABLE", "MERCHANT_PAYABLE"].map((accountType, i) => ({
    id: e.gatewayEventId + i,
    paymentEventId: e.gatewayEventId,
    accountType,
    direction: (i === 0) === (e.gatewayStatus === "SUCCESS") ? "DEBIT" : "CREDIT",
    amount: e.amount,
    currency,
    createdAt: e.receivedAt,
    status: e.settled ? "SETTLED" : "PENDING_SETTLEMENT",
  })),
);
const net = payments.reduce((n, e) => n + e.amount, 0) - refunds.reduce((n, e) => n + e.amount, 0);
const mismatches = orders
  .filter((o) => o.status === "CREATED")
  .map((o, i) => ({
    id: "case-" + i,
    createdAt: o.createdAt,
    reason: i === 1 ? "DELAYED_WEBHOOK" : "AMOUNT_MISMATCH",
    reviewStatus: i === 0 ? "INVESTIGATING" : "OPEN",
    revision: i === 0 ? 1 : 0,
    paymentEvent: {
      gatewayEventId: "evt-" + o.id,
      orderId: o.id,
      amount: o.amount + (i === 1 ? 0 : 500),
      currency,
      gatewayStatus: "SUCCESS",
    },
    detail:
      i === 1
        ? { delayMs: 7200000, thresholdMs: 3600000 }
        : { expectedMinor: o.amount, receivedMinor: o.amount + 500, currency },
  }));
const records = booked
  .filter((e) => e.settled)
  .map((e) => ({ ...e, id: e.gatewayEventId, settledAt: at(1), matchStatus: "MATCHED" }));
const batch = {
  id: "demo-batch",
  filename: "settlements-usd.csv",
  uploadedAt: at(0),
  totalRecords: records.length,
  matchedCount: records.length,
  mismatchedCount: 0,
  unmatchedCount: 0,
  status: "COMPLETED",
};

export function sample(path: string) {
  const { pathname, searchParams: p } = new URL(path, "https://demo.invalid");
  const limit = Number(p.get("limit") || 50);
  const status = p.get("status");
  switch (pathname) {
    case "/stats":
      return {
        total: booked.length + mismatches.length,
        counts: { MATCHED: booked.length, MISMATCHED: mismatches.length },
      };
    case "/stats/activity":
      return { today: at(0).slice(0, 10), days };
    case "/stats/mismatches":
      return { mismatches };
    case "/orders": {
      const q = (p.get("q") || "").toLowerCase();
      const filtered = orders.filter(
        (o) => (!status || status === o.status) && (o.id + " " + currency).toLowerCase().includes(q),
      );
      const start = filtered.findIndex((o) => o.id === p.get("cursor")) + 1;
      const page = filtered.slice(start, start + limit);
      return { orders: page, nextCursor: start + limit < filtered.length ? page.at(-1)?.id : null };
    }
    case "/ledger":
      return { entries: entries.filter((e) => !status || status === e.status).slice(0, limit) };
    case "/ledger/balance":
      return {
        overallNet: 0,
        accounts: [
          { accountType: "GATEWAY_RECEIVABLE", net },
          { accountType: "MERCHANT_PAYABLE", net: -net },
        ],
      };
    case "/refunds":
      return { history: refunds, orders: [] };
    case "/settlements":
      return { batches: [batch] };
    case "/settlements/demo-batch":
      return { ...batch, records };
    case "/mismatches/case-0/history":
      return {
        entries: [
          {
            id: 1,
            actor: "Demo analyst",
            action: "INVESTIGATE",
            previous: "OPEN",
            current: "INVESTIGATING",
            createdAt: at(0),
            note: "Gateway reported $5 more than the order. Awaiting settlement evidence.",
          },
        ],
      };
    case "/mismatches/case-1/history":
    case "/mismatches/case-2/history":
      return { entries: [] };
    default:
      throw new Error("Unavailable in the read-only demo");
  }
}
