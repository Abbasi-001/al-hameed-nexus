-- Task workflow: progress %, append-only history/comments, task attachments.
ALTER TABLE "Task" ADD COLUMN "progressPct" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Task" ADD CONSTRAINT "task_progress_range" CHECK ("progressPct" BETWEEN 0 AND 100);
UPDATE "Task" SET "progressPct" = 100 WHERE "status" = 'DONE';

CREATE TYPE "TaskEventKind" AS ENUM ('CREATED', 'STATUS', 'PROGRESS', 'COMMENT', 'ATTACHMENT', 'EDITED');

CREATE TABLE "TaskEvent" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "actorName" TEXT NOT NULL,
  "kind" "TaskEventKind" NOT NULL,
  "fromStatus" "TaskStatus",
  "toStatus" "TaskStatus",
  "progressPct" INTEGER,
  "body" TEXT,
  "documentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TaskEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TaskEvent_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "task_event_progress_range" CHECK ("progressPct" IS NULL OR "progressPct" BETWEEN 0 AND 100)
);
CREATE INDEX "TaskEvent_taskId_createdAt_idx" ON "TaskEvent"("taskId", "createdAt");

CREATE TRIGGER task_event_append_only
  BEFORE UPDATE OR DELETE ON "TaskEvent"
  FOR EACH ROW EXECUTE FUNCTION nexus_block_mutation();

ALTER TABLE "Document" ADD COLUMN "taskId" TEXT;
ALTER TABLE "Document" ADD CONSTRAINT "Document_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Document_taskId_idx" ON "Document"("taskId");
