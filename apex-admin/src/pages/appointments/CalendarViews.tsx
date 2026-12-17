import { useMemo, type ReactNode } from "react";
import { cn, formatTime12 } from "@/lib/utils";
import { minutesToTime, toDate, WEEKDAYS_SHORT } from "@/lib/dates";
import type { StaffDirRow } from "@/data/api/appointments";
import {
  dayAvailability,
  doctorName,
  isInactiveStatus,
  istToday,
  monthGridDates,
  sameMonth,
  weekDates,
  type ScheduleContext,
  type ToneClasses,
} from "@/features/appointments/schedule";
import { TimeGrid, type GridColumn, type MoveTarget } from "./TimeGrid";
import { groupByDate, type CalEvent } from "./calendar";

const countLabel = (n: number) => (n ? `${n} appt${n === 1 ? "" : "s"}` : "No appts");
const EMPTY: CalEvent[] = [];

export interface GridViewProps {
  cursor: string;
  events: readonly CalEvent[];
  allEvents: readonly CalEvent[];
  ctx: ScheduleContext;
  hourPx: number;
  gridStart: number;
  gridEnd: number;
  toneOf: (id: string | null) => ToneClasses;
  nameOf: (id: string | null) => string | null;
  selectedId?: string | null;
  onSelect: (e: CalEvent) => void;
  onCreate?: (slot: { date: string; time: string; dermatologistId?: string | null }) => void;
  onMove?: (e: CalEvent, to: MoveTarget) => void;
  canDrag: (e: CalEvent) => boolean;
  overlay?: ReactNode;
}

function gridProps(p: GridViewProps) {
  return {
    hourPx: p.hourPx,
    gridStart: p.gridStart,
    gridEnd: p.gridEnd,
    step: Math.max(5, p.ctx.slotMinutes || 15),
    toneOf: p.toneOf,
    nameOf: p.nameOf,
    allEvents: p.allEvents,
    selectedId: p.selectedId,
    onSelect: p.onSelect,
    onCreate: p.onCreate,
    onMove: p.onMove,
    canDrag: p.canDrag,
    overlay: p.overlay,
  };
}

/* ================================================================ week */

export function WeekView(props: GridViewProps & { onOpenDay: (date: string) => void }) {
  const { cursor, events, ctx, onOpenDay } = props;
  const today = istToday();
  const byDate = useMemo(() => groupByDate(events), [events]);
  const columns: GridColumn[] = weekDates(cursor).map((date) => {
    const av = dayAvailability(ctx, date);
    const list = byDate.get(date) ?? EMPTY;
    const count = list.filter((e) => !isInactiveStatus(e.status)).length;
    const d = toDate(date);
    const isToday = date === today;
    const closed = av.closed && list.length === 0 ? av.reason ?? "Closed" : undefined;
    return {
      key: date,
      date,
      closed,
      ranges: av.ranges,
      isToday,
      events: list,
      header: closed ? (
        <div className="flex flex-col items-center gap-0.5 py-2.5 text-ink-400" title={closed}>
          <span className="text-[10.5px] font-medium uppercase tracking-[0.08em]">{WEEKDAYS_SHORT[d.getDay()]}</span>
          <span className="grid h-7 place-items-center text-[14px] font-semibold tabular">{d.getDate()}</span>
          <span className="max-w-full truncate px-1 text-[10.5px]">Closed</span>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onOpenDay(date)}
          aria-label={`Open ${date} in day view`}
          className="group flex w-full flex-col items-center gap-0.5 py-2.5 transition-colors hover:bg-muted/60"
        >
          <span className={cn("text-[10.5px] font-medium uppercase tracking-[0.08em]", isToday ? "text-brand-700" : "text-ink-400")}>{WEEKDAYS_SHORT[d.getDay()]}</span>
          <span
            className={cn(
              "grid h-7 min-w-7 place-items-center rounded-full px-1.5 text-[15px] font-semibold tabular transition-colors",
              isToday ? "bg-brand-600 text-white shadow-[0_4px_10px_-4px_rgb(13_148_136/0.7)]" : date < today ? "text-ink-400 group-hover:bg-ink-900/5" : "text-ink-900 group-hover:bg-ink-900/5",
            )}
          >
            {d.getDate()}
          </span>
          <span className={cn("text-[11px] tabular", count ? "text-ink-500" : "text-ink-300")}>{av.closed ? av.reason : countLabel(count)}</span>
        </button>
      ),
    };
  });
  const template = columns.map((c) => (c.closed ? "48px" : "minmax(112px, 1fr)")).join(" ");
  const minWidth = 64 + columns.reduce((s, c) => s + (c.closed ? 48 : 112), 0);
  return <TimeGrid {...gridProps(props)} columns={columns} template={template} minWidth={minWidth} showDoctor />;
}

