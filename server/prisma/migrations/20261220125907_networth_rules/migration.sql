-- CreateEnum
CREATE TYPE "HoldingType" AS ENUM ('asset', 'liability');

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "opening" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Holding" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "type" "HoldingType" NOT NULL,
    "name" TEXT NOT NULL,
    "opening" DECIMAL(14,2) NOT NULL,
    "category" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Holding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rule" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "field" TEXT NOT NULL,
    "op" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "value2" TEXT,
    "direction" "Direction" NOT NULL,
    "category" TEXT NOT NULL,
    "kind" "Kind" NOT NULL DEFAULT 'normal',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Rule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Holding_orgId_idx" ON "Holding"("orgId");

-- CreateIndex
CREATE INDEX "Rule_orgId_idx" ON "Rule"("orgId");

-- AddForeignKey
ALTER TABLE "Holding" ADD CONSTRAINT "Holding_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rule" ADD CONSTRAINT "Rule_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
