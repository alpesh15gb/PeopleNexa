\set ON_ERROR_STOP on
\set QUIET on
\pset format unaligned
\pset tuples_only on

BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '120s';
SET LOCAL idle_in_transaction_session_timeout = '120s';

-- Refuse to read the running app database. Consume stdout through a private pipe.
SELECT 1 / (current_database() = 'legacy_snapshot')::integer AS verified_snapshot \gset

SELECT jsonb_build_object('kind', 'manifest', 'data', jsonb_build_object(
    'version', 1,
    'source', 'legacy_snapshot',
    'commit', '21b10d1',
    'exportedAt', transaction_timestamp()
))::text;

SELECT jsonb_build_object('kind', 'tenant', 'data', jsonb_build_object(
    'sourceId', t.id,
    'slug', t.slug,
    'name', t.name,
    'code', t.code,
    'domain', NULLIF(btrim(t.domain), ''),
    'status', t.status,
    'plan', t.plan,
    'seats', t.seats,
    'subscriptionExpiry', t."subscriptionExpiry" AT TIME ZONE 'UTC',
    'legalName', NULLIF(btrim(p."legalName"), ''),
    'displayName', NULLIF(btrim(p."displayName"), ''),
    'contactEmail', COALESCE(NULLIF(btrim(p."contactEmail"), ''), NULLIF(btrim(t.email), '')),
    'contactPhone', COALESCE(NULLIF(btrim(p."contactPhone"), ''), NULLIF(btrim(t.phone), '')),
    'address', COALESCE(NULLIF(btrim(p.address), ''), NULLIF(btrim(t.address), '')),
    'workspaceTimeZone', COALESCE(z.name, 'Asia/Kolkata'),
    'createdAt', t."createdAt" AT TIME ZONE 'UTC',
    'updatedAt', t."updatedAt" AT TIME ZONE 'UTC'
))::text
FROM public."Tenant" AS t
LEFT JOIN public."TenantProfile" AS p ON p."tenantId" = t.id
LEFT JOIN pg_catalog.pg_timezone_names AS z ON z.name =
    CASE btrim(t.config #>> '{workspaceRegion,timeZone}')
        WHEN 'Asia/Calcutta' THEN 'Asia/Kolkata'
        ELSE btrim(t.config #>> '{workspaceRegion,timeZone}')
    END
ORDER BY t.id;

SELECT jsonb_build_object('kind', 'license', 'data', jsonb_build_object(
    'sourceId', l.id,
    'tenantSourceId', l."tenantId",
    'plan', l.plan,
    'seats', l.seats,
    'startsAt', l."startsAt" AT TIME ZONE 'UTC',
    'expiresAt', l."expiresAt" AT TIME ZONE 'UTC',
    'createdAt', l."createdAt" AT TIME ZONE 'UTC'
))::text
FROM public."License" AS l ORDER BY l."tenantId", l.id;

SELECT jsonb_build_object('kind', 'tenantModule', 'data', jsonb_build_object(
    'sourceId', m.id,
    'tenantSourceId', m."tenantId",
    'module', m.module,
    'enabled', m.enabled,
    'updatedAt', m."updatedAt" AT TIME ZONE 'UTC'
))::text
FROM public."TenantModule" AS m ORDER BY m."tenantId", m.id;

SELECT jsonb_build_object('kind', 'location', 'data', jsonb_build_object(
    'sourceId', l.id,
    'tenantSourceId', l."tenantId",
    'name', l.name,
    'code', l.code,
    'isActive', l."isActive",
    'createdAt', l."createdAt" AT TIME ZONE 'UTC',
    'updatedAt', l."updatedAt" AT TIME ZONE 'UTC'
))::text
FROM public."Location" AS l ORDER BY l."tenantId", l.id;

SELECT jsonb_build_object('kind', 'branch', 'data', jsonb_build_object(
    'sourceId', b.id,
    'tenantSourceId', b."tenantId",
    'name', b.name,
    'code', b.code,
    'address', NULLIF(btrim(b.address), ''),
    'isDefault', b."isDefault",
    'locationSourceId', b."locationId",
    'createdAt', b."createdAt" AT TIME ZONE 'UTC',
    'updatedAt', b."updatedAt" AT TIME ZONE 'UTC'
))::text
FROM public."Branch" AS b ORDER BY b."tenantId", b.id;

SELECT jsonb_build_object('kind', 'department', 'data', jsonb_build_object(
    'sourceId', d.id,
    'tenantSourceId', d."tenantId",
    'name', d.name,
    'description', d.description,
    'createdAt', d."createdAt" AT TIME ZONE 'UTC',
    'updatedAt', d."updatedAt" AT TIME ZONE 'UTC'
))::text
FROM public."Department" AS d ORDER BY d."tenantId", d.id;

SELECT jsonb_build_object('kind', 'designation', 'data', jsonb_build_object(
    'sourceId', d.id,
    'tenantSourceId', d."tenantId",
    'name', d.name,
    'normalizedName', d."normalizedName",
    'isActive', d.active,
    'createdAt', d."createdAt" AT TIME ZONE 'UTC',
    'updatedAt', d."updatedAt" AT TIME ZONE 'UTC'
))::text
FROM public."Designation" AS d ORDER BY d."tenantId", d.id;

SELECT jsonb_build_object('kind', 'employee', 'data', jsonb_build_object(
    'sourceId', e.id,
    'tenantSourceId', e."tenantId",
    'employeeNumber', e."employeeNumber",
    'firstName', e."firstName",
    'middleName', NULLIF(btrim(p."middleName"), ''),
    'lastName', e."lastName",
    'fullName', NULLIF(btrim(p."fullName"), ''),
    'workEmail', NULLIF(btrim(e.email), ''),
    'personalEmail', NULLIF(btrim(p."personalEmail"), ''),
    'phone', NULLIF(btrim(e.phone), ''),
    'position', NULLIF(btrim(e.position), ''),
    'joiningDate', e."joiningDate"::date,
    'employmentMode', NULLIF(btrim(w."employmentMode"), ''),
    'natureOfEmployment', NULLIF(btrim(w."natureOfEmployment"), ''),
    'status', e.status,
    'loginOnly', e."loginOnly",
    'branchSourceId', e."branchId",
    'locationSourceId', e."locationId",
    'departmentSourceId', e."departmentId",
    'managerSourceId', e."managerId",
    'shiftSourceId', e."shiftId",
    'deviceCode', NULLIF(btrim(e."deviceCode"), ''),
    'createdAt', e."createdAt" AT TIME ZONE 'UTC',
    'updatedAt', e."updatedAt" AT TIME ZONE 'UTC'
))::text
FROM public."Employee" AS e
LEFT JOIN public."EmployeeProfile" AS p ON p."employeeId" = e.id
LEFT JOIN public."EmployeeEmploymentProfile" AS w ON w."employeeId" = e.id
ORDER BY e."tenantId", e.id;

-- Credential material is confined to this section. Hold unsupported hashes,
-- source sign-in blocks, and ambiguous identifiers without emitting their hashes.
WITH employee_numbers AS (
    SELECT "tenantId", lower("employeeNumber") AS lookup, count(*) AS matches
    FROM public."Employee"
    GROUP BY "tenantId", lower("employeeNumber")
), employee_emails AS (
    SELECT "tenantId", email, count(*) AS matches
    FROM public."Employee"
    WHERE email IS NOT NULL
    GROUP BY "tenantId", email
), credentials AS (
    SELECT
        e.id,
        e."tenantId",
        e."employeeNumber",
        e.email,
        e.role,
        e.status,
        e."loginOnly",
        e."mustChangePassword",
        e."branchId",
        e."locationId",
        e.password,
        t.status AS tenant_status,
        t."subscriptionExpiry" AT TIME ZONE 'UTC' AS expiry,
        e."branchId" IS NULL AND (
            COALESCE(e."legacyImportData" ->> 'source' = 'ebioserver', false)
            OR COALESCE(right(e.email, 13) = '@device.local', false)
        ) AS assignment_pending,
        e."branchId" IS NOT NULL AND b.id IS NULL AS invalid_branch,
        e."locationId" IS NOT NULL AND l.id IS NULL AS invalid_location,
        COALESCE(
            e.email = lower(btrim(e.email)) AND position('@' IN e.email) > 0
            AND char_length(e.email) <= 254 AND emails.matches = 1,
            false
        ) AS email_login_available,
        char_length(e."employeeNumber") BETWEEN 1 AND 254
            AND e."employeeNumber" = btrim(e."employeeNumber")
            AND position('@' IN e."employeeNumber") = 0
            AND numbers.matches = 1 AS employee_number_login_available,
        e.password COLLATE "C" ~ '^\$2[aby]\$(0[4-9]|1[0-2])\$[./A-Za-z0-9]{53}$' AS supported_hash
    FROM public."Employee" AS e
    JOIN public."Tenant" AS t ON t.id = e."tenantId"
    LEFT JOIN public."Branch" AS b ON b.id = e."branchId" AND b."tenantId" = t.id
    LEFT JOIN public."Location" AS l ON l.id = e."locationId" AND l."tenantId" = t.id
    LEFT JOIN employee_emails AS emails ON emails."tenantId" = e."tenantId" AND emails.email = e.email
    JOIN employee_numbers AS numbers ON numbers."tenantId" = e."tenantId"
        AND numbers.lookup = lower(e."employeeNumber")
    WHERE e.password IS NOT NULL AND e.password <> ''
), reviewed AS (
    SELECT credentials.*, array_remove(ARRAY[
        CASE WHEN tenant_status <> 'active' THEN 'tenant-not-active' END,
        CASE WHEN expiry < transaction_timestamp() THEN 'tenant-license-expired' END,
        CASE WHEN status <> 'active' THEN 'employee-not-active' END,
        CASE WHEN assignment_pending THEN 'assignment-pending' END,
        CASE WHEN (role = 'branch_manager' AND "branchId" IS NULL)
            OR (role = 'location_manager' AND "locationId" IS NULL)
            THEN 'manager-scope-missing' END,
        CASE WHEN (role = 'branch_manager' AND invalid_branch)
            OR (role = 'location_manager' AND invalid_location)
            THEN 'manager-scope-invalid' END,
        CASE WHEN NOT (email_login_available OR employee_number_login_available)
            THEN 'identifier-unavailable' END,
        CASE WHEN NOT supported_hash THEN 'unsupported-password-hash' END
    ], NULL) AS holds
    FROM credentials
)
SELECT jsonb_build_object('kind', 'identity', 'data', jsonb_build_object(
    'sourceId', id,
    'tenantSourceId', "tenantId",
    'employeeNumber', "employeeNumber",
    'workEmail', NULLIF(btrim(email), ''),
    'role', role,
    'status', status,
    'loginOnly', "loginOnly",
    'mustChangePassword', "mustChangePassword",
    'branchSourceId', "branchId",
    'locationSourceId', "locationId",
    'assignmentPending', assignment_pending,
    'sourceEmailLoginAvailable', email_login_available,
    'sourceEmployeeNumberLoginAvailable', employee_number_login_available,
    'sourceEligible', cardinality(holds) = 0,
    'sourceHoldReasons', holds,
    'hashFormat', CASE WHEN supported_hash THEN 'bcrypt' ELSE 'unsupported' END,
    'passwordHash', CASE WHEN cardinality(holds) = 0 THEN password END
))::text
FROM reviewed ORDER BY "tenantId", id;

-- Work dates were normalized to IST midnight by legacy reconciliation. Preserve
-- the date independently of overnight shifts and incomplete endpoint records.
SELECT jsonb_build_object('kind', 'attendanceDay', 'data', jsonb_build_object(
    'sourceId', a.id,
    'tenantSourceId', a."tenantId",
    'employeeSourceId', a."employeeId",
    'branchSourceId', a."branchId",
    'shiftSourceId', a."shiftId",
    'date', ((a.date AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date,
    'clockIn', a."punchInTime" AT TIME ZONE 'UTC',
    'clockOut', a."punchOutTime" AT TIME ZONE 'UTC',
    'workedMinutes', CASE
        WHEN NULLIF(btrim(a."reviewStatus"), '') IS NULL
            AND a."punchOutTime" >= a."punchInTime"
            AND a."punchOutTime" - a."punchInTime" <= interval '14 hours'
        THEN round(extract(epoch FROM a."punchOutTime" - a."punchInTime") / 60)::integer
    END,
    'status', a.status,
    'finalized', a.finalized,
    'reviewStatus', a."reviewStatus",
    'lateMinutes', a."lateMinutes",
    'overtimeMinutes', a."overtimeMinutes",
    'createdAt', a."createdAt" AT TIME ZONE 'UTC',
    'updatedAt', a."updatedAt" AT TIME ZONE 'UTC'
))::text
FROM public."Attendance" AS a ORDER BY a."tenantId", a.id;

SELECT jsonb_build_object('kind', 'summary', 'data', jsonb_build_object(
    'version', 1,
    'counts', jsonb_build_object(
        'tenant', (SELECT count(*) FROM public."Tenant"),
        'license', (SELECT count(*) FROM public."License"),
        'tenantModule', (SELECT count(*) FROM public."TenantModule"),
        'location', (SELECT count(*) FROM public."Location"),
        'branch', (SELECT count(*) FROM public."Branch"),
        'department', (SELECT count(*) FROM public."Department"),
        'designation', (SELECT count(*) FROM public."Designation"),
        'employee', (SELECT count(*) FROM public."Employee"),
        'identity', (SELECT count(*) FROM public."Employee" WHERE password IS NOT NULL AND password <> ''),
        'attendanceDay', (SELECT count(*) FROM public."Attendance")
    ),
    'outsideProjection', jsonb_build_object(
        'payslip', (SELECT count(*) FROM public."Payslip"),
        'document', (SELECT count(*) FROM public."Document"),
        'shift', (SELECT count(*) FROM public."Shift"),
        'punch', (SELECT count(*) FROM public."Punch"),
        'deviceLog', (SELECT count(*) FROM public."DeviceLog"),
        'ebioDelivery', (SELECT count(*) FROM public."EbioWebhookDelivery"),
        'correction', (SELECT count(*) FROM public."PunchCorrection"),
        'device', (SELECT count(*) FROM public."Device") + (SELECT count(*) FROM public."RealtimeDevice"),
        'deviceAccess', (SELECT count(*) FROM public."EmployeeDeviceAccess")
            + (SELECT count(*) FROM public."EbioEmployeeProvision"),
        'biometricEnrollment', (SELECT count(*) FROM public."FaceEnrollment"),
        'configurationRecord', (SELECT count(*) FROM public."ConfigurationRecord"),
        'platformAdmin', (SELECT count(*) FROM public."SuperAdmin"),
        'webhookEndpoint', (SELECT count(*) FROM public."WebhookEndpoint"),
        'leaveRequest', (SELECT count(*) FROM public."LeaveRequest"),
        'leaveBalanceEntry', (SELECT count(*) FROM public."LeaveBalanceImportEntry"),
        'leaveType', (SELECT count(*) FROM public."LeaveType"),
        'leavePolicyBalance', (SELECT count(*) FROM public."LeavePolicyBalance"),
        'holiday', (SELECT count(*) FROM public."Holiday"),
        'rosterAssignment', (SELECT count(*) FROM public."RosterAssignment"),
        'payrollRun', (SELECT count(*) FROM public."PayrollRun"),
        'payrollRunMember', (SELECT count(*) FROM public."PayrollRunMember"),
        'payrollInput', (SELECT count(*) FROM public."PayrollAttendanceImport")
            + (SELECT count(*) FROM public."PayrollAttendanceCredit")
            + (SELECT count(*) FROM public."PayrollAdjustment")
            + (SELECT count(*) FROM public."PayrollComponentAssignment"),
        'employeeBankAccount', (SELECT count(*) FROM public."EmployeeBankAccount"),
        'salaryRevision', (SELECT count(*) FROM public."SalaryRevision"),
        'employeeLoan', (SELECT count(*) FROM public."EmployeeLoan"),
        'taxDeclaration', (SELECT count(*) FROM public."TaxDeclaration"),
        'cashbookEntry', (SELECT count(*) FROM public."CashbookEntry"),
        'expenseClaim', (SELECT count(*) FROM public."ExpenseClaim"),
        'performance', (SELECT count(*) FROM public."Kpi")
            + (SELECT count(*) FROM public."PerformanceReview"),
        'asset', (SELECT count(*) FROM public."Asset"),
        'supportTicket', (SELECT count(*) FROM public."Ticket"),
        'employeeLifecycle', (SELECT count(*) FROM public."OnboardingTask")
            + (SELECT count(*) FROM public."ExitRequest")
            + (SELECT count(*) FROM public."EmployeeTransfer"),
        'organizationPost', (SELECT count(*) FROM public."OrgPost"),
        'policy', (SELECT count(*) FROM public."Policy"),
        'auditLog', (SELECT count(*) FROM public."AuditLog")
    )
))::text;

ROLLBACK;
