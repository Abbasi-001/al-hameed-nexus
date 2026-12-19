-- Additive only: one new table.
CREATE TABLE "EmployeeOfMonth" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "note" TEXT,
    "chosenById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeOfMonth_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "EmployeeOfMonth_month_format" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);

CREATE UNIQUE INDEX "EmployeeOfMonth_month_key" ON "EmployeeOfMonth"("month");
CREATE INDEX "EmployeeOfMonth_userId_idx" ON "EmployeeOfMonth"("userId");

ALTER TABLE "EmployeeOfMonth" ADD CONSTRAINT "EmployeeOfMonth_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EmployeeOfMonth" ADD CONSTRAINT "EmployeeOfMonth_chosenById_fkey" FOREIGN KEY ("chosenById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
