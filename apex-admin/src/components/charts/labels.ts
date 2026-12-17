/* Labels, tones and chart colours for database enums used by the Overview and Reports. */
import type { AppointmentStatus, AppointmentType, LeadSource, LeadStatus, PaymentMethod, ServiceCategory } from "@/data/db";
import type { BadgeTone } from "@/lib/status";
import { CHART } from "@/lib/status";

export const APPT_STATUS: Record<AppointmentStatus, { label: string; tone: BadgeTone }> = {
  requested: { label: "Requested", tone: "amber" },
  confirmed: { label: "Confirmed", tone: "teal" },
  checked_in: { label: "Checked in", tone: "violet" },
  in_consultation: { label: "In consultation", tone: "sky" },
  completed: { label: "Completed", tone: "sage" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  rejected: { label: "Rejected", tone: "neutral" },
  no_show: { label: "No-show", tone: "rose" },
};

export const APPT_STATUS_COLOR: Record<AppointmentStatus, string> = {
  requested: CHART.champagne,
  confirmed: CHART.tealLight,
  checked_in: CHART.violet,
  in_consultation: CHART.sky,
  completed: CHART.teal,
  cancelled: "#cbd5e1",
  rejected: "#94a3b8",
  no_show: CHART.rose,
};

export const APPT_TYPE: Record<AppointmentType, string> = {
  first_consultation: "First consultation",
  follow_up: "Follow-up",
  skin_assessment: "Skin assessment",
  hair_consultation: "Hair consultation",
  cosmetic_procedure: "Cosmetic procedure",
  laser_session: "Laser session",
  treatment_review: "Treatment review",
};

export const LEAD_STATUS: Record<LeadStatus, { label: string; tone: BadgeTone }> = {
  new: { label: "New", tone: "sky" },
  contacted: { label: "Contacted", tone: "violet" },
  interested: { label: "Interested", tone: "amber" },
  appointment_requested: { label: "Appointment requested", tone: "champagne" },
  appointment_scheduled: { label: "Appointment scheduled", tone: "teal" },
  converted: { label: "Converted", tone: "sage" },
  lost: { label: "Lost", tone: "neutral" },
};

export const LEAD_SOURCE: Record<LeadSource, { label: string; tone: BadgeTone; color: string }> = {
  website: { label: "Website", tone: "teal", color: CHART.teal },
  walk_in: { label: "Walk-in", tone: "champagne", color: CHART.champagne },
  phone: { label: "Phone", tone: "navy", color: CHART.navy },
  whatsapp: { label: "WhatsApp", tone: "sage", color: CHART.sage },
  instagram: { label: "Instagram", tone: "rose", color: CHART.rose },
  referral: { label: "Referral", tone: "violet", color: CHART.violet },
  manual: { label: "Manual", tone: "neutral", color: "#94a3b8" },
};

export const CATEGORY: Record<ServiceCategory | "unspecified", { label: string; color: string }> = {
  skin: { label: "Skin", color: CHART.teal },
  hair: { label: "Hair", color: CHART.champagne },
  cosmetic: { label: "Cosmetic", color: CHART.rose },
  laser: { label: "Laser", color: CHART.violet },
  unspecified: { label: "No service linked", color: "#cbd5e1" },
};

export const PAYMENT_METHOD: Record<PaymentMethod, { label: string; color: string }> = {
  upi: { label: "UPI", color: CHART.teal },
  cash: { label: "Cash", color: CHART.champagne },
  card: { label: "Card", color: CHART.navy },
  net_banking: { label: "Net banking", color: CHART.sage },
};

/** Dot colour class for a staff calendar tone (staff_directory.calendar_tone). */
export const TONE_DOT: Record<string, string> = {
  teal: "bg-brand-500",
  sage: "bg-sage-500",
  champagne: "bg-champagne-500",
  navy: "bg-navy-600",
  rose: "bg-rose-400",
  sky: "bg-sky-500",
  violet: "bg-violet-500",
  amber: "bg-amber-500",
};

export function toneDot(tone: string | null | undefined): string {
  return (tone && TONE_DOT[tone]) || "bg-brand-500";
}

export const ROLE_SHORT: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  dermatologist: "Dermatologist",
  receptionist: "Receptionist",
  staff: "Staff",
};

export function humanize(v: string): string {
  const s = v.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
