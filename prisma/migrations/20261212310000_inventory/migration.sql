-- CreateEnum
CREATE TYPE "StockKind" AS ENUM ('RECEIVE', 'ISSUE', 'ADJUST');

-- CreateTable
CREATE TABLE "Material" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "category" TEXT,
    "reorderMilli" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL,
    "materialId" TEXT NOT NULL,
    "kind" "StockKind" NOT NULL,
    "delta" INTEGER NOT NULL,
    "projectId" TEXT,
    "unitCost" DECIMAL(18,2),
    "note" TEXT,
    "requestId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Material_code_key" ON "Material"("code");

-- CreateIndex
CREATE INDEX "Material_name_idx" ON "Material"("name");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_requestId_key" ON "StockMovement"("requestId");

-- CreateIndex
CREATE INDEX "StockMovement_materialId_createdAt_idx" ON "StockMovement"("materialId", "createdAt");

-- CreateIndex
CREATE INDEX "StockMovement_projectId_idx" ON "StockMovement"("projectId");

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Integrity rules in the database.
ALTER TABLE "Material" ADD CONSTRAINT "Material_values" CHECK (length(btrim("name")) > 0 AND length(btrim("unit")) > 0 AND "reorderMilli" >= 0);
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_delta" CHECK ("delta" <> 0 AND ("kind" <> 'RECEIVE' OR "delta" > 0) AND ("kind" <> 'ISSUE' OR "delta" < 0));
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_cost" CHECK ("unitCost" IS NULL OR "unitCost" >= 0);

-- Stock can never go below zero and inactive materials take no movements; the material row is locked so concurrent issues cannot both pass.
CREATE OR REPLACE FUNCTION nexus_stock_guard() RETURNS trigger AS $$
DECLARE is_active boolean; bal bigint;
BEGIN
  SELECT "active" INTO is_active FROM "Material" WHERE "id" = NEW."materialId" FOR UPDATE;
  IF is_active IS NULL THEN RAISE EXCEPTION 'Material not found' USING ERRCODE = 'foreign_key_violation'; END IF;
  IF NOT is_active THEN RAISE EXCEPTION 'This material is inactive' USING ERRCODE = 'restrict_violation'; END IF;
  SELECT COALESCE(SUM("delta"), 0) INTO bal FROM "StockMovement" WHERE "materialId" = NEW."materialId";
  IF bal + NEW."delta" < 0 THEN RAISE EXCEPTION 'Not enough stock' USING ERRCODE = 'restrict_violation'; END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
CREATE TRIGGER stock_movement_guard BEFORE INSERT ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION nexus_stock_guard();

-- The stock ledger is append-only.
CREATE TRIGGER stock_movement_immutable BEFORE UPDATE OR DELETE ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION nexus_block_mutation();
CREATE TRIGGER stock_movement_no_truncate BEFORE TRUNCATE ON "StockMovement" FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();
CREATE TRIGGER material_no_truncate BEFORE TRUNCATE ON "Material" FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();