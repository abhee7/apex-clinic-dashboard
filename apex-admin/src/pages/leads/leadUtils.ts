/* Leads module: pure helpers, filter model and shared types (no React components). */
import {
  ArrowRightLeft,
  Mail,
  MessageCircle,
  PhoneCall,
  Sparkles,
  StickyNote,
  type LucideIcon,
} from "lucide-react";
import type { Lead, LeadSource, LeadStatus, NoteKind, Service } from "@/types";
import type { BadgeTone } from "@/lib/status";
import { downloadCSV, firstName, formatDate, parseISODate, toISODate } from "@/lib/utils";

/* ------------------------------------------------------------ model */

export type ViewMode = "table" | "board";
export type SortKey = "newest" | "oldest" | "name" | "preferred";
export type DatePreset = "any" | "today" | "7d" | "30d" | "month" | "custom";

export interface LeadFilterState {
  statuses: LeadStatus[];
  sources: LeadSource[];
  concern: Service | "";
  date: DatePreset;
  from: string; // YYYY-MM-DD, custom range only
  to: string;
}

export const EMPTY_FILTERS: LeadFilterState = { statuses: [], sources: [], concern: "", date: "any", from: "", to: "" };

export const SORT_LABEL: Record<SortKey, string> = {
  newest: "Newest first",
  oldest: "Oldest first",
  name: "Name (A–Z)",
  preferred: "Preferred date",
};

export const DATE_PRESET_LABEL: Record<DatePreset, string> = {
  any: "Any time",
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  custom: "Custom range",
};

export function activeFilterCount(f: LeadFilterState): number {
  return (
    (f.statuses.length ? 1 : 0) +
    (f.sources.length ? 1 : 0) +
    (f.concern ? 1 : 0) +
    (f.date !== "any" && (f.date !== "custom" || f.from || f.to) ? 1 : 0)
  );
}

/** Every action a lead row, card or panel can trigger; implemented once by LeadsPage. */
export interface LeadActions {
  open(id: string): void;
  edit(lead: Lead): void;
  schedule(lead: Lead): void;
  /** Asks for confirmation, then converts. */
  convert(lead: Lead): void;
  /** "Converted" converts immediately unless confirmConvert is set. */
  changeStatus(lead: Lead, status: LeadStatus, opts?: { confirmConvert?: boolean }): void;
  /** Asks for confirmation, then deletes. */
  remove(leads: Lead[]): void;
  viewPatient(patientId: string): void;
}

/* ------------------------------------------------------------ dates */

export function localDateOf(iso: string): string {
  return toISODate(new Date(iso));
}

function shiftISO(iso: string, days: number): string {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

/** Monday of the week containing `d` (local). */
export function startOfWeekISO(d: Date = new Date()): string {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const offset = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - offset);
  return toISODate(x);
}

