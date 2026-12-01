import { createInterface } from "node:readline";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

const employeeKinds = new Set([
  "payrollRunMember", "payrollAttendanceCredit", "payrollAdjustment", "payrollComponentAssignment",
  "employeeBankAccount", "employeePaySetup", "salaryRevision", "employeeLoan", "taxDeclaration",
  "leaveBalanceEntry", "leavePolicyBalance", "leaveRequest",
]);
const kinds = new Set([
  ...employeeKinds, "payrollRun", "payrollAttendanceImport", "leaveType", "leaveBalanceBatch",
  "leavePolicyPeriod", "payrollPolicy", "leavePolicy",
]);
const allowedDatabases = new Set(["peoplenexa_rehearsal", "peoplenexa_cutover"]);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isId = (value) => typeof value === "string" && value.length > 0 && value.trim().length > 0 && value.length <= 254;
const key = (...ids) => JSON.stringify(ids);

class ImportError extends Error {}

function requireValid(condition, message) {
  if (!condition) throw new ImportError(message);
}

async function parse(input) {
  const counts = Object.fromEntries([...kinds].map((kind) => [kind, 0]));
  const keys = new Set();
  const records = [];
  const lines = createInterface({ input, crlfDelay: Infinity });
  let manifest = false;
  let summary = false;
  let characters = 0;
  for await (const line of lines) {
    characters += line.length;
    requireValid(!summary && line.length && line.length <= 16 * 1024 * 1024 && characters <= 64 * 1024 * 1024,
      "Oversized, blank, or trailing operation record.");
    const entry = JSON.parse(line);
    requireValid(isObject(entry) && isObject(entry.data), "Invalid operation record.");
    const { kind, data } = entry;
    if (!manifest) {
      requireValid(kind === "manifest" && data.version === 1 && data.source === "legacy_snapshot" && data.commit === "21b10d1",
        "Unexpected operation export version or source.");
      manifest = true;
      continue;
    }
    if (kind === "summary") {
      requireValid(data.version === 1 && isObject(data.counts)
        && Object.keys(data.counts).length === kinds.size && Object.keys(counts).every((type) => counts[type] === data.counts[type]),
        "The operation row counts do not match the snapshot.");
      summary = true;
      continue;
    }
    const { sourceId, tenantSourceId, employeeSourceId, recordKind, payload } = data;
    requireValid(kind === "operation" && kinds.has(recordKind) && isId(sourceId) && isId(tenantSourceId)
      && (employeeKinds.has(recordKind) ? isId(employeeSourceId) : employeeSourceId === null) && isObject(payload),
      "Invalid operation type or association.");
    const recordKey = key(tenantSourceId, recordKind, sourceId);
    requireValid(!keys.has(recordKey), "Duplicate operation record.");
    keys.add(recordKey);
    records.push({ sourceId, tenantSourceId, employeeSourceId, recordKind, payload });
    counts[recordKind]++;
  }
  requireValid(summary, "The snapshot operation summary is missing.");
  return { records, counts };
}

async function load(records, url, expectedName) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    await db.$transaction(async (tx) => {
      const [destination] = await tx.$queryRaw`SELECT current_database() AS name`;
      requireValid(destination?.name === expectedName, "The operation archive destination did not match the guarded database.");
      requireValid(await tx.legacyOperation.count() === 0, "The target operation archive already contains records.");
      const crosswalk = await tx.legacySourceRecord.findMany({
        where: { kind: { in: ["tenant", "employee"] }, targetId: { not: null } },
        select: { kind: true, tenantId: true, sourceId: true, targetId: true },
      });
      const tenants = new Map(crosswalk.filter((row) => row.kind === "tenant")
        .map((row) => [row.sourceId, row.targetId]));
      const employees = new Map(crosswalk.filter((row) => row.kind === "employee")
        .map((row) => [key(row.tenantId, row.sourceId), row.targetId]));
      const staged = records.map(({ sourceId, tenantSourceId, employeeSourceId, recordKind, payload }) => {
        const tenantId = tenants.get(tenantSourceId);
        const employeeId = employeeSourceId ? employees.get(key(tenantId, employeeSourceId)) : null;
        requireValid(tenantId && (!employeeSourceId || employeeId), "An operation record is missing its tenant or employee mapping.");
        const month = payload.throughMonth ?? payload.month;
        const period = typeof month === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) ? month : null;
        return { tenantId, employeeId, kind: recordKind, sourceId, period, payload };
      });
      for (let index = 0; index < staged.length; index += 64) {
        await tx.legacyOperation.createMany({ data: staged.slice(index, index + 64) });
      }
      requireValid(await tx.legacyOperation.count() === records.length, "The archived operation row counts did not reconcile.");
    }, { timeout: 120_000, isolationLevel: "Serializable" });
  } finally {
    await db.$disconnect();
  }
}

try {
  const [mode, ...extra] = process.argv.slice(2);
  requireValid(!extra.length && ["--verify-only", "--apply"].includes(mode),
    "Choose --verify-only or --apply explicitly.");
  let destination;
  if (mode === "--apply") {
    destination = new URL(process.env.DATABASE_URL ?? "");
    const name = destination.pathname.slice(1);
    requireValid(["postgres:", "postgresql:"].includes(destination.protocol) && allowedDatabases.has(name),
      "A guarded People Nexa rehearsal or cutover database is required.");
  }
  const { records, counts } = await parse(process.stdin);
  if (destination) await load(records, destination.href, destination.pathname.slice(1));
  console.log(JSON.stringify({ checked: counts, applied: Boolean(destination) }, null, 2));
} catch (error) {
  // PostgreSQL/Prisma diagnostics can include private rows. Keep them off stdout and stderr.
  console.error(error instanceof ImportError ? error.message : "Operation archive verification or import failed.");
  process.exitCode = 1;
}
