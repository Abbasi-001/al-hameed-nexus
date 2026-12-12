-- Maker-checker for reversals: request (one user) + approval (a different user). Enforced in the service AND in PostgreSQL.
CREATE TYPE "ReversalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "ReversalRequest" (
  "id" TEXT NOT NULL,
  "entryId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "status" "ReversalStatus" NOT NULL DEFAULT 'PENDING',
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReversalRequest_pkey" PRIMARY KEY ("id"),
  -- A decision needs a decider who is not the requester; a pending request has none.
  CONSTRAINT "ReversalRequest_decision_check" CHECK (
    ("status" = 'PENDING' AND "decidedById" IS NULL AND "decidedAt" IS NULL)
    OR ("status" <> 'PENDING' AND "decidedById" IS NOT NULL AND "decidedAt" IS NOT NULL AND "decidedById" <> "requestedById"))
);
ALTER TABLE "ReversalRequest" ADD CONSTRAINT "ReversalRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReversalRequest" ADD CONSTRAINT "ReversalRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ReversalRequest_entryId_status_idx" ON "ReversalRequest"("entryId", "status");
CREATE INDEX "ReversalRequest_status_createdAt_idx" ON "ReversalRequest"("status", "createdAt");
CREATE UNIQUE INDEX "ReversalRequest_one_pending_per_entry" ON "ReversalRequest"("entryId") WHERE "status" = 'PENDING';
ALTER TABLE "ReversalRequest" ADD CONSTRAINT "ReversalRequest_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "JournalEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Requests are never deleted; only a PENDING one may take its single decision, and nothing else about it may change.
CREATE OR REPLACE FUNCTION nexus_guard_reversal_request() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Reversal requests cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'A decided reversal request can no longer be modified' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."entryId" <> OLD."entryId" OR NEW."reason" <> OLD."reason" OR NEW."requestedById" <> OLD."requestedById" OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'Only the decision of a reversal request may change' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
-- A request can only be born PENDING: a pre-decided (fake approved) row cannot be inserted directly.
CREATE OR REPLACE FUNCTION nexus_reversal_request_born_pending() RETURNS trigger AS $$
BEGIN
  IF NEW."status" <> 'PENDING' OR NEW."decidedById" IS NOT NULL OR NEW."decidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A reversal request must start as PENDING' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
CREATE TRIGGER reversal_request_born_pending BEFORE INSERT ON "ReversalRequest" FOR EACH ROW EXECUTE FUNCTION nexus_reversal_request_born_pending();
CREATE TRIGGER reversal_request_guard BEFORE UPDATE OR DELETE ON "ReversalRequest" FOR EACH ROW EXECUTE FUNCTION nexus_guard_reversal_request();
CREATE TRIGGER reversal_request_no_truncate BEFORE TRUNCATE ON "ReversalRequest" FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();

-- A reversal entry may only be inserted when an APPROVED request exists whose approver is the entry's creator,
-- differs from the requester (CHECK above) and from whoever created the original. Covers direct SQL / buggy code paths.
CREATE OR REPLACE FUNCTION nexus_require_reversal_approval() RETURNS trigger AS $$
BEGIN
  IF NEW."reversesId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "ReversalRequest" r JOIN "JournalEntry" o ON o."id" = r."entryId"
    WHERE r."entryId" = NEW."reversesId" AND r."status" = 'APPROVED' AND r."decidedById" = NEW."createdById" AND o."createdById" <> r."decidedById"
  ) THEN
    RAISE EXCEPTION 'A reversal needs an approved reversal request (requested and approved by different users)' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
CREATE TRIGGER journal_reversal_requires_approval BEFORE INSERT ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION nexus_require_reversal_approval();