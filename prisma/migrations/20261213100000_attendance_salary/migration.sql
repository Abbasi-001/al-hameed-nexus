-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LEAVE');
CREATE TYPE "LeaveDecision" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "Attendance" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "status" "AttendanceStatus" NOT NULL,
    "leaveReason" TEXT,
    "leaveDecision" "LeaveDecision",
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "correctionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SalaryPayment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "paidById" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokeReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalaryPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Attendance_userId_day_key" ON "Attendance"("userId", "day");
CREATE INDEX "Attendance_day_idx" ON "Attendance"("day");
CREATE INDEX "Attendance_leaveDecision_day_idx" ON "Attendance"("leaveDecision", "day");
CREATE UNIQUE INDEX "SalaryPayment_userId_month_key" ON "SalaryPayment"("userId", "month");
CREATE INDEX "SalaryPayment_month_idx" ON "SalaryPayment"("month");

-- AddForeignKey
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SalaryPayment" ADD CONSTRAINT "SalaryPayment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SalaryPayment" ADD CONSTRAINT "SalaryPayment_paidById_fkey" FOREIGN KEY ("paidById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity rules in the database
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_leave_has_reason" CHECK ("status" <> 'LEAVE' OR ("leaveReason" IS NOT NULL AND length(btrim("leaveReason")) >= 5 AND length("leaveReason") <= 500));
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_decision_needs_reason" CHECK ("leaveDecision" IS NULL OR "leaveReason" IS NOT NULL);
ALTER TABLE "SalaryPayment" ADD CONSTRAINT "SalaryPayment_month_format" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
-- Attendance and salary history are never deleted (at least two months must always be kept).
CREATE TRIGGER attendance_no_delete BEFORE DELETE OR TRUNCATE ON "Attendance" FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();
CREATE TRIGGER salary_no_delete BEFORE DELETE OR TRUNCATE ON "SalaryPayment" FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();