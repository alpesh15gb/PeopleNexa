-- AlterTable
ALTER TABLE "Application" ADD COLUMN     "answers" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "RosterShift" ADD COLUMN     "timeZone" TEXT NOT NULL DEFAULT 'UTC';

-- AlterTable
ALTER TABLE "Vacancy" ADD COLUMN     "applicationQuestions" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "TalentGoalTemplate" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "weight" INTEGER NOT NULL,

    CONSTRAINT "TalentGoalTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TalentAssessment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "performance" INTEGER NOT NULL,
    "potential" INTEGER NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TalentAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceAdjustment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "weekStart" DATE NOT NULL,
    "minutes" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TalentGoalTemplate_tenantId_title_key" ON "TalentGoalTemplate"("tenantId", "title");

-- CreateIndex
CREATE INDEX "TalentAssessment_tenantId_performance_potential_idx" ON "TalentAssessment"("tenantId", "performance", "potential");

-- CreateIndex
CREATE UNIQUE INDEX "TalentAssessment_tenantId_employeeId_key" ON "TalentAssessment"("tenantId", "employeeId");

-- CreateIndex
CREATE INDEX "AttendanceAdjustment_tenantId_employeeId_weekStart_idx" ON "AttendanceAdjustment"("tenantId", "employeeId", "weekStart");
