import "dotenv/config";
import { setTimeout as wait } from "node:timers/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { reportWorkerId, reportWorkerInterval, runReportTasks } from "../src/modules/services/report-engine";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required.");
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

function recordCheck(healthy: boolean) {
  const status = { healthy, checkedAt: new Date() };
  return db.reportWorkerHeartbeat.upsert({ where: { id: reportWorkerId }, create: { id: reportWorkerId, ...status }, update: status });
}

async function run() {
  const continuous = process.argv.includes("--watch");
  let stopping = false;
  const shutdown = new AbortController();
  function stop() {
    stopping = true;
    shutdown.abort();
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  do {
    try {
      await runReportTasks(db);
      if (continuous) await recordCheck(true);
    } catch (error) {
      if (continuous) await recordCheck(false).catch(() => {});
      throw error;
    }
    if (continuous && !stopping) await wait(reportWorkerInterval, undefined, { signal: shutdown.signal }).catch((error) => {
      if (!stopping) throw error;
    });
  } while (continuous && !stopping);
}

run()
  .catch((error) => {
    console.error("Report worker failed", error instanceof Error ? error.name : "unknown");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
