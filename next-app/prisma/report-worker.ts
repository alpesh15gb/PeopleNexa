import "dotenv/config";
import { setTimeout as wait } from "node:timers/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { runReportTasks } from "../src/modules/services/report-engine";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required.");
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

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
    await runReportTasks(db);
    if (continuous && !stopping) await wait(30_000, undefined, { signal: shutdown.signal }).catch((error) => {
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
