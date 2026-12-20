/*
  Warnings:

  - You are about to drop the column `ownerId` on the `Rule` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "Rule" DROP CONSTRAINT "Rule_ownerId_fkey";

-- AlterTable
ALTER TABLE "Rule" DROP COLUMN "ownerId",
ADD COLUMN     "accountId" UUID;

-- AddForeignKey
ALTER TABLE "Rule" ADD CONSTRAINT "Rule_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;
