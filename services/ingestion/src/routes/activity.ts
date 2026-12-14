import { limited } from "../rate-limit";
import type { RedisClient } from "@payrecon/shared";
import { prisma } from "@payrecon/db";
import type { FastifyInstance } from "fastify";

type Day = { day: string; currency: string; payments: number; refunds: number };

export async function activityRoutes(app: FastifyInstance, { redis }: { redis: RedisClient }) {
  app.get("/stats/activity", async (req, reply) => {
    const actor = (req.user as { sub: string }).sub;
    if (await limited(redis, reply, "limit:activity:" + actor, 60)) return reply;
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const date = today.toISOString().slice(0, 10);
    const key = "dashboard:activity:v1:" + date;
    const cached = await redis.get(key);
    if (cached) {
      reply.header("X-Activity-Cache", "HIT");
      return JSON.parse(cached);
    }
    const start = new Date(today.getTime() - 29 * 86400000);
    const end = new Date(today.getTime() + 86400000);
    // Only booked payments and reversals contribute to volume. Keep currencies separate.
    const days = await prisma.$queryRaw<Day[]>`
      SELECT to_char("receivedAt", 'YYYY-MM-DD') AS day, currency,
        SUM(CASE WHEN "gatewayStatus" = 'SUCCESS' THEN amount ELSE 0 END)::float8 AS payments,
        SUM(CASE WHEN "gatewayStatus" = 'REFUNDED' THEN amount ELSE 0 END)::float8 AS refunds
      FROM payment_events
      WHERE "receivedAt" >= ${start} AND "receivedAt" < ${end}
        AND "reconciliationState" = 'MATCHED' AND "gatewayStatus" IN ('SUCCESS','REFUNDED')
      GROUP BY 1, 2 ORDER BY 1, 2`;
    const result = { today: date, days };
    await redis.set(key, JSON.stringify(result), "EX", 10);
    reply.header("X-Activity-Cache", "MISS");
    return result;
  });
}
