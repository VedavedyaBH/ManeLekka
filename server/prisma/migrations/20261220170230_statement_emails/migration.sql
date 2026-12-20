-- CreateTable
CREATE TABLE "MailPref" (
    "userId" UUID NOT NULL,
    "monthly" BOOLEAN NOT NULL DEFAULT true,
    "quarterly" BOOLEAN NOT NULL DEFAULT true,
    "day" INTEGER NOT NULL DEFAULT 5,
    "scope" TEXT,

    CONSTRAINT "MailPref_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "MailLog" (
    "userId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailLog_pkey" PRIMARY KEY ("userId","period")
);

-- AddForeignKey
ALTER TABLE "MailPref" ADD CONSTRAINT "MailPref_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailLog" ADD CONSTRAINT "MailLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
