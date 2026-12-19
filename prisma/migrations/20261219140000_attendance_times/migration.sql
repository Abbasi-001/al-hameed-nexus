-- Additive only: two nullable columns, no existing row changes.
ALTER TABLE "Attendance" ADD COLUMN "checkInAt" TIMESTAMP(3),
  ADD COLUMN "checkOutAt" TIMESTAMP(3);
