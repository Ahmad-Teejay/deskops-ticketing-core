-- CreateTable
CREATE TABLE "Holiday" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Holiday_organisationId_date_idx" ON "Holiday"("organisationId", "date");

-- CreateIndex
CREATE INDEX "Holiday_organisationId_propertyId_idx" ON "Holiday"("organisationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Holiday_organisationId_propertyId_date_key" ON "Holiday"("organisationId", "propertyId", "date");

-- AddForeignKey
ALTER TABLE "Holiday" ADD CONSTRAINT "Holiday_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
