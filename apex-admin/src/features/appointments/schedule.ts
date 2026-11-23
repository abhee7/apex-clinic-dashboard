/* =====================================================================
   Scheduling helpers shared by the calendar page and the booking modal.
   Pure functions only (no React). Dates are local "YYYY-MM-DD".
   ===================================================================== */
import { SERVICE_PRICE, type Appointment, type AppointmentType, type Dermatologist, type ID, type Service, type Tone } from "@/types";
import { addDaysISO, clinicHoursFor, findConflictIn, minutesToTime, timeToMinutes, toDate, todayISO } from "@/data/selectors";
import { formatTime12 } from "@/lib/utils";

export type CalendarView = "day" | "week" | "month" | "list";
export const CALENDAR_VIEWS: readonly CalendarView[] = ["day", "week", "month", "list"];

export const SLOT_STEP = 15;
export const DURATION_OPTIONS = [15, 30, 45, 60, 90] as const;

/** Visible time range of the day/week grid (Saturday opens at 11). */
export const GRID_START = 11 * 60;
export const GRID_END = 21 * 60;

const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
export const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/* ------------------------------------------------------------ calendar */

export function startOfWeekISO(iso: string): string {
  const offset = (toDate(iso).getDay() + 6) % 7; // Monday-first
  return addDaysISO(iso, -offset);
}

/** Mon … Sun of the week containing `iso`. */
export function weekDates(iso: string): string[] {
  const start = startOfWeekISO(iso);
  return Array.from({ length: 7 }, (_, i) => addDaysISO(start, i));
}

/** 6 × 7 Monday-first grid covering the month of `iso`. */
export function monthGridDates(iso: string): string[] {
  const d = toDate(iso);
  const first = todayISO(new Date(d.getFullYear(), d.getMonth(), 1));
  const start = startOfWeekISO(first);
  return Array.from({ length: 42 }, (_, i) => addDaysISO(start, i));
}

export function isSunday(iso: string): boolean {
  return toDate(iso).getDay() === 0;
}

export function sameMonth(a: string, b: string): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

/** Move the calendar cursor one step in the given view (day view skips Sundays). */
export function shiftCursor(view: CalendarView, cursor: string, dir: 1 | -1): string {
  if (view === "day") {
    const next = addDaysISO(cursor, dir);
    return isSunday(next) ? addDaysISO(next, dir) : next;
  }
  if (view === "month") {
    const d = toDate(cursor);
    return todayISO(new Date(d.getFullYear(), d.getMonth() + dir, 1));
  }
  return addDaysISO(cursor, 7 * dir);
}

/** Key that changes whenever the visible range changes (drives transitions). */
export function rangeKey(view: CalendarView, cursor: string): string {
  if (view === "day") return cursor;
  if (view === "month") return cursor.slice(0, 7);
  return startOfWeekISO(cursor);
}

function dayParts(iso: string) {
  const d = toDate(iso);
  return { day: d.getDate(), month: d.getMonth(), year: d.getFullYear(), weekday: d.getDay() };
}

/** "November 2026" · "23 – 28 Nov 2026" · "Monday, 23 November" */
export function formatRangeTitle(view: CalendarView, cursor: string, today = todayISO()): string {
  const c = dayParts(cursor);
  if (view === "month") return `${MONTHS_LONG[c.month]} ${c.year}`;
  if (view === "day") {
    const yearSuffix = c.year !== dayParts(today).year ? ` ${c.year}` : "";
    return `${WEEKDAYS_LONG[c.weekday]}, ${c.day} ${MONTHS_LONG[c.month]}${yearSuffix}`;
  }
  const start = startOfWeekISO(cursor);
  const s = dayParts(start);
  const e = dayParts(addDaysISO(start, 5)); // Mon–Sat (Sunday closed)
  if (s.year !== e.year) return `${s.day} ${MONTHS_SHORT[s.month]} ${s.year} – ${e.day} ${MONTHS_SHORT[e.month]} ${e.year}`;
  if (s.month !== e.month) return `${s.day} ${MONTHS_SHORT[s.month]} – ${e.day} ${MONTHS_SHORT[e.month]} ${e.year}`;
  return `${s.day} – ${e.day} ${MONTHS_SHORT[s.month]} ${s.year}`;
}

/** "Thursday, 26 November" */
export function formatLongDate(iso: string): string {
  const p = dayParts(iso);
  return `${WEEKDAYS_LONG[p.weekday]}, ${p.day} ${MONTHS_LONG[p.month]}`;
}

/** "Today" / "Tomorrow" / "Yesterday", else null. */
export function relativeDayLabel(iso: string, today = todayISO()): string | null {
  if (iso === today) return "Today";
  if (iso === addDaysISO(today, 1)) return "Tomorrow";
  if (iso === addDaysISO(today, -1)) return "Yesterday";
  return null;
}

/* ---------------------------------------------------------------- time */

/** "4:30 – 5:00 PM" (shared suffix collapsed) or "11:30 AM – 12:15 PM". */
export function formatTimeRange(time: string, duration: number): string {
  const start = formatTime12(time);
  const end = formatTime12(minutesToTime(timeToMinutes(time) + duration));
  const sSuffix = start.slice(-2);
  const eSuffix = end.slice(-2);
  if (sSuffix === eSuffix) return `${start.slice(0, -3)} – ${end}`;
  return `${start} – ${end}`;
}

