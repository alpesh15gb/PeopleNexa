/** Shared, client-safe helpers for wall-clock times such as "09:00". */

export function parseClock(value: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** Minutes between two clock times. An end at or before the start ends on the next day. */
export function spanMinutes(start: number, end: number) {
  return end > start ? end - start : end + 1440 - start;
}

export function formatClock(value: string | number) {
  const total = typeof value === "number" ? value : parseClock(value);
  if (total === null) return String(value);
  const hours = Math.floor(total / 60) % 24;
  const minutes = total % 60;
  const suffix = hours < 12 ? "AM" : "PM";
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

export function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest}m`;
  return rest ? `${hours}h ${String(rest).padStart(2, "0")}m` : `${hours}h`;
}

export const breakChoices = [
  { value: 0, label: "No break" },
  { value: 15, label: "15 minutes" },
  { value: 30, label: "30 minutes" },
  { value: 45, label: "45 minutes" },
  { value: 60, label: "1 hour" },
  { value: 90, label: "1 hour 30 minutes" },
  { value: 120, label: "2 hours" },
];

export const shiftPresets = [
  { label: "9 AM – 6 PM", start: "09:00", end: "18:00", breakMinutes: 60 },
  { label: "10 AM – 7 PM", start: "10:00", end: "19:00", breakMinutes: 60 },
  { label: "8 AM – 5 PM", start: "08:00", end: "17:00", breakMinutes: 60 },
  { label: "Half day (9 AM – 1 PM)", start: "09:00", end: "13:00", breakMinutes: 0 },
  { label: "Half day (2 PM – 6 PM)", start: "14:00", end: "18:00", breakMinutes: 0 },
];
