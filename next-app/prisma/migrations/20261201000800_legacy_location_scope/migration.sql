ALTER TYPE "GrantScope" ADD VALUE 'LOCATION';

CREATE TABLE "LegacyEmployeeAssignment" (
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "branchSourceId" TEXT,
    "assignedLocationSourceId" TEXT,
    "effectiveLocationSourceId" TEXT,
    "loginOnly" BOOLEAN NOT NULL,
    "scopeRevokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LegacyEmployeeAssignment_pkey" PRIMARY KEY ("tenantId", "employeeId"),
    CONSTRAINT "LegacyEmployeeAssignment_tenantId_employeeId_fkey"
        FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "LegacyEmployeeAssignment_location_idx"
    ON "LegacyEmployeeAssignment"("tenantId", "effectiveLocationSourceId", "loginOnly");
