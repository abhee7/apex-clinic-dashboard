import { useMemo, useState, type DragEvent } from "react";
import { CalendarClock, Inbox, Lock } from "lucide-react";
import type { LeadRow, LeadStatus } from "@/data/db";
import type { ServiceRow } from "@/data/api/appointments";
import { Avatar, FloatingMenu } from "@/components/ui";
import { cn, formatDateShort, timeAgo } from "@/lib/utils";
import { EnquiryKindBadge, FollowUpChip, LeadSourceBadge, leadMenuEntries, type LeadActions } from "./LeadBits";
import { LEAD_STATUS_LABEL, LEAD_STATUS_TONE, TONE_DOT, GENDER_SHORT, isQuestion, leadAgeText, leadTopic, serviceName, statusAllowedFor } from "./leadUtils";

const COLUMN_LIMIT = 25;
const DRAG_TYPE = "application/x-apex-lead";

/** Statuses that a drop doesn't set directly but opens a flow for. */
const FLOW_TARGET: Partial<Record<LeadStatus, string>> = {
  converted: "Drop to convert",
  appointment_scheduled: "Drop to book",
  lost: "Drop to mark lost",
};

export function LeadsKanban({
  leads,
  columns,
  actions,
  services,
  today,
}: {
  leads: LeadRow[];
  columns: readonly LeadStatus[];
  actions: LeadActions;
  services: ServiceRow[];
  today: string;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<LeadStatus | null>(null);
  const [expanded, setExpanded] = useState<Partial<Record<LeadStatus, boolean>>>({});

  const grouped = useMemo(() => {
    const map = new Map<LeadStatus, LeadRow[]>(columns.map((c) => [c, []]));
    for (const l of leads) map.get(l.status)?.push(l);
    return map;
  }, [leads, columns]);

  const dragging = dragId ? leads.find((l) => l.id === dragId) : undefined;
  const endDrag = () => {
    setDragId(null);
    setOver(null);
  };

  const onDrop = (status: LeadStatus, e: DragEvent) => {
    e.preventDefault();
    const id = e.dataTransfer.getData(DRAG_TYPE) || dragId;
    const lead = id ? leads.find((l) => l.id === id) : undefined;
    endDrag();
    if (lead && lead.status !== status) actions.changeStatus(lead, status);
  };

  return (
    <div className="scroll-thin -mx-4 flex snap-x snap-mandatory gap-3.5 overflow-x-auto px-4 pb-4 sm:mx-0 sm:snap-none sm:px-0">
      {columns.map((status) => {
        const items = grouped.get(status) ?? [];
        const allowed =
          actions.canWrite && dragging !== undefined && dragging.status !== status && dragging.status !== "converted" && statusAllowedFor(dragging, status);
        const isTarget = over === status && allowed;
        const visible = expanded[status] ? items : items.slice(0, COLUMN_LIMIT);
        return (
          <section
            key={status}
            aria-label={`${LEAD_STATUS_LABEL[status]} column`}
            onDragOver={(e) => {
              if (!dragId || !allowed) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (over !== status) setOver(status);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === status ? null : o));
            }}
            onDrop={(e) => onDrop(status, e)}
            className={cn(
              "flex w-[290px] shrink-0 snap-start flex-col rounded-2xl bg-ink-900/[0.028] p-1.5 transition-[background,box-shadow] duration-150",
              isTarget && "bg-brand-50/80 shadow-[inset_0_0_0_1.5px_rgb(20_184_166/0.45)]",
            )}
          >
            <header className="flex items-center gap-2 px-2.5 pb-2 pt-2">
              <span className={cn("h-2 w-2 rounded-full", TONE_DOT[LEAD_STATUS_TONE[status]])} />
              <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-ink-800">{LEAD_STATUS_LABEL[status]}</h3>
              <span className="rounded-full bg-ink-900/[0.06] px-1.5 text-[11px] font-medium text-ink-500 tabular">{items.length}</span>
            </header>

            <div className="scroll-thin flex min-h-[132px] flex-1 flex-col gap-2 overflow-y-auto px-0.5 pb-0.5 md:max-h-[calc(100dvh-340px)]">
              {visible.map((l, i) => (
                <KanbanCard
                  key={l.id}
                  lead={l}
                  index={i}
                  actions={actions}
                  services={services}
                  today={today}
                  dragging={dragId === l.id}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_TYPE, l.id);
                    e.dataTransfer.effectAllowed = "move";
                    setDragId(l.id);
                  }}
                  onDragEnd={endDrag}
                />
              ))}
              {items.length === 0 && (
                <div
                  className={cn(
                    "grid flex-1 place-items-center rounded-xl border border-dashed px-4 py-8 text-center transition-colors",
                    isTarget ? "border-brand-400 text-brand-700" : "border-line-strong text-ink-400",
                  )}
                >
                  <div className="flex flex-col items-center gap-1.5">
                    <Inbox size={16} strokeWidth={1.8} />
                    <span className="text-[12.5px]">{dragging && allowed ? FLOW_TARGET[status] ?? `Drop to mark ${LEAD_STATUS_LABEL[status].toLowerCase()}` : "No leads"}</span>
                  </div>
                </div>
              )}
              {items.length > 0 && isTarget && (
                <div className="rounded-xl border border-dashed border-brand-400 bg-white/60 py-3 text-center text-[12px] font-medium text-brand-700">
                  {FLOW_TARGET[status] ?? `Drop to move to ${LEAD_STATUS_LABEL[status]}`}
                </div>
              )}
              {items.length > COLUMN_LIMIT && (
                <button
                  type="button"
                  onClick={() => setExpanded((x) => ({ ...x, [status]: !x[status] }))}
                  className="rounded-lg py-2 text-[12.5px] font-medium text-ink-500 transition-colors hover:bg-white hover:text-ink-900"
                >
                  {expanded[status] ? "Show fewer" : `Show ${items.length - COLUMN_LIMIT} more`}
                </button>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function KanbanCard({
  lead: l,
  index,
  actions,
  services,
  today,
  dragging,
  onDragStart,
  onDragEnd,
}: {
  lead: LeadRow;
  index: number;
  actions: LeadActions;
  services: ServiceRow[];
  today: string;
  dragging: boolean;
  onDragStart: (e: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
}) {
  const meta = [leadAgeText(l), l.gender ? GENDER_SHORT[l.gender] : undefined].filter(Boolean).join(" · ");
  const draggable = actions.canWrite && l.status !== "converted";
  const topic = (!isQuestion(l) && serviceName(services, l.service_id)) || leadTopic(l);
  return (
    <div className="animate-fade-up" style={{ animationDelay: `${Math.min(index, 10) * 20}ms` }}>
      <div
        draggable={draggable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        role="button"
        tabIndex={0}
        aria-label={`${l.full_name}, ${topic}, ${LEAD_STATUS_LABEL[l.status]}`}
        onClick={() => actions.open(l.id)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            actions.open(l.id);
          }
        }}
        className={cn(
          "group relative rounded-xl bg-white p-3 shadow-card transition-[box-shadow,transform,opacity] duration-150 hover:shadow-card-hover",
          draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
          dragging && "rotate-[0.6deg] opacity-45",
        )}
      >
        <div className="flex items-start gap-2.5">
          <Avatar name={l.full_name} size="sm" />
          <div className="min-w-0 flex-1 pt-px">
            <p className="truncate text-[13.5px] font-semibold leading-snug tracking-[-0.005em] text-ink-900">{l.full_name}</p>
            <p className="truncate text-[12px] leading-snug text-ink-500">{topic}</p>
          </div>
          <div className="-mr-1.5 -mt-1 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
            <FloatingMenu label={`Actions for ${l.full_name}`} entries={leadMenuEntries(l, actions, { moveTo: true })} />
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <EnquiryKindBadge lead={l} />
          <LeadSourceBadge source={l.source} />
          {l.preferred_date && !isQuestion(l) && (
            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-muted px-2 text-[11px] font-medium text-ink-600" title="Preferred date">
              <CalendarClock size={11} />
              {formatDateShort(l.preferred_date)}
            </span>
          )}
          <FollowUpChip lead={l} today={today} />
        </div>
        <div className="mt-2.5 flex items-center justify-between border-t border-line/70 pt-2 text-[11.5px] text-ink-400">
          <span className="flex min-w-0 items-center gap-1 truncate">
            {l.status === "converted" && <Lock size={10.5} aria-label="Converted leads can't be moved" />}
            {meta || <span className="font-mono text-[10.5px]">{l.lead_no}</span>}
          </span>
          <span className="shrink-0 tabular">{timeAgo(l.created_at)}</span>
        </div>
      </div>
    </div>
  );
}
