-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "card" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Txn" ADD COLUMN     "forMonth" TEXT;

-- CreateTable
CREATE TABLE "Insight" (
    "userId" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "content" JSONB,
    "rewrites" INTEGER NOT NULL DEFAULT 0,
    "writtenAt" TIMESTAMP(3),
    "busyUntil" TIMESTAMP(3),

    CONSTRAINT "Insight_pkey" PRIMARY KEY ("userId","orgId","month")
);

-- CreateTable
CREATE TABLE "AiUse" (
    "month" TEXT NOT NULL,
    "runs" INTEGER NOT NULL DEFAULT 0,
    "billed" INTEGER NOT NULL DEFAULT 0,
    "cost" DECIMAL(12,6) NOT NULL DEFAULT 0,

    CONSTRAINT "AiUse_pkey" PRIMARY KEY ("month")
);

-- AddForeignKey
ALTER TABLE "Insight" ADD CONSTRAINT "Insight_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Insight" ADD CONSTRAINT "Insight_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Org"("id") ON DELETE CASCADE ON UPDATE CASCADE;