/* ================================================================= day */

export function DayView(props: GridViewProps & { dermatologists: StaffDirRow[] }) {
  const { cursor, events, ctx, dermatologists, toneOf } = props;
  const today = istToday();
  const list = useMemo(() => events.filter((e) => e.date === cursor), [events, cursor]);
  const byDerm = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const e of list) {
      const k = e.dermId ?? "none";
      const arr = map.get(k);
      if (arr) arr.push(e);
      else map.set(k, [e]);
    }
    return map;
  }, [list]);

  const columns: GridColumn[] = dermatologists.map((d) => {
    const items = byDerm.get(d.id) ?? EMPTY;
    const av = dayAvailability(ctx, cursor, d.id);
    const count = items.filter((e) => !isInactiveStatus(e.status)).length;
    const tone = toneOf(d.id);
    return {
      key: d.id,
      date: cursor,
      dermatologistId: d.id,
      isToday: cursor === today,
      closed: av.closed && items.length === 0 ? av.reason ?? "Closed" : undefined,
      ranges: av.ranges,
      events: items,
      header: (
        <div className="flex items-center gap-2.5 px-3 py-3">
          <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold ring-2 ring-white", tone.soft, tone.text)}>
            {d.full_name
              .replace(/^dr\.?\s+/i, "")
              .split(/\s+/)
              .map((x) => x[0])
              .slice(0, 2)
              .join("")
              .toUpperCase()}
          </span>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-ink-900">{doctorName(d.full_name)}</div>
            <div className="truncate text-[11.5px] text-ink-500 tabular">{av.closed ? av.reason : countLabel(count)}</div>
          </div>
        </div>
      ),
    };
  });
  const unassigned = byDerm.get("none") ?? EMPTY;
  if (unassigned.length) {
    columns.push({
      key: "none",
      date: cursor,
      dermatologistId: null,
      isToday: cursor === today,
      ranges: dayAvailability(ctx, cursor).ranges,
      events: unassigned,
      header: (
        <div className="px-3 py-3">
          <div className="truncate text-[13px] font-semibold text-ink-700">Unassigned</div>
          <div className="text-[11.5px] text-ink-500">{countLabel(unassigned.length)}</div>
        </div>
      ),
    });
  }
  const n = Math.max(1, columns.length);
  return <TimeGrid {...gridProps(props)} columns={columns} template={`repeat(${n}, minmax(190px, 1fr))`} minWidth={64 + n * 190} />;
}

/* =============================================================== month */

