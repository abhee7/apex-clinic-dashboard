/* Small building blocks shared by the leads table, board and panel. */
import type { ReactNode } from "react";
import {
  Archive,
  ArchiveRestore,
  BellRing,
  CalendarPlus,
  Eye,
  Globe,
  MessageCircleQuestion,
  Pencil,
  Trash2,
  UserCheck,
  UserRound,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { LeadRow, LeadSource, LeadStatus } from "@/data/db";
import { LEAD_STATUSES } from "@/data/api/leads";
import { Badge, type FloatingMenuEntry } from "@/components/ui";
import { ENQUIRY_KIND_LABEL, ENQUIRY_KIND_TONE } from "@/lib/status";
import { cn, formatDateShort } from "@/lib/utils";
import { LEAD_STATUS_LABEL, LEAD_STATUS_TONE, SOURCE_LABEL, SOURCE_TONE, TONE_DOT, followUpState, isQuestion, statusAllowedFor } from "./leadUtils";

/** Every action a row, card or panel can trigger; implemented once by LeadsPage. */
export interface LeadActions {
  canWrite: boolean;
  isAdmin: boolean;
  open(id: string): void;
  edit(lead: LeadRow): void;
  schedule(lead: LeadRow): void;
  convert(lead: LeadRow): void;
  /** Applies the module rules: converted → convert flow, scheduled → booking, lost → reason. */
  changeStatus(lead: LeadRow, status: LeadStatus): void;
  archive(lead: LeadRow, archived: boolean): void;
  remove(lead: LeadRow): void;
  viewPatient(patientId: string): void;
}

export function LeadStatusBadge({ status, size }: { status: LeadStatus; size?: "sm" | "md" }) {
  return (
    <Badge tone={LEAD_STATUS_TONE[status]} dot size={size}>
      {LEAD_STATUS_LABEL[status]}
    </Badge>
  );
}

export function LeadSourceBadge({ source, size = "sm" }: { source: LeadSource; size?: "sm" | "md" }) {
  return (
    <Badge tone={SOURCE_TONE[source]} size={size}>
      {source === "website" && <Globe size={11} strokeWidth={2.2} aria-hidden className="-ml-0.5" />}
      {SOURCE_LABEL[source]}
    </Badge>
  );
}

/** Small "Question" marker for general questions; appointment requests (the default) show nothing. */
export function EnquiryKindBadge({ lead, size = "sm" }: { lead: Pick<LeadRow, "enquiry_kind">; size?: "sm" | "md" }) {
  if (!isQuestion(lead)) return null;
  return (
    <Badge tone={ENQUIRY_KIND_TONE.question} size={size}>
      <MessageCircleQuestion size={11} strokeWidth={2.2} aria-hidden className="-ml-0.5" />
      {ENQUIRY_KIND_LABEL.question}
    </Badge>
  );
}

export function StatusDot({ status, className }: { status: LeadStatus; className?: string }) {
  return <span aria-hidden className={cn("inline-block h-2 w-2 shrink-0 rounded-full", TONE_DOT[LEAD_STATUS_TONE[status]], className)} />;
}

/** Follow-up date chip: rose when overdue, amber when due today. */
export function FollowUpChip({ lead, today }: { lead: Pick<LeadRow, "status" | "follow_up_date">; today?: string }) {
  const state = followUpState(lead, today);
  if (!lead.follow_up_date) return null;
  return (
    <span
      title={state === "overdue" ? "Follow-up overdue" : state === "today" ? "Follow up today" : "Follow-up date"}
      className={cn(
        "inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-medium tabular",
        state === "overdue" ? "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/15" : state === "today" ? "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/15" : "bg-muted text-ink-600",
      )}
    >
      <BellRing size={10.5} />
      {state === "overdue" ? "Overdue · " : state === "today" ? "Today · " : ""}
      {formatDateShort(lead.follow_up_date)}
    </span>
  );
}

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
export function ActionLink({ href, icon: Icon, children, external, title }: { href?: string; icon: LucideIcon; children: ReactNode; external?: boolean; title?: string }) {
  const cls =
    "inline-flex h-8 select-none items-center gap-1.5 whitespace-nowrap rounded-lg bg-white px-3 text-[13px] font-medium text-ink-800 shadow-[0_1px_2px_rgb(15_23_42/0.05),0_0_0_1px_var(--color-line-strong)] transition-[background,color] duration-150 hover:bg-canvas hover:text-ink-900";
  if (!href) {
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

export function statusEntries(lead: LeadRow, actions: LeadActions): FloatingMenuEntry[] {
  return LEAD_STATUSES.filter((s) => s !== lead.status && statusAllowedFor(lead, s)).map((s) => ({
    label: s === "converted" ? "Converted (patient)…" : s === "lost" ? "Lost…" : s === "appointment_scheduled" ? "Schedule appointment…" : LEAD_STATUS_LABEL[s],
    dot: TONE_DOT[LEAD_STATUS_TONE[s]],
    onClick: () => actions.changeStatus(lead, s),
  }));
}

/** The ⋯ menu used on table rows, cards and board cards. */
export function leadMenuEntries(lead: LeadRow, actions: LeadActions, opts: { moveTo?: boolean } = {}): FloatingMenuEntry[] {
  const entries: FloatingMenuEntry[] = [{ label: "View details", icon: Eye, onClick: () => actions.open(lead.id) }];
  if (actions.canWrite) {
    entries.push({ label: "Edit lead", icon: Pencil, onClick: () => actions.edit(lead) });
    if (lead.status !== "converted" && lead.status !== "lost")
      entries.push({ label: "Schedule appointment", icon: CalendarPlus, onClick: () => actions.schedule(lead) });
  }
  if (lead.patient_id) entries.push({ label: "View patient", icon: UserRound, onClick: () => actions.viewPatient(lead.patient_id as string) });
  else if (actions.canWrite) entries.push({ label: "Convert to patient", icon: UserCheck, onClick: () => actions.convert(lead) });
  if (actions.canWrite && lead.status !== "lost" && lead.status !== "converted")
    entries.push({ label: "Mark lost…", icon: XCircle, onClick: () => actions.changeStatus(lead, "lost") });
  if (opts.moveTo && actions.canWrite && lead.status !== "converted") {
    entries.push({ kind: "heading", label: "Move to", divider: true }, ...statusEntries(lead, actions));
  }
  if (actions.canWrite)
    entries.push(
      lead.archived_at
        ? { label: "Restore from archive", icon: ArchiveRestore, divider: true, onClick: () => actions.archive(lead, false) }
        : { label: "Archive", icon: Archive, divider: true, onClick: () => actions.archive(lead, true) },
    );
  if (actions.isAdmin) entries.push({ label: "Delete permanently", icon: Trash2, danger: true, onClick: () => actions.remove(lead) });
  return entries;
}
