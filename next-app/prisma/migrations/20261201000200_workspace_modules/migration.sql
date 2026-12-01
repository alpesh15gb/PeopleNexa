-- CreateEnum
CREATE TYPE "OrganizationEntryKind" AS ENUM ('DEPARTMENT', 'LOCATION', 'JOB_TITLE');

-- CreateEnum
CREATE TYPE "VacancyState" AS ENUM ('DRAFT', 'PUBLISHED', 'CLOSED');

-- CreateEnum
CREATE TYPE "ApplicationStage" AS ENUM ('APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'PREBOARDING', 'HIRED', 'REJECTED');

-- CreateEnum
CREATE TYPE "TalentEventKind" AS ENUM ('PREBOARDING', 'ONBOARDING', 'OFFBOARDING');

-- CreateEnum
CREATE TYPE "TalentTaskState" AS ENUM ('INCOMPLETE', 'ON_HOLD', 'COMPLETE');

-- CreateEnum
CREATE TYPE "TalentTrainingState" AS ENUM ('DRAFT', 'PUBLISHED', 'CLOSED');

-- CreateEnum
CREATE TYPE "TalentGoalState" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'COMPLETE');

-- CreateEnum
CREATE TYPE "TalentReviewKind" AS ENUM ('PERFORMANCE', 'PULSE');

-- CreateEnum
CREATE TYPE "TalentReviewEvaluator" AS ENUM ('EMPLOYEE', 'MANAGER');

-- CreateEnum
CREATE TYPE "TalentCycleState" AS ENUM ('DRAFT', 'OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "TalentPlanState" AS ENUM ('DRAFT', 'ACTIVE', 'COMPLETE');

-- CreateEnum
CREATE TYPE "LeaveState" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RequestKind" AS ENUM ('GENERAL', 'HIRING');

-- CreateEnum
CREATE TYPE "ServiceRequestState" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "PeriodState" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'RETURNED');

-- CreateEnum
CREATE TYPE "PunchKind" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "RosterState" AS ENUM ('DRAFT', 'PUBLISHED', 'CANCELLED');

