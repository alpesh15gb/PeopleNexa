ALTER TABLE "LegacyAttendanceDay"
    ADD COLUMN "sourceUpdatedAt" TIMESTAMPTZ(3),
    ADD COLUMN "withdrawnAt" TIMESTAMPTZ(3);

CREATE TABLE "LegacyAttendanceFeed" (
    "id" TEXT NOT NULL,
    "capturedAt" TIMESTAMPTZ(3) NOT NULL,
    "windowStart" DATE NOT NULL,
    "windowEnd" DATE NOT NULL,
    "records" INTEGER NOT NULL,
    "unmapped" INTEGER NOT NULL,
    "reconciledAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LegacyAttendanceFeed_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LegacySourceRecord" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "targetId" UUID,
    "data" JSONB NOT NULL,
    CONSTRAINT "LegacySourceRecord_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LegacySourceRecord_tenantId_fkey"
        FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "LegacySourceRecord_tenantId_kind_sourceId_key"
    ON "LegacySourceRecord"("tenantId", "kind", "sourceId");
CREATE INDEX "LegacySourceRecord_tenantId_kind_targetId_idx"
    ON "LegacySourceRecord"("tenantId", "kind", "targetId");

CREATE UNIQUE INDEX "LegacySourceRecord_legacy_tenant_source_key"
    ON "LegacySourceRecord"("sourceId") WHERE "kind" = 'tenant';
