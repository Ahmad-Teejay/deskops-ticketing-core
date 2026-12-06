/*
  Warnings:

  - A unique constraint covering the columns `[emailReplyToken]` on the table `Ticket` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "emailReplyToken" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_emailReplyToken_key" ON "Ticket"("emailReplyToken");
