import type { StaffRole, WeekdayKey } from "@/data/db";
import { ROLE_LABEL } from "@/lib/permissions";

/* Shared constants for Staff management and the Settings hours editor. */

export { ROLE_LABEL };

/** Badge tones (same values as the UI kit's Badge `tone`). */
export type Tone = "neutral" | "teal" | "sage" | "champagne" | "navy" | "rose" | "amber" | "sky" | "violet";

export const ROLES: StaffRole[] = ["owner", "admin", "dermatologist", "receptionist", "staff"];

export const ROLE_TONE: Record<StaffRole, Tone> = {
  owner: "champagne",
  admin: "navy",
  dermatologist: "teal",
  receptionist: "sky",
  staff: "neutral",
};

/** One-line summary of what each role can do (mirrors docs/production-design.md §4). */
export const ROLE_HELP: Record<StaffRole, string> = {
  owner: "Everything, including other owners. At least one active owner must remain.",
  admin: "Everything except changing owner accounts: staff, settings, billing, reports and the audit log.",
  dermatologist: "Consultations and prescriptions (own), patients, appointments; read-only billing and leads.",
  receptionist: "Leads, appointments, patients, billing and packages. No clinical notes, no voids or refunds.",
  staff: "Read-only access to the clinic's day, plus lead notes and stock consumption.",
};

/* ---------------------------------------------------------------- calendar tones */

export const CALENDAR_TONES = ["teal", "sage", "champagne", "navy", "rose", "sky"] as const;
export type CalendarTone = (typeof CALENDAR_TONES)[number];

export const TONE_SWATCH: Record<CalendarTone, { dot: string; soft: string; text: string; ring: string; label: string }> = {
  teal: { dot: "bg-brand-500", soft: "bg-brand-100", text: "text-brand-800", ring: "ring-brand-500", label: "Teal" },
  sage: { dot: "bg-sage-500", soft: "bg-sage-100", text: "text-sage-700", ring: "ring-sage-500", label: "Sage" },
  champagne: { dot: "bg-champagne-500", soft: "bg-champagne-100", text: "text-champagne-700", ring: "ring-champagne-500", label: "Champagne" },
  navy: { dot: "bg-navy-600", soft: "bg-indigo-100", text: "text-navy-700", ring: "ring-navy-600", label: "Navy" },
  rose: { dot: "bg-rose-400", soft: "bg-rose-100", text: "text-rose-700", ring: "ring-rose-400", label: "Rose" },
  sky: { dot: "bg-sky-500", soft: "bg-sky-100", text: "text-sky-800", ring: "ring-sky-500", label: "Sky" },
};

export function toneOf(v: string | null | undefined): CalendarTone | null {
  return v && (CALENDAR_TONES as readonly string[]).includes(v) ? (v as CalendarTone) : null;
}

/* ---------------------------------------------------------------- weekdays */

export interface DayDef {
  key: WeekdayKey;
  /** ISO weekday used by staff_availability (1 = Monday … 7 = Sunday) */
  iso: number;
  label: string;
  short: string;
}

export const DAYS: DayDef[] = [
  { key: "mon", iso: 1, label: "Monday", short: "Mon" },
  { key: "tue", iso: 2, label: "Tuesday", short: "Tue" },
  { key: "wed", iso: 3, label: "Wednesday", short: "Wed" },
  { key: "thu", iso: 4, label: "Thursday", short: "Thu" },
  { key: "fri", iso: 5, label: "Friday", short: "Fri" },
  { key: "sat", iso: 6, label: "Saturday", short: "Sat" },
  { key: "sun", iso: 7, label: "Sunday", short: "Sun" },
];

/** "12:00:00" → "12:00" */
export function hhmm(t: string) {
  return t.slice(0, 5);
}

/** Indian mobile → +91XXXXXXXXXX; returns null when empty, undefined when invalid. */
export function normaliseMobile(v: string): string | null | undefined {
  const t = v.trim();
  if (!t) return null;
  let d = t.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : undefined;
}

/** Date/time in clinic time, e.g. "17 Dec 2026, 4:05 pm". */
const dtFmt = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});
export function formatDateTimeIST(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : dtFmt.format(d);
}
