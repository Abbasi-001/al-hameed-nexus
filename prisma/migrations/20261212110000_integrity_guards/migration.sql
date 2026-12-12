-- Integrity guards enforced by PostgreSQL itself (defence in depth: even a buggy or malicious
-- application path cannot rewrite audit history or posted financial records).

-- 1) Audit log is append-only.
CREATE OR REPLACE FUNCTION nexus_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed (append-only / immutable table)', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_event_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "AuditEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();

-- 2) Journal lines are immutable once written.
CREATE TRIGGER journal_line_immutable
  BEFORE UPDATE OR DELETE ON "JournalLine"
  FOR EACH ROW EXECUTE FUNCTION nexus_block_mutation();

-- 3) Journal entries can never be deleted; only the approval transition PENDING_APPROVAL -> POSTED/REJECTED is allowed.
CREATE OR REPLACE FUNCTION nexus_guard_journal_entry() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Journal entries cannot be deleted; post a reversal instead' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'Entry % is % and can no longer be modified', OLD."txId", OLD.status USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."txId" <> OLD."txId" OR NEW."idempotencyKey" <> OLD."idempotencyKey" OR NEW."date" <> OLD."date"
     OR NEW."description" <> OLD."description" OR NEW."createdById" <> OLD."createdById"
     OR NEW."projectId" IS DISTINCT FROM OLD."projectId" OR NEW."reversesId" IS DISTINCT FROM OLD."reversesId" THEN
    RAISE EXCEPTION 'Only the approval status of an entry may change' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER journal_entry_guard
  BEFORE UPDATE OR DELETE ON "JournalEntry"
  FOR EACH ROW EXECUTE FUNCTION nexus_guard_journal_entry();

-- 4) A line carries either a debit or a credit, never both / neither / negative.
ALTER TABLE "JournalLine" ADD CONSTRAINT journal_line_one_side
  CHECK (debit >= 0 AND credit >= 0 AND ((debit > 0) <> (credit > 0)));

-- 5) Every entry must balance (checked at COMMIT, so all lines can be inserted first).
CREATE OR REPLACE FUNCTION nexus_check_entry_balanced() RETURNS trigger AS $$
DECLARE d numeric; c numeric;
BEGIN
  SELECT COALESCE(SUM(debit),0), COALESCE(SUM(credit),0) INTO d, c FROM "JournalLine" WHERE "entryId" = NEW."entryId";
  IF d <> c THEN
    RAISE EXCEPTION 'Unbalanced journal entry %: debits % <> credits %', NEW."entryId", d, c USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER journal_entry_balanced
  AFTER INSERT ON "JournalLine"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION nexus_check_entry_balanced();