/** 30 → "30 min", 60 → "1 hr", 90 → "1 hr 30 min" */
export function formatDuration(mins: number): string {
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

export function nowMinutes(now: Date = new Date()): number {
  return now.getHours() * 60 + now.getMinutes();
}

/** True if the slot start is in the past. */
export function isPastSlot(date: string, time: string, now: Date = new Date()): boolean {
  const today = todayISO(now);
  if (date < today) return true;
  return date === today && timeToMinutes(time) < nowMinutes(now);
}

/** First date ≥ `from` that the clinic is open and still has time left. */
export function nextOpenDate(from: string = todayISO(), now: Date = new Date()): string {
  for (let i = 0; i < 14; i++) {
    const date = addDaysISO(from, i);
    const hours = clinicHoursFor(date);
    if (!hours) continue;
    if (date === todayISO(now) && nowMinutes(now) > hours.close - 30) continue;
    return date;
  }
  return from;
}

/* --------------------------------------------------------------- slots */

export interface SlotInfo {
  time: string;
  minutes: number;
  past: boolean;
  conflict?: Appointment;
}

/** Every 15-minute start time on `date` that fits `duration` inside clinic hours. */
export function daySlots(
  appointments: readonly Appointment[],
  date: string,
  duration: number,
  dermatologistId: ID | undefined,
  excludeId?: ID,
  now: Date = new Date(),
): SlotInfo[] {
  const hours = clinicHoursFor(date);
  if (!hours) return [];
  const today = todayISO(now);
  const nowMin = nowMinutes(now);
  const out: SlotInfo[] = [];
  for (let t = hours.open; t + duration <= hours.close; t += SLOT_STEP) {
    const time = minutesToTime(t);
    out.push({
      time,
      minutes: t,
      past: date < today || (date === today && t < nowMin),
      conflict: dermatologistId ? findConflictIn(appointments, date, time, duration, dermatologistId, excludeId) : undefined,
    });
  }
  return out;
}

export interface SlotRef {
  date: string;
  time: string;
}

/**
 * Next available start times for a dermatologist + duration, skipping Sundays,
 * past times and taken slots. Spreads picks out (≤ perDay per day, spaced by the
 * duration) so the suggestions feel like real choices rather than 6 adjacent slots.
 */
export function nextAvailableSlots(opts: {
  isTaken: (date: string, time: string) => boolean;
  duration: number;
  limit?: number;
  perDay?: number;
  maxDays?: number;
  exclude?: SlotRef;
  now?: Date;
}): SlotRef[] {
  const { isTaken, duration, limit = 6, perDay = 3, maxDays = 30, exclude } = opts;
  const now = opts.now ?? new Date();
  const today = todayISO(now);
  const nowMin = nowMinutes(now);
  const gap = Math.max(duration, 30);
  const out: SlotRef[] = [];
  for (let i = 0; i < maxDays && out.length < limit; i++) {
    const date = addDaysISO(today, i);
    const hours = clinicHoursFor(date);
    if (!hours) continue;
    let picked = 0;
    let t = hours.open;
    while (t + duration <= hours.close && out.length < limit && picked < perDay) {
      const time = minutesToTime(t);
      const skip =
        (date === today && t <= nowMin) || (exclude && exclude.date === date && exclude.time === time) || isTaken(date, time);
      if (skip) {
        t += SLOT_STEP;
        continue;
      }
      out.push({ date, time });
      picked++;
      t += gap;
    }
  }
  return out;
}

/* ---------------------------------------------------------------- fees */

/** Suggested consultation fee for a type + treatment (INR). */
export function suggestedFee(type: AppointmentType, treatment: Service, consultationFee: number): number {
  switch (type) {
    case "First Consultation":
    case "Skin Assessment":
    case "Hair Consultation":
      return consultationFee;
    case "Follow-up Consultation":
      return 300;
    case "Treatment Review":
      return 500;
    case "Cosmetic Procedure":
    case "Laser Session":
      return SERVICE_PRICE[treatment];
  }
}

/* --------------------------------------------------------------- lanes */

export interface LaneInfo {
  lane: number;
  lanes: number;
}

/** Side-by-side placement for overlapping events within one column. */
export function layoutLanes(items: readonly Appointment[]): Map<ID, LaneInfo> {
  const sorted = [...items].sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time) || b.duration - a.duration);
  const out = new Map<ID, LaneInfo>();
  let cluster: Array<{ id: ID; lane: number }> = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const c of cluster) out.set(c.id, { lane: c.lane, lanes: laneEnds.length });
    cluster = [];
    laneEnds = [];
  };
  for (const a of sorted) {
    const s = timeToMinutes(a.time);
    const e = s + Math.max(SLOT_STEP, a.duration);
    if (cluster.length && s >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= s);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(e);
    } else {
      laneEnds[lane] = e;
    }
    cluster.push({ id: a.id, lane });
    clusterEnd = cluster.length === 1 ? e : Math.max(clusterEnd, e);
  }
  flush();
  return out;
}

/* -------------------------------------------------------------- people */

export function dermTone(derms: readonly Dermatologist[], id: ID | undefined): Tone {
  return derms.find((d) => d.id === id)?.tone ?? "teal";
}

/** "Dr Kavya Menon" → "Dr Kavya" */
export function shortDermName(name: string): string {
  const parts = name.split(/\s+/);
  return parts.length > 2 ? parts.slice(0, 2).join(" ") : name;
}
