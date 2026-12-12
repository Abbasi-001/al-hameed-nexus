-- CreateEnum
CREATE TYPE "SiteUpdateKind" AS ENUM ('PROGRESS', 'ISSUE', 'DELIVERY', 'SAFETY');

-- CreateTable
CREATE TABLE "SiteUpdate" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "kind" "SiteUpdateKind" NOT NULL DEFAULT 'PROGRESS',
    "body" TEXT NOT NULL,
    "requestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SiteUpdate_requestId_key" ON "SiteUpdate"("requestId");
CREATE INDEX "SiteUpdate_projectId_createdAt_idx" ON "SiteUpdate"("projectId", "createdAt");
CREATE INDEX "SiteUpdate_authorId_createdAt_idx" ON "SiteUpdate"("authorId", "createdAt");
CREATE INDEX "SiteUpdate_createdAt_idx" ON "SiteUpdate"("createdAt");

-- AddForeignKey
ALTER TABLE "SiteUpdate" ADD CONSTRAINT "SiteUpdate_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SiteUpdate" ADD CONSTRAINT "SiteUpdate_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity rules in the database: a real, bounded message; the feed is append-only.
ALTER TABLE "SiteUpdate" ADD CONSTRAINT "SiteUpdate_body" CHECK (length(btrim("body")) > 0 AND length("body") <= 2000);
CREATE TRIGGER site_update_immutable BEFORE UPDATE OR DELETE ON "SiteUpdate" FOR EACH ROW EXECUTE FUNCTION nexus_block_mutation();
CREATE TRIGGER site_update_no_truncate BEFORE TRUNCATE ON "SiteUpdate" FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();