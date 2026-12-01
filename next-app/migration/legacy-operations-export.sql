\set ON_ERROR_STOP on
\set QUIET on
\pset format unaligned
\pset tuples_only on

BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '120s';
SELECT 1 / (current_database() = 'legacy_snapshot')::integer AS verified_snapshot \gset

SELECT jsonb_build_object('kind', 'manifest', 'data', jsonb_build_object(
  'version', 1, 'source', 'legacy_snapshot', 'commit', '21b10d1'
))::text;

WITH members_per_run AS (
  SELECT "payrollRunId" AS run, count(*) AS members
  FROM public."PayrollRunMember" GROUP BY "payrollRunId"
), records(kind, source_id, tenant_id, employee_id, payload) AS MATERIALIZED (
  SELECT 'payrollRun', r.id, r."tenantId", NULL::text, to_jsonb(r) || jsonb_build_object(
    'locationName', l.name, 'memberCount', COALESCE(m.members, 0)
  ) FROM public."PayrollRun" r
  LEFT JOIN public."Location" l ON l.id = r."locationId" AND l."tenantId" = r."tenantId"
  LEFT JOIN members_per_run m ON m.run = r.id

  UNION ALL
  SELECT 'payrollRunMember', m.id, r."tenantId", m."employeeId",
    (to_jsonb(m) - 'payslipId' - 'inputSnapshot') || jsonb_build_object(
      'inputSnapshot', CASE WHEN jsonb_typeof(m."inputSnapshot") = 'object' THEN
        (m."inputSnapshot" - 'result' - 'bank' - 'employee' - 'documentSnapshot')
        || jsonb_build_object('employee', CASE WHEN jsonb_typeof(m."inputSnapshot" -> 'employee') = 'object'
          THEN (m."inputSnapshot" -> 'employee') - 'pan' - 'uan' - 'esiIpNumber' - 'aadhaarNumber'
          ELSE NULL END)
      ELSE '{}'::jsonb END
    )
  FROM public."PayrollRunMember" m JOIN public."PayrollRun" r ON r.id = m."payrollRunId"

  UNION ALL
  SELECT 'payrollAttendanceImport', a.id, a."tenantId", NULL, to_jsonb(a) - 'storageKey'
  FROM public."PayrollAttendanceImport" a
  UNION ALL
  SELECT 'payrollAttendanceCredit', a.id, a."tenantId", a."employeeId", to_jsonb(a)
  FROM public."PayrollAttendanceCredit" a
  UNION ALL
  SELECT 'payrollAdjustment', a.id, a."tenantId", a."employeeId", to_jsonb(a)
  FROM public."PayrollAdjustment" a
  UNION ALL
  SELECT 'payrollComponentAssignment', a.id, a."tenantId", a."employeeId", to_jsonb(a)
  FROM public."PayrollComponentAssignment" a
  UNION ALL
  SELECT 'employeeBankAccount', b.id, e."tenantId", b."employeeId", to_jsonb(b)
  FROM public."EmployeeBankAccount" b JOIN public."Employee" e ON e.id = b."employeeId"
  UNION ALL
  SELECT 'employeePaySetup', e.id, e."tenantId", e.id, jsonb_build_object(
    'salary', e.salary, 'salaryStructure', e."salaryStructure", 'payMode', e."payMode", 'workBasisRate', e."workBasisRate",
    'bankName', e."bankName", 'accountNumber', e."accountNumber", 'ifscCode', e."ifscCode",
    'pfAllowed', p."pfAllowed", 'esicAllowed', p."esicAllowed", 'tdsAllowed', p."tdsAllowed",
    'salaryGroup', p."salaryGroup", 'salaryPaymentMode', p."salaryPaymentMode", 'ctc', p.ctc,
    'paySalaryFrom', p."paySalaryFrom", 'ptLocation', p."ptLocation", 'autoCreditLeave', p."autoCreditLeave"
  )
  FROM public."Employee" e
  LEFT JOIN public."EmployeeEmploymentProfile" p ON p."employeeId" = e.id
  WHERE e.salary IS NOT NULL OR e."salaryStructure" IS NOT NULL OR e."workBasisRate" IS NOT NULL
      OR e."payMode" <> 'monthly' OR e."accountNumber" IS NOT NULL OR e."ifscCode" IS NOT NULL
      OR e."bankName" IS NOT NULL OR p."pfAllowed" IS NOT NULL OR p."esicAllowed" IS NOT NULL OR p."tdsAllowed" IS NOT NULL
      OR p."salaryGroup" IS NOT NULL OR p."salaryPaymentMode" IS NOT NULL OR p.ctc IS NOT NULL
      OR p."paySalaryFrom" IS NOT NULL OR p."ptLocation" IS NOT NULL OR p."autoCreditLeave" IS NOT NULL
  UNION ALL
  SELECT 'salaryRevision', a.id, a."tenantId", a."employeeId", to_jsonb(a)
  FROM public."SalaryRevision" a
  UNION ALL
  SELECT 'employeeLoan', a.id, a."tenantId", a."employeeId", to_jsonb(a)
  FROM public."EmployeeLoan" a
  UNION ALL
  SELECT 'taxDeclaration', a.id, a."tenantId", a."employeeId", to_jsonb(a)
  FROM public."TaxDeclaration" a
  UNION ALL
  SELECT 'leaveType', t.id, t."tenantId", NULL, to_jsonb(t)
  FROM public."LeaveType" t
  UNION ALL
  SELECT 'leaveBalanceBatch', b.id, b."tenantId", NULL, to_jsonb(b)
  FROM public."LeaveBalanceImportBatch" b
  UNION ALL
  SELECT 'leaveBalanceEntry', a.id, a."tenantId", a."employeeId", to_jsonb(a) || jsonb_build_object(
    'throughMonth', b."throughMonth", 'leaveTypeName', t.name, 'leaveTypeCode', t.code
  )
  FROM public."LeaveBalanceImportEntry" a
  LEFT JOIN public."LeaveBalanceImportBatch" b ON b.id = a."batchId" AND b."tenantId" = a."tenantId"
  LEFT JOIN public."LeaveType" t ON t.id = a."leaveTypeId" AND t."tenantId" = a."tenantId"
  UNION ALL
  SELECT 'leavePolicyPeriod', p.id, p."tenantId", NULL, to_jsonb(p)
  FROM public."LeavePolicyPeriod" p
  UNION ALL
  SELECT 'leavePolicyBalance', p.id, p."tenantId", p."employeeId", to_jsonb(p)
  FROM public."LeavePolicyBalance" p
  UNION ALL
  SELECT 'leaveRequest', l.id, l."tenantId", l."employeeId", to_jsonb(l)
  FROM public."LeaveRequest" l
  UNION ALL
  SELECT 'payrollPolicy', c.id, c."tenantId", NULL, to_jsonb(c)
  FROM public."ConfigurationRecord" c WHERE c.kind = 'payroll_policy'
  UNION ALL
  SELECT 'leavePolicy', c.id, c."tenantId", NULL, to_jsonb(c)
  FROM public."ConfigurationRecord" c WHERE c.kind = 'leave_policy'
)
SELECT jsonb_build_object('kind', 'operation', 'data', jsonb_build_object(
    'recordKind', kind, 'sourceId', source_id, 'tenantSourceId', tenant_id,
    'employeeSourceId', employee_id, 'payload', payload
))::text
FROM records ORDER BY kind, tenant_id, source_id;

