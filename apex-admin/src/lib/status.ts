/* Shared colour vocabulary, plus the status label/tone maps used by more than one module. */
import type { AppointmentStatus, EnquiryKind, InvoiceStatus, PatientPackageStatus } from "@/data/db";

export type BadgeTone = "neutral" | "teal" | "sage" | "champagne" | "navy" | "rose" | "amber" | "sky" | "violet";

/* ---------------------------------------------------------------- statuses (one source of truth) */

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
export const APPOINTMENT_STATUS_TONE: Record<AppointmentStatus, BadgeTone> = {
  requested: "amber",
  confirmed: "teal",
  checked_in: "violet",
  in_consultation: "sky",
  completed: "sage",
  cancelled: "neutral",
  rejected: "neutral",
  no_show: "rose",
};

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  draft: "Draft",
  issued: "Unpaid",
  partially_paid: "Part paid",
  paid: "Paid",
  void: "Void",
  refunded: "Refunded",
};
export const INVOICE_STATUS_TONE: Record<InvoiceStatus, BadgeTone> = {
  draft: "neutral",
  issued: "amber",
  partially_paid: "champagne",
  paid: "sage",
  void: "neutral",
  refunded: "violet",
};

/** leads.enquiry_kind. Only questions get a badge; appointment requests are the default. */
export const ENQUIRY_KIND_LABEL: Record<EnquiryKind, string> = { appointment: "Appointment request", question: "Question" };
export const ENQUIRY_KIND_TONE: Record<EnquiryKind, BadgeTone> = { appointment: "amber", question: "violet" };

export const PACKAGE_STATUS_LABEL: Record<PatientPackageStatus, string> = { active: "Active", completed: "Completed", expired: "Expired", cancelled: "Cancelled" };
export const PACKAGE_STATUS_TONE: Record<PatientPackageStatus, BadgeTone> = { active: "teal", completed: "sage", expired: "rose", cancelled: "neutral" };

/** Calendar tones a dermatologist can pick (staff.calendar_tone). */
export type Tone = "teal" | "sage" | "champagne" | "navy" | "rose" | "sky";
export const TONES: readonly Tone[] = ["teal", "sage", "champagne", "navy", "rose", "sky"] as const;

/** Narrow a stored calendar_tone (free text in the DB) to a known tone. */
export function toTone(value: string | null | undefined): Tone {
  return (TONES as readonly string[]).includes(value ?? "") ? (value as Tone) : "teal";
}

/** Calendar/event colour classes for a dermatologist tone. */
export const TONE_CLASSES: Record<Tone, { bg: string; border: string; text: string; dot: string; soft: string }> = {
  teal: { bg: "bg-brand-50", border: "border-brand-500", text: "text-brand-800", dot: "bg-brand-500", soft: "bg-brand-100" },
  sage: { bg: "bg-sage-50", border: "border-sage-500", text: "text-sage-700", dot: "bg-sage-500", soft: "bg-sage-100" },
  champagne: { bg: "bg-champagne-50", border: "border-champagne-500", text: "text-champagne-700", dot: "bg-champagne-500", soft: "bg-champagne-100" },
  navy: { bg: "bg-indigo-50", border: "border-navy-600", text: "text-navy-700", dot: "bg-navy-600", soft: "bg-indigo-100" },
  rose: { bg: "bg-rose-50", border: "border-rose-400", text: "text-rose-700", dot: "bg-rose-400", soft: "bg-rose-100" },
  sky: { bg: "bg-sky-50", border: "border-sky-500", text: "text-sky-800", dot: "bg-sky-500", soft: "bg-sky-100" },
};

/** Chart palette (hex), ordered for categorical series. */
export const CHART = {
  teal: "#0f9f8f",
  tealLight: "#5fd0bf",
  navy: "#1e2f66",
  sage: "#7f9c87",
  champagne: "#cfac72",
  rose: "#e48a9a",
  sky: "#5aa9d6",
  violet: "#8b7fd1",
  grid: "#efede7",
  ink: "#64748b",
  series: ["#0f9f8f", "#1e2f66", "#cfac72", "#7f9c87", "#5aa9d6", "#e48a9a", "#8b7fd1", "#94a3b8"],
} as const;
