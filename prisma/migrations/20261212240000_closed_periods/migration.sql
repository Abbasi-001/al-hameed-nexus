-- Closed-period lock for the ledger (forward-only; enforced in the service layer and by a DB trigger on JournalEntry).
ALTER TABLE "Company" ADD COLUMN "booksClosedThrough" TIMESTAMP(3);

CREATE OR REPLACE FUNCTION nexus_block_closed_period() RETURNS trigger AS $$
DECLARE closed TIMESTAMP(3);
BEGIN
  SELECT "booksClosedThrough" INTO closed FROM "Company" WHERE id = 1 FOR SHARE;
  IF closed IS NOT NULL AND NEW."date" < closed + interval '1 day'
     AND (TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW."status" = 'POSTED' AND OLD."status" <> 'POSTED')) THEN
    -- Reversals are dated "today" by the app, so they stay possible; anything dated inside a closed period is refused.
    RAISE EXCEPTION 'Period is closed: entries dated through % cannot be created or posted', closed USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

CREATE TRIGGER journal_closed_period_ins BEFORE INSERT ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION nexus_block_closed_period();
CREATE TRIGGER journal_closed_period_upd BEFORE UPDATE OF "status" ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION nexus_block_closed_period();
-- The closed boundary may only move forward (never back, never cleared), even for direct SQL.
CREATE OR REPLACE FUNCTION nexus_company_closed_forward_only() RETURNS trigger AS $$
BEGIN
  IF OLD."booksClosedThrough" IS NOT NULL AND (NEW."booksClosedThrough" IS NULL OR NEW."booksClosedThrough" < OLD."booksClosedThrough") THEN
    RAISE EXCEPTION 'A closed period cannot be reopened' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
CREATE TRIGGER company_closed_forward_only BEFORE UPDATE OF "booksClosedThrough" ON "Company" FOR EACH ROW EXECUTE FUNCTION nexus_company_closed_forward_only();