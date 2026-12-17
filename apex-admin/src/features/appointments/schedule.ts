/* =====================================================================
   Scheduling helpers shared by the calendar, the booking modal and the
   request review. Pure functions only (no React).
   - Clinic time zone is Asia/Kolkata (fixed +05:30, no DST). Timestamps
     from the DB are converted with explicit offsets, never browser-local.
   - Calendar dates are "YYYY-MM-DD" strings; minutes are minutes after
     midnight in clinic time.
   ===================================================================== */
import type { AppointmentStatus, AppointmentType, PreferredTimeWindow, WeekdayKey, WeeklyHours } from "@/data/db";
import { addDaysISO, minutesToTime, MONTHS_LONG, MONTHS_SHORT, startOfWeekISO, timeToMinutes, toDate, WEEKDAYS_LONG } from "@/lib/dates";
import { formatTime12, hashString } from "@/lib/utils";

export type CalendarView = "day" | "week" | "month" | "list";
export const CALENDAR_VIEWS: readonly CalendarView[] = ["day", "week", "month", "list"];

/* ------------------------------------------------------------ clinic time */

const IST_OFFSET_MS = 330 * 60_000;
const pad2 = (n: number) => String(n).padStart(2, "0");

/** Clinic-local calendar date and minutes of a timestamp. */
export function istParts(input: string | number | Date): { date: string; minutes: number } {
  const d = new Date(new Date(input).getTime() + IST_OFFSET_MS);
  return {
    date: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`,
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}
export const istDate = (iso: string) => istParts(iso).date;
export const istTime = (iso: string) => minutesToTime(istParts(iso).minutes);
export const istToday = (now: Date = new Date()) => istParts(now).date;
export const istNowMinutes = (now: Date = new Date()) => istParts(now).minutes;

/** Clinic date + "HH:mm" → ISO timestamp. */
export function istISO(date: string, time: string): string {
  return new Date(`${date}T${time}:00+05:30`).toISOString();
}
export function addMinutesISO(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();
}
export function minutesBetween(startIso: string, endIso: string): number {
  return Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60_000);
}

/* ------------------------------------------------------------- calendar */

/** Mon … Sun of the week containing `iso`. */
export function weekDates(iso: string): string[] {
  const start = startOfWeekISO(iso);
  return Array.from({ length: 7 }, (_, i) => addDaysISO(start, i));
}

/** 6 × 7 Monday-first grid covering the month of `iso`. */
export function monthGridDates(iso: string): string[] {
  const d = toDate(iso);
  const first = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`;
  const start = startOfWeekISO(first);
  return Array.from({ length: 42 }, (_, i) => addDaysISO(start, i));
}

export function sameMonth(a: string, b: string): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

export function shiftCursor(view: CalendarView, cursor: string, dir: 1 | -1): string {
  if (view === "day") return addDaysISO(cursor, dir);
  if (view === "month") {
    const d = toDate(cursor);
    const m = new Date(d.getFullYear(), d.getMonth() + dir, 1);
    return `${m.getFullYear()}-${pad2(m.getMonth() + 1)}-01`;
  }
  return addDaysISO(cursor, 7 * dir);
}

/** Visible date range for a view: [from, to] inclusive. */
export function viewRange(view: CalendarView, cursor: string): { from: string; to: string; dates: string[] } {
  const dates = view === "month" ? monthGridDates(cursor) : view === "day" ? [cursor] : weekDates(cursor);
  return { from: dates[0], to: dates[dates.length - 1], dates };
}

export function rangeKey(view: CalendarView, cursor: string): string {
  if (view === "day") return cursor;
  if (view === "month") return cursor.slice(0, 7);
  return startOfWeekISO(cursor);
}

function dayParts(iso: string) {
  const d = toDate(iso);
  return { day: d.getDate(), month: d.getMonth(), year: d.getFullYear(), weekday: d.getDay() };
}

/** "November 2026" · "21 – 27 Dec 2026" · "Monday, 23 November" */
export function formatRangeTitle(view: CalendarView, cursor: string, today: string): string {
  const c = dayParts(cursor);
  if (view === "month") return `${MONTHS_LONG[c.month]} ${c.year}`;
  if (view === "day") {
    const yearSuffix = c.year !== dayParts(today).year ? ` ${c.year}` : "";
    return `${WEEKDAYS_LONG[c.weekday]}, ${c.day} ${MONTHS_LONG[c.month]}${yearSuffix}`;
  }
  const start = startOfWeekISO(cursor);
  const s = dayParts(start);
  const e = dayParts(addDaysISO(start, 6));
  if (s.year !== e.year) return `${s.day} ${MONTHS_SHORT[s.month]} ${s.year} – ${e.day} ${MONTHS_SHORT[e.month]} ${e.year}`;
  if (s.month !== e.month) return `${s.day} ${MONTHS_SHORT[s.month]} – ${e.day} ${MONTHS_SHORT[e.month]} ${e.year}`;
  return `${s.day} – ${e.day} ${MONTHS_SHORT[s.month]} ${s.year}`;
}

/** "Thursday, 26 November" */
export function formatLongDate(iso: string): string {
  const p = dayParts(iso);
  return `${WEEKDAYS_LONG[p.weekday]}, ${p.day} ${MONTHS_LONG[p.month]}`;
}

export function relativeDayLabel(iso: string, today: string): string | null {
  if (iso === today) return "Today";
  if (iso === addDaysISO(today, 1)) return "Tomorrow";
  if (iso === addDaysISO(today, -1)) return "Yesterday";
  return null;
}

/* ----------------------------------------------------------------- time */

/** "4:30 – 5:00 PM" (shared suffix collapsed) or "11:30 AM – 12:15 PM". */
export function formatTimeRange(startMin: number, duration: number): string {
  const start = formatTime12(minutesToTime(startMin));
  const end = formatTime12(minutesToTime(startMin + duration));
  if (start.slice(-2) === end.slice(-2)) return `${start.slice(0, -3)} – ${end}`;
  return `${start} – ${end}`;
}

/** Time range of a stored appointment in clinic time. */
export function formatApptRange(startsAt: string, endsAt: string): string {
  return formatTimeRange(istParts(startsAt).minutes, minutesBetween(startsAt, endsAt));
}

/** "2:30 PM" for a timestamp in clinic time. */
export function formatApptTime(iso: string): string {
  return formatTime12(istTime(iso));
}

/** 30 → "30 min", 60 → "1 hr", 90 → "1 hr 30 min" */
export function formatDuration(mins: number): string {
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

/* --------------------------------------------------------- clinic hours */

const DAY_KEYS: WeekdayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export interface MinuteRange {
  start: number;
  end: number;
}

export interface LeavePeriod {
  staffId: string;
  /** inclusive */
  from: string;
  /** exclusive */
  to: string;
  reason: string | null;
}

export interface AvailabilityWindow {
  staffId: string;
  /** ISO weekday 1 = Monday … 7 = Sunday */
  weekday: number;
  start: number;
  end: number;
}

/** Everything needed to decide whether a slot is bookable, mirroring assert_bookable() in the DB. */
export interface ScheduleContext {
  weekly: WeeklyHours | null;
  slotMinutes: number;
  defaultFee: number;
  holidays: Map<string, string>;
  leave: LeavePeriod[];
  availability: AvailabilityWindow[];
}

export function isoWeekday(date: string): number {
  const d = toDate(date).getDay();
  return d === 0 ? 7 : d;
}

/** Clinic opening ranges for a date (ignores holidays). */
export function clinicRanges(weekly: WeeklyHours | null, date: string): MinuteRange[] {
  if (!weekly) return [];
  const key = DAY_KEYS[toDate(date).getDay()];
  return (weekly[key] ?? [])
    .map(([s, e]) => ({ start: timeToMinutes(s), end: e === "24:00" ? 1440 : timeToMinutes(e) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);
}

/** Parse a Postgres daterange literal "[2026-12-24,2026-12-27)" into [from, to). */
export function parseDateRange(lit: string): { from: string; to: string } | null {
  const m = /^([[(])\s*"?(\d{4}-\d{2}-\d{2})?"?\s*,\s*"?(\d{4}-\d{2}-\d{2})?"?\s*([\])])$/.exec(lit.trim());
  if (!m) return null;
  const from = m[2] ? (m[1] === "[" ? m[2] : addDaysISO(m[2], 1)) : "0000-01-01";
  const to = m[3] ? (m[4] === ")" ? m[3] : addDaysISO(m[3], 1)) : "9999-12-31";
  return { from, to };
}

export interface DayAvailability {
  closed: boolean;
  /** Why the day is closed for this person (holiday, leave, clinic closed, not working). */
  reason?: string;
  ranges: MinuteRange[];
}

function intersect(a: MinuteRange[], b: MinuteRange[]): MinuteRange[] {
  const out: MinuteRange[] = [];
  for (const x of a)
    for (const y of b) {
      const start = Math.max(x.start, y.start);
      const end = Math.min(x.end, y.end);
      if (end > start) out.push({ start, end });
    }
  return out.sort((p, q) => p.start - q.start);
}

/** Bookable ranges for a day, optionally for one dermatologist (availability + leave). */
export function dayAvailability(ctx: ScheduleContext, date: string, dermatologistId?: string | null): DayAvailability {
  const holiday = ctx.holidays.get(date);
  if (holiday !== undefined) return { closed: true, reason: holiday ? `Holiday: ${holiday}` : "Clinic holiday", ranges: [] };
  const clinic = clinicRanges(ctx.weekly, date);
  if (!clinic.length) return { closed: true, reason: "Clinic closed", ranges: [] };
  if (!dermatologistId) return { closed: false, ranges: clinic };
  const leave = ctx.leave.find((l) => l.staffId === dermatologistId && l.from <= date && date < l.to);
  if (leave) return { closed: true, reason: leave.reason ? `On leave: ${leave.reason}` : "On leave", ranges: [] };
  const rows = ctx.availability.filter((a) => a.staffId === dermatologistId);
  if (!rows.length) return { closed: false, ranges: clinic };
  const wd = isoWeekday(date);
  const ranges = intersect(
    clinic,
    rows.filter((r) => r.weekday === wd).map((r) => ({ start: r.start, end: r.end })),
  );
  return ranges.length ? { closed: false, ranges } : { closed: true, reason: `Not available on ${WEEKDAYS_LONG[toDate(date).getDay()]}s`, ranges: [] };
}

/** Earliest open / latest close across the week, rounded to whole hours (calendar grid bounds). */
export function gridBounds(weekly: WeeklyHours | null): { start: number; end: number } {
  let start = Infinity;
  let end = -Infinity;
  if (weekly) {
    for (const key of DAY_KEYS)
      for (const [s, e] of weekly[key] ?? []) {
        start = Math.min(start, timeToMinutes(s));
        end = Math.max(end, e === "24:00" ? 1440 : timeToMinutes(e));
      }
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return { start: 9 * 60, end: 21 * 60 };
  return { start: Math.floor(start / 60) * 60, end: Math.min(1440, Math.ceil(end / 60) * 60) };
}

/* ---------------------------------------------------------------- slots */

/** Statuses that hold a slot (match the DB exclusion constraint). */
export const SLOT_HOLDING: readonly AppointmentStatus[] = ["requested", "confirmed", "checked_in", "in_consultation", "completed"];

export interface Booking {
  id: string;
  date: string;
  start: number;
  end: number;
  status: AppointmentStatus;
  label: string;
}

export type SlotState = "free" | "booked" | "past";

export interface Slot {
  start: number;
  time: string;
  state: SlotState;
  conflict?: Booking;
}

export function overlapping(bookings: readonly Booking[], date: string, start: number, end: number, excludeId?: string): Booking | undefined {
  return bookings.find((b) => b.id !== excludeId && b.date === date && SLOT_HOLDING.includes(b.status) && b.start < end && start < b.end);
}

/** All start times on `date` that fit `duration` inside the bookable ranges, with their state. */
export function computeSlots(opts: {
  ctx: ScheduleContext;
  date: string;
  dermatologistId: string | null;
  duration: number;
  bookings: readonly Booking[];
  excludeId?: string;
  now?: Date;
}): { closed?: string; slots: Slot[] } {
  const { ctx, date, dermatologistId, duration, bookings, excludeId } = opts;
  const av = dayAvailability(ctx, date, dermatologistId);
  if (av.closed) return { closed: av.reason, slots: [] };
  const now = opts.now ?? new Date();
  const today = istToday(now);
  const nowMin = istNowMinutes(now);
  const step = Math.max(5, ctx.slotMinutes || 15);
  const slots: Slot[] = [];
  for (const r of av.ranges) {
    for (let t = r.start; t + duration <= r.end; t += step) {
      const past = date < today || (date === today && t + step <= nowMin);
      const conflict = dermatologistId ? overlapping(bookings, date, t, t + duration, excludeId) : undefined;
      slots.push({ start: t, time: minutesToTime(t), state: past ? "past" : conflict ? "booked" : "free", conflict });
    }
  }
  return { slots };
}

/* --------------------------------------------------------------- lanes */

export interface LaneInfo {
  lane: number;
  lanes: number;
}

/** Side-by-side placement for overlapping events within one column. */
export function layoutLanes(items: ReadonlyArray<{ id: string; start: number; end: number }>): Map<string, LaneInfo> {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = new Map<string, LaneInfo>();
  let cluster: Array<{ id: string; lane: number }> = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const c of cluster) out.set(c.id, { lane: c.lane, lanes: laneEnds.length });
    cluster = [];
    laneEnds = [];
  };
  for (const a of sorted) {
    const s = a.start;
    const e = Math.max(a.end, s + 10);
    if (cluster.length && s >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= s);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(e);
    } else laneEnds[lane] = e;
    cluster.push({ id: a.id, lane });
    clusterEnd = cluster.length === 1 ? e : Math.max(clusterEnd, e);
  }
  flush();
  return out;
}

/* ------------------------------------------------------- labels & tones */

export const APPOINTMENT_TYPES: readonly AppointmentType[] = [
  "first_consultation",
  "follow_up",
  "skin_assessment",
  "hair_consultation",
  "cosmetic_procedure",
  "laser_session",
  "treatment_review",
];

export const APPOINTMENT_TYPE_LABEL: Record<AppointmentType, string> = {
  first_consultation: "First consultation",
  follow_up: "Follow-up",
  skin_assessment: "Skin assessment",
  hair_consultation: "Hair consultation",
  cosmetic_procedure: "Cosmetic procedure",
  laser_session: "Laser session",
  treatment_review: "Treatment review",
};

export const APPOINTMENT_STATUSES: readonly AppointmentStatus[] = [
  "requested",
  "confirmed",
  "checked_in",
  "in_consultation",
  "completed",
  "cancelled",
  "rejected",
  "no_show",
];

export const APPOINTMENT_STATUS_LABEL: Record<AppointmentStatus, string> = {
  requested: "Requested",
  confirmed: "Confirmed",
  checked_in: "Checked in",
  in_consultation: "In consultation",
  completed: "Completed",
  cancelled: "Cancelled",
  rejected: "Rejected",
  no_show: "No-show",
};

export type StatusTone = "neutral" | "teal" | "sage" | "champagne" | "navy" | "rose" | "amber" | "sky" | "violet";

export const APPOINTMENT_STATUS_TONE: Record<AppointmentStatus, StatusTone> = {
  requested: "amber",
  confirmed: "teal",
  checked_in: "violet",
  in_consultation: "sky",
  completed: "sage",
  cancelled: "neutral",
  rejected: "neutral",
  no_show: "rose",
};

/** Legal transitions (mirror of appointment_transition_allowed() in the DB). */
export const NEXT_STATUSES: Record<AppointmentStatus, AppointmentStatus[]> = {
  requested: ["confirmed", "rejected", "cancelled"],
  confirmed: ["checked_in", "cancelled", "no_show"],
  checked_in: ["in_consultation", "completed", "cancelled"],
  in_consultation: ["completed"],
  completed: [],
  cancelled: [],
  rejected: [],
  no_show: [],
};

export const isInactiveStatus = (s: AppointmentStatus) => s === "cancelled" || s === "rejected" || s === "no_show";

/** "11 AM – 1 PM" → minute range, for highlighting a request's preferred window. */
export function preferredWindowRange(w: PreferredTimeWindow | null | undefined): MinuteRange | null {
  switch (w) {
    case "11 AM – 1 PM":
      return { start: 660, end: 780 };
    case "1 PM – 4 PM":
      return { start: 780, end: 960 };
    case "4 PM – 7 PM":
      return { start: 960, end: 1140 };
    case "7 PM – 9 PM":
      return { start: 1140, end: 1260 };
    default:
      return null;
  }
}

export interface ToneClasses {
  bg: string;
  border: string;
  text: string;
  dot: string;
  soft: string;
}

/** Calendar colours for staff_directory.calendar_tone (free text in the DB; unknown tones get a stable fallback). */
export const TONES: Record<string, ToneClasses> = {
  teal: { bg: "bg-brand-50", border: "border-brand-500", text: "text-brand-800", dot: "bg-brand-500", soft: "bg-brand-100" },
  sage: { bg: "bg-sage-50", border: "border-sage-500", text: "text-sage-700", dot: "bg-sage-500", soft: "bg-sage-100" },
  champagne: { bg: "bg-champagne-50", border: "border-champagne-500", text: "text-champagne-700", dot: "bg-champagne-500", soft: "bg-champagne-100" },
  navy: { bg: "bg-indigo-50", border: "border-navy-600", text: "text-navy-700", dot: "bg-navy-600", soft: "bg-indigo-100" },
  rose: { bg: "bg-rose-50", border: "border-rose-400", text: "text-rose-700", dot: "bg-rose-400", soft: "bg-rose-100" },
  sky: { bg: "bg-sky-50", border: "border-sky-500", text: "text-sky-800", dot: "bg-sky-500", soft: "bg-sky-100" },
  violet: { bg: "bg-violet-50", border: "border-violet-500", text: "text-violet-800", dot: "bg-violet-500", soft: "bg-violet-100" },
  amber: { bg: "bg-amber-50", border: "border-amber-500", text: "text-amber-800", dot: "bg-amber-500", soft: "bg-amber-100" },
};
const TONE_ORDER = ["teal", "navy", "champagne", "sage", "sky", "rose", "violet", "amber"];
const NEUTRAL_TONE: ToneClasses = { bg: "bg-muted", border: "border-ink-300", text: "text-ink-700", dot: "bg-ink-400", soft: "bg-ink-100" };

export function toneFor(tone: string | null | undefined, id: string | null | undefined): ToneClasses {
  if (tone && TONES[tone]) return TONES[tone];
  if (!id) return NEUTRAL_TONE;
  return TONES[TONE_ORDER[hashString(id) % TONE_ORDER.length]];
}

/** "Dr Anjali Mehta" style display without doubling the prefix. */
export function doctorName(name: string | null | undefined): string {
  if (!name) return "Unassigned";
  return /^dr\.?\s/i.test(name) ? name.replace(/^dr\.?\s+/i, "Dr ") : `Dr ${name}`;
}
