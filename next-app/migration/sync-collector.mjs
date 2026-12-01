import { createInterface } from "node:readline";
import { Client } from "pg";
import { legacyPunchSpanMinutes } from "../src/modules/legacy-attendance/normalization.ts";

const databaseNames = new Set(["peoplenexa_rehearsal", "peoplenexa_cutover"]);
const feedId = "legacy-collector";
const fieldLimit = 512;
const batchSize = 300;
const string = (value) => typeof value === "string" && value.length > 0 && value.length <= fieldLimit;
const instant = (value) => string(value) && /(?:Z|\+00:00)$/.test(value) && Number.isFinite(Date.parse(value));
const date = (value) => string(value) && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && instant(`${value}T00:00:00Z`) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const minutes = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
const optional = (value, validate) => value === null || validate(value);

function check(condition) {
  if (!condition) throw new Error("Invalid collector stream");
}

async function stage(client, rows) {
  await client.query(`
    INSERT INTO collector_days
    SELECT * FROM jsonb_to_recordset($1::jsonb) AS item(
      "sourceId" text, "tenantSourceId" text, "employeeSourceId" text,
      "date" date, "clockIn" timestamptz, "clockOut" timestamptz, "workedMinutes" integer,
      "lateMinutes" integer, "overtimeMinutes" integer, "status" text, "finalized" boolean,
      "reviewStatus" text, "sourceUpdatedAt" timestamptz
    )
  `, [JSON.stringify(rows)]);
}

