import { isoDate, parseDay, weekStart } from "./calendar";

function formatter(timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
}

function localParts(date: Date, format: Intl.DateTimeFormat) {
  const parts = Object.fromEntries(format.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

export function localDate(date: Date, timeZone: string) {
  return localParts(date, formatter(timeZone)).slice(0, 10);
}

export function localWeek(timeZone: string) {
  return weekStart(parseDay(localDate(new Date(), timeZone))!);
}

export function slots(value: string, timeZone: string) {
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) || !parseDay(value.slice(0, 10))) return [];
  const format = formatter(timeZone);
  const civil = new Date(`${value}:00Z`).getTime();
  const samples = [-36, -12, 0, 12, 36].map((hours) => civil + hours * 3_600_000);
  const offsets = new Set(samples.map((sample) => new Date(`${localParts(new Date(sample), format)}Z`).getTime() - sample));
  return [...offsets].map((offset) => new Date(civil - offset))
    .filter((candidate) => localParts(candidate, format) === `${value}:00`)
    .sort((a, b) => a.getTime() - b.getTime());
}

export function dayBoundary(day: Date, timeZone: string) {
  const date = isoDate(day);
  for (let minute = 0; minute < 180; minute++) {
    const clock = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
    const first = slots(`${date}T${clock}`, timeZone)[0];
    if (first) return first;
  }
  return day;
}

export function displayShiftTime(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone }).format(date);
}

/** "Wed, 2 Dec · 9:00 AM – 6:00 PM", adding the end date only when the shift runs past midnight. */
export function displayShiftRange(startAt: Date, endAt: Date, timeZone: string) {
  const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone });
  const time = new Intl.DateTimeFormat("en", { timeStyle: "short", timeZone });
  const sameDay = localDate(startAt, timeZone) === localDate(endAt, timeZone);
  return `${day.format(startAt)} · ${time.format(startAt)} – ${sameDay ? "" : `${day.format(endAt)} `}${time.format(endAt)}`;
}
