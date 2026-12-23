/* Leads module: labels, tones and pure helpers (no React components). */
import { ArrowRightLeft, Mail, MessageCircle, PhoneCall, Sparkles, StickyNote, type LucideIcon } from "lucide-react";
import type { Gender, LeadActivityKind, LeadRow, LeadSource, LeadStatus } from "@/data/db";
import type { ServiceRow, StaffDirRow } from "@/data/api/appointments";
import type { DatePreset, LeadSort } from "@/data/api/leads";
import { OPEN_LEAD_STATUSES } from "@/data/api/leads";
import type { StatusTone } from "@/features/appointments/schedule";
import { istDate, istToday } from "@/features/appointments/schedule";
import { downloadCSV, firstName, formatDate } from "@/lib/utils";
import { whatsappHref } from "@/lib/contact";
import { ENQUIRY_KIND_LABEL } from "@/lib/status";

export type ViewMode = "table" | "board";

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  interested: "Interested",
  appointment_requested: "Appt. requested",
  appointment_scheduled: "Appt. scheduled",
  converted: "Converted",
  lost: "Lost",
};

export const LEAD_STATUS_TONE: Record<LeadStatus, StatusTone> = {
  new: "sky",
  contacted: "violet",
  interested: "champagne",
  appointment_requested: "amber",
  appointment_scheduled: "teal",
  converted: "sage",
  lost: "neutral",
};

export const SOURCE_LABEL: Record<LeadSource, string> = {
  website: "Website",
  walk_in: "Walk-in",
  phone: "Phone",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  referral: "Referral",
  manual: "Manual",
};

export const SOURCE_TONE: Record<LeadSource, StatusTone> = {
  website: "teal",
  walk_in: "champagne",
  phone: "navy",
  whatsapp: "sage",
  instagram: "rose",
  referral: "violet",
  manual: "neutral",
};

export const GENDER_LABEL: Record<Gender, string> = { female: "Female", male: "Male", other: "Other", prefer_not_to_say: "Prefer not to say" };
export const GENDER_SHORT: Record<Gender, string> = { female: "F", male: "M", other: "Other", prefer_not_to_say: "" };

export const SORT_LABEL: Record<LeadSort, string> = {
  newest: "Newest first",
  oldest: "Oldest first",
  name: "Name (A–Z)",
  preferred: "Preferred date",
  follow_up: "Follow-up date",
};

export const DATE_PRESET_LABEL: Record<DatePreset, string> = {
  any: "Any time",
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  custom: "Custom range",
};

export const LOST_REASONS = ["Not reachable", "Price too high", "Chose another clinic", "Not interested any more", "Duplicate enquiry", "Out of area"];

/** Solid dot colour per tone (status columns, pipeline strip). */
export const TONE_DOT: Record<StatusTone, string> = {
  neutral: "bg-ink-400",
  teal: "bg-brand-500",
  sage: "bg-sage-500",
  champagne: "bg-champagne-400",
  navy: "bg-navy-600",
  rose: "bg-rose-500",
  amber: "bg-amber-500",
  sky: "bg-sky-500",
  violet: "bg-violet-500",
};

export const ACTIVITY_META: Record<LeadActivityKind, { icon: LucideIcon; label: string; cls: string }> = {
  note: { icon: StickyNote, label: "Note", cls: "bg-champagne-50 text-champagne-700 ring-champagne-500/20" },
  call: { icon: PhoneCall, label: "Call", cls: "bg-indigo-50 text-navy-700 ring-navy-600/10" },
  whatsapp: { icon: MessageCircle, label: "WhatsApp", cls: "bg-sage-50 text-sage-700 ring-sage-600/15" },
  email: { icon: Mail, label: "Email", cls: "bg-sky-50 text-sky-700 ring-sky-600/15" },
  status_change: { icon: ArrowRightLeft, label: "Status", cls: "bg-violet-50 text-violet-700 ring-violet-600/12" },
  system: { icon: Sparkles, label: "System", cls: "bg-brand-50 text-brand-700 ring-brand-600/15" },
};

/** "Status changed from new to contacted" → readable labels. */
export function prettyActivity(body: string): string {
  return body.replace(/\b(new|contacted|interested|appointment_requested|appointment_scheduled|converted|lost)\b/g, (m) => LEAD_STATUS_LABEL[m as LeadStatus] ?? m);
}

export const isOpenLead = (l: Pick<LeadRow, "status">) => OPEN_LEAD_STATUSES.includes(l.status);

/** A general question from a website contact form (no service, preferred date or time). */
export const isQuestion = (l: Pick<LeadRow, "enquiry_kind">) => l.enquiry_kind === "question";

