-- CreateEnum
CREATE TYPE "SlaClockType" AS ENUM ('FIRST_RESPONSE', 'RESOLUTION');

-- CreateTable
CREATE TABLE "SlaClock" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "type" "SlaClockType" NOT NULL,
    "cycle" INTEGER NOT NULL DEFAULT 1,
    "targetBusinessMinutes" INTEGER NOT NULL,
    "elapsedBusinessMinutes" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "activeSince" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    "scheduleVersion" INTEGER NOT NULL DEFAULT 0,
    "timeZone" TEXT NOT NULL,
    "workDays" INTEGER[] NOT NULL,
    "opensAt" TEXT NOT NULL,
    "closesAt" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SlaClock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SlaClock_organisationId_ticketId_type_cycle_key" ON "SlaClock"("organisationId", "ticketId", "type", "cycle");

-- CreateIndex
CREATE INDEX "SlaClock_organisationId_ticketId_idx" ON "SlaClock"("organisationId", "ticketId");

-- AddForeignKey
ALTER TABLE "SlaClock" ADD CONSTRAINT "SlaClock_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SlaClock" ADD CONSTRAINT "SlaClock_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
