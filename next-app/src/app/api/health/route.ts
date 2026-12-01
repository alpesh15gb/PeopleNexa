import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  let ready = false;
  try {
    const [database] = await db.$queryRaw<{ ready: boolean }[]>`
      SELECT to_regclass('"Tenant"') IS NOT NULL
        AND to_regclass('"Session"') IS NOT NULL
        AND to_regclass('"GoalKeyResult"') IS NOT NULL
        AND to_regclass('"PayrollPeriod"') IS NOT NULL AS ready
    `;
    ready = database?.ready === true;
  } catch {
    // Keep internal database errors out of the public readiness response.
  }

  return Response.json({ status: ready ? "ok" : "unavailable" }, {
    status: ready ? 200 : 503,
    headers: { "cache-control": "no-store" },
  });
}
