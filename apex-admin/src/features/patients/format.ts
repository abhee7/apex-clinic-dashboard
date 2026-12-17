import type {
  AppointmentStatus,
  AppointmentType,
  DocumentCategory,
  Gender,
  InvoiceStatus,
  LeadSource,
  PatientPackageStatus,
  PatientStatus,
} from "@/data/db";

/*
 * Labels, tones and clinic-time formatting shared by the patients, consultations and
 * prescriptions modules. Clinic time zone is Asia/Kolkata; timestamps are rendered there.
 */

export type Tone = "neutral" | "teal" | "sage" | "champagne" | "navy" | "rose" | "amber" | "sky" | "violet";

export const CLINIC_TZ = "Asia/Kolkata";

export const GENDER_LABEL: Record<Gender, string> = {
  female: "Female",
  male: "Male",
  other: "Other",
  prefer_not_to_say: "Prefer not to say",
};
export const GENDERS = Object.keys(GENDER_LABEL) as Gender[];

export const SOURCE_LABEL: Record<LeadSource, string> = {
  website: "Website",
  walk_in: "Walk-in",
  phone: "Phone",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  referral: "Referral",
  manual: "Manual",
};
/** Sources staff can pick when registering a patient ('website' is set by the public form only). */
export const STAFF_SOURCES: LeadSource[] = ["walk_in", "phone", "whatsapp", "instagram", "referral", "manual"];

export const PATIENT_STATUS_LABEL: Record<PatientStatus, string> = { active: "Active", inactive: "Inactive", merged: "Merged" };
export const PATIENT_STATUS_TONE: Record<PatientStatus, Tone> = { active: "sage", inactive: "neutral", merged: "violet" };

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
export const APPOINTMENT_STATUS_TONE: Record<AppointmentStatus, Tone> = {
  requested: "amber",
  confirmed: "teal",
  checked_in: "violet",
  in_consultation: "navy",
  completed: "sage",
  cancelled: "neutral",
  rejected: "neutral",
  no_show: "rose",
};

export const APPOINTMENT_TYPE_LABEL: Record<AppointmentType, string> = {
  first_consultation: "First consultation",
  follow_up: "Follow-up",
  skin_assessment: "Skin assessment",
  hair_consultation: "Hair consultation",
  cosmetic_procedure: "Cosmetic procedure",
  laser_session: "Laser session",
  treatment_review: "Treatment review",
};

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  draft: "Draft",
  issued: "Issued",
  partially_paid: "Part paid",
  paid: "Paid",
  void: "Void",
  refunded: "Refunded",
};
export const INVOICE_STATUS_TONE: Record<InvoiceStatus, Tone> = {
  draft: "neutral",
  issued: "amber",
  partially_paid: "champagne",
  paid: "sage",
  void: "neutral",
  refunded: "violet",
};

export const PACKAGE_STATUS_LABEL: Record<PatientPackageStatus, string> = {
  active: "Active",
  completed: "Completed",
  expired: "Expired",
  cancelled: "Cancelled",
};
export const PACKAGE_STATUS_TONE: Record<PatientPackageStatus, Tone> = {
  active: "teal",
  completed: "sage",
  expired: "rose",
  cancelled: "neutral",
};

export const DOCUMENT_CATEGORY_LABEL: Record<DocumentCategory, string> = {
  consent: "Consent form",
  id_proof: "ID proof",
  lab_report: "Lab report",
  referral: "Referral letter",
  other: "Other (clinical)",
};
export const DOCUMENT_CATEGORIES = Object.keys(DOCUMENT_CATEGORY_LABEL) as DocumentCategory[];

/* ------------------------------------------------------------------ time */

const dateFmt = new Intl.DateTimeFormat("en-IN", { timeZone: CLINIC_TZ, day: "numeric", month: "short", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("en-IN", {
  timeZone: CLINIC_TZ,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const timeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: CLINIC_TZ, hour: "numeric", minute: "2-digit", hour12: true });
const weekdayFmt = new Intl.DateTimeFormat("en-IN", { timeZone: CLINIC_TZ, weekday: "short", day: "numeric", month: "short" });
const isoDayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: CLINIC_TZ, year: "numeric", month: "2-digit", day: "2-digit" });

function valid(d: Date) {
  return !isNaN(d.getTime());
}
/** "YYYY-MM-DD" (calendar date) is shown as-is; timestamps are converted to clinic time. */
function parse(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00+05:30`) : new Date(value);
}

/** "23 Nov 2026" */
export function clinicDate(value: string | null | undefined) {
  if (!value) return "—";
  const d = parse(value);
  return valid(d) ? dateFmt.format(d) : "—";
}
/** "23 Nov 2026, 4:30 pm" */
export function clinicDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  return valid(d) ? dateTimeFmt.format(d) : "—";
}
/** "4:30 pm" */
export function clinicTime(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  return valid(d) ? timeFmt.format(d) : "—";
}
/** "Mon, 23 Nov" */
export function clinicWeekday(value: string | null | undefined) {
  if (!value) return "—";
  const d = parse(value);
  return valid(d) ? weekdayFmt.format(d) : "—";
}
/** Today's clinic date "YYYY-MM-DD". */
export function clinicToday(now = new Date()) {
  return isoDayFmt.format(now);
}
/** Clinic calendar date "YYYY-MM-DD" of a timestamp. */
export function clinicDayOf(iso: string) {
  return isoDayFmt.format(new Date(iso));
}
/** Shift a "YYYY-MM-DD" by n days. */
export function shiftDay(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* ---------------------------------------------------------------- people */

/** Whole years from a date of birth to today's clinic date. */
export function ageFromDob(dob: string, today = clinicToday()) {
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  if (!y || !ty) return null;
  let age = ty - y;
  if (tm < m || (tm === m && td < d)) age--;
  return age >= 0 && age <= 130 ? age : null;
}

export function patientAge(p: { date_of_birth: string | null; age_years: number | null }) {
  if (p.date_of_birth) return ageFromDob(p.date_of_birth);
  return p.age_years ?? null;
}

/** "34 y · Female" (parts omitted when unknown). */
export function ageGender(p: { date_of_birth: string | null; age_years: number | null; gender: Gender | null }) {
  const age = patientAge(p);
  const parts = [age != null ? `${age} y` : null, p.gender ? GENDER_LABEL[p.gender] : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}

/** "+91 98000 12345" from "+919800012345". */
export function formatE164(phone: string | null | undefined) {
  if (!phone) return "—";
  const d = phone.replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : phone;
}

/** Strip characters with meaning inside PostgREST or()/ilike filters. */
export function safeSearchTerm(q: string) {
  return q.replace(/[%_,().*\\:"']/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
