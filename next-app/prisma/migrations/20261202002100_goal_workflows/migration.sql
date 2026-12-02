CREATE TYPE "TalentGoalOutcome" AS ENUM ('ACHIEVED', 'PARTIALLY_ACHIEVED', 'NOT_ACHIEVED', 'CANCELLED');

CREATE TABLE "TalentGoalPeriod" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    CONSTRAINT "TalentGoalPeriod_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TalentGoalPeriod_dates_check" CHECK ("startsOn" <= "endsOn")
);

CREATE UNIQUE INDEX "TalentGoalPeriod_tenantId_id_key" ON "TalentGoalPeriod"("tenantId", "id");
CREATE UNIQUE INDEX "TalentGoalPeriod_tenantId_name_key" ON "TalentGoalPeriod"("tenantId", "name");
CREATE INDEX "TalentGoalPeriod_tenantId_startsOn_idx" ON "TalentGoalPeriod"("tenantId", "startsOn");

ALTER TABLE "Goal"
    ADD COLUMN "periodId" UUID,
    ADD COLUMN "alignable" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "outcome" "TalentGoalOutcome",
    ADD COLUMN "closedOn" DATE,
    ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
    ADD CONSTRAINT "Goal_outcome_check" CHECK (
        ("outcome" IS NULL AND "closedOn" IS NULL) OR
        ("state" = 'COMPLETE' AND "outcome" IS NOT NULL AND "closedOn" IS NOT NULL)
    );

ALTER TABLE "Goal" ADD CONSTRAINT "Goal_tenantId_periodId_fkey"
    FOREIGN KEY ("tenantId", "periodId") REFERENCES "TalentGoalPeriod"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Goal_tenantId_periodId_dueDate_idx" ON "Goal"("tenantId", "periodId", "dueDate");

ALTER TABLE "GoalUpdate"
    ADD COLUMN "outcome" "TalentGoalOutcome",
    ADD COLUMN "effectiveDate" DATE;
