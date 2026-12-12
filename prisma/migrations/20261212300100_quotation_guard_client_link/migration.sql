-- A lead-based quotation gets its client exactly once, when the lead is converted (needed to create the project). Everything else stays frozen.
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
     OR NEW."leadId" IS DISTINCT FROM OLD."leadId"
     OR (NEW."clientId" IS DISTINCT FROM OLD."clientId" AND NOT (OLD."clientId" IS NULL AND OLD."leadId" IS NOT NULL AND NEW."clientId" IS NOT NULL))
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
