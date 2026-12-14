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
it("preserves payment evidence, rejects stale reviews and records the authenticated actor", async () => {
  const admin = await login("admin"),
    operator = await login("operator"),
    viewer = await login("viewer");
  const event = await prisma.paymentEvent.create({
    data: {
      amount: 250,
      currency: "USD",
      gatewayStatus: "SUCCESS",
      reconciliationState: "MISMATCHED",
      gatewayEventId: randomUUID(),
      idempotencyKey: randomUUID(),
      rawPayload: {},
    },
  });
  const row = await prisma.mismatch.create({
    data: { paymentEventId: event.id, reason: "MISSING_ORDER", detail: { message: "No order" } },
  });
  const url = "/mismatches/" + row.id;
  const write = (action: string, revision: number, headers = operator, note = "Checked gateway") =>
    app.inject({ method: "POST", url: url + "/review", headers, payload: { action, revision, note } });
  expect((await write("COMMENT", 0, viewer)).statusCode).toBe(403);
  expect((await write("COMMENT", 0, operator, " ")).statusCode).toBe(400);
  expect((await write("RESOLVE", 0)).statusCode).toBe(409);
  expect((await write("INVESTIGATE", 0)).statusCode).toBe(201);
  expect((await write("COMMENT", 1)).statusCode).toBe(201);
  const responses = await Promise.all([write("RESOLVE", 2), write("RESOLVE", 2)]);
  expect(responses.map((r) => r.statusCode).sort()).toEqual([201, 409]);
  const list = await app.inject({ url: "/stats/mismatches", headers: viewer });
  expect(list.json().mismatches).toContainEqual(
    expect.objectContaining({ id: row.id, revision: 3, reviewStatus: "RESOLVED" }),
  );
  expect((await write("REOPEN", 3)).statusCode).toBe(403);
  expect((await write("REOPEN", 3, admin)).statusCode).toBe(201);
  const history = await app.inject({ url: url + "/history", headers: viewer });
  expect(history.json().entries.map((e: { actor: string }) => e.actor)).toEqual([
    "admin",
    "operator",
    "operator",
    "operator",
  ]);
  expect((await app.inject({ url: "/audit", headers: operator })).statusCode).toBe(403);
  expect((await app.inject({ url: "/audit", headers: admin })).json().entries[0].subjectId).toBe(row.id);
  await expect(prisma.auditEntry.deleteMany({ where: { subjectId: row.id } })).rejects.toThrow(/append-only/);
  expect(await prisma.paymentEvent.findUnique({ where: { id: event.id } })).toEqual(event);
  expect(await prisma.ledgerEntry.count({ where: { paymentEventId: event.id } })).toBe(0);
});
it("logs order creation under the signed-in operator", async () => {
  const headers = await login("operator");
  const result = await app.inject({
    method: "POST",
    url: "/orders",
    headers,
    payload: { amount: 400, currency: "USD" },
  });
  expect(result.statusCode).toBe(201);
  expect(
    await prisma.auditEntry.count({
      where: { actor: "operator", subjectId: result.json().id, action: "ORDER_CREATED" },
    }),
  ).toBe(1);
});
