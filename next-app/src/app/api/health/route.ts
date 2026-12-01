import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

export const dynamic = "force-dynamic";

const readinessDb = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 1_500,
    query_timeout: 1_500,
    statement_timeout: 1_500,
    max: 1,
  }),
});

export async function GET() {
  let ready = false;
  try {
    const [database] = await readinessDb.$queryRaw<{ ready: boolean }[]>`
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
