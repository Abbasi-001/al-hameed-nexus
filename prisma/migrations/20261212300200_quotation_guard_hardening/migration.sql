-- Review hardening: items cannot be moved out of a locked quotation, more fields freeze after sending, the client link is only settable on an ACCEPTED quotation, QuotationItem cannot be truncated.
CREATE OR REPLACE FUNCTION nexus_quotation_items_draft_only() RETURNS trigger AS $$
DECLARE parent_status "QuotationStatus"; qid text;
BEGIN
  FOREACH qid IN ARRAY (CASE WHEN TG_OP = 'DELETE' THEN ARRAY[OLD."quotationId"] WHEN TG_OP = 'INSERT' THEN ARRAY[NEW."quotationId"] ELSE ARRAY[OLD."quotationId", NEW."quotationId"] END) LOOP
    SELECT "status" INTO parent_status FROM "Quotation" WHERE "id" = qid;
    IF parent_status IS NOT NULL AND parent_status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Quotation items are locked once the quotation is sent' USING ERRCODE = 'restrict_violation';
    END IF;
  END LOOP;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END; $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION nexus_guard_quotation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Quotations cannot be deleted; mark them rejected or expired' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD."status" = 'DRAFT' THEN
    IF NEW."status" NOT IN ('DRAFT', 'SENT') THEN
      RAISE EXCEPTION 'A draft must be sent before it can be accepted or rejected' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."code" <> OLD."code" OR NEW."title" <> OLD."title" OR NEW."subtotal" <> OLD."subtotal" OR NEW."discount" <> OLD."discount"
     OR NEW."taxBps" <> OLD."taxBps" OR NEW."taxAmount" <> OLD."taxAmount" OR NEW."total" <> OLD."total"
     OR NEW."createdById" <> OLD."createdById" OR NEW."sentAt" IS DISTINCT FROM OLD."sentAt"
     OR (OLD."decidedAt" IS NOT NULL AND NEW."decidedAt" IS DISTINCT FROM OLD."decidedAt")
     OR NEW."leadId" IS DISTINCT FROM OLD."leadId"
     OR (NEW."clientId" IS DISTINCT FROM OLD."clientId" AND NOT (OLD."clientId" IS NULL AND OLD."leadId" IS NOT NULL AND NEW."clientId" IS NOT NULL AND NEW."status" = 'ACCEPTED'))
     OR NEW."validUntil" IS DISTINCT FROM OLD."validUntil" OR NEW."terms" IS DISTINCT FROM OLD."terms" THEN
    RAISE EXCEPTION 'A sent quotation cannot be edited' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (OLD."status" = 'SENT' AND NEW."status" IN ('ACCEPTED', 'REJECTED', 'EXPIRED')) THEN
    RAISE EXCEPTION 'Invalid quotation status change % -> %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD."projectId" IS NOT NULL AND NEW."projectId" IS DISTINCT FROM OLD."projectId" THEN
    RAISE EXCEPTION 'The project link of a quotation cannot be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."projectId" IS NOT NULL AND NEW."status" <> 'ACCEPTED' THEN
    RAISE EXCEPTION 'Only an accepted quotation can be linked to a project' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE TRIGGER quotation_item_no_truncate BEFORE TRUNCATE ON "QuotationItem" FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();