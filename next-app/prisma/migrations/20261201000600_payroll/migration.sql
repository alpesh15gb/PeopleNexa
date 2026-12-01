-- CreateTable
CREATE TABLE "PayrollPeriod" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMPTZ(3),
    "nativeGeneratedAt" TIMESTAMPTZ(3),

    CONSTRAINT "PayrollPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollPayProfile" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "effectiveMonth" VARCHAR(7) NOT NULL,
    "basePaise" INTEGER NOT NULL,
    "recurringEarningsPaise" INTEGER NOT NULL,
    "recurringDeductionsPaise" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "PayrollPayProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollRow" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "employeeNumber" TEXT NOT NULL,
    "employeeName" TEXT NOT NULL,
    "branch" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "included" BOOLEAN NOT NULL DEFAULT true,
    "workedMinutes" INTEGER NOT NULL,
    "approvedLeaveMinutes" INTEGER NOT NULL,
    "sourceFingerprint" TEXT NOT NULL,
    "issues" TEXT[],
    "reviewedWorkedMinutes" INTEGER,
    "overtimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "reviewNote" TEXT,
    "additionalEarningsPaise" INTEGER NOT NULL DEFAULT 0,
    "additionalDeductionsPaise" INTEGER NOT NULL DEFAULT 0,
    "payNote" TEXT,
    "basePaise" INTEGER,
    "recurringEarningsPaise" INTEGER,
    "recurringDeductionsPaise" INTEGER,
    "grossPaise" INTEGER,
    "deductionsPaise" INTEGER,
    "netPaise" INTEGER,

    CONSTRAINT "PayrollRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPeriod_tenantId_id_key" ON "PayrollPeriod"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPeriod_tenantId_month_key" ON "PayrollPeriod"("tenantId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPayProfile_tenantId_employeeId_effectiveMonth_key" ON "PayrollPayProfile"("tenantId", "employeeId", "effectiveMonth");

-- CreateIndex
CREATE INDEX "PayrollRow_tenantId_periodId_branch_department_idx" ON "PayrollRow"("tenantId", "periodId", "branch", "department");

-- CreateIndex
CREATE INDEX "PayrollRow_tenantId_employeeId_idx" ON "PayrollRow"("tenantId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRow_tenantId_periodId_employeeId_key" ON "PayrollRow"("tenantId", "periodId", "employeeId");

-- AddForeignKey
ALTER TABLE "PayrollPeriod" ADD CONSTRAINT "PayrollPeriod_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPayProfile" ADD CONSTRAINT "PayrollPayProfile_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRow" ADD CONSTRAINT "PayrollRow_tenantId_periodId_fkey" FOREIGN KEY ("tenantId", "periodId") REFERENCES "PayrollPeriod"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRow" ADD CONSTRAINT "PayrollRow_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollPeriod" ADD CONSTRAINT "PayrollPeriod_month_check"
    CHECK ("month" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$');
ALTER TABLE "PayrollPeriod" ADD CONSTRAINT "PayrollPeriod_run_requires_lock"
    CHECK ("nativeGeneratedAt" IS NULL OR ("lockedAt" IS NOT NULL AND "nativeGeneratedAt" >= "lockedAt"));

ALTER TABLE "PayrollPayProfile" ADD CONSTRAINT "PayrollPayProfile_amounts_check"
    CHECK ("basePaise" >= 0 AND "recurringEarningsPaise" >= 0 AND "recurringDeductionsPaise" >= 0
        AND "effectiveMonth" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$');

ALTER TABLE "PayrollRow" ADD CONSTRAINT "PayrollRow_review_amounts_check"
    CHECK ("workedMinutes" >= 0 AND "approvedLeaveMinutes" >= 0 AND "overtimeMinutes" >= 0
        AND ("reviewedWorkedMinutes" IS NULL OR "reviewedWorkedMinutes" >= 0)
        AND "overtimeMinutes" <= COALESCE("reviewedWorkedMinutes", "workedMinutes")
        AND "additionalEarningsPaise" >= 0 AND "additionalDeductionsPaise" >= 0);
ALTER TABLE "PayrollRow" ADD CONSTRAINT "PayrollRow_native_amounts_check"
    CHECK (("basePaise" IS NULL AND "recurringEarningsPaise" IS NULL AND "recurringDeductionsPaise" IS NULL
        AND "grossPaise" IS NULL AND "deductionsPaise" IS NULL AND "netPaise" IS NULL)
    OR ("basePaise" IS NOT NULL AND "basePaise" >= 0 AND "recurringEarningsPaise" IS NOT NULL AND "recurringEarningsPaise" >= 0
        AND "recurringDeductionsPaise" IS NOT NULL AND "recurringDeductionsPaise" >= 0 AND "grossPaise" IS NOT NULL
        AND "deductionsPaise" IS NOT NULL AND "netPaise" IS NOT NULL AND "netPaise" >= 0
        AND "grossPaise" = "basePaise"::bigint + "recurringEarningsPaise" + "additionalEarningsPaise"
        AND "deductionsPaise" = "recurringDeductionsPaise"::bigint + "additionalDeductionsPaise"
        AND "netPaise" = "grossPaise"::bigint - "deductionsPaise"));

INSERT INTO "RoleGrant" ("id", "tenantId", "roleId", "resource", "action", "scope")
SELECT gen_random_uuid(), "tenantId", "id", 'payroll', 'manage', 'ALL'::"GrantScope"
FROM "Role" WHERE "key" = 'ADMIN'
ON CONFLICT ("tenantId", "roleId", "resource", "action", "scope") DO NOTHING;
