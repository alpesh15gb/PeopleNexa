const minuteMs = 60_000;
const maximumSpanMs = 14 * 60 * minuteMs;

// This is the elapsed time between the stored endpoints of a legacy workday.
export function legacyPunchSpanMinutes(clockIn: Date | null, clockOut: Date | null, reviewStatus: string | null) {
  if (!clockIn || !clockOut || reviewStatus?.trim()) return null;
  const elapsed = clockOut.getTime() - clockIn.getTime();
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > maximumSpanMs) return null;
  return Math.round(elapsed / minuteMs);
}
