-- Additive only: two enums and one new table.
CREATE TYPE "FeedbackKind" AS ENUM ('BUG', 'CHANGE');
CREATE TYPE "FeedbackStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'DONE', 'DECLINED');

CREATE TABLE "FeedbackReport" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "kind" "FeedbackKind" NOT NULL,
    "message" TEXT NOT NULL,
    "page" TEXT,
    "status" "FeedbackStatus" NOT NULL DEFAULT 'OPEN',
    "adminNote" TEXT,
    "handledById" TEXT,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeedbackReport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FeedbackReport_message_len" CHECK (char_length("message") BETWEEN 5 AND 2000),
    CONSTRAINT "FeedbackReport_note_len" CHECK ("adminNote" IS NULL OR char_length("adminNote") <= 500),
    CONSTRAINT "FeedbackReport_page_len" CHECK ("page" IS NULL OR char_length("page") <= 200)
);

CREATE INDEX "FeedbackReport_status_createdAt_idx" ON "FeedbackReport"("status", "createdAt");
CREATE INDEX "FeedbackReport_authorId_createdAt_idx" ON "FeedbackReport"("authorId", "createdAt");

ALTER TABLE "FeedbackReport" ADD CONSTRAINT "FeedbackReport_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeedbackReport" ADD CONSTRAINT "FeedbackReport_handledById_fkey" FOREIGN KEY ("handledById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