-- CreateTable
CREATE TABLE "OrganizationSettings" (
    "tenantId" UUID NOT NULL,
    "legalName" TEXT,
    "timeZone" TEXT NOT NULL DEFAULT 'UTC',
    "contactEmail" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "OrganizationSettings_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "OrganizationEntry" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "kind" "OrganizationEntryKind" NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "OrganizationEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeInvitation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "EmployeeInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "issuedAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "ReportDefinition" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "department" TEXT,
    "status" "EmployeeStatus",
    "intervalHours" INTEGER,
    "nextRunAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExportJob" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "definitionId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "runKey" TEXT,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "claimedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "csv" TEXT,
    "employeeIds" UUID[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyCampaign" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "draftPrompts" TEXT[],
    "anonymous" BOOLEAN NOT NULL DEFAULT true,
    "state" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SurveyCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "prompts" TEXT[],
    "anonymous" BOOLEAN NOT NULL,
    "publishedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SurveyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyParticipation" (
    "tenantId" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,

    CONSTRAINT "SurveyParticipation_pkey" PRIMARY KEY ("tenantId","campaignId","membershipId")
);

-- CreateTable
CREATE TABLE "SurveyResponse" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "respondentId" UUID,
    "scores" INTEGER[],

    CONSTRAINT "SurveyResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedbackSubmission" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "authorId" UUID,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "state" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FeedbackSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DisciplineCase" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "investigatorId" UUID,
    "title" TEXT NOT NULL,
    "intake" TEXT NOT NULL,
    "findings" TEXT,
    "decision" TEXT,
    "appeal" TEXT,
    "state" TEXT NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DisciplineCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationConnection" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "secretSeed" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InboundEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "connectionId" UUID NOT NULL,
    "externalId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboundEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppDefinition" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "draftFields" JSONB NOT NULL,
    "approvalSteps" INTEGER NOT NULL DEFAULT 1,
    "publishedRevision" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppSchemaVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "definitionId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "fields" JSONB NOT NULL,
    "approvalSteps" INTEGER NOT NULL,
    "publishedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppSchemaVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppRecord" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "schemaVersionId" UUID NOT NULL,
    "values" JSONB NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'DRAFT',
    "approvedSteps" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vacancy" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "managerId" UUID,
    "positions" INTEGER NOT NULL,
    "state" "VacancyState" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Vacancy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Candidate" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,

    CONSTRAINT "Candidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Application" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "vacancyId" UUID NOT NULL,
    "candidateId" UUID NOT NULL,
    "employeeId" UUID,
    "note" TEXT NOT NULL,
    "stage" "ApplicationStage" NOT NULL DEFAULT 'APPLIED',
    "appliedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Application_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicationStageEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "actorId" UUID,
    "stage" "ApplicationStage" NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApplicationStageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TalentInterview" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "interviewerId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TalentInterview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TalentOffer" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "startDate" DATE NOT NULL,
    "notes" TEXT NOT NULL,

    CONSTRAINT "TalentOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnboardingTemplateVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "TalentEventKind" NOT NULL,
    "version" INTEGER NOT NULL,
    "taskNames" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnboardingTemplateVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnboardingCase" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID,
    "applicationId" UUID,
    "templateId" UUID,
    "title" TEXT NOT NULL,
    "kind" "TalentEventKind" NOT NULL,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnboardingCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnboardingTask" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "assigneeId" UUID,
    "title" TEXT NOT NULL,
    "state" "TalentTaskState" NOT NULL DEFAULT 'INCOMPLETE',
    "note" TEXT NOT NULL DEFAULT '',
    "progressAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "OnboardingTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Course" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingSession" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "trainerId" UUID,
    "title" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "state" "TalentTrainingState" NOT NULL DEFAULT 'DRAFT',

    CONSTRAINT "TrainingSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingAssignment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "confirmedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "rating" INTEGER,
    "feedback" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "TrainingAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Goal" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "parentId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 100,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "state" "TalentGoalState" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Goal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GoalUpdate" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "goalId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "progress" INTEGER NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoalUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TalentReviewTemplate" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "kind" "TalentReviewKind" NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "questions" JSONB NOT NULL,

    CONSTRAINT "TalentReviewTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TalentReviewCycle" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "kind" "TalentReviewKind" NOT NULL,
    "templateId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "state" "TalentCycleState" NOT NULL DEFAULT 'DRAFT',

    CONSTRAINT "TalentReviewCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TalentReview" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "cycleId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "managerId" UUID,
    "questions" JSONB NOT NULL,
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "TalentReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TalentReviewResponse" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "reviewId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "evaluator" "TalentReviewEvaluator" NOT NULL,
    "answers" JSONB NOT NULL,
    "submittedAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TalentReviewResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DevelopmentPlan" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "coachId" UUID,
    "title" TEXT NOT NULL,
    "focus" TEXT NOT NULL,
    "state" "TalentPlanState" NOT NULL DEFAULT 'DRAFT',
    "dueDate" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DevelopmentPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DevelopmentObjective" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "goalId" UUID,
    "title" TEXT NOT NULL,
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "DevelopmentObjective_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveType" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "annualMinutes" INTEGER NOT NULL,
    "allowHalfDays" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "LeaveType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkforceHoliday" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "WorkforceHoliday_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveEntitlement" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "typeId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "annualMinutes" INTEGER NOT NULL,

    CONSTRAINT "LeaveEntitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveRequest" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "typeId" UUID NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "state" "LeaveState" NOT NULL DEFAULT 'PENDING',
    "comment" TEXT NOT NULL,
    "reviewerId" UUID,
    "decision" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveSegment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "minutes" INTEGER NOT NULL,
    "state" "LeaveState" NOT NULL DEFAULT 'PENDING',

    CONSTRAINT "LeaveSegment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveLedgerEntry" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "typeId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "delta" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequestType" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "RequestKind" NOT NULL,
    "instructions" TEXT NOT NULL,
    "requiresApproval" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "RequestType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceRequest" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "typeId" UUID NOT NULL,
    "assignedToId" UUID,
    "subject" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "requiresApproval" BOOLEAN NOT NULL,
    "state" "ServiceRequestState" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ServiceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequestEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "state" "ServiceRequestState" NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkProject" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "WorkProject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Timesheet" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "weekStart" DATE NOT NULL,
    "state" "PeriodState" NOT NULL DEFAULT 'DRAFT',
    "reviewNote" TEXT,
    "reviewedBy" UUID,
    "submittedAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Timesheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeEntry" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "timesheetId" UUID NOT NULL,
    "projectId" UUID,
    "date" DATE NOT NULL,
    "activity" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "comment" TEXT NOT NULL,

    CONSTRAINT "TimeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClockEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "kind" "PunchKind" NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT NOT NULL,

    CONSTRAINT "ClockEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceSheet" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "weekStart" DATE NOT NULL,
    "state" "PeriodState" NOT NULL DEFAULT 'SUBMITTED',
    "totalMinutes" INTEGER NOT NULL,
    "reviewNote" TEXT,
    "reviewedBy" UUID,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AttendanceSheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RosterShift" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "startAt" TIMESTAMPTZ(3) NOT NULL,
    "endAt" TIMESTAMPTZ(3) NOT NULL,
    "breakMinutes" INTEGER NOT NULL,
    "notes" TEXT NOT NULL,
    "state" "RosterState" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RosterShift_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrganizationEntry_tenantId_kind_archivedAt_idx" ON "OrganizationEntry"("tenantId", "kind", "archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationEntry_tenantId_kind_normalizedName_key" ON "OrganizationEntry"("tenantId", "kind", "normalizedName");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeInvitation_tokenHash_key" ON "EmployeeInvitation"("tokenHash");

-- CreateIndex
CREATE INDEX "EmployeeInvitation_tenantId_createdAt_idx" ON "EmployeeInvitation"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "EmployeeInvitation_tenantId_roleId_idx" ON "EmployeeInvitation"("tenantId", "roleId");

-- CreateIndex
CREATE INDEX "EmployeeInvitation_createdById_idx" ON "EmployeeInvitation"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeInvitation_tenantId_employeeId_key" ON "EmployeeInvitation"("tenantId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "ReportDefinition_tenantId_ownerId_createdAt_idx" ON "ReportDefinition"("tenantId", "ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "ReportDefinition_nextRunAt_idx" ON "ReportDefinition"("nextRunAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReportDefinition_tenantId_id_key" ON "ReportDefinition"("tenantId", "id");

-- CreateIndex
CREATE INDEX "ExportJob_status_createdAt_idx" ON "ExportJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ExportJob_tenantId_ownerId_createdAt_idx" ON "ExportJob"("tenantId", "ownerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExportJob_tenantId_definitionId_runKey_key" ON "ExportJob"("tenantId", "definitionId", "runKey");

-- CreateIndex
CREATE INDEX "SurveyCampaign_tenantId_state_createdAt_idx" ON "SurveyCampaign"("tenantId", "state", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyCampaign_tenantId_id_key" ON "SurveyCampaign"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyVersion_tenantId_campaignId_key" ON "SurveyVersion"("tenantId", "campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyVersion_tenantId_id_key" ON "SurveyVersion"("tenantId", "id");

-- CreateIndex
CREATE INDEX "SurveyResponse_tenantId_versionId_idx" ON "SurveyResponse"("tenantId", "versionId");

-- CreateIndex
CREATE INDEX "FeedbackSubmission_tenantId_authorId_createdAt_idx" ON "FeedbackSubmission"("tenantId", "authorId", "createdAt");

-- CreateIndex
CREATE INDEX "FeedbackSubmission_tenantId_state_createdAt_idx" ON "FeedbackSubmission"("tenantId", "state", "createdAt");

-- CreateIndex
CREATE INDEX "DisciplineCase_tenantId_employeeId_createdAt_idx" ON "DisciplineCase"("tenantId", "employeeId", "createdAt");

-- CreateIndex
CREATE INDEX "DisciplineCase_tenantId_investigatorId_state_idx" ON "DisciplineCase"("tenantId", "investigatorId", "state");

-- CreateIndex
CREATE INDEX "IntegrationConnection_tenantId_createdAt_idx" ON "IntegrationConnection"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationConnection_tenantId_id_key" ON "IntegrationConnection"("tenantId", "id");

-- CreateIndex
CREATE INDEX "InboundEvent_tenantId_connectionId_receivedAt_idx" ON "InboundEvent"("tenantId", "connectionId", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "InboundEvent_tenantId_connectionId_externalId_key" ON "InboundEvent"("tenantId", "connectionId", "externalId");

-- CreateIndex
CREATE INDEX "AppDefinition_tenantId_title_idx" ON "AppDefinition"("tenantId", "title");

-- CreateIndex
CREATE UNIQUE INDEX "AppDefinition_tenantId_id_key" ON "AppDefinition"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AppSchemaVersion_tenantId_id_key" ON "AppSchemaVersion"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AppSchemaVersion_tenantId_definitionId_revision_key" ON "AppSchemaVersion"("tenantId", "definitionId", "revision");

-- CreateIndex
CREATE INDEX "AppRecord_tenantId_ownerId_createdAt_idx" ON "AppRecord"("tenantId", "ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "AppRecord_tenantId_state_createdAt_idx" ON "AppRecord"("tenantId", "state", "createdAt");

-- CreateIndex
CREATE INDEX "Vacancy_tenantId_state_createdAt_idx" ON "Vacancy"("tenantId", "state", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Vacancy_tenantId_id_key" ON "Vacancy"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Candidate_tenantId_id_key" ON "Candidate"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Candidate_tenantId_email_key" ON "Candidate"("tenantId", "email");

-- CreateIndex
CREATE INDEX "Application_tenantId_stage_appliedAt_idx" ON "Application"("tenantId", "stage", "appliedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Application_tenantId_id_key" ON "Application"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Application_tenantId_vacancyId_candidateId_key" ON "Application"("tenantId", "vacancyId", "candidateId");

-- CreateIndex
CREATE UNIQUE INDEX "Application_tenantId_employeeId_key" ON "Application"("tenantId", "employeeId");

-- CreateIndex
CREATE INDEX "ApplicationStageEvent_tenantId_applicationId_createdAt_idx" ON "ApplicationStageEvent"("tenantId", "applicationId", "createdAt");

-- CreateIndex
CREATE INDEX "TalentInterview_tenantId_applicationId_scheduledAt_idx" ON "TalentInterview"("tenantId", "applicationId", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "TalentOffer_tenantId_applicationId_key" ON "TalentOffer"("tenantId", "applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingTemplateVersion_tenantId_id_key" ON "OnboardingTemplateVersion"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingTemplateVersion_tenantId_name_kind_version_key" ON "OnboardingTemplateVersion"("tenantId", "name", "kind", "version");

-- CreateIndex
CREATE INDEX "OnboardingCase_tenantId_employeeId_createdAt_idx" ON "OnboardingCase"("tenantId", "employeeId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingCase_tenantId_id_key" ON "OnboardingCase"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingCase_tenantId_applicationId_kind_key" ON "OnboardingCase"("tenantId", "applicationId", "kind");

-- CreateIndex
CREATE INDEX "OnboardingTask_tenantId_caseId_idx" ON "OnboardingTask"("tenantId", "caseId");

-- CreateIndex
CREATE INDEX "OnboardingTask_tenantId_assigneeId_state_idx" ON "OnboardingTask"("tenantId", "assigneeId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "Course_tenantId_id_key" ON "Course"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Course_tenantId_title_key" ON "Course"("tenantId", "title");

-- CreateIndex
CREATE INDEX "TrainingSession_tenantId_state_startsAt_idx" ON "TrainingSession"("tenantId", "state", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingSession_tenantId_id_key" ON "TrainingSession"("tenantId", "id");

-- CreateIndex
CREATE INDEX "TrainingAssignment_tenantId_employeeId_idx" ON "TrainingAssignment"("tenantId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingAssignment_tenantId_sessionId_employeeId_key" ON "TrainingAssignment"("tenantId", "sessionId", "employeeId");

-- CreateIndex
CREATE INDEX "Goal_tenantId_employeeId_state_idx" ON "Goal"("tenantId", "employeeId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "Goal_tenantId_id_key" ON "Goal"("tenantId", "id");

-- CreateIndex
CREATE INDEX "GoalUpdate_tenantId_goalId_createdAt_idx" ON "GoalUpdate"("tenantId", "goalId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TalentReviewTemplate_tenantId_id_key" ON "TalentReviewTemplate"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TalentReviewTemplate_tenantId_kind_name_version_key" ON "TalentReviewTemplate"("tenantId", "kind", "name", "version");

-- CreateIndex
CREATE INDEX "TalentReviewCycle_tenantId_kind_state_dueDate_idx" ON "TalentReviewCycle"("tenantId", "kind", "state", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "TalentReviewCycle_tenantId_id_key" ON "TalentReviewCycle"("tenantId", "id");

-- CreateIndex
CREATE INDEX "TalentReview_tenantId_employeeId_idx" ON "TalentReview"("tenantId", "employeeId");

-- CreateIndex
CREATE INDEX "TalentReview_tenantId_managerId_idx" ON "TalentReview"("tenantId", "managerId");

-- CreateIndex
CREATE UNIQUE INDEX "TalentReview_tenantId_id_key" ON "TalentReview"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TalentReview_tenantId_cycleId_employeeId_key" ON "TalentReview"("tenantId", "cycleId", "employeeId");

-- CreateIndex
CREATE INDEX "TalentReviewResponse_tenantId_employeeId_idx" ON "TalentReviewResponse"("tenantId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "TalentReviewResponse_tenantId_reviewId_evaluator_key" ON "TalentReviewResponse"("tenantId", "reviewId", "evaluator");

-- CreateIndex
CREATE INDEX "DevelopmentPlan_tenantId_employeeId_state_idx" ON "DevelopmentPlan"("tenantId", "employeeId", "state");

-- CreateIndex
CREATE INDEX "DevelopmentPlan_tenantId_coachId_idx" ON "DevelopmentPlan"("tenantId", "coachId");

-- CreateIndex
CREATE UNIQUE INDEX "DevelopmentPlan_tenantId_id_key" ON "DevelopmentPlan"("tenantId", "id");

-- CreateIndex
CREATE INDEX "DevelopmentObjective_tenantId_planId_idx" ON "DevelopmentObjective"("tenantId", "planId");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveType_tenantId_id_key" ON "LeaveType"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveType_tenantId_name_key" ON "LeaveType"("tenantId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "WorkforceHoliday_tenantId_date_key" ON "WorkforceHoliday"("tenantId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveEntitlement_tenantId_employeeId_typeId_year_key" ON "LeaveEntitlement"("tenantId", "employeeId", "typeId", "year");

-- CreateIndex
CREATE INDEX "LeaveRequest_tenantId_employeeId_state_startDate_idx" ON "LeaveRequest"("tenantId", "employeeId", "state", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveRequest_tenantId_id_key" ON "LeaveRequest"("tenantId", "id");

-- CreateIndex
CREATE INDEX "LeaveSegment_tenantId_date_state_idx" ON "LeaveSegment"("tenantId", "date", "state");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveSegment_tenantId_requestId_date_key" ON "LeaveSegment"("tenantId", "requestId", "date");

-- CreateIndex
CREATE INDEX "LeaveLedgerEntry_tenantId_employeeId_typeId_year_idx" ON "LeaveLedgerEntry"("tenantId", "employeeId", "typeId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveLedgerEntry_tenantId_requestId_year_kind_key" ON "LeaveLedgerEntry"("tenantId", "requestId", "year", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "RequestType_tenantId_id_key" ON "RequestType"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RequestType_tenantId_name_key" ON "RequestType"("tenantId", "name");

-- CreateIndex
CREATE INDEX "ServiceRequest_tenantId_employeeId_state_idx" ON "ServiceRequest"("tenantId", "employeeId", "state");

-- CreateIndex
CREATE INDEX "ServiceRequest_tenantId_assignedToId_state_idx" ON "ServiceRequest"("tenantId", "assignedToId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceRequest_tenantId_id_key" ON "ServiceRequest"("tenantId", "id");

-- CreateIndex
CREATE INDEX "RequestEvent_tenantId_requestId_createdAt_idx" ON "RequestEvent"("tenantId", "requestId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WorkProject_tenantId_id_key" ON "WorkProject"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WorkProject_tenantId_name_key" ON "WorkProject"("tenantId", "name");

-- CreateIndex
CREATE INDEX "Timesheet_tenantId_state_weekStart_idx" ON "Timesheet"("tenantId", "state", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "Timesheet_tenantId_id_key" ON "Timesheet"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Timesheet_tenantId_employeeId_weekStart_key" ON "Timesheet"("tenantId", "employeeId", "weekStart");

-- CreateIndex
CREATE INDEX "TimeEntry_tenantId_timesheetId_date_idx" ON "TimeEntry"("tenantId", "timesheetId", "date");

-- CreateIndex
CREATE INDEX "ClockEvent_tenantId_employeeId_occurredAt_idx" ON "ClockEvent"("tenantId", "employeeId", "occurredAt");

-- CreateIndex
CREATE INDEX "AttendanceSheet_tenantId_state_weekStart_idx" ON "AttendanceSheet"("tenantId", "state", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceSheet_tenantId_employeeId_weekStart_key" ON "AttendanceSheet"("tenantId", "employeeId", "weekStart");

-- CreateIndex
CREATE INDEX "RosterShift_tenantId_employeeId_startAt_endAt_idx" ON "RosterShift"("tenantId", "employeeId", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "RosterShift_tenantId_state_startAt_idx" ON "RosterShift"("tenantId", "state", "startAt");

-- AddForeignKey
ALTER TABLE "OrganizationSettings" ADD CONSTRAINT "OrganizationSettings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationEntry" ADD CONSTRAINT "OrganizationEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeInvitation" ADD CONSTRAINT "EmployeeInvitation_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeInvitation" ADD CONSTRAINT "EmployeeInvitation_tenantId_roleId_fkey" FOREIGN KEY ("tenantId", "roleId") REFERENCES "Role"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeInvitation" ADD CONSTRAINT "EmployeeInvitation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportJob" ADD CONSTRAINT "ExportJob_tenantId_definitionId_fkey" FOREIGN KEY ("tenantId", "definitionId") REFERENCES "ReportDefinition"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyVersion" ADD CONSTRAINT "SurveyVersion_tenantId_campaignId_fkey" FOREIGN KEY ("tenantId", "campaignId") REFERENCES "SurveyCampaign"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyParticipation" ADD CONSTRAINT "SurveyParticipation_tenantId_campaignId_fkey" FOREIGN KEY ("tenantId", "campaignId") REFERENCES "SurveyCampaign"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyResponse" ADD CONSTRAINT "SurveyResponse_tenantId_versionId_fkey" FOREIGN KEY ("tenantId", "versionId") REFERENCES "SurveyVersion"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InboundEvent" ADD CONSTRAINT "InboundEvent_tenantId_connectionId_fkey" FOREIGN KEY ("tenantId", "connectionId") REFERENCES "IntegrationConnection"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppSchemaVersion" ADD CONSTRAINT "AppSchemaVersion_tenantId_definitionId_fkey" FOREIGN KEY ("tenantId", "definitionId") REFERENCES "AppDefinition"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppRecord" ADD CONSTRAINT "AppRecord_tenantId_schemaVersionId_fkey" FOREIGN KEY ("tenantId", "schemaVersionId") REFERENCES "AppSchemaVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_tenantId_vacancyId_fkey" FOREIGN KEY ("tenantId", "vacancyId") REFERENCES "Vacancy"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_tenantId_candidateId_fkey" FOREIGN KEY ("tenantId", "candidateId") REFERENCES "Candidate"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationStageEvent" ADD CONSTRAINT "ApplicationStageEvent_tenantId_applicationId_fkey" FOREIGN KEY ("tenantId", "applicationId") REFERENCES "Application"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalentInterview" ADD CONSTRAINT "TalentInterview_tenantId_applicationId_fkey" FOREIGN KEY ("tenantId", "applicationId") REFERENCES "Application"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalentOffer" ADD CONSTRAINT "TalentOffer_tenantId_applicationId_fkey" FOREIGN KEY ("tenantId", "applicationId") REFERENCES "Application"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingCase" ADD CONSTRAINT "OnboardingCase_tenantId_applicationId_fkey" FOREIGN KEY ("tenantId", "applicationId") REFERENCES "Application"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingCase" ADD CONSTRAINT "OnboardingCase_tenantId_templateId_fkey" FOREIGN KEY ("tenantId", "templateId") REFERENCES "OnboardingTemplateVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingTask" ADD CONSTRAINT "OnboardingTask_tenantId_caseId_fkey" FOREIGN KEY ("tenantId", "caseId") REFERENCES "OnboardingCase"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingSession" ADD CONSTRAINT "TrainingSession_tenantId_courseId_fkey" FOREIGN KEY ("tenantId", "courseId") REFERENCES "Course"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingAssignment" ADD CONSTRAINT "TrainingAssignment_tenantId_sessionId_fkey" FOREIGN KEY ("tenantId", "sessionId") REFERENCES "TrainingSession"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Goal" ADD CONSTRAINT "Goal_tenantId_parentId_fkey" FOREIGN KEY ("tenantId", "parentId") REFERENCES "Goal"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoalUpdate" ADD CONSTRAINT "GoalUpdate_tenantId_goalId_fkey" FOREIGN KEY ("tenantId", "goalId") REFERENCES "Goal"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalentReviewCycle" ADD CONSTRAINT "TalentReviewCycle_tenantId_templateId_fkey" FOREIGN KEY ("tenantId", "templateId") REFERENCES "TalentReviewTemplate"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalentReview" ADD CONSTRAINT "TalentReview_tenantId_cycleId_fkey" FOREIGN KEY ("tenantId", "cycleId") REFERENCES "TalentReviewCycle"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalentReviewResponse" ADD CONSTRAINT "TalentReviewResponse_tenantId_reviewId_fkey" FOREIGN KEY ("tenantId", "reviewId") REFERENCES "TalentReview"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentObjective" ADD CONSTRAINT "DevelopmentObjective_tenantId_planId_fkey" FOREIGN KEY ("tenantId", "planId") REFERENCES "DevelopmentPlan"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentObjective" ADD CONSTRAINT "DevelopmentObjective_tenantId_goalId_fkey" FOREIGN KEY ("tenantId", "goalId") REFERENCES "Goal"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveEntitlement" ADD CONSTRAINT "LeaveEntitlement_tenantId_typeId_fkey" FOREIGN KEY ("tenantId", "typeId") REFERENCES "LeaveType"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_tenantId_typeId_fkey" FOREIGN KEY ("tenantId", "typeId") REFERENCES "LeaveType"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveSegment" ADD CONSTRAINT "LeaveSegment_tenantId_requestId_fkey" FOREIGN KEY ("tenantId", "requestId") REFERENCES "LeaveRequest"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_tenantId_typeId_fkey" FOREIGN KEY ("tenantId", "typeId") REFERENCES "RequestType"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestEvent" ADD CONSTRAINT "RequestEvent_tenantId_requestId_fkey" FOREIGN KEY ("tenantId", "requestId") REFERENCES "ServiceRequest"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_tenantId_timesheetId_fkey" FOREIGN KEY ("tenantId", "timesheetId") REFERENCES "Timesheet"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "WorkProject"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Grant built-in workspace roles access to the new modules.
INSERT INTO "RoleGrant" ("id", "tenantId", "roleId", "resource", "action", "scope")
SELECT gen_random_uuid(), role."tenantId", role."id", defaults.resource, defaults.action, defaults.scope::"GrantScope"
FROM "Role" AS role
JOIN (VALUES
    ('ADMIN','leave','read','ALL'),
    ('ADMIN','leave','manage','ALL'),
    ('ADMIN','leave','approve','ALL'),
    ('ADMIN','requests','read','ALL'),
    ('ADMIN','requests','manage','ALL'),
    ('ADMIN','requests','approve','ALL'),
    ('ADMIN','time','read','ALL'),
    ('ADMIN','time','manage','ALL'),
    ('ADMIN','time','approve','ALL'),
    ('ADMIN','attendance','read','ALL'),
    ('ADMIN','attendance','manage','ALL'),
    ('ADMIN','attendance','approve','ALL'),
    ('ADMIN','roster','read','ALL'),
    ('ADMIN','roster','manage','ALL'),
    ('ADMIN','roster','approve','ALL'),
    ('ADMIN','onboarding','read','ALL'),
    ('ADMIN','onboarding','manage','ALL'),
    ('ADMIN','onboarding','approve','ALL'),
    ('ADMIN','training','read','ALL'),
    ('ADMIN','training','manage','ALL'),
    ('ADMIN','training','approve','ALL'),
    ('ADMIN','goals','read','ALL'),
    ('ADMIN','goals','manage','ALL'),
    ('ADMIN','goals','approve','ALL'),
    ('ADMIN','performance','read','ALL'),
    ('ADMIN','performance','manage','ALL'),
    ('ADMIN','performance','approve','ALL'),
    ('ADMIN','pulse','read','ALL'),
    ('ADMIN','pulse','manage','ALL'),
    ('ADMIN','pulse','approve','ALL'),
    ('ADMIN','career','read','ALL'),
    ('ADMIN','career','manage','ALL'),
    ('ADMIN','career','approve','ALL'),
    ('ADMIN','surveys','read','ALL'),
    ('ADMIN','surveys','manage','ALL'),
    ('ADMIN','surveys','approve','ALL'),
    ('ADMIN','voice','read','ALL'),
    ('ADMIN','voice','manage','ALL'),
    ('ADMIN','voice','approve','ALL'),
    ('ADMIN','discipline','read','ALL'),
    ('ADMIN','discipline','manage','ALL'),
    ('ADMIN','discipline','approve','ALL'),
    ('ADMIN','apps','read','ALL'),
    ('ADMIN','apps','manage','ALL'),
    ('ADMIN','apps','approve','ALL'),
    ('ADMIN','recruiting','read','ALL'),
    ('ADMIN','recruiting','manage','ALL'),
    ('ADMIN','recruiting','approve','ALL'),
    ('ADMIN','reports','read','ALL'),
    ('ADMIN','reports','manage','ALL'),
    ('ADMIN','reports','approve','ALL'),
    ('ADMIN','integrations','read','ALL'),
    ('ADMIN','integrations','manage','ALL'),
    ('ADMIN','integrations','approve','ALL'),
    ('ADMIN','organization','read','ALL'),
    ('ADMIN','organization','manage','ALL'),
    ('ADMIN','organization','approve','ALL'),
    ('ADMIN','invitations','read','ALL'),
    ('ADMIN','invitations','manage','ALL'),
    ('ADMIN','invitations','approve','ALL'),
    ('HR','leave','read','ALL'),
    ('HR','leave','manage','ALL'),
    ('HR','leave','approve','ALL'),
    ('HR','requests','read','ALL'),
    ('HR','requests','manage','ALL'),
    ('HR','requests','approve','ALL'),
    ('HR','time','read','ALL'),
    ('HR','time','manage','ALL'),
    ('HR','time','approve','ALL'),
    ('HR','attendance','read','ALL'),
    ('HR','attendance','manage','ALL'),
    ('HR','attendance','approve','ALL'),
    ('HR','roster','read','ALL'),
    ('HR','roster','manage','ALL'),
    ('HR','roster','approve','ALL'),
    ('HR','onboarding','read','ALL'),
    ('HR','onboarding','manage','ALL'),
    ('HR','onboarding','approve','ALL'),
    ('HR','training','read','ALL'),
    ('HR','training','manage','ALL'),
    ('HR','training','approve','ALL'),
    ('HR','goals','read','ALL'),
    ('HR','goals','manage','ALL'),
    ('HR','goals','approve','ALL'),
    ('HR','performance','read','ALL'),
    ('HR','performance','manage','ALL'),
    ('HR','performance','approve','ALL'),
    ('HR','pulse','read','ALL'),
    ('HR','pulse','manage','ALL'),
    ('HR','pulse','approve','ALL'),
    ('HR','career','read','ALL'),
    ('HR','career','manage','ALL'),
    ('HR','career','approve','ALL'),
    ('HR','recruiting','read','ALL'),
    ('HR','recruiting','manage','ALL'),
    ('HR','recruiting','approve','ALL'),
    ('HR','reports','read','ALL'),
    ('HR','reports','manage','ALL'),
    ('HR','reports','approve','ALL'),
    ('HR','surveys','read','ALL'),
    ('HR','surveys','manage','ALL'),
    ('HR','surveys','approve','ALL'),
    ('HR','discipline','read','ALL'),
    ('HR','discipline','manage','ALL'),
    ('HR','discipline','approve','ALL'),
    ('HR','voice','read','SELF'),
    ('HR','apps','read','SELF'),
    ('MANAGER','leave','read','SELF'),
    ('MANAGER','requests','read','SELF'),
    ('MANAGER','time','read','SELF'),
    ('MANAGER','attendance','read','SELF'),
    ('MANAGER','roster','read','SELF'),
    ('MANAGER','onboarding','read','SELF'),
    ('MANAGER','training','read','SELF'),
    ('MANAGER','goals','read','SELF'),
    ('MANAGER','performance','read','SELF'),
    ('MANAGER','pulse','read','SELF'),
    ('MANAGER','career','read','SELF'),
    ('MANAGER','surveys','read','SELF'),
    ('MANAGER','voice','read','SELF'),
    ('MANAGER','discipline','read','SELF'),
    ('MANAGER','apps','read','SELF'),
    ('MANAGER','leave','read','DIRECT_REPORTS'),
    ('MANAGER','requests','read','DIRECT_REPORTS'),
    ('MANAGER','time','read','DIRECT_REPORTS'),
    ('MANAGER','attendance','read','DIRECT_REPORTS'),
    ('MANAGER','goals','read','DIRECT_REPORTS'),
    ('MANAGER','performance','read','DIRECT_REPORTS'),
    ('MANAGER','pulse','read','DIRECT_REPORTS'),
    ('MANAGER','career','read','DIRECT_REPORTS'),
    ('MANAGER','training','read','DIRECT_REPORTS'),
    ('MANAGER','onboarding','read','DIRECT_REPORTS'),
    ('MANAGER','reports','read','DIRECT_REPORTS'),
    ('MANAGER','leave','approve','DIRECT_REPORTS'),
    ('MANAGER','requests','approve','DIRECT_REPORTS'),
    ('MANAGER','time','approve','DIRECT_REPORTS'),
    ('MANAGER','attendance','approve','DIRECT_REPORTS'),
    ('MANAGER','goals','approve','DIRECT_REPORTS'),
    ('MANAGER','performance','approve','DIRECT_REPORTS'),
    ('MANAGER','pulse','approve','DIRECT_REPORTS'),
    ('MANAGER','career','approve','DIRECT_REPORTS'),
    ('MANAGER','training','approve','DIRECT_REPORTS'),
    ('MANAGER','onboarding','approve','DIRECT_REPORTS'),
    ('MANAGER','reports','read','SELF'),
    ('EMPLOYEE','leave','read','SELF'),
    ('EMPLOYEE','requests','read','SELF'),
    ('EMPLOYEE','time','read','SELF'),
    ('EMPLOYEE','attendance','read','SELF'),
    ('EMPLOYEE','roster','read','SELF'),
    ('EMPLOYEE','onboarding','read','SELF'),
    ('EMPLOYEE','training','read','SELF'),
    ('EMPLOYEE','goals','read','SELF'),
    ('EMPLOYEE','performance','read','SELF'),
    ('EMPLOYEE','pulse','read','SELF'),
    ('EMPLOYEE','career','read','SELF'),
    ('EMPLOYEE','surveys','read','SELF'),
    ('EMPLOYEE','voice','read','SELF'),
    ('EMPLOYEE','discipline','read','SELF'),
    ('EMPLOYEE','apps','read','SELF')
) AS defaults(role_key, resource, action, scope) ON defaults.role_key = role."key"
ON CONFLICT ("tenantId", "roleId", "resource", "action", "scope") DO NOTHING;
