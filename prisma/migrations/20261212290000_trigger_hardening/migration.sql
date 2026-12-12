-- Hardening found by security review.
-- 1) Integrity trigger functions resolve table names from a fixed search path (a session's temp schema can no longer shadow them).
ALTER FUNCTION nexus_block_mutation() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION nexus_guard_journal_entry() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION nexus_check_entry_balanced() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION nexus_guard_document() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION nexus_block_closed_period() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION nexus_company_closed_forward_only() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION nexus_guard_reversal_request() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION nexus_reversal_request_born_pending() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION nexus_require_reversal_approval() SET search_path = pg_catalog, public, pg_temp;

-- 2) The single Company row (id = 1) carries the closed-period boundary: it can be neither deleted nor re-keyed.
CREATE OR REPLACE FUNCTION nexus_guard_company() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'The company record cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."id" <> OLD."id" THEN
    RAISE EXCEPTION 'The company record id cannot be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
CREATE TRIGGER company_guard BEFORE UPDATE OR DELETE ON "Company" FOR EACH ROW EXECUTE FUNCTION nexus_guard_company();
CREATE TRIGGER company_no_truncate BEFORE TRUNCATE ON "Company" FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();