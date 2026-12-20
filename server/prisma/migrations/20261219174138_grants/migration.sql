-- CreateEnum
CREATE TYPE "GrantLevel" AS ENUM ('expenses', 'both');

-- CreateTable
CREATE TABLE "Grant" (
    "userId" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "level" "GrantLevel" NOT NULL,

    CONSTRAINT "Grant_pkey" PRIMARY KEY ("userId","orgId")
);

-- AddForeignKey
ALTER TABLE "Grant" ADD CONSTRAINT "Grant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Grant" ADD CONSTRAINT "Grant_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