export function dateBounds(f: LeadFilterState, now: Date = new Date()): { from?: string; to?: string } {
  const today = toISODate(now);
  switch (f.date) {
    case "today":
      return { from: today, to: today };
    case "7d":
      return { from: shiftISO(today, -6), to: today };
    case "30d":
      return { from: shiftISO(today, -29), to: today };
    case "month":
      return { from: toISODate(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
    case "custom": {
      const a = f.from || undefined;
      const b = f.to || undefined;
      if (a && b && a > b) return { from: b, to: a };
      return { from: a, to: b };
    }
    case "any":
      return {};
  }
}

/** Rolling windows (same as the Overview "New enquiries" KPI): last 7×24h vs the 7×24h before that. */
export function weekCounts(leads: readonly Lead[], now: Date = new Date()): { thisWeek: number; lastWeek: number } {
  const WEEK_MS = 7 * 86_400_000;
  const nowMs = now.getTime();
  let thisWeek = 0;
  let lastWeek = 0;
  for (const l of leads) {
    const t = new Date(l.createdAt).getTime();
    if (t > nowMs - WEEK_MS && t <= nowMs) thisWeek++;
    else if (t > nowMs - 2 * WEEK_MS && t <= nowMs - WEEK_MS) lastWeek++;
  }
  return { thisWeek, lastWeek };
}

/* ------------------------------------------------------- filtering */

export function matchesSearch(l: Lead, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, "");
  if (digits.length >= 3 && (l.phone.includes(digits) || `91${l.phone}`.includes(digits))) return true;
  return [l.name, l.id, l.email, l.concern, l.websiteRef].some((v) => v !== undefined && v.toLowerCase().includes(q));
}

export function filterLeads(leads: readonly Lead[], f: LeadFilterState, query: string, now: Date = new Date()): Lead[] {
  const { from, to } = dateBounds(f, now);
  const statuses = f.statuses.length ? new Set(f.statuses) : null;
  const sources = f.sources.length ? new Set(f.sources) : null;
  return leads.filter((l) => {
    if (statuses && !statuses.has(l.status)) return false;
    if (sources && !sources.has(l.source)) return false;
    if (f.concern && l.concern !== f.concern) return false;
    if (from || to) {
      const d = localDateOf(l.createdAt);
      if (from && d < from) return false;
      if (to && d > to) return false;
    }
    return matchesSearch(l, query);
  });
}

export function sortLeads(leads: readonly Lead[], sort: SortKey): Lead[] {
  const out = [...leads];
  const newest = (a: Lead, b: Lead) => b.createdAt.localeCompare(a.createdAt);
  switch (sort) {
    case "newest":
      return out.sort(newest);
    case "oldest":
      return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case "name":
      return out.sort((a, b) => a.name.localeCompare(b.name, "en-IN", { sensitivity: "base" }) || newest(a, b));
    case "preferred":
      return out.sort((a, b) => {
        if (a.preferredDate && b.preferredDate) return a.preferredDate.localeCompare(b.preferredDate) || newest(a, b);
        if (a.preferredDate) return -1;
        if (b.preferredDate) return 1;
        return newest(a, b);
      });
  }
}

/* ------------------------------------------------------ presentation */

/** Solid dot colour per badge tone (status columns, pipeline strip). */
export const TONE_DOT: Record<BadgeTone, string> = {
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

export const NOTE_META: Record<NoteKind, { icon: LucideIcon; label: string; cls: string }> = {
  note: { icon: StickyNote, label: "Note", cls: "bg-champagne-50 text-champagne-700 ring-champagne-500/20" },
  call: { icon: PhoneCall, label: "Call", cls: "bg-indigo-50 text-navy-700 ring-navy-600/10" },
  whatsapp: { icon: MessageCircle, label: "WhatsApp", cls: "bg-sage-50 text-sage-700 ring-sage-600/15" },
  email: { icon: Mail, label: "Email", cls: "bg-sky-50 text-sky-700 ring-sky-600/15" },
  status: { icon: ArrowRightLeft, label: "Status", cls: "bg-violet-50 text-violet-700 ring-violet-600/12" },
  system: { icon: Sparkles, label: "System", cls: "bg-brand-50 text-brand-700 ring-brand-600/15" },
};

export function telHref(phone: string): string {
  return `tel:+91${phone}`;
}

export function whatsappHref(lead: Lead, clinicName = "APEX Speciality Clinic"): string {
  const text =
    `Hello ${firstName(lead.name)}, this is ${clinicName}, Pune. ` +
    `Thank you for your enquiry about ${lead.concern.toLowerCase()}. ` +
    `We would be happy to help you book a consultation with our dermatologist. ` +
    `Please let us know a day and time that suits you.`;
  return `https://wa.me/91${lead.phone}?text=${encodeURIComponent(text)}`;
}

export function exportLeadsCSV(leads: readonly Lead[]): void {
  const header = [
    "Lead ID",
    "Name",
    "Phone",
    "Email",
    "Age",
    "Gender",
    "Concern",
    "Source",
    "Status",
    "Preferred date",
    "Preferred time",
    "Created",
    "Last contacted",
    "Website ref",
    "Patient ID",
    "Message",
  ];
  const rows = leads.map((l) => [
    l.id,
    l.name,
    `+91 ${l.phone}`,
    l.email,
    l.age,
    l.gender,
    l.concern,
    l.source,
    l.status,
    l.preferredDate ? formatDate(l.preferredDate) : "",
    l.preferredTime,
    formatDate(l.createdAt),
    l.lastContactedAt ? formatDate(l.lastContactedAt) : "",
    l.websiteRef,
    l.patientId,
    l.message,
  ]);
  downloadCSV(`apex-leads-${toISODate(new Date())}.csv`, [header, ...rows]);
}

export function genderShort(g: Lead["gender"]): string | undefined {
  return g === "Female" ? "F" : g === "Male" ? "M" : g === "Other" ? "Other" : undefined;
}
