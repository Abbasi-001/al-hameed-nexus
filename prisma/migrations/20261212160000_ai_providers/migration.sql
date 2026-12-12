-- CreateEnum
CREATE TYPE "AiProviderKind" AS ENUM ('GEMINI', 'OPENAI', 'ANTHROPIC', 'OPENAI_COMPATIBLE');

-- CreateTable
CREATE TABLE "AiProvider" (
    "id" TEXT NOT NULL,
    "kind" "AiProviderKind" NOT NULL,
    "label" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "baseUrl" TEXT,
    "encryptedKey" TEXT NOT NULL,
    "keyHint" TEXT NOT NULL,
    "keyId" TEXT NOT NULL DEFAULT 'k1',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "dailyCallLimit" INTEGER,
    "lastTestAt" TIMESTAMP(3),
    "lastTestOk" BOOLEAN,
    "lastTestError" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiProvider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsage" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" TEXT,
    "purpose" TEXT NOT NULL,
    "promptChars" INTEGER NOT NULL,
    "outputChars" INTEGER NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "latencyMs" INTEGER NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiUsage_providerId_at_idx" ON "AiUsage"("providerId", "at");

-- AddForeignKey
ALTER TABLE "AiUsage" ADD CONSTRAINT "AiUsage_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "AiProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity: at most ONE default provider, sane limits, stored key is always ciphertext (v1.<keyId>.<iv>.<tag>.<ct>).
CREATE UNIQUE INDEX "AiProvider_single_default" ON "AiProvider"("isDefault") WHERE "isDefault" = true;
ALTER TABLE "AiProvider" ADD CONSTRAINT ai_provider_limit_positive CHECK ("dailyCallLimit" IS NULL OR "dailyCallLimit" > 0);
ALTER TABLE "AiProvider" ADD CONSTRAINT ai_provider_key_is_ciphertext CHECK ("encryptedKey" ~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$');
