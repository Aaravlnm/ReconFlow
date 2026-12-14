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