async function sync(client) {
  await client.query("BEGIN");
  await client.query("SET LOCAL statement_timeout = '45s'");
  const gate = (await client.query(
    "SELECT current_database() AS name, pg_try_advisory_xact_lock(29511, 1) AS locked",
  )).rows[0];
  check(databaseNames.has(gate.name) && gate.locked);
  await client.query(`
    CREATE TEMP TABLE collector_days (
      "sourceId" text PRIMARY KEY, "tenantSourceId" text NOT NULL, "employeeSourceId" text NOT NULL,
      "date" date NOT NULL, "clockIn" timestamptz, "clockOut" timestamptz, "workedMinutes" integer,
      "lateMinutes" integer, "overtimeMinutes" integer, "status" text NOT NULL, "finalized" boolean NOT NULL,
      "reviewStatus" text, "sourceUpdatedAt" timestamptz NOT NULL
    ) ON COMMIT DROP
  `);

  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let manifest;
  let knownTenants;
  let total = 0;
  let complete = false;
  const pending = [];
  for await (const line of input) {
    check(!complete && line.length > 0 && line.length <= 32_768);
    const row = JSON.parse(line);
    if (!manifest) {
      check(row.kind === "attendanceFeed" && row.version === 1 && instant(row.capturedAt)
        && date(row.startDay) && date(row.endDay)
        && [8, 46].includes((Date.parse(row.endDay) - Date.parse(row.startDay)) / 86_400_000)
        && Array.isArray(row.tenants) && row.tenants.length > 0
        && row.tenants.every(string) && new Set(row.tenants).size === row.tenants.length);
      manifest = row;
      knownTenants = new Set(row.tenants);
      continue;
    }
    if (row.kind === "summary") {
      check(row.rows === total);
      complete = true;
      continue;
    }
    check(row.kind === "day" && string(row.sourceId) && knownTenants.has(row.tenantSourceId) && string(row.employeeSourceId)
      && date(row.date) && row.date >= manifest.startDay && row.date < manifest.endDay
      && optional(row.clockIn, instant) && optional(row.clockOut, instant) && instant(row.sourceUpdatedAt)
      && minutes(row.lateMinutes) && minutes(row.overtimeMinutes) && string(row.status)
      && typeof row.finalized === "boolean" && (row.reviewStatus === "" || optional(row.reviewStatus, string)));
    row.workedMinutes = legacyPunchSpanMinutes(
      row.clockIn && new Date(row.clockIn),
      row.clockOut && new Date(row.clockOut),
      row.reviewStatus,
    );
    pending.push(row);
    total++;
    if (pending.length === batchSize) {
      await stage(client, pending);
      pending.length = 0;
    }
  }

  check(complete && total > 0);
  if (pending.length) await stage(client, pending);
  const names = await client.query(`
    SELECT "sourceId" FROM "LegacySourceRecord" WHERE "kind" = 'tenant'
    AND "targetId" = "tenantId" AND "sourceId" = ANY($1::text[])
  `, [manifest.tenants]);
  check(names.rowCount === manifest.tenants.length);
  const previous = (await client.query(
    'SELECT "capturedAt" FROM "LegacyAttendanceFeed" WHERE id = $1', [feedId],
  )).rows[0]?.capturedAt;
  check(!previous || previous.getTime() <= Date.parse(manifest.capturedAt));

  const write = await client.query(`
    INSERT INTO "LegacyAttendanceDay" (
      "id", "tenantId", "employeeId", "sourceId", "date", "clockIn", "clockOut",
      "workedMinutes", "lateMinutes", "overtimeMinutes", "status", "finalized", "reviewStatus", "source", "sourceUpdatedAt"
    )
    SELECT gen_random_uuid(), tenant."tenantId", employee.id, day."sourceId", day.date,
      day."clockIn", day."clockOut", day."workedMinutes", day."lateMinutes", day."overtimeMinutes",
      day.status, day.finalized, day."reviewStatus", $1, day."sourceUpdatedAt"
    FROM collector_days AS day
    JOIN "LegacySourceRecord" AS tenant ON tenant.kind = 'tenant' AND tenant."sourceId" = day."tenantSourceId"
    JOIN "LegacySourceRecord" AS staff ON staff."tenantId" = tenant."tenantId"
      AND staff.kind = 'employee' AND staff."sourceId" = day."employeeSourceId"
    JOIN "Employee" AS employee ON employee."tenantId" = staff."tenantId" AND employee.id = staff."targetId"
    ON CONFLICT ("tenantId", "sourceId") DO UPDATE SET
      "employeeId" = EXCLUDED."employeeId", "date" = EXCLUDED."date",
      "clockIn" = EXCLUDED."clockIn", "clockOut" = EXCLUDED."clockOut",
      "workedMinutes" = EXCLUDED."workedMinutes", "lateMinutes" = EXCLUDED."lateMinutes",
      "overtimeMinutes" = EXCLUDED."overtimeMinutes", "status" = EXCLUDED."status",
      "finalized" = EXCLUDED."finalized", "reviewStatus" = EXCLUDED."reviewStatus",
      "source" = EXCLUDED."source", "sourceUpdatedAt" = EXCLUDED."sourceUpdatedAt", "withdrawnAt" = null
    WHERE "LegacyAttendanceDay"."sourceUpdatedAt" IS NULL
      OR "LegacyAttendanceDay"."sourceUpdatedAt" < EXCLUDED."sourceUpdatedAt"
      OR ("LegacyAttendanceDay"."sourceUpdatedAt" = EXCLUDED."sourceUpdatedAt"
        AND ("LegacyAttendanceDay"."withdrawnAt" IS NOT NULL
          OR "LegacyAttendanceDay"."source" IS DISTINCT FROM EXCLUDED."source"))
  `, [feedId]);

  const unmatched = (await client.query(`
    SELECT count(*)::integer AS total
    FROM collector_days AS day
    JOIN "LegacySourceRecord" AS tenant ON tenant.kind = 'tenant' AND tenant."sourceId" = day."tenantSourceId"
    LEFT JOIN "LegacySourceRecord" AS staff ON staff."tenantId" = tenant."tenantId"
      AND staff.kind = 'employee' AND staff."sourceId" = day."employeeSourceId"
    LEFT JOIN "Employee" AS employee ON employee."tenantId" = staff."tenantId" AND employee.id = staff."targetId"
    WHERE employee.id IS NULL
  `)).rows[0].total;

  const withdrawn = await client.query(`
    UPDATE "LegacyAttendanceDay" AS day SET "withdrawnAt" = $1
    FROM "LegacySourceRecord" AS tenant
    WHERE tenant.kind = 'tenant' AND tenant."tenantId" = day."tenantId"
      AND tenant."sourceId" = ANY($2::text[])
      AND day."source" IN ('legacy', 'legacy-collector') AND day."withdrawnAt" IS NULL
      AND day."date" >= $3::date AND day."date" < $4::date
      AND (day."sourceUpdatedAt" IS NULL OR day."sourceUpdatedAt" < $1)
      AND NOT EXISTS (SELECT 1 FROM collector_days AS live WHERE live."sourceId" = day."sourceId"
        AND live."tenantSourceId" = tenant."sourceId")
  `, [manifest.capturedAt, manifest.tenants, manifest.startDay, manifest.endDay]);

  await client.query(`
    INSERT INTO "LegacyAttendanceFeed"
      (id, "capturedAt", "windowStart", "windowEnd", records, unmapped)
    VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (id) DO UPDATE SET
      "capturedAt" = EXCLUDED."capturedAt", "windowStart" = EXCLUDED."windowStart", "windowEnd" = EXCLUDED."windowEnd",
      records = EXCLUDED.records, unmapped = EXCLUDED.unmapped, "reconciledAt" = CURRENT_TIMESTAMP
  `, [feedId, manifest.capturedAt, manifest.startDay, manifest.endDay, total, unmatched]);
  await client.query("COMMIT");
  return { records: total, updated: write.rowCount, withdrawn: withdrawn.rowCount, unmapped: unmatched };
}

const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
try {
  check(process.env.DATABASE_URL && databaseNames.has(new URL(process.env.DATABASE_URL).pathname.slice(1)));
  await client.connect();
  const result = await sync(client);
  console.log(JSON.stringify(result));
  if (result.unmapped) process.exitCode = 2;
} catch {
  await client.query("ROLLBACK").catch(() => {});
  console.error("Attendance collector verification or synchronization failed.");
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
