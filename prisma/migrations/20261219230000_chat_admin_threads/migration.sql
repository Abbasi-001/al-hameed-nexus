-- Additive only: private employee <-> administrators conversations reuse the chat table.
ALTER TABLE "ChatMessage" ADD COLUMN "threadUserId" TEXT;
CREATE INDEX "ChatMessage_threadUserId_createdAt_idx" ON "ChatMessage"("threadUserId", "createdAt");
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_threadUserId_fkey" FOREIGN KEY ("threadUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