SELECT jsonb_build_object('kind', 'summary', 'data', jsonb_build_object('version', 1, 'counts', jsonb_build_object(
  'payrollRun', (SELECT count(*) FROM public."PayrollRun"),
  'payrollRunMember', (SELECT count(*) FROM public."PayrollRunMember"),
  'payrollAttendanceImport', (SELECT count(*) FROM public."PayrollAttendanceImport"),
  'payrollAttendanceCredit', (SELECT count(*) FROM public."PayrollAttendanceCredit"),
  'payrollAdjustment', (SELECT count(*) FROM public."PayrollAdjustment"),
  'payrollComponentAssignment', (SELECT count(*) FROM public."PayrollComponentAssignment"),
  'employeeBankAccount', (SELECT count(*) FROM public."EmployeeBankAccount"),
  'employeePaySetup', (SELECT count(*) FROM public."Employee" e
    LEFT JOIN public."EmployeeEmploymentProfile" p ON p."employeeId" = e.id
    WHERE e.salary IS NOT NULL OR e."salaryStructure" IS NOT NULL OR e."workBasisRate" IS NOT NULL
       OR e."payMode" <> 'monthly' OR e."accountNumber" IS NOT NULL OR e."ifscCode" IS NOT NULL
       OR e."bankName" IS NOT NULL OR p."pfAllowed" IS NOT NULL OR p."esicAllowed" IS NOT NULL OR p."tdsAllowed" IS NOT NULL
       OR p."salaryGroup" IS NOT NULL OR p."salaryPaymentMode" IS NOT NULL OR p.ctc IS NOT NULL
       OR p."paySalaryFrom" IS NOT NULL OR p."ptLocation" IS NOT NULL OR p."autoCreditLeave" IS NOT NULL),
  'salaryRevision', (SELECT count(*) FROM public."SalaryRevision"),
  'employeeLoan', (SELECT count(*) FROM public."EmployeeLoan"),
  'taxDeclaration', (SELECT count(*) FROM public."TaxDeclaration"),
  'leaveType', (SELECT count(*) FROM public."LeaveType"),
  'leaveBalanceBatch', (SELECT count(*) FROM public."LeaveBalanceImportBatch"),
  'leaveBalanceEntry', (SELECT count(*) FROM public."LeaveBalanceImportEntry"),
  'leavePolicyPeriod', (SELECT count(*) FROM public."LeavePolicyPeriod"),
  'leavePolicyBalance', (SELECT count(*) FROM public."LeavePolicyBalance"),
  'leaveRequest', (SELECT count(*) FROM public."LeaveRequest"),
  'payrollPolicy', (SELECT count(*) FROM public."ConfigurationRecord" WHERE kind = 'payroll_policy'),
  'leavePolicy', (SELECT count(*) FROM public."ConfigurationRecord" WHERE kind = 'leave_policy')
)))::text;

ROLLBACK;