/**
 * Whether the lead may be moved to `status` by hand. Questions are booked directly
 * (Schedule) and never wait in the appointment-request queue, so they don't take
 * the "Appt. requested" status.
 */
export const statusAllowedFor = (l: Pick<LeadRow, "enquiry_kind">, status: LeadStatus) => !(isQuestion(l) && status === "appointment_requested");

/** Pending appointment request reviewed in Appointments → Requests (not a question). */
export const isPendingRequest = (l: Pick<LeadRow, "status" | "enquiry_kind">) => l.status === "appointment_requested" && !isQuestion(l);

/** "overdue" | "today" | "upcoming" | null for the lead's follow-up date. */
export function followUpState(l: Pick<LeadRow, "status" | "follow_up_date">, today = istToday()): "overdue" | "today" | "upcoming" | null {
  if (!l.follow_up_date || !isOpenLead(l)) return null;
  if (l.follow_up_date < today) return "overdue";
  if (l.follow_up_date === today) return "today";
  return "upcoming";
}

export function leadAgeText(l: Pick<LeadRow, "age_years" | "date_of_birth">): string | null {
  if (l.date_of_birth) {
    const dob = new Date(`${l.date_of_birth}T00:00:00+05:30`);
    const now = new Date();
    let age = now.getFullYear() - dob.getFullYear();
    const m = now.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--;
    return age >= 0 ? `${age} yrs` : null;
  }
  return l.age_years != null ? `${l.age_years} yrs` : null;
}

export function serviceName(services: readonly ServiceRow[] | undefined, id: string | null): string | null {
  if (!id) return null;
  return services?.find((s) => s.id === id)?.name ?? null;
}

export function staffName(staff: readonly StaffDirRow[] | undefined, id: string | null): string | null {
  if (!id) return null;
  return staff?.find((s) => s.id === id)?.full_name ?? null;
}

/** What the lead is about: concern, else service name (questions: else the question itself). */
export function leadTopic(l: Pick<LeadRow, "concern" | "service_id" | "enquiry_kind" | "message">, services?: readonly ServiceRow[]): string {
  if (isQuestion(l)) return l.concern || l.message || "General question";
  return l.concern || serviceName(services, l.service_id) || "General enquiry";
}

/** WhatsApp link with a friendly first reply to the enquiry (questions: an opener for the answer). */
export function leadWhatsappHref(l: Pick<LeadRow, "full_name" | "phone_e164" | "concern" | "enquiry_kind">, clinicName: string): string {
  const about = l.concern ? ` about ${l.concern.toLowerCase()}` : "";
  const text = isQuestion(l)
    ? `Hello ${firstName(l.full_name)}, this is ${clinicName}. Thank you for your question${about}. `
    : `Hello ${firstName(l.full_name)}, this is ${clinicName}. ` +
      `Thank you for your enquiry${about}. ` +
      `We'd be happy to help you book a consultation with our dermatologist. Please let us know a day and time that suits you.`;
  return whatsappHref(l.phone_e164, text);
}

export function exportLeadsCSV(rows: readonly LeadRow[], services: readonly ServiceRow[] | undefined, staff: readonly StaffDirRow[] | undefined): string {
  const header = [
    "Lead no.",
    "Enquiry ref",
    "Enquiry type",
    "Name",
    "Phone",
    "Email",
    "Date of birth",
    "Age",
    "Gender",
    "Service",
    "Concern",
    "Source",
    "Status",
    "Lost reason",
    "Preferred date",
    "Preferred time",
    "Assigned to",
    "Follow-up date",
    "Created",
    "Message",
  ];
  const body = rows.map((l) => [
    l.lead_no,
    l.enquiry_ref,
    ENQUIRY_KIND_LABEL[l.enquiry_kind] ?? "",
    l.full_name,
    l.phone_e164,
    l.email,
    l.date_of_birth ?? "",
    l.age_years ?? "",
    l.gender ? GENDER_LABEL[l.gender] : "",
    serviceName(services, l.service_id) ?? "",
    l.concern,
    SOURCE_LABEL[l.source],
    LEAD_STATUS_LABEL[l.status],
    l.lost_reason,
    l.preferred_date ?? "",
    l.preferred_time_window ?? "",
    staffName(staff, l.assigned_to) ?? "",
    l.follow_up_date ?? "",
    `${formatDate(istDate(l.created_at))}`,
    l.message,
  ]);
  const name = `apex-leads-${istToday()}.csv`;
  downloadCSV(name, [header, ...body]);
  return name;
}
