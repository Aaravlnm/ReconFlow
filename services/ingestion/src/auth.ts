import jwt from "@fastify/jwt";
import { compare } from "bcryptjs";
import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { RedisClient } from "@payrecon/shared";
import { z } from "zod";
import type { Env } from "./config/env";

const fingerprint = (hash: string) => createHash("sha256").update(hash).digest("hex");
const ttl = 1800;
const credentials = z.object({
  username: z.string().max(48),
  password: z
    .string()
    .min(1)
    .refine((p) => Buffer.byteLength(p) <= 72),
});

export function registerAuth(app: FastifyInstance, env: Env, redis: RedisClient) {
  app.register(jwt, {
    secret: env.JWT_SECRET,
    sign: { expiresIn: ttl, algorithm: "HS256" },
    verify: { algorithms: ["HS256"] },
  });
  app.post("/auth/login", { bodyLimit: 2048 }, async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const key = "auth:attempts:" + req.ip;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 60);
    if (count > 15) return reply.code(429).send({ message: "Please try again in a minute" });
    const body = credentials.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ message: "Invalid credentials" });
    const account = env.AUTH_USERS.find((a) => a.username === body.data.username);
    const valid = await compare(body.data.password, account?.hash ?? env.AUTH_USERS[0]!.hash);
    if (!valid || !account) return reply.code(401).send({ message: "Invalid credentials" });
    const jti = randomUUID();
    const token = await reply.jwtSign({ sub: account.username, jti });
    await redis.set("auth:session:" + jti, fingerprint(account.hash), "EX", ttl);
    return { token, username: account.username, role: account.role, expiresIn: ttl };
  });
  app.addHook("onRequest", async (req, reply) => {
    const path = req.routeOptions.url;
    if (
      !path ||
      path === "/auth/login" ||
      path === "/health" ||
      path === "/health/ready" ||
      path.startsWith("/docs") ||
      path.startsWith("/webhooks/") ||
      req.method === "OPTIONS"
    )
      return;
    reply.header("Cache-Control", "no-store");
    const claims = await req.jwtVerify<{ sub: string; jti: string }>().catch(() => null);
    const user = env.AUTH_USERS.find((a) => a.username === claims?.sub);
    if (!claims || !user || (await redis.get("auth:session:" + claims.jti)) !== fingerprint(user.hash))
      return reply.code(401).send({ message: "Sign in required" });
    if (path === "/audit" && user.role !== "admin")
      return reply.code(403).send({ message: "Permission denied" });
    if (path === "/auth/logout") {
      await redis.del("auth:session:" + claims.jti);
      return;
    }
    if (path === "/auth/payment-access" || !["GET", "HEAD"].includes(req.method)) {
      if (
        user.role === "viewer" ||
        ((path.startsWith("/settlements") || path === "/refunds") && user.role !== "admin")
      )
        return reply.code(403).send({ message: "Permission denied" });
    }
  });
  app.post("/auth/logout", async () => ({ ok: true }));
  app.get("/auth/payment-access", async () => ({ ok: true }));
}
