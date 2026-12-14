import { prisma } from "@payrecon/db";
import type { FastifyInstance } from "fastify";

type Day = { day: string; currency: string; payments: number; refunds: number };

export async function activityRoutes(app: FastifyInstance) {
  app.get("/stats/activity", async () => {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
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
    return { today: today.toISOString().slice(0, 10), days };
  });
}
