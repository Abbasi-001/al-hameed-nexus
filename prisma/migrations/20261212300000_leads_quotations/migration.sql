-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFIED', 'QUOTED', 'WON', 'LOST');

-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED');

-- CreateTable
CREATE TABLE "Lead" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "company" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "city" TEXT,
    "source" TEXT,
    "interest" TEXT,
    "estimatedValue" DECIMAL(18,2),
    "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
    "lostReason" TEXT,
    "nextFollowUp" TIMESTAMP(3),
    "notes" TEXT,
    "convertedClientId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadNote" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quotation" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "clientId" TEXT,
    "leadId" TEXT,
    "status" "QuotationStatus" NOT NULL DEFAULT 'DRAFT',
    "validUntil" TIMESTAMP(3),
    "subtotal" DECIMAL(18,2) NOT NULL,
    "discount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "taxBps" INTEGER NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL,
    "terms" TEXT,
    "notes" TEXT,
    "sentAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "projectId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Quotation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuotationItem" (
    "id" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "unit" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "unitPrice" DECIMAL(18,2) NOT NULL,
    "lineTotal" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "QuotationItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Lead_code_key" ON "Lead"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_convertedClientId_key" ON "Lead"("convertedClientId");

-- CreateIndex
CREATE INDEX "Lead_status_nextFollowUp_idx" ON "Lead"("status", "nextFollowUp");

-- CreateIndex
CREATE INDEX "Lead_name_idx" ON "Lead"("name");

-- CreateIndex
CREATE INDEX "LeadNote_leadId_createdAt_idx" ON "LeadNote"("leadId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Quotation_code_key" ON "Quotation"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Quotation_projectId_key" ON "Quotation"("projectId");

-- CreateIndex
CREATE INDEX "Quotation_status_createdAt_idx" ON "Quotation"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Quotation_clientId_idx" ON "Quotation"("clientId");

-- CreateIndex
CREATE INDEX "Quotation_leadId_idx" ON "Quotation"("leadId");

-- CreateIndex
CREATE INDEX "QuotationItem_quotationId_position_idx" ON "QuotationItem"("quotationId", "position");

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_convertedClientId_fkey" FOREIGN KEY ("convertedClientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadNote" ADD CONSTRAINT "LeadNote_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotationItem" ADD CONSTRAINT "QuotationItem_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "Quotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity rules enforced by the database itself (not only by the service).
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_value_nonneg" CHECK ("estimatedValue" IS NULL OR "estimatedValue" >= 0);
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_party" CHECK ("clientId" IS NOT NULL OR "leadId" IS NOT NULL);
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_amounts" CHECK ("subtotal" >= 0 AND "discount" >= 0 AND "discount" <= "subtotal" AND "taxAmount" >= 0 AND "total" = "subtotal" - "discount" + "taxAmount");
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_tax_rate" CHECK ("taxBps" BETWEEN 0 AND 10000);
ALTER TABLE "QuotationItem" ADD CONSTRAINT "QuotationItem_amounts" CHECK ("qtyMilli" > 0 AND "unitPrice" >= 0 AND "lineTotal" >= 0);

-- Items may only change while the quotation is a DRAFT (a sent quotation is a commitment to the customer).
CREATE OR REPLACE FUNCTION nexus_quotation_items_draft_only() RETURNS trigger AS $$
DECLARE parent_status "QuotationStatus"; qid text;
BEGIN
  qid := CASE WHEN TG_OP = 'DELETE' THEN OLD."quotationId" ELSE NEW."quotationId" END;
  SELECT "status" INTO parent_status FROM "Quotation" WHERE "id" = qid;
  IF parent_status IS NOT NULL AND parent_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Quotation items are locked once the quotation is sent' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END; $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
CREATE TRIGGER quotation_items_draft_only BEFORE INSERT OR UPDATE OR DELETE ON "QuotationItem" FOR EACH ROW EXECUTE FUNCTION nexus_quotation_items_draft_only();

-- Status flow DRAFT -> SENT -> ACCEPTED | REJECTED | EXPIRED. Once sent, commercial terms are frozen; a quotation is never deleted.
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
     OR NEW."clientId" IS DISTINCT FROM OLD."clientId" OR NEW."leadId" IS DISTINCT FROM OLD."leadId"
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
CREATE TRIGGER quotation_guard BEFORE UPDATE OR DELETE ON "Quotation" FOR EACH ROW EXECUTE FUNCTION nexus_guard_quotation();
CREATE TRIGGER quotation_no_truncate BEFORE TRUNCATE ON "Quotation" FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();