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
