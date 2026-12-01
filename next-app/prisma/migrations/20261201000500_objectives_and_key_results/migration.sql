-- AlterTable
ALTER TABLE "Goal" ADD COLUMN     "isObjective" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "GoalKeyResult" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "goalId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "baseline" DECIMAL(18,4) NOT NULL,
    "target" DECIMAL(18,4) NOT NULL,
    "current" DECIMAL(18,4) NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoalKeyResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GoalKeyResultCheckIn" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "keyResultId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "previousValue" DECIMAL(18,4) NOT NULL,
    "currentValue" DECIMAL(18,4) NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoalKeyResultCheckIn_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GoalKeyResult_tenantId_goalId_createdAt_idx" ON "GoalKeyResult"("tenantId", "goalId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "GoalKeyResult_tenantId_id_key" ON "GoalKeyResult"("tenantId", "id");

-- CreateIndex
CREATE INDEX "GoalKeyResultCheckIn_tenantId_keyResultId_createdAt_idx" ON "GoalKeyResultCheckIn"("tenantId", "keyResultId", "createdAt");

-- AddForeignKey
ALTER TABLE "GoalKeyResult" ADD CONSTRAINT "GoalKeyResult_tenantId_goalId_fkey" FOREIGN KEY ("tenantId", "goalId") REFERENCES "Goal"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoalKeyResultCheckIn" ADD CONSTRAINT "GoalKeyResultCheckIn_tenantId_keyResultId_fkey" FOREIGN KEY ("tenantId", "keyResultId") REFERENCES "GoalKeyResult"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Guard numeric key result definitions and prevent divison by a zero target gap.
ALTER TABLE "GoalKeyResult" ADD CONSTRAINT "GoalKeyResult_distinct_target" CHECK ("baseline" <> "target");
ALTER TABLE "GoalKeyResult" ADD CONSTRAINT "GoalKeyResult_weight_range" CHECK ("weight" BETWEEN 1 AND 100 AND "version" >= 1);
