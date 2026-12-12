-- AlterTable
ALTER TABLE "Invitation" ADD COLUMN "clientId" TEXT;
ALTER TABLE "Document" ADD COLUMN "sharedWithClient" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Integrity: a document can only be shared with a client if it is linked to a client or to a project (the owner is derived from that link).
ALTER TABLE "Document" ADD CONSTRAINT document_share_needs_owner CHECK (NOT "sharedWithClient" OR "clientId" IS NOT NULL OR "projectId" IS NOT NULL);
