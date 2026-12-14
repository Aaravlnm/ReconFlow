import { redisUrl } from "./redis-url.mjs";
// Single web service for a low-traffic demo. The three application processes
// stay on loopback so one incoming dashboard request wakes the whole stack.
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import Fastify from "fastify";
import proxy from "@fastify/http-proxy";
import files from "@fastify/static";
import { hashSync } from "bcryptjs";

const { DATABASE_URL, JWT_SECRET, WEBHOOK_HMAC_SECRET, ADMIN_PASSWORD, PORT } = process.env;
if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 16 || Buffer.byteLength(ADMIN_PASSWORD) > 72)
  throw Error("Expected a 16–72 byte admin password");
const REDIS_URL = redisUrl(process.env.REDIS_URL);
const AUTH_USERS = JSON.stringify([{ username: "admin", role: "admin", hash: hashSync(ADMIN_PASSWORD, 12) }]);
const host = "127.0.0.1";
const api = "http://127.0.0.1:3201";
const gateway = "http://127.0.0.1:3202";
const worker = "http://127.0.0.1:3203";
const app = Fastify();
await app.register(proxy, { prefix: "/api", upstream: api, httpMethods: ["GET", "POST"] });
await app.register(proxy, {
  prefix: "/gateway",
  upstream: gateway,
  httpMethods: ["POST"],
  routes: ["/payments"],
});
await app.register(files, { root: resolve("services/dashboard/dist") });
app.setNotFoundHandler((req, reply) => {
  if (
    req.method === "GET" &&
    ["/orders", "/ledger", "/refunds", "/mismatches", "/settlements", "/audit"].includes(
      req.url.split("?")[0],
    )
  )
    return reply.sendFile("index.html");
  return reply.code(404).send({ message: "Not found" });
});
app.get("/health", async (_, reply) => {
  const ok = await Promise.all(
    [api, gateway, worker].map(async (url) =>
      fetch(url + "/health", { signal: AbortSignal.timeout(2000) }).then(
        (r) => r.ok,
        () => false,
      ),
    ),
  );
  return reply.code(ok.every(Boolean) ? 200 : 503).send({ api: ok[0], gateway: ok[1], worker: ok[2] });
});
const children = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  process.exitCode = code;
  void app.close();
  setTimeout(() => process.exit(code), 12000).unref();
}
function start(file, vars) {
  const child = spawn(process.execPath, ["services/" + file], {
    stdio: "inherit",
    env: {
      PATH: process.env.PATH,
      // Preserve the deployed stream, scheduled retries and locks through the rename.
      REDIS_NAMESPACE: process.env.REDIS_NAMESPACE || (process.env.RENDER === "true" ? "payrecon" : "reconx"),
      NODE_ENV: "production",
      LOG_LEVEL: "warn",
      DASHBOARD_ORIGIN: "https://" + (process.env.RENDER_EXTERNAL_HOSTNAME || "localhost"),
      ...vars,
    },
  });
  children.push(child);
  child.once("exit", () => stop(1));
  child.once("error", () => stop(1));
}
process.on("SIGTERM", () => stop(0));
process.on("SIGINT", () => stop(0));
await app.listen({ port: Number(PORT || 10000), host: "0.0.0.0" });
start("ingestion/dist/server.js", {
  INGESTION_HOST: host,
  INGESTION_PORT: "3201",
  DATABASE_URL,
  REDIS_URL,
  JWT_SECRET,
  AUTH_USERS,
  WEBHOOK_HMAC_SECRET,
});
start("mock-gateway/dist/server.js", {
  MOCK_GATEWAY_HOST: host,
  MOCK_GATEWAY_PORT: "3202",
  WEBHOOK_HMAC_SECRET,
  INGESTION_WEBHOOK_URL: api + "/webhooks/payments",
});
start("reconciliation-worker/dist/index.js", {
  WORKER_HEALTH_HOST: host,
  WORKER_HEALTH_PORT: "3203",
  DATABASE_URL,
  REDIS_URL,
  RETRY_POLL_INTERVAL_MS: "15000",
});
