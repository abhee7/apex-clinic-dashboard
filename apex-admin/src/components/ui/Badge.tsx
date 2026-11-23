import type { ReactNode } from "react";
import type { AppointmentStatus, LeadSource, LeadStatus, PaymentStatus } from "@/types";
import { APPOINTMENT_STATUS_TONE, LEAD_STATUS_TONE, PAYMENT_STATUS_TONE, SOURCE_TONE, type BadgeTone } from "@/lib/status";
import { cn } from "@/lib/utils";

const tones: Record<BadgeTone, { wrap: string; dot: string }> = {
  neutral: { wrap: "bg-ink-900/[0.05] text-ink-600 ring-ink-900/[0.06]", dot: "bg-ink-400" },
  teal: { wrap: "bg-brand-50 text-brand-800 ring-brand-600/15", dot: "bg-brand-500" },
  sage: { wrap: "bg-sage-50 text-sage-700 ring-sage-600/15", dot: "bg-sage-500" },
  champagne: { wrap: "bg-champagne-50 text-champagne-700 ring-champagne-500/20", dot: "bg-champagne-400" },
  navy: { wrap: "bg-indigo-50/70 text-navy-700 ring-navy-600/12", dot: "bg-navy-600" },
  rose: { wrap: "bg-rose-50 text-rose-700 ring-rose-600/12", dot: "bg-rose-500" },
  amber: { wrap: "bg-amber-50 text-amber-800 ring-amber-600/15", dot: "bg-amber-500" },
  sky: { wrap: "bg-sky-50 text-sky-800 ring-sky-600/15", dot: "bg-sky-500" },
  violet: { wrap: "bg-violet-50 text-violet-700 ring-violet-600/12", dot: "bg-violet-500" },
};

export function Badge({
  tone = "neutral",
  dot,
  children,
  className,
  size = "md",
}: {
  tone?: BadgeTone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
  size?: "sm" | "md";
}) {
  const t = tones[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-medium ring-1 ring-inset",
        size === "sm" ? "h-5 px-2 text-[11px]" : "h-[22px] px-2.5 text-[12px]",
        t.wrap,
        className,
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full", t.dot)} />}
      {children}
    </span>
  );
}

export function LeadStatusBadge({ status, size }: { status: LeadStatus; size?: "sm" | "md" }) {
  return <Badge tone={LEAD_STATUS_TONE[status]} dot size={size}>{status}</Badge>;
}
export function AppointmentStatusBadge({ status, size }: { status: AppointmentStatus; size?: "sm" | "md" }) {
  return <Badge tone={APPOINTMENT_STATUS_TONE[status]} dot size={size}>{status}</Badge>;
}
export function PaymentStatusBadge({ status, size }: { status: PaymentStatus; size?: "sm" | "md" }) {
  return <Badge tone={PAYMENT_STATUS_TONE[status]} dot size={size}>{status}</Badge>;
}
export function SourceBadge({ source, size = "sm" }: { source: LeadSource; size?: "sm" | "md" }) {
  return <Badge tone={SOURCE_TONE[source]} size={size}>{source}</Badge>;
}
