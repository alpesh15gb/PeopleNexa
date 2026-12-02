import "server-only";
import { cache } from "react";
import { db } from "./db";

/** The workspace's configured time zone (Organization settings), used to show times as employees experience them. */
export const workspaceTimeZone = cache(async (tenantId: string) => {
  const settings = await db.organizationSettings.findUnique({ where: { tenantId }, select: { timeZone: true } });
  return settings?.timeZone ?? "UTC";
});

/** "2 Dec 2026, 10:08 am" in the given time zone. */
export function formatInstant(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", hour12: true, timeZone }).format(date);
}
