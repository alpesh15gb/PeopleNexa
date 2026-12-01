\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned

BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL statement_timeout = '45s';

SELECT 1 / (current_database() = :'expected_db')::integer AS source_verified \gset
SELECT 1 / ((:'lookback_days')::integer IN (7, 45))::integer AS window_verified \gset
SELECT ((transaction_timestamp() AT TIME ZONE 'Asia/Kolkata')::date - (:'lookback_days')::integer)::text AS start_day,
       ((transaction_timestamp() AT TIME ZONE 'Asia/Kolkata')::date + 1)::text AS end_day \gset

SELECT jsonb_build_object(
    'kind', 'attendanceFeed',
    'version', 1,
    'capturedAt', transaction_timestamp(),
    'startDay', :'start_day',
    'endDay', :'end_day',
    'tenants', (SELECT jsonb_agg(id ORDER BY id) FROM public."Tenant")
)::text;

SELECT jsonb_build_object(
    'kind', 'day',
    'sourceId', a.id,
    'tenantSourceId', a."tenantId",
    'employeeSourceId', a."employeeId",
    'date', ((a.date AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date,
    'clockIn', a."punchInTime" AT TIME ZONE 'UTC',
    'clockOut', a."punchOutTime" AT TIME ZONE 'UTC',
    'lateMinutes', a."lateMinutes",
    'overtimeMinutes', a."overtimeMinutes",
    'status', a.status,
    'finalized', a.finalized,
    'reviewStatus', a."reviewStatus",
    'sourceUpdatedAt', a."updatedAt" AT TIME ZONE 'UTC'
)::text
FROM public."Attendance" AS a
WHERE a.date >= (((:'start_day')::date::timestamp AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'UTC')
  AND a.date <  (((:'end_day')::date::timestamp AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'UTC')
ORDER BY a."tenantId", a.id;

SELECT jsonb_build_object('kind', 'summary', 'rows', count(*))::text
FROM public."Attendance" AS a
WHERE a.date >= (((:'start_day')::date::timestamp AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'UTC')
  AND a.date <  (((:'end_day')::date::timestamp AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'UTC');

ROLLBACK;
