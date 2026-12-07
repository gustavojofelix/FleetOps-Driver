const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const DAY_MS = 86_400_000;

/** Whole days between the fixture anchor date and `today` (both `YYYY-MM-DD`). */
export function dayOffset(anchorDate: string, today: string): number {
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${anchorDate}T00:00:00Z`)) / DAY_MS);
}

/**
 * Moves every ISO date in a fixture tree by whole days so the demo stays "current"
 * (an in-transit trip departs today, documents expire relative to today).
 * Times of day are preserved.
 */
export function shiftFixtureDates<T>(value: T, days: number): T {
  if (days === 0) {
    return value;
  }
  return shift(value, days) as T;
}

function shift(value: unknown, days: number): unknown {
  if (typeof value === 'string') {
    if (DATE_ONLY.test(value)) {
      return new Date(Date.parse(`${value}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
    }
    if (DATE_TIME.test(value)) {
      return shiftDateTime(value, days);
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => shift(item, days));
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shift(item, days)]));
  }
  return value;
}

/** Keeps the original offset notation (e.g. +02:00) so stored times stay readable. */
function shiftDateTime(value: string, days: number): string {
  const offsetMatch = /(Z|[+-]\d{2}:\d{2})$/.exec(value);
  const offset = offsetMatch ? offsetMatch[1] : 'Z';
  const shifted = new Date(Date.parse(value) + days * DAY_MS);
  if (offset === 'Z') {
    return shifted.toISOString();
  }
  const sign = offset.startsWith('-') ? -1 : 1;
  const [hours, minutes] = offset.slice(1).split(':').map(Number);
  const local = new Date(shifted.getTime() + sign * (hours * 60 + minutes) * 60_000);
  return `${local.toISOString().slice(0, 19)}${offset}`;
}
