-- AlterTable
ALTER TABLE "RequestType" ADD COLUMN     "approvalStages" INTEGER;

-- AlterTable
ALTER TABLE "ServiceRequest" ADD COLUMN     "approvalStages" INTEGER,
ADD COLUMN     "approvedStages" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "firstApproverId" UUID;

-- AlterTable
ALTER TABLE "Vacancy" ADD COLUMN     "templateId" UUID;

-- CreateTable
CREATE TABLE "TalentVacancyTemplate" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "managerId" UUID,
    "positions" INTEGER NOT NULL,
    "applicationQuestions" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TalentVacancyTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TalentVacancyTemplate_tenantId_id_key" ON "TalentVacancyTemplate"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TalentVacancyTemplate_tenantId_name_version_key" ON "TalentVacancyTemplate"("tenantId", "name", "version");

-- AddForeignKey
ALTER TABLE "ReportDefinition" ADD CONSTRAINT "ReportDefinition_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportDefinition" ADD CONSTRAINT "ReportDefinition_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyCampaign" ADD CONSTRAINT "SurveyCampaign_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackSubmission" ADD CONSTRAINT "FeedbackSubmission_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisciplineCase" ADD CONSTRAINT "DisciplineCase_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisciplineCase" ADD CONSTRAINT "DisciplineCase_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationConnection" ADD CONSTRAINT "IntegrationConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppDefinition" ADD CONSTRAINT "AppDefinition_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vacancy" ADD CONSTRAINT "Vacancy_tenantId_templateId_fkey" FOREIGN KEY ("tenantId", "templateId") REFERENCES "TalentVacancyTemplate"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce form data invariants even for writes outside the application.
ALTER TABLE "FeedbackSubmission" ADD CONSTRAINT "FeedbackSubmission_anonymous_author" CHECK (NOT "anonymous" OR "authorId" IS NULL);
ALTER TABLE "SurveyResponse" ADD CONSTRAINT "SurveyResponse_score_range" CHECK (cardinality("scores") BETWEEN 1 AND 12 AND "scores" <@ ARRAY[1, 2, 3, 4, 5]);
ALTER TABLE "AppRecord" ADD CONSTRAINT "AppRecord_approval_steps_range" CHECK ("approvedSteps" BETWEEN 0 AND 3);
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_stage_range" CHECK (("approvalStages" IS NULL OR "approvalStages" BETWEEN 0 AND 2) AND "approvedStages" BETWEEN 0 AND 2);
