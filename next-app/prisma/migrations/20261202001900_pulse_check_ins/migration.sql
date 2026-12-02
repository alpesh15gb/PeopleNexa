CREATE TYPE "PulseVisibility" AS ENUM ('SHARED', 'SUPERVISORS');

CREATE TABLE "PulseCadence" (
  "tenantId" UUID NOT NULL,
  "version" UUID NOT NULL,
  "intervalDays" INTEGER,
  "startsOn" DATE,
  CONSTRAINT "PulseCadence_pkey" PRIMARY KEY ("tenantId"),
  CONSTRAINT "PulseCadence_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "PulseCheckIn" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "authorId" UUID NOT NULL,
  "visibility" "PulseVisibility" NOT NULL,
  "wins" TEXT NOT NULL,
  "supportNeeded" TEXT NOT NULL,
  "followUp" TEXT,
  "followUpAssigneeId" UUID,
  "followUpDueDate" DATE,
  "followUpCompletedAt" TIMESTAMPTZ(3),
  "acknowledgedAt" TIMESTAMPTZ(3),
  "scheduleVersion" UUID,
  "periodStart" DATE,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PulseCheckIn_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PulseCheckIn_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PulseCheckIn_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PulseCheckIn_tenantId_followUpAssigneeId_fkey" FOREIGN KEY ("tenantId", "followUpAssigneeId") REFERENCES "Employee"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT "PulseCheckIn_follow_up_shape" CHECK (
    ("followUp" IS NULL AND "followUpAssigneeId" IS NULL AND "followUpDueDate" IS NULL AND "followUpCompletedAt" IS NULL)
    OR ("visibility" = 'SHARED' AND "followUp" IS NOT NULL AND "followUpAssigneeId" IS NOT NULL AND "followUpDueDate" IS NOT NULL)
  ),
  CONSTRAINT "PulseCheckIn_schedule_shape" CHECK (
    ("scheduleVersion" IS NULL AND "periodStart" IS NULL)
    OR ("visibility" = 'SHARED' AND "scheduleVersion" IS NOT NULL AND "periodStart" IS NOT NULL)
  )
);

CREATE UNIQUE INDEX "PulseCheckIn_tenantId_employeeId_scheduleVersion_periodStar_key"
ON "PulseCheckIn"("tenantId", "employeeId", "scheduleVersion", "periodStart");

CREATE INDEX "PulseCheckIn_tenantId_employeeId_createdAt_id_idx"
ON "PulseCheckIn"("tenantId", "employeeId", "createdAt", "id");

CREATE INDEX "PulseCheckIn_tenantId_followUpAssigneeId_followUpCompletedAt_idx"
ON "PulseCheckIn"("tenantId", "followUpAssigneeId", "followUpCompletedAt");
