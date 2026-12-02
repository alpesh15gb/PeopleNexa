import { createHash } from "node:crypto";
import { isoDate, parseDay } from "./calendar";
import { parseClock, spanMinutes } from "./clock";
import type { FormResult } from "./common";
import { localDate } from "./roster-time";

/** `date` holds one or more ISO days separated by commas when several days are ticked. */
export type TimeEntryFields = Record<"date" | "projectId" | "activity" | "comment" | "hours" | "remainingMinutes" | "startTime" | "endTime" | "breakMinutes", string>;
export type TimeEntryFormResult = FormResult & { attempt?: number; fields?: TimeEntryFields };

export function timeEntryFields(form: FormData): TimeEntryFields {
  const value = (name: keyof TimeEntryFields, length: number) => {
    const text = form.get(name);
    return typeof text === "string" ? text.slice(0, length) : "";
  };
  return {
    date: form.getAll("date").filter((item): item is string => typeof item === "string").map((item) => item.slice(0, 10)).slice(0, 7).join(","),
    projectId: value("projectId", 36),
    activity: value("activity", 120),
    comment: value("comment", 1000),
    hours: value("hours", 12),
    remainingMinutes: value("remainingMinutes", 12),
    startTime: value("startTime", 5),
    endTime: value("endTime", 5),
    breakMinutes: value("breakMinutes", 4),
  };
}

export type TimeWindow = { startTime: string; endTime: string; breakMinutes: number; minutes: number; span: number; start: number };

/**
 * Reads a working window such as 09:00–18:00 with a 60-minute break.
 * Returns undefined when the form has no start/finish fields (hours-only entry), or null when they are invalid.
 */
export function timeEntryWindow(form: FormData): TimeWindow | null | undefined {
  if (!form.has("startTime") && !form.has("endTime")) return undefined;
  const startTime = String(form.get("startTime") ?? "").trim();
  const endTime = String(form.get("endTime") ?? "").trim();
  const start = parseClock(startTime);
  const end = parseClock(endTime);
  const breakText = String(form.get("breakMinutes") ?? "0").trim() || "0";
  const breakMinutes = /^\d{1,3}$/.test(breakText) ? Number(breakText) : -1;
  if (start === null || end === null || start === end || breakMinutes < 0 || breakMinutes > 720) return null;
  const span = spanMinutes(start, end);
  const minutes = span - breakMinutes;
  return minutes >= 1 ? { startTime, endTime, breakMinutes, minutes, span, start } : null;
}

function durationPart(value: FormDataEntryValue | null, maximum: number) {
  if (value === null) return 0;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return 0;
  if (!/^\d{1,2}$/.test(text)) return null;
  const number = Number(text);
  return number <= maximum ? number : null;
}

export function timeEntryMinutes(form: FormData) {
  // The previous form submitted a single integer minute value.
  if (!form.has("hours") && !form.has("remainingMinutes")) {
    const original = form.get("minutes");
    const minutes = typeof original === "string" ? Number(original) : 0;
    return Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440 ? minutes : null;
  }

  if (form.has("minutes")) return null;
  const hours = durationPart(form.get("hours"), 24);
  const remaining = durationPart(form.get("remainingMinutes"), 59);
  if (hours === null || remaining === null) return null;
  const minutes = hours * 60 + remaining;
  return minutes >= 1 && minutes <= 1440 ? minutes : null;
}

export function currentWorkDate(timeZone: string, now = new Date()) {
  return parseDay(localDate(now, timeZone))!;
}

type EntryContent = {
  date: Date;
  projectId: string | null;
  activity: string;
  minutes: number;
  comment: string;
  startTime?: string | null;
  endTime?: string | null;
  breakMinutes?: number;
};

export function timeEntryRevision(entry: EntryContent) {
  return createHash("sha256").update(
    JSON.stringify([isoDate(entry.date), entry.projectId, entry.activity, entry.minutes, entry.comment,
      entry.startTime ?? null, entry.endTime ?? null, entry.breakMinutes ?? 0]),
  ).digest("hex");
}
