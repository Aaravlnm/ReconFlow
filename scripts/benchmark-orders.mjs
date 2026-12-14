import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
try {
  await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`CREATE TEMP TABLE bench_orders (LIKE orders INCLUDING DEFAULTS) ON COMMIT DROP`;
      await tx.$executeRaw`INSERT INTO bench_orders(id,amount,currency,status,"createdAt","updatedAt")
      SELECT md5(i::text),1000,'USD', (CASE WHEN i%5=0 THEN 'CREATED' ELSE 'PAID' END)::"OrderStatus",
      timestamp '2026-01-01' + (i/10) * interval '1 second', now() FROM generate_series(1,100000) i`;
      await tx.$executeRaw`CREATE UNIQUE INDEX ON bench_orders (id)`;
      await tx.$executeRaw`CREATE INDEX ON bench_orders (status)`;
      await tx.$executeRaw`ANALYZE bench_orders`;
      async function measure(label) {
        const samples = [];
        for (let i = 0; i < 22; i++) {
          const [row] = await tx.$queryRaw`EXPLAIN (ANALYZE, FORMAT JSON) SELECT * FROM bench_orders
          WHERE status='CREATED' ORDER BY "createdAt" DESC, id DESC LIMIT 51`;
          const plan = row["QUERY PLAN"][0];
          if (i >= 2) samples.push(plan["Execution Time"]);
        }
        samples.sort((a, b) => a - b);
        console.log(label, {
          samples: samples.length,
          medianMs: (samples[9] + samples[10]) / 2,
          p95Ms: samples[18],
        });
      }
      await measure("Original indexes");
      await tx.$executeRaw`CREATE INDEX ON bench_orders (status,"createdAt",id)`;
      await measure("Composite index");
    },
    { timeout: 60000 },
  );
} finally {
  await db.$disconnect();
}
