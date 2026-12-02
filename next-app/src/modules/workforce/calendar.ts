export const dayMs = 86_400_000;

export function isoDate(value: Date) {
  return value.toISOString().slice(0, 10);
}

export function parseDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  const year = date.getUTCFullYear();
  return year >= 100 && year <= 9998 && isoDate(date) === value ? date : null;
}

export function plusDays(date: Date, days: number) {
  return new Date(date.getTime() + days * dayMs);
}

export function weekStart(date: Date) {
  const midnight = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  return plusDays(midnight, -((midnight.getUTCDay() + 6) % 7));
}

const shortDay = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone: "UTC" });
const shortDayYear = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "1 Dec – 7 Dec 2026" for the week that starts on the given Monday. */
export function weekRangeLabel(monday: Date) {
  return `${shortDay.format(monday)} – ${shortDayYear.format(plusDays(monday, 6))}`;
}

/** Recent Monday-start weeks, newest first, labelled so nobody has to work out which date is a Monday. */
export function weekChoices(latest: Date, count: number, current = weekStart(new Date())) {
  const first = weekStart(latest);
  return Array.from({ length: count }, (_, index) => {
    const monday = plusDays(first, -7 * index);
    const ago = Math.round((current.getTime() - monday.getTime()) / (7 * dayMs));
    const prefix = ago === 0 ? "This week" : ago === 1 ? "Last week" : `${ago} weeks ago`;
    return { value: isoDate(monday), label: `${prefix} · ${weekRangeLabel(monday)}` };
  });
}
