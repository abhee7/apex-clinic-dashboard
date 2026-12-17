/* Small building blocks shared by the leads table, board and panel. */
import type { ReactNode } from "react";
import { CalendarPlus, Eye, Globe, Pencil, Trash2, UserCheck, UserRound, type LucideIcon } from "lucide-react";
import { LEAD_STATUSES, type Lead, type LeadSource, type LeadStatus } from "@/types";
import { Badge, type FloatingMenuEntry } from "@/components/ui";
import { LEAD_STATUS_TONE, SOURCE_TONE } from "@/lib/status";
import { cn } from "@/lib/utils";
import { TONE_DOT, type LeadActions } from "./leadUtils";

/* ------------------------------------------------------------ badges */

/** SourceBadge with a tiny globe for website enquiries. */
export function LeadSourceBadge({ source, size = "sm" }: { source: LeadSource; size?: "sm" | "md" }) {
  return (
    <Badge tone={SOURCE_TONE[source]} size={size}>
      {source === "Website" && <Globe size={11} strokeWidth={2.2} aria-hidden className="-ml-0.5" />}
      {source}
    </Badge>
  );
}

export function StatusDot({ status, className }: { status: LeadStatus; className?: string }) {
  return <span aria-hidden className={cn("inline-block h-2 w-2 shrink-0 rounded-full", TONE_DOT[LEAD_STATUS_TONE[status]], className)} />;
}

/* ------------------------------------------------------------- links */

/** Icon-only anchor sized like Button icon-sm (tel:, wa.me, mailto:). */
export function IconLink({ href, label, icon: Icon, external }: { href: string; label: string; icon: LucideIcon; external?: boolean }) {
  return (
    <a
      href={href}
      aria-label={label}
      title={label}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
      onClick={(e) => e.stopPropagation()}
      className="grid h-8 w-8 place-items-center rounded-lg text-ink-500 transition-colors hover:bg-ink-900/[0.05] hover:text-ink-900"
    >
      <Icon size={15} strokeWidth={2} />
    </a>
  );
}

/** Anchor styled like a secondary sm Button, for real links (tel:, wa.me, mailto:). */
export function ActionLink({
  href,
  icon: Icon,
  children,
  external,
  disabled,
  title,
}: {
  href?: string;
  icon: LucideIcon;
  children: ReactNode;
  external?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  const cls =
    "inline-flex h-8 select-none items-center gap-1.5 whitespace-nowrap rounded-lg bg-white px-3 text-[13px] font-medium text-ink-800 shadow-[0_1px_2px_rgb(15_23_42/0.05),0_0_0_1px_var(--color-line-strong)] transition-[background,color] duration-150 hover:bg-canvas hover:text-ink-900";
  if (disabled || !href) {
    return (
      <span aria-disabled="true" title={title} className={cn(cls, "pointer-events-none opacity-50")}>
        <Icon size={14} strokeWidth={2} />
        {children}
      </span>
    );
  }
  return (
    <a href={href} title={title} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined} className={cls}>
      <Icon size={14} strokeWidth={2} />
      {children}
    </a>
  );
}

/* --------------------------------------------------- lead menu entries */

export function statusEntries(lead: Lead, actions: LeadActions, opts: { confirmConvert?: boolean } = {}): FloatingMenuEntry[] {
  return LEAD_STATUSES.filter((s) => s !== lead.status).map((s) => ({
    label: s === "Converted" ? "Converted (patient)" : s,
    dot: TONE_DOT[LEAD_STATUS_TONE[s]],
    onClick: () => actions.changeStatus(lead, s, opts),
  }));
}

/** The ⋯ menu used on table rows, mobile cards and board cards. */
export function leadMenuEntries(lead: Lead, actions: LeadActions, opts: { moveTo?: boolean } = {}): FloatingMenuEntry[] {
  const entries: FloatingMenuEntry[] = [
    { label: "View details", icon: Eye, onClick: () => actions.open(lead.id) },
    { label: "Edit lead", icon: Pencil, onClick: () => actions.edit(lead) },
    { label: "Schedule appointment", icon: CalendarPlus, onClick: () => actions.schedule(lead) },
    lead.patientId
      ? { label: "View patient", icon: UserRound, onClick: () => actions.viewPatient(lead.patientId as string) }
      : { label: "Convert to patient", icon: UserCheck, onClick: () => actions.convert(lead) },
  ];
  if (opts.moveTo) {
    entries.push({ kind: "heading", label: "Move to", divider: true }, ...statusEntries(lead, actions, { confirmConvert: false }));
  }
  entries.push({ label: "Delete lead", icon: Trash2, danger: true, divider: true, onClick: () => actions.remove([lead]) });
  return entries;
}
