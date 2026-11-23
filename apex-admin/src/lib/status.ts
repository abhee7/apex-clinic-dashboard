import type { AppointmentStatus, LeadSource, LeadStatus, PaymentStatus, ServiceCategory, Tone } from "@/types";

export type BadgeTone = "neutral" | "teal" | "sage" | "champagne" | "navy" | "rose" | "amber" | "sky" | "violet";

export const LEAD_STATUS_TONE: Record<LeadStatus, BadgeTone> = {
  New: "sky",
  Contacted: "violet",
  "Follow-up": "amber",
  Booked: "teal",
  Converted: "sage",
  Lost: "neutral",
};

export const APPOINTMENT_STATUS_TONE: Record<AppointmentStatus, BadgeTone> = {
  Scheduled: "sky",
  Confirmed: "teal",
  "Checked-in": "violet",
  Completed: "sage",
  Cancelled: "neutral",
  "No-show": "rose",
};

export const PAYMENT_STATUS_TONE: Record<PaymentStatus, BadgeTone> = {
  Paid: "sage",
  Pending: "amber",
  Partial: "champagne",
  Refunded: "neutral",
};

export const SOURCE_TONE: Record<LeadSource, BadgeTone> = {
  Website: "teal",
  "Walk-in": "champagne",
  Phone: "navy",
  WhatsApp: "sage",
  Instagram: "rose",
  Referral: "violet",
  Manual: "neutral",
};

export const CATEGORY_TONE: Record<ServiceCategory, BadgeTone> = {
  Skin: "teal",
  Hair: "champagne",
  Cosmetic: "rose",
  Laser: "violet",
};

/** Calendar/event colour classes for a dermatologist tone. */
export const TONE_CLASSES: Record<Tone, { bg: string; border: string; text: string; dot: string; soft: string }> = {
  teal: { bg: "bg-brand-50", border: "border-brand-500", text: "text-brand-800", dot: "bg-brand-500", soft: "bg-brand-100" },
  sage: { bg: "bg-sage-50", border: "border-sage-500", text: "text-sage-700", dot: "bg-sage-500", soft: "bg-sage-100" },
  champagne: { bg: "bg-champagne-50", border: "border-champagne-500", text: "text-champagne-700", dot: "bg-champagne-500", soft: "bg-champagne-100" },
  navy: { bg: "bg-indigo-50", border: "border-navy-600", text: "text-navy-700", dot: "bg-navy-600", soft: "bg-indigo-100" },
  rose: { bg: "bg-rose-50", border: "border-rose-400", text: "text-rose-700", dot: "bg-rose-400", soft: "bg-rose-100" },
  sky: { bg: "bg-sky-50", border: "border-sky-500", text: "text-sky-800", dot: "bg-sky-500", soft: "bg-sky-100" },
};

/** Chart palette (hex) — ordered for categorical series. */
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
