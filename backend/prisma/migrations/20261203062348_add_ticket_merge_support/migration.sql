-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TicketEventType" ADD VALUE 'MERGED_INTO';
ALTER TYPE "TicketEventType" ADD VALUE 'BLOCKING_FLAG_CHANGED';

-- CreateTable
CREATE TABLE "Watcher" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "Watcher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketMergeIdempotency" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "duplicateId" TEXT NOT NULL,
    "originalId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketMergeIdempotency_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Watcher_organisationId_idx" ON "Watcher"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "Watcher_ticketId_userId_key" ON "Watcher"("ticketId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "TicketMergeIdempotency_organisationId_actorId_key_key" ON "TicketMergeIdempotency"("organisationId", "actorId", "key");

-- AddForeignKey
ALTER TABLE "Watcher" ADD CONSTRAINT "Watcher_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Watcher" ADD CONSTRAINT "Watcher_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Watcher" ADD CONSTRAINT "Watcher_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketMergeIdempotency" ADD CONSTRAINT "TicketMergeIdempotency_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketMergeIdempotency" ADD CONSTRAINT "TicketMergeIdempotency_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
