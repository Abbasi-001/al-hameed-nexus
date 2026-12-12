-- Email verification, per-account/company two-step sign-in, password-reset and email-change challenges.
ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Company" ADD COLUMN "twoFactorPolicy" TEXT NOT NULL DEFAULT 'OFF';
ALTER TABLE "Company" ADD CONSTRAINT "Company_twoFactorPolicy_check" CHECK ("twoFactorPolicy" IN ('OFF','ADMINS','EMPLOYEES','ALL'));

CREATE TABLE "AuthChallenge" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "secretHash" TEXT NOT NULL,
  "newEmail" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "sends" INTEGER NOT NULL DEFAULT 1,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthChallenge_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuthChallenge_purpose_check" CHECK ("purpose" IN ('LOGIN_2FA','PASSWORD_RESET','EMAIL_CHANGE'))
);
CREATE INDEX "AuthChallenge_userId_purpose_idx" ON "AuthChallenge"("userId", "purpose");
CREATE INDEX "AuthChallenge_secretHash_idx" ON "AuthChallenge"("secretHash");
ALTER TABLE "AuthChallenge" ADD CONSTRAINT "AuthChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
