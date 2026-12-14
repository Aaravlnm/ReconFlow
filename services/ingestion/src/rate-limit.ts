import type { RedisClient } from "@payrecon/shared";
import type { FastifyReply } from "fastify";

// A disconnected caller must never leave a counter with no expiration.
const increment = `
local n = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
  redis.call('EXPIRE', KEYS[1], 60)
  ttl = 60
end
return {n,ttl}`;

export async function limited(redis: RedisClient, reply: FastifyReply, key: string, limit: number) {
  const [count, ttl] = (await redis.eval(increment, 1, key)) as [number, number];
  if (count <= limit) return false;
  reply
    .header("Retry-After", Math.max(1, ttl))
    .code(429)
    .send({ message: "Request limit reached. Please retry shortly." });
  return true;
}
