import { randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";
import { prisma, disconnectPrisma } from "@payrecon/db";
import { buildApp } from "../../src/app";
import { getEnv } from "../../src/config/env";
const { app, redis } = buildApp(getEnv());
afterAll(async () => {
  await app.close();
  await redis.quit();
  await disconnectPrisma();
});
async function login(username: string) {
  const response = await app.inject({
    method: "POST",
    url: "/auth/login",
    payload: { username, password: "test-only" },
  });
  return { authorization: "Bearer " + response.json().token };
}
it("reserves refund writes for admins", async () => {
  const headers = await login("operator");
  expect((await app.inject({ url: "/refunds", headers })).statusCode).toBe(200);
  expect((await app.inject({ method: "POST", url: "/refunds", headers })).statusCode).toBe(403);
});
it("serializes concurrent refunds, replays requests and reverses both ledger accounts", async () => {
  const headers = await login("admin");
  const order = await prisma.order.create({ data: { amount: 1000, currency: "USD", status: "PAID" } });
  const orderId = order.id;
  await prisma.paymentEvent.create({
    data: {
      orderId,
      amount: 1000,
      currency: "USD",
      gatewayStatus: "SUCCESS",
      reconciliationState: "MATCHED",
      rawPayload: {},
      gatewayEventId: randomUUID(),
      idempotencyKey: randomUUID(),
    },
  });
  const post = (amount: number, requestId = randomUUID()) =>
    app.inject({
      method: "POST",
      url: "/refunds",
      headers,
      payload: { orderId, amount, requestId, reason: "Return" },
    });
  expect((await post(0)).statusCode).toBe(400);
  const key = randomUUID();
  const first = await Promise.all([post(300, key), post(300, key)]);
  expect(first.map((r) => r.statusCode).sort()).toEqual([200, 201]);
  expect(first[0]?.json()).toEqual(first[1]?.json());
  expect(
    await prisma.auditEntry.count({
      where: { subjectId: "refund-" + key, action: "REFUND_RECORDED", actor: "admin" },
    }),
  ).toBe(1);
  expect((await post(301, key)).statusCode).toBe(409);
  const race = await Promise.all([post(500), post(500)]);
  expect(race.map((r) => r.statusCode).sort()).toEqual([201, 409]);
  const list = await app.inject({ url: "/refunds", headers });
  expect(list.json().orders).toContainEqual(expect.objectContaining({ id: orderId, remaining: 200 }));
  expect((await post(200)).statusCode).toBe(201);
  expect((await post(1)).statusCode).toBe(409);
  expect((await post(300, key)).statusCode).toBe(200);
  expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("REFUNDED");
  const entries = await prisma.ledgerEntry.findMany({ where: { orderId } });
  expect(entries).toHaveLength(6);
  for (const entry of entries)
    expect(entry.direction).toBe(entry.accountType === "MERCHANT_PAYABLE" ? "DEBIT" : "CREDIT");
  expect(entries.reduce((sum, e) => sum + e.amount, 0)).toBe(2000);
});
