/* =====================================================================
   Calendar date + clock time primitives (no React).
   All calendar dates are LOCAL "YYYY-MM-DD" strings; never derive them
   from toISOString() (that would shift dates across the IST offset).
   Display formatting (formatDate, formatTime12, …) lives in lib/utils.
   ===================================================================== */

export const DAY_MS = 86_400_000;
const pad2 = (n: number): string => String(n).padStart(2, "0");

export const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
export const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
export const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Local calendar date "YYYY-MM-DD" of `d` (today by default). */
export function todayISO(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Local "YYYY-MM-DD" of an ISO timestamp. */
export function isoToLocalDate(isoTimestamp: string): string {
  return todayISO(new Date(isoTimestamp));
}

/** Parse "YYYY-MM-DD" as a LOCAL date (midnight). Invalid input → Invalid Date. */
export function toDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return new Date(NaN);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Local date + "HH:mm" → Date. */
export function toDateTime(dateISO: string, time: string): Date {
  const d = toDate(dateISO);
  const mins = timeToMinutes(time);
  d.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return d;
}

/** "YYYY-MM-DD" shifted by n calendar days. */
export function addDaysISO(iso: string, n: number): string {
  const d = toDate(iso);
  d.setDate(d.getDate() + n);
  return todayISO(d);
}

/** Whole calendar days from a to b (b - a). */
export function daysBetween(aISO: string, bISO: string): number {
  return Math.round((toDate(bISO).getTime() - toDate(aISO).getTime()) / DAY_MS);
}

/** Monday of the week containing `iso`. */
export function startOfWeekISO(iso: string): string {
  const offset = (toDate(iso).getDay() + 6) % 7; // Monday-first
  return addDaysISO(iso, -offset);
}

/** "YYYY-MM" month key of a local date string or Date. */
export function monthKey(d: Date | string): string {
  const date = typeof d === "string" ? toDate(d) : d;
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

/** "2026-11-26" → "26 Nov" (plain text for notes and activity details). */
export function dayLabel(iso: string): string {
  const d = toDate(iso);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

export function isValidISODate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = toDate(iso);
  return !Number.isNaN(d.getTime()) && todayISO(d) === iso;
}

/* ---------------------------------------------------------------- time */

export function isValidTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":");
  return Number(h) * 60 + Number(m);
}

export function minutesToTime(mins: number): string {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

/** "HH:mm" + minutes → "HH:mm" (wraps at midnight). */
export function addMinutes(time: string, mins: number): string {
  return minutesToTime(timeToMinutes(time) + mins);
}

/** Sort comparator: earliest date + time first. */
export function byDateTime(a: { date: string; time: string }, b: { date: string; time: string }): number {
  return (a.date + a.time).localeCompare(b.date + b.time);
}
