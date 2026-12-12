-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "selfApprovalLimit" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "Company" ADD CONSTRAINT company_self_approval_nonneg CHECK ("selfApprovalLimit" >= 0);
