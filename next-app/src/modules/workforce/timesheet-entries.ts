import { createHash } from "node:crypto";
import { isoDate, parseDay } from "./calendar";
import type { FormResult } from "./common";
import { localDate } from "./roster-time";

export type TimeEntryFields = Record<"date" | "projectId" | "activity" | "comment" | "hours" | "remainingMinutes", string>;
export type TimeEntryFormResult = FormResult & { attempt?: number; fields?: TimeEntryFields };

export function timeEntryFields(form: FormData): TimeEntryFields {
  const value = (name: keyof TimeEntryFields, length: number) => {
    const text = form.get(name);
    return typeof text === "string" ? text.slice(0, length) : "";
  };
  return {
    date: value("date", 10),
    projectId: value("projectId", 36),
    activity: value("activity", 120),
    comment: value("comment", 1000),
    hours: value("hours", 12),
    remainingMinutes: value("remainingMinutes", 12),
  };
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
};

export function timeEntryRevision(entry: EntryContent) {
  return createHash("sha256").update(
    JSON.stringify([isoDate(entry.date), entry.projectId, entry.activity, entry.minutes, entry.comment]),
  ).digest("hex");
}
