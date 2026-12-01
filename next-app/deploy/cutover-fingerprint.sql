\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL statement_timeout = '30s';

WITH tables(name) AS (VALUES
  ('Tenant'), ('TenantProfile'), ('License'), ('TenantModule'), ('Location'),
  ('Branch'), ('Department'), ('Designation'), ('Employee'), ('EmployeeProfile'),
  ('EmployeeEmploymentProfile'), ('PayrollRun'), ('PayrollRunMember'),
  ('PayrollAttendanceImport'), ('PayrollAttendanceCredit'), ('PayrollAdjustment'),
  ('PayrollComponentAssignment'), ('EmployeeBankAccount'), ('SalaryRevision'),
  ('EmployeeLoan'), ('TaxDeclaration'), ('LeaveType'), ('LeaveBalanceImportBatch'),
  ('LeaveBalanceImportEntry'), ('LeavePolicyPeriod'), ('LeavePolicyBalance'),
  ('LeaveRequest'), ('ConfigurationRecord')
)
SELECT format(
  'SELECT %L || ''='' || md5(COALESCE(string_agg(md5((%s)::text), '''' ORDER BY r.id), '''')) FROM public.%I AS r',
  name,
  CASE name WHEN 'Tenant' THEN
    $expression$(to_jsonb(r) - 'updatedAt') #- '{config,ebioserver,lastPulledAt}' #- '{config,ebioserver,lastError}'
      #- '{config,ebioserver,lastErrorAt}' #- '{config,ebioserver,lastLogId}'$expression$
  ELSE
    $expression$to_jsonb(r) - 'updatedAt' - 'lastLoginAt'$expression$
  END,
  name
) FROM tables ORDER BY name
\gexec
ROLLBACK;
