-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'INR';

-- AlterTable
ALTER TABLE "Org" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'INR';

-- AlterTable
ALTER TABLE "Rule" ADD COLUMN     "ownerId" UUID;

-- AlterTable
ALTER TABLE "Txn" ADD COLUMN     "currency" TEXT,
ADD COLUMN     "origAmount" DECIMAL(14,2),
ADD COLUMN     "rate" DECIMAL(18,8);

-- CreateTable
CREATE TABLE "FxRate" (
    "base" TEXT NOT NULL,
    "quote" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "rate" DECIMAL(18,8) NOT NULL,

    CONSTRAINT "FxRate_pkey" PRIMARY KEY ("base","quote","date")
);

-- AddForeignKey
ALTER TABLE "Rule" ADD CONSTRAINT "Rule_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
