-- CreateEnum
CREATE TYPE "DocumentCategory" AS ENUM ('GENERAL', 'CONTRACT', 'DRAWING', 'INVOICE', 'RECEIPT', 'PHOTO');

-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "ext" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "category" "DocumentCategory" NOT NULL DEFAULT 'GENERAL',
    "projectId" TEXT,
    "clientId" TEXT,
    "entryId" TEXT,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Document_storagePath_key" ON "Document"("storagePath");

-- CreateIndex
CREATE INDEX "Document_projectId_idx" ON "Document"("projectId");

-- CreateIndex
CREATE INDEX "Document_clientId_idx" ON "Document"("clientId");

-- CreateIndex
CREATE INDEX "Document_entryId_idx" ON "Document"("entryId");

-- CreateIndex
CREATE INDEX "Document_category_createdAt_idx" ON "Document"("category", "createdAt");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Integrity: metadata needed to verify a file can never be edited after upload (only deletedAt may change).
CREATE OR REPLACE FUNCTION nexus_guard_document() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Documents cannot be deleted; use soft delete';
  END IF;
  IF NEW."sha256" <> OLD."sha256" OR NEW."storagePath" <> OLD."storagePath" OR NEW."size" <> OLD."size" OR NEW."uploadedById" <> OLD."uploadedById" THEN
    RAISE EXCEPTION 'Document file metadata is immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER document_guard BEFORE UPDATE OR DELETE ON "Document" FOR EACH ROW EXECUTE FUNCTION nexus_guard_document();
ALTER TABLE "Document" ADD CONSTRAINT document_size_range CHECK ("size" > 0 AND "size" <= 26214400);
