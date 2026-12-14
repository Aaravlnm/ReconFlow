import type { FastifyInstance } from "fastify";
import { prisma } from "@payrecon/db";
import { z } from "zod";

const change = z
  .object({
    action: z.enum(["INVESTIGATE", "COMMENT", "RESOLVE", "REOPEN"]),
    revision: z.number().int().nonnegative().max(2147483646),
    note: z.string().trim().min(1).max(1000),
  })
  .strict();
const page = z.object({ before: z.coerce.number().int().positive().max(2147483647).optional() });
const idParam = z.object({ id: z.string().uuid() });

export function reviewRoutes(admins: Set<string>) {
  return async function routes(app: FastifyInstance) {
    app.get("/audit", async (req, reply) => {
      const query = page.safeParse(req.query);
      if (!query.success) return reply.code(400).send({ message: "Invalid cursor" });
      const entries = await prisma.auditEntry.findMany({
        where: { id: { lt: query.data.before } },
        orderBy: { id: "desc" },
        take: 51,
      });
      return { entries: entries.slice(0, 50), next: entries.length > 50 ? entries[49]?.id : null };
    });
    app.get("/mismatches/:id/history", async (req, reply) => {
      const params = idParam.safeParse(req.params);
      if (!params.success) return reply.code(400).send({ message: "Invalid case ID" });
      return {
        entries: await prisma.auditEntry.findMany({
          where: { subject: "MISMATCH", subjectId: params.data.id },
          orderBy: { id: "desc" },
        }),
      };
    });
    app.post("/mismatches/:id/review", async (req, reply) => {
      const params = idParam.safeParse(req.params);
      const body = change.safeParse(req.body);
      if (!params.success || !body.success)
        return reply.code(400).send({ message: "Provide a case ID, action, revision and note." });
      const { action, revision, note } = body.data;
      const { id } = params.data;
      const actor = (req.user as { sub: string }).sub;
      if (action === "REOPEN" && !admins.has(actor))
        return reply.code(403).send({ message: "Admin required" });
      const result = await prisma.$transaction(async (tx) => {
        const row = await tx.mismatch.findUnique({ where: { id } });
        if (!row) return 404;
        const previous = row.reviewStatus;
        if (
          row.revision !== revision ||
          (previous === "RESOLVED") !== (action === "REOPEN") ||
          (action === "INVESTIGATE" && previous !== "OPEN") ||
          (action === "RESOLVE" && previous !== "INVESTIGATING")
        )
          return 409;
        const current =
          action === "COMMENT"
            ? previous
            : action === "INVESTIGATE"
              ? "INVESTIGATING"
              : action === "RESOLVE"
                ? "RESOLVED"
                : "OPEN";
        const write = await tx.mismatch.updateMany({
          where: { id, revision },
          data: { reviewStatus: current, revision: { increment: 1 } },
        });
        if (!write.count) return 409;
        return tx.auditEntry.create({
          data: { subject: "MISMATCH", subjectId: id, actor, action, note, previous, current },
        });
      });
      if (typeof result === "number")
        return reply
          .code(result)
          .send({ message: result === 404 ? "Case not found" : "Refresh the case and check its status." });
      return reply.code(201).send(result);
    });
  };
}
