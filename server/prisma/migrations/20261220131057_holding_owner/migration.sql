-- AlterTable
ALTER TABLE "Holding" ADD COLUMN     "ownerId" UUID;

-- AddForeignKey
ALTER TABLE "Holding" ADD CONSTRAINT "Holding_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
