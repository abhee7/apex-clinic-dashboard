import { useMemo, useState, type DragEvent } from "react";
import { CalendarClock, Inbox } from "lucide-react";
import type { Lead, LeadStatus } from "@/types";
import { Avatar } from "@/components/ui";
import { LEAD_STATUS_TONE } from "@/lib/status";
import { cn, formatDate, formatDateShort, timeAgo } from "@/lib/utils";
import { FloatingMenu, LeadSourceBadge, leadMenuEntries } from "./LeadBits";
import { TONE_DOT, genderShort, type LeadActions } from "./leadUtils";

const COLUMN_LIMIT = 25;
const DRAG_TYPE = "application/x-apex-lead";

export function LeadsKanban({ leads, columns, actions }: { leads: Lead[]; columns: readonly LeadStatus[]; actions: LeadActions }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<LeadStatus | null>(null);
  const [expanded, setExpanded] = useState<Partial<Record<LeadStatus, boolean>>>({});

  const grouped = useMemo(() => {
    const map = new Map<LeadStatus, Lead[]>(columns.map((c) => [c, []]));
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
    const id = e.dataTransfer.getData(DRAG_TYPE) || e.dataTransfer.getData("text/plain") || dragId;
    const lead = id ? leads.find((l) => l.id === id) : undefined;
    endDrag();
    if (lead && lead.status !== status) actions.changeStatus(lead, status);
  };

  return (
    <div className="scroll-thin -mx-4 flex snap-x snap-mandatory gap-3.5 overflow-x-auto px-4 pb-4 sm:mx-0 sm:snap-none sm:px-0">
      {columns.map((status) => {
        const items = grouped.get(status) ?? [];
        const isTarget = over === status && dragging !== undefined && dragging.status !== status;
        const showAll = expanded[status] ?? false;
        const visible = showAll ? items : items.slice(0, COLUMN_LIMIT);
        return (
          <section
            key={status}
            aria-label={`${status} column`}
            onDragOver={(e) => {
              if (!dragId) return;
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
              <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-ink-800">{status}</h3>
              <span className="rounded-full bg-ink-900/[0.06] px-1.5 text-[11px] font-medium text-ink-500 tabular">{items.length}</span>
            </header>

            <div className="scroll-thin flex min-h-[132px] flex-1 flex-col gap-2 overflow-y-auto px-0.5 pb-0.5 md:max-h-[calc(100dvh-340px)]">
              {visible.map((l, i) => (
                <KanbanCard
                  key={l.id}
                  lead={l}
                  index={i}
                  actions={actions}
                  dragging={dragId === l.id}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_TYPE, l.id);
                    e.dataTransfer.setData("text/plain", l.id);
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
                    <span className="text-[12.5px]">{dragging ? `Drop to mark ${status}` : `No ${status.toLowerCase()} leads`}</span>
                  </div>
                </div>
              )}
              {items.length > 0 && isTarget && (
                <div className="rounded-xl border border-dashed border-brand-400 bg-white/60 py-3 text-center text-[12px] font-medium text-brand-700">
                  Drop to move to {status}
                </div>
              )}

              {items.length > COLUMN_LIMIT && (
                <button
                  type="button"
                  onClick={() => setExpanded((x) => ({ ...x, [status]: !showAll }))}
                  className="rounded-lg py-2 text-[12.5px] font-medium text-ink-500 transition-colors hover:bg-white hover:text-ink-900"
                >
                  {showAll ? "Show fewer" : `Show ${items.length - COLUMN_LIMIT} more`}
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
  dragging,
  onDragStart,
  onDragEnd,
}: {
  lead: Lead;
  index: number;
  actions: LeadActions;
  dragging: boolean;
  onDragStart: (e: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
}) {
  const meta = [l.age ? `${l.age} yrs` : undefined, genderShort(l.gender)].filter(Boolean).join(" · ");
  return (
    <div className="animate-fade-up" style={{ animationDelay: `${Math.min(index, 10) * 20}ms` }}>
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      role="button"
      tabIndex={0}
      aria-label={`${l.name}, ${l.concern}, ${l.status}`}
      onClick={() => actions.open(l.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          actions.open(l.id);
        }
      }}
      className={cn(
        "group relative cursor-grab rounded-xl bg-white p-3 shadow-card transition-[box-shadow,transform,opacity] duration-150 hover:shadow-card-hover active:cursor-grabbing",
        dragging && "rotate-[0.6deg] opacity-45",
      )}
    >
      <div className="flex items-start gap-2.5">
        <Avatar name={l.name} size="sm" />
        <div className="min-w-0 flex-1 pt-px">
          <p className="truncate text-[13.5px] font-semibold leading-snug tracking-[-0.005em] text-ink-900">{l.name}</p>
          <p className="truncate text-[12px] leading-snug text-ink-500">{l.concern}</p>
        </div>
        <div className="-mr-1.5 -mt-1 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
          <FloatingMenu label={`Actions for ${l.name}`} entries={leadMenuEntries(l, actions, { moveTo: true })} />
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <LeadSourceBadge source={l.source} />
        {l.preferredDate && (
          <span
            title={`Preferred: ${formatDate(l.preferredDate)}${l.preferredTime ? `, ${l.preferredTime}` : ""}`}
            className="inline-flex h-5 items-center gap-1 rounded-full bg-muted px-2 text-[11px] font-medium text-ink-600"
          >
            <CalendarClock size={11} />
            {formatDateShort(l.preferredDate)}
          </span>
        )}
      </div>
      <div className="mt-2.5 flex items-center justify-between border-t border-line/70 pt-2 text-[11.5px] text-ink-400">
        <span className="truncate">{meta || <span className="font-mono text-[10.5px]">{l.id}</span>}</span>
        <span title={formatDate(l.createdAt)} className="shrink-0 tabular">
          {timeAgo(l.createdAt)}
        </span>
      </div>
    </div>
    </div>
  );
}
