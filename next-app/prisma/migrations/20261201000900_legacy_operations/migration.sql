CREATE TABLE "LegacyOperation" (
    "tenantId" UUID NOT NULL,
    "employeeId" UUID,
    "kind" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "period" VARCHAR(7),
    "payload" JSONB NOT NULL,
    CONSTRAINT "LegacyOperation_pkey" PRIMARY KEY ("tenantId", "kind", "sourceId"),
    CONSTRAINT "LegacyOperation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LegacyOperation_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LegacyOperation_payload_object_check" CHECK (jsonb_typeof("payload") = 'object')
);

CREATE INDEX "LegacyOperation_tenantId_kind_employeeId_idx"
    ON "LegacyOperation" ("tenantId", "kind", "employeeId");
CREATE INDEX "LegacyOperation_tenantId_kind_period_sourceId_idx"
    ON "LegacyOperation" ("tenantId", "kind", "period", "sourceId");
