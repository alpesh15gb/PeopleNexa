CREATE TYPE "ReportTemplate" AS ENUM ('EMPLOYEE_ROSTER', 'GOALS_OKRS', 'FORMAL_REVIEWS', 'PULSE_COVERAGE');

ALTER TABLE "ReportDefinition"
  ADD COLUMN "template" "ReportTemplate" NOT NULL DEFAULT 'EMPLOYEE_ROSTER',
  ADD COLUMN "location" TEXT,
  ADD COLUMN "fromDate" DATE,
  ADD COLUMN "toDate" DATE,
  ADD CONSTRAINT "ReportDefinition_date_range_check"
    CHECK ("fromDate" IS NULL OR "toDate" IS NULL OR "fromDate" <= "toDate");

ALTER TABLE "ExportJob"
  ADD COLUMN "failureReason" TEXT,
  ADD COLUMN "recordIds" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];

CREATE INDEX "ExportJob_status_completedAt_idx" ON "ExportJob" ("status", "completedAt");
