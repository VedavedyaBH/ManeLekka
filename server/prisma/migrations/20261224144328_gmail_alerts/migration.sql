-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "alertDigits" TEXT;

-- AlterTable
ALTER TABLE "ImportBatch" ADD COLUMN     "email" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "GmailLink" (
    "userId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "since" TIMESTAMP(3) NOT NULL,
    "lastSyncAt" TIMESTAMP(3),
    "error" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GmailLink_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "EmailSeen" (
    "userId" UUID NOT NULL,
    "messageId" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailSeen_pkey" PRIMARY KEY ("userId","messageId")
);

-- CreateTable
CREATE TABLE "EmailPending" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "messageId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "direction" "Direction" NOT NULL,
    "kind" "Kind" NOT NULL DEFAULT 'normal',
    "description" TEXT NOT NULL,
    "digits" TEXT,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailPending_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailPending_userId_messageId_key" ON "EmailPending"("userId", "messageId");

-- AddForeignKey
ALTER TABLE "GmailLink" ADD CONSTRAINT "GmailLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailSeen" ADD CONSTRAINT "EmailSeen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailPending" ADD CONSTRAINT "EmailPending_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
