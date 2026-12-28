-- AlterTable
ALTER TABLE "ImportBatch" ADD COLUMN     "cardDue" DECIMAL(14,2),
ADD COLUMN     "cardFrom" DATE,
ADD COLUMN     "cardTo" DATE;
