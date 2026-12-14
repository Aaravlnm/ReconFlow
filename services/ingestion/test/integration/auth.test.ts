import { prisma } from "@payrecon/db";
import { randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";
import { buildApp } from "../../src/app";
import { getEnv } from "../../src/config/env";

const { app, redis } = buildApp(getEnv());
afterAll(async () => {
  await app.close();
  await redis.quit();
});
async function login(username: string, password = "test-only") {
  return app.inject({ method: "POST", url: "/auth/login", payload: { username, password } });
}

it("rejects missing credentials, invalid passwords and revoked sessions", async () => {
  expect((await app.inject("/stats")).statusCode).toBe(401);
  expect((await login("admin", "wrong")).statusCode).toBe(401);
  const result = await login("viewer");
  expect(result.statusCode).toBe(200);
  const headers = { authorization: "Bearer " + result.json().token };
  expect((await app.inject({ url: "/stats", headers })).statusCode).toBe(200);
  expect((await app.inject({ method: "POST", url: "/orders", headers })).statusCode).toBe(403);
  expect((await app.inject({ url: "/auth/payment-access", headers })).statusCode).toBe(403);
  expect((await app.inject({ method: "POST", url: "/auth/logout", headers })).statusCode).toBe(200);
  expect((await app.inject({ url: "/stats", headers })).statusCode).toBe(401);
});
it("allows operators to simulate payments but reserves uploads for admins", async () => {
  const headers = { authorization: "Bearer " + (await login("operator")).json().token };
  expect((await app.inject({ url: "/auth/payment-access", headers })).statusCode).toBe(200);
  expect((await app.inject({ method: "POST", url: "/settlements", headers })).statusCode).toBe(403);
});

it("caches activity after authentication and limits even cache hits", async () => {
  const headers = { authorization: "Bearer " + (await login("viewer")).json().token };
  const url = "/stats/activity";
  const key = "dashboard:activity:v1:" + new Date().toISOString().slice(0, 10);
  const quota = "limit:activity:viewer";
  await redis.del(key, quota);
  try {
    const first = await app.inject({ url, headers });
    expect(first.headers["x-activity-cache"]).toBe("MISS");
    expect(await redis.ttl(key)).toBeGreaterThan(0);
    const next = await app.inject({ url, headers });
    expect(next.headers["x-activity-cache"]).toBe("HIT");
    expect(next.json()).toEqual(first.json());
    expect((await app.inject(url)).statusCode).toBe(401);
    await redis.set(quota, "60", "EX", 20);
    const blocked = await app.inject({ url, headers });
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
  } finally {
    await redis.del(key, quota);
  }
});

it("paginates filtered orders with identical timestamps without gaps", async () => {
  const headers = { authorization: "Bearer " + (await login("viewer")).json().token };
  const prefix = randomUUID().slice(0, 8);
  const ids = Array.from({ length: 4 }, () => prefix + randomUUID().slice(8))
    .sort()
    .reverse();
  const createdAt = new Date();
  await prisma.order.createMany({
    data: ids.map((id, i) => ({
      id,
      createdAt,
      currency: "USD",
      amount: 500,
      status: i === 1 ? ("PAID" as const) : ("CREATED" as const),
    })),
  });
  try {
    const url = "/orders?limit=2&status=CREATED&q=" + prefix;
    const first = (await app.inject({ url, headers })).json();
    expect(first.orders.map((o: { id: string }) => o.id)).toEqual([ids[0], ids[2]]);
    const last = (await app.inject({ url: url + "&cursor=" + first.nextCursor, headers })).json();
    expect(last.orders.map((o: { id: string }) => o.id)).toEqual([ids[3]]);
    expect(last.nextCursor).toBeNull();
  } finally {
    await prisma.order.deleteMany({ where: { id: { in: ids } } });
  }
});