export function MonthView({
  cursor,
  events,
  ctx,
  toneOf,
  onSelect,
  onOpenDay,
}: {
  cursor: string;
  events: readonly CalEvent[];
  ctx: ScheduleContext;
  toneOf: (id: string | null) => ToneClasses;
  onSelect: (e: CalEvent) => void;
  onOpenDay: (date: string) => void;
}) {
  const today = istToday();
  const dates = monthGridDates(cursor);
  const byDate = useMemo(() => groupByDate(events), [events]);

  return (
    <div>
      <div className="grid grid-cols-7 border-b border-line bg-surface">
        {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
          <div key={wd} className="px-2 py-2.5 text-center text-[10.5px] font-medium uppercase tracking-[0.08em] text-ink-400 sm:px-3 sm:text-left">
            {WEEKDAYS_SHORT[wd]}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 grid-rows-6">
        {dates.map((date, i) => {
          const d = toDate(date);
          const inMonth = sameMonth(date, cursor);
          const av = dayAvailability(ctx, date);
          const list = byDate.get(date) ?? EMPTY;
          const active = list.filter((e) => !isInactiveStatus(e.status));
          const shown = list.slice(0, 3);
          const more = list.length - shown.length;
          const isToday = date === today;
          return (
            <div
              key={date}
              role="button"
              tabIndex={0}
              aria-label={`${date}: ${active.length} appointments${av.closed ? `, ${av.reason}` : ""}. Open day view`}
              onClick={() => onOpenDay(date)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onOpenDay(date);
                }
              }}
              className={cn(
                "group relative flex min-h-[76px] cursor-pointer flex-col gap-1 border-line p-1.5 outline-none transition-colors hover:bg-canvas focus-visible:bg-brand-50/40 sm:min-h-[112px] sm:p-2 2xl:min-h-[128px]",
                i % 7 !== 6 && "border-r",
                i < 35 && "border-b",
                av.closed && "bg-muted/50",
                !inMonth && !av.closed && "bg-canvas/40",
              )}
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={cn(
                    "grid h-6 min-w-6 place-items-center rounded-full px-1 text-[12.5px] font-semibold tabular",
                    isToday ? "bg-brand-600 text-white" : !inMonth ? "text-ink-300" : av.closed ? "text-ink-400" : date < today ? "text-ink-500" : "text-ink-900",
                  )}
                >
                  {d.getDate()}
                </span>
                {av.closed ? (
                  <span className="hidden max-w-[70%] truncate text-[10.5px] text-ink-400 sm:inline" title={av.reason}>
                    {ctx.holidays.has(date) ? "Holiday" : "Closed"}
                  </span>
                ) : (
                  active.length > 0 && <span className="hidden text-[11px] text-ink-400 tabular sm:inline">{active.length}</span>
                )}
              </div>
              <div className="hidden min-w-0 flex-col gap-[3px] sm:flex">
                {shown.map((e) => {
                  const t = toneOf(e.dermId);
                  const off = isInactiveStatus(e.status);
                  return (
                    <button
                      key={e.id}
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onSelect(e);
                      }}
                      className={cn(
                        "flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-[3px] text-left text-[11.5px] transition-colors",
                        off ? "text-ink-400 hover:bg-muted" : cn("text-ink-700 hover:bg-white hover:shadow-card", !inMonth && "opacity-70"),
                      )}
                    >
                      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", off ? "bg-ink-300" : t.dot)} />
                      <span className="shrink-0 tabular text-ink-400">{formatTime12(minutesToTime(e.start)).replace(/ (AM|PM)$/, "")}</span>
                      <span className={cn("truncate font-medium", off && "line-through")}>{e.name}</span>
                    </button>
                  );
                })}
                {more > 0 && (
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onOpenDay(date);
                    }}
                    className="self-start rounded-md px-1.5 py-0.5 text-[11.5px] font-medium text-brand-700 hover:bg-brand-50"
                  >
                    +{more} more
                  </button>
                )}
              </div>
              {active.length > 0 && (
                <div className="flex flex-wrap justify-center gap-[3px] sm:hidden">
                  {active.slice(0, 4).map((e) => (
                    <span key={e.id} className={cn("h-1.5 w-1.5 rounded-full", toneOf(e.dermId).dot)} />
                  ))}
                  {active.length > 4 && <span className="text-[9.5px] leading-none text-ink-400">+{active.length - 4}</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
