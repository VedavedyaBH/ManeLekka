-- AlterTable
ALTER TABLE "GmailLink" ADD COLUMN     "senders" TEXT[] DEFAULT ARRAY[]::TEXT[];
