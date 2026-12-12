-- Per-user notifications (additive, nullable: existing rows keep working as shared audience notices).
ALTER TABLE "Notification" ADD COLUMN "userId" TEXT;
CREATE INDEX "Notification_userId_readAt_createdAt_idx" ON "Notification"("userId", "readAt", "createdAt");