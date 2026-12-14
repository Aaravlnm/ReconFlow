-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('OPEN', 'INVESTIGATING', 'RESOLVED');

-- AlterTable
ALTER TABLE "mismatches" ADD COLUMN     "reviewStatus" "ReviewStatus" NOT NULL DEFAULT 'OPEN',
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "audit_entries" (
    "id" SERIAL NOT NULL,
    "subject" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "previous" "ReviewStatus",
    "current" "ReviewStatus",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_entries_subject_subjectId_id_idx" ON "audit_entries"("subject", "subjectId", "id");


CREATE FUNCTION reject_audit_edits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit entries are append-only';
END;
$$;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_entries
FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_edits();
