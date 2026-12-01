ALTER TABLE "User"
    ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "legacyLoginDisabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Employee"
    ALTER COLUMN "workEmail" DROP NOT NULL,
    ALTER COLUMN "employmentType" DROP NOT NULL,
    ALTER COLUMN "startDate" DROP NOT NULL;

CREATE TABLE "LegacyAttendanceDay" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "sourceId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "clockIn" TIMESTAMPTZ(3),
    "clockOut" TIMESTAMPTZ(3),
    "workedMinutes" INTEGER,
    "lateMinutes" INTEGER,
    "overtimeMinutes" INTEGER,
    "status" TEXT NOT NULL,
    "finalized" BOOLEAN NOT NULL,
    "reviewStatus" TEXT,
    "source" TEXT,
    "importedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegacyAttendanceDay_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LegacyAttendanceDay_minutes_check" CHECK (
        "workedMinutes" >= 0 AND "lateMinutes" >= 0 AND "overtimeMinutes" >= 0
    )
);

CREATE UNIQUE INDEX "LegacyAttendanceDay_tenantId_sourceId_key" ON "LegacyAttendanceDay"("tenantId", "sourceId");
CREATE INDEX "LegacyAttendanceDay_tenantId_date_id_idx" ON "LegacyAttendanceDay"("tenantId", "date", "id");
CREATE INDEX "LegacyAttendanceDay_tenantId_employeeId_date_id_idx" ON "LegacyAttendanceDay"("tenantId", "employeeId", "date", "id");

ALTER TABLE "LegacyAttendanceDay" ADD CONSTRAINT "LegacyAttendanceDay_tenantId_employeeId_fkey"
    FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
