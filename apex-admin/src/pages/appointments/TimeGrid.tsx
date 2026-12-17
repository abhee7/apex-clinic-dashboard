import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CheckCircle2, Plus, Stethoscope, UserX } from "lucide-react";
import { clamp, cn, formatTime12 } from "@/lib/utils";
import { minutesToTime } from "@/lib/dates";
import {
  APPOINTMENT_STATUS_LABEL,
  doctorName,
  formatTimeRange,
  istNowMinutes,
  istToday,
  layoutLanes,
  overlapping,
  type Booking,
  type LaneInfo,
  type MinuteRange,
  type ToneClasses,
} from "@/features/appointments/schedule";
import type { CalEvent } from "./calendar";

/* =====================================================================
   Shared time grid for Week (one column per day) and Day (one column per
   dermatologist) views: event lanes, the "now" line, clinic-hours
   shading, click-to-book on open slots and pointer drag to reschedule.
   ===================================================================== */

export interface GridColumn {
  key: string;
  date: string;
  dermatologistId?: string | null;
  /** reason when the column is closed all day (holiday, leave, clinic closed) */
  closed?: string;
  /** bookable ranges (minutes) */
  ranges: MinuteRange[];
  isToday?: boolean;
  header: ReactNode;
  events: CalEvent[];
}

export interface MoveTarget {
  date: string;
  start: number;
  dermatologistId: string | null;
}

interface DragState {
  id: string;
  colKey: string;
  start: number;
}

const GUTTER = 64;
const DRAG_THRESHOLD = 5;

function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export interface TimeGridProps {
  columns: GridColumn[];
  template: string;
  minWidth: number;
  hourPx: number;
  gridStart: number;
  gridEnd: number;
  step: number;
  toneOf: (dermId: string | null) => ToneClasses;
  nameOf: (dermId: string | null) => string | null;
  allEvents: readonly CalEvent[];
  selectedId?: string | null;
  onSelect: (e: CalEvent) => void;
  onCreate?: (slot: { date: string; time: string; dermatologistId?: string | null }) => void;
  onMove?: (e: CalEvent, to: MoveTarget) => void;
  canDrag: (e: CalEvent) => boolean;
  overlay?: ReactNode;
  showDoctor?: boolean;
}

export function TimeGrid({
  columns,
  template,
  minWidth,
  hourPx,
  gridStart,
  gridEnd,
  step,
  toneOf,
  nameOf,
  allEvents,
  selectedId,
  onSelect,
  onCreate,
  onMove,
  canDrag,
  overlay,
  showDoctor,
}: TimeGridProps) {
  const now = useNow();
  const scrollRef = useRef<HTMLDivElement>(null);
  const colEls = useRef(new Map<string, HTMLDivElement>());
  const suppressClick = useRef(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const latest = useRef({ columns, hourPx, onMove, gridStart, step });
  latest.current = { columns, hourPx, onMove, gridStart, step };
  const session = useRef<{ cleanup: () => void } | null>(null);
  const totalHeight = ((gridEnd - gridStart) / 60) * hourPx;
  const nowMin = istNowMinutes(now);
  const hasToday = columns.some((c) => c.isToday);
  const showNow = hasToday && nowMin >= gridStart && nowMin <= gridEnd;
  const bookings = useMemo<Array<Booking & { dermId: string | null }>>(
    () => allEvents.map((e) => ({ id: e.id, date: e.date, start: e.start, end: e.end, status: e.status, label: e.name, dermId: e.dermId })),
    [allEvents],
  );

  const columnsKey = columns.map((c) => c.key).join("|");
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = showNow ? ((nowMin - gridStart) / 60) * hourPx - el.clientHeight / 3 : 0;
    el.scrollTop = Math.max(0, target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnsKey, hourPx]);

  useEffect(() => () => session.current?.cleanup(), []);

  const registerEl = (key: string, el: HTMLDivElement | null) => {
    if (el) colEls.current.set(key, el);
    else colEls.current.delete(key);
  };

  /* ---------------------------------------------------------- drag */
  const beginDrag = (e: ReactPointerEvent<HTMLElement>, ev: CalEvent, colKey: string) => {
    if (!onMove || e.button !== 0 || e.pointerType === "touch" || !canDrag(ev)) return;
    const el = colEls.current.get(colKey);
    if (!el) return;
    session.current?.cleanup();
    const rect = el.getBoundingClientRect();
    const pointerMin = gridStart + ((e.clientY - rect.top) / hourPx) * 60;
    const s = { startX: e.clientX, startY: e.clientY, grab: pointerMin - ev.start, active: false, target: null as { key: string; start: number } | null };

    const finish = (commit: boolean) => {
      cleanup();
      setDrag(null);
      if (!s.active) return;
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 0);
      if (!commit || !s.target) return;
      const col = latest.current.columns.find((c) => c.key === s.target?.key);
      if (!col) return;
      const dermatologistId = col.dermatologistId !== undefined ? col.dermatologistId : ev.dermId;
      if (col.date === ev.date && s.target.start === ev.start && dermatologistId === ev.dermId) return;
      latest.current.onMove?.(ev, { date: col.date, start: s.target.start, dermatologistId });
    };

    const move = (pe: PointerEvent) => {
      if (!s.active) {
        if (Math.hypot(pe.clientX - s.startX, pe.clientY - s.startY) < DRAG_THRESHOLD) return;
        s.active = true;
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
      }
      pe.preventDefault();
      const { columns: cols, hourPx: hp, gridStart: gs, step: st } = latest.current;
      let best: { col: GridColumn; rect: DOMRect; dist: number } | null = null;
      for (const c of cols) {
        if (c.closed || !c.ranges.length) continue;
        const cel = colEls.current.get(c.key);
        if (!cel) continue;
        const r = cel.getBoundingClientRect();
        const dist = pe.clientX < r.left ? r.left - pe.clientX : pe.clientX > r.right ? pe.clientX - r.right : 0;
        if (!best || dist < best.dist) best = { col: c, rect: r, dist };
      }
      if (!best) return;
      let start = gs + ((pe.clientY - best.rect.top) / hp) * 60 - s.grab;
      start = Math.round(start / st) * st;
      // keep inside one of the column's open ranges
      const ranges = best.col.ranges;
      const fit = ranges.find((r) => start >= r.start && start + ev.duration <= r.end);
      if (!fit) {
        const nearest = ranges.reduce((a, r) => (Math.abs(r.start - start) < Math.abs(a.start - start) ? r : a), ranges[0]);
        start = clamp(start, nearest.start, Math.max(nearest.start, nearest.end - ev.duration));
      }
      if (!s.target || s.target.key !== best.col.key || s.target.start !== start) {
        s.target = { key: best.col.key, start };
        setDrag({ id: ev.id, colKey: best.col.key, start });
      }
      const sc = scrollRef.current;
      if (sc) {
        const r = sc.getBoundingClientRect();
        if (pe.clientY < r.top + 72) sc.scrollTop -= 14;
        else if (pe.clientY > r.bottom - 40) sc.scrollTop += 14;
        if (pe.clientX < r.left + GUTTER + 24) sc.scrollLeft -= 14;
        else if (pe.clientX > r.right - 24) sc.scrollLeft += 14;
      }
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const key = (ke: KeyboardEvent) => {
      if (ke.key === "Escape" && s.active) {
        ke.preventDefault();
        ke.stopPropagation();
        finish(false);
      }
    };
    function cleanup() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      session.current = null;
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
    session.current = { cleanup };
  };

  const dragEv = drag ? allEvents.find((x) => x.id === drag.id) : undefined;
  const hours = Array.from({ length: (gridEnd - gridStart) / 60 + 1 }, (_, i) => gridStart / 60 + i);

  return (
    <div className="relative">
      <div ref={scrollRef} className="scroll-thin relative max-h-[calc(100dvh-240px)] min-h-[460px] overflow-auto">
        <div style={{ minWidth, display: "grid", gridTemplateColumns: `${GUTTER}px ${template}` }}>
          <div className="sticky left-0 top-0 z-30 flex items-end justify-end border-b border-line bg-surface px-2 pb-2 text-[10.5px] font-medium text-ink-400">IST</div>
          {columns.map((c) => (
            <div key={`h-${c.key}`} className={cn("sticky top-0 z-20 border-b border-l border-line bg-surface/95 backdrop-blur", c.closed && "bg-muted/80")}>
              {c.header}
            </div>
          ))}

          <div className="sticky left-0 z-10 bg-surface" style={{ height: totalHeight }}>
            {hours.map((h, i) => (
              <span
                key={h}
                className={cn("absolute right-2.5 text-[11px] font-medium text-ink-400 tabular", i === 0 ? "translate-y-1" : i === hours.length - 1 ? "-translate-y-full" : "-translate-y-1/2")}
                style={{ top: i * hourPx }}
              >
                {formatTime12(`${String(h % 24).padStart(2, "0")}:00`).replace(":00", "")}
              </span>
            ))}
            {showNow && (
              <span
                className="absolute right-1.5 z-10 -translate-y-1/2 rounded-full bg-rose-500 px-1.5 py-px text-[10px] font-semibold text-white tabular shadow-sm"
                style={{ top: ((nowMin - gridStart) / 60) * hourPx }}
              >
                {formatTime12(minutesToTime(nowMin)).replace(/ (AM|PM)$/, "")}
              </span>
            )}
          </div>

          {columns.map((c) => {
            let ghost: { ev: CalEvent; start: number; conflict?: Booking } | null = null;
            if (drag && dragEv && drag.colKey === c.key) {
              const target = c.dermatologistId !== undefined ? c.dermatologistId : dragEv.dermId;
              const sameDoctor = target ? bookings.filter((b) => b.dermId === target) : [];
              ghost = { ev: dragEv, start: drag.start, conflict: target ? overlapping(sameDoctor, c.date, drag.start, drag.start + dragEv.duration, dragEv.id) : undefined };
            }
            return (
              <ColumnBody
                key={c.key}
                column={c}
                hourPx={hourPx}
                gridStart={gridStart}
                step={step}
                totalHeight={totalHeight}
                toneOf={toneOf}
                nameOf={nameOf}
                selectedId={selectedId}
                draggingId={drag?.id}
                ghost={ghost}
                nowMin={showNow && c.isToday ? nowMin : null}
                showDoctor={showDoctor}
                registerEl={registerEl}
                canDrag={(ev) => !!onMove && canDrag(ev)}
                onEventPointerDown={beginDrag}
                onEventClick={(ev) => !suppressClick.current && onSelect(ev)}
                onCreate={onCreate}
              />
            );
          })}
        </div>
      </div>
      {overlay && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[72px] z-30 grid place-items-center p-6">
          <div className="pointer-events-auto">{overlay}</div>
        </div>
      )}
    </div>
  );
}

const HATCH = "repeating-linear-gradient(135deg, rgb(15 23 42 / 0.035) 0 6px, transparent 6px 12px)";

function ColumnBody({
  column,
  hourPx,
  gridStart,
  step,
  totalHeight,
  toneOf,
  nameOf,
  selectedId,
  draggingId,
  ghost,
  nowMin,
  showDoctor,
  registerEl,
  canDrag,
  onEventPointerDown,
  onEventClick,
  onCreate,
}: {
  column: GridColumn;
  hourPx: number;
  gridStart: number;
  step: number;
  totalHeight: number;
  toneOf: (dermId: string | null) => ToneClasses;
  nameOf: (dermId: string | null) => string | null;
  selectedId?: string | null;
  draggingId?: string;
  ghost: { ev: CalEvent; start: number; conflict?: Booking } | null;
  nowMin: number | null;
  showDoctor?: boolean;
  registerEl: (key: string, el: HTMLDivElement | null) => void;
  canDrag: (ev: CalEvent) => boolean;
  onEventPointerDown: (e: ReactPointerEvent<HTMLElement>, ev: CalEvent, colKey: string) => void;
  onEventClick: (ev: CalEvent) => void;
  onCreate?: (slot: { date: string; time: string; dermatologistId?: string | null }) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const lanes = useMemo(() => layoutLanes(column.events), [column.events]);
  const today = istToday();
  const isPastDay = column.date < today;
  const y = (min: number) => ((min - gridStart) / 60) * hourPx;
  const background = {
    height: totalHeight,
    backgroundImage: "linear-gradient(to bottom, var(--color-line) 1px, transparent 1px), linear-gradient(to bottom, rgb(15 23 42 / 0.028) 1px, transparent 1px)",
    backgroundSize: `100% ${hourPx}px, 100% ${hourPx / 2}px`,
  };

  // closed stretches between/around the open ranges
  const gridEnd = gridStart + (totalHeight / hourPx) * 60;
  const closedBands: MinuteRange[] = [];
  let cursor = gridStart;
  for (const r of column.ranges) {
    if (r.start > cursor) closedBands.push({ start: cursor, end: r.start });
    cursor = Math.max(cursor, r.end);
  }
  if (cursor < gridEnd) closedBands.push({ start: cursor, end: gridEnd });

  const slotAt = (clientY: number, el: HTMLElement): number | null => {
    const r = el.getBoundingClientRect();
    const min = gridStart + Math.floor((((clientY - r.top) / hourPx) * 60) / step) * step;
    if (!column.ranges.some((rg) => min >= rg.start && min + step <= rg.end)) return null;
    if (column.date < today || (column.date === today && min + step <= istNowMinutes())) return null;
    return min;
  };

  return (
    <div
      ref={(el) => registerEl(column.key, el)}
      className={cn("relative border-l border-line", column.closed ? "bg-muted/60" : isPastDay && "bg-canvas/60", column.isToday && !column.closed && "bg-brand-50/[0.18]")}
      style={background}
    >
      {column.closed ? (
        <>
          <div className="absolute inset-0" style={{ backgroundImage: HATCH }} />
          <span className="absolute left-1/2 top-1/2 max-w-[400px] -translate-x-1/2 -translate-y-1/2 -rotate-90 truncate whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.14em] text-ink-400">
            {column.closed}
          </span>
        </>
      ) : (
        closedBands.map((b) => (
          <div key={b.start} className="absolute inset-x-0 flex items-end justify-center pb-1.5" style={{ top: y(b.start), height: y(b.end) - y(b.start), backgroundImage: HATCH }}>
            {b.end - b.start >= 45 && b.start === gridStart && column.ranges[0] && (
              <span className="text-[10.5px] text-ink-400">Opens {formatTime12(minutesToTime(column.ranges[0].start))}</span>
            )}
          </div>
        ))
      )}

      {!column.closed && onCreate && (
        <div
          className="absolute inset-0"
          onPointerMove={(e) => {
            if (draggingId || e.pointerType === "touch") return;
            const m = slotAt(e.clientY, e.currentTarget);
            setHover((h) => (h === m ? h : m));
          }}
          onPointerLeave={() => setHover(null)}
          onClick={(e) => {
            const m = slotAt(e.clientY, e.currentTarget);
            if (m == null) return;
            onCreate({ date: column.date, time: minutesToTime(m), dermatologistId: column.dermatologistId });
          }}
        >
          {hover != null && !draggingId && (
            <div
              className="pointer-events-none absolute inset-x-1 flex items-center gap-1 rounded-md bg-brand-50/90 px-1.5 text-[11px] font-medium text-brand-700 ring-1 ring-inset ring-brand-500/30"
              style={{ top: y(hover), height: Math.max(18, (step / 60) * hourPx * 2 - 2) }}
            >
              <Plus size={11} strokeWidth={2.5} />
              {formatTime12(minutesToTime(hover))}
            </div>
          )}
        </div>
      )}

      {column.events.map((ev) => (
        <EventBlock
          key={ev.id}
          ev={ev}
          lane={lanes.get(ev.id) ?? { lane: 0, lanes: 1 }}
          top={y(ev.start)}
          height={Math.max((ev.duration / 60) * hourPx - 2, 14)}
          tone={toneOf(ev.dermId)}
          doctor={showDoctor ? nameOf(ev.dermId) : null}
          selected={selectedId === ev.id}
          dragging={draggingId === ev.id}
          draggable={canDrag(ev)}
          onPointerDown={(e) => onEventPointerDown(e, ev, column.key)}
          onClick={() => onEventClick(ev)}
        />
      ))}

      {ghost && (
        <div
          className={cn(
            "pointer-events-none absolute inset-x-1 z-20 overflow-hidden rounded-[7px] border-2 border-dashed px-2 py-1 text-[11.5px] font-medium shadow-pop",
            ghost.conflict ? "border-rose-400 bg-rose-50/95 text-rose-700" : "border-brand-500 bg-white/95 text-brand-800",
          )}
          style={{ top: y(ghost.start), height: Math.max((ghost.ev.duration / 60) * hourPx - 2, 18) }}
        >
          <div className="truncate tabular">{formatTimeRange(ghost.start, ghost.ev.duration)}</div>
          {(ghost.ev.duration / 60) * hourPx > 30 && <div className="truncate text-[11px] opacity-80">{ghost.conflict ? `Overlaps ${ghost.conflict.label}` : ghost.ev.name}</div>}
        </div>
      )}

      {nowMin != null && (
        <div className="pointer-events-none absolute inset-x-0 z-[15]" style={{ top: y(nowMin) }}>
          <div className="relative h-[1.5px] bg-rose-500">
            <span className="absolute -left-[5px] -top-[4px] h-[9px] w-[9px] rounded-full bg-rose-500 ring-2 ring-white" />
          </div>
        </div>
      )}
    </div>
  );
}

function EventBlock({
  ev,
  lane,
  top,
  height,
  tone: t,
  doctor,
  selected,
  dragging,
  draggable,
  onPointerDown,
  onClick,
}: {
  ev: CalEvent;
  lane: LaneInfo;
  top: number;
  height: number;
  tone: ToneClasses;
  doctor: string | null;
  selected: boolean;
  dragging: boolean;
  draggable: boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onClick: () => void;
}) {
  const cancelled = ev.status === "cancelled" || ev.status === "rejected";
  const noShow = ev.status === "no_show";
  const requested = ev.status === "requested";
  const width = 100 / lane.lanes;
  const time12 = formatTime12(minutesToTime(ev.start));
  const tier = height < 30 ? 1 : height < 50 ? 2 : 3;
  const statusMark =
    ev.status === "completed" ? (
      <CheckCircle2 size={11.5} className="shrink-0" aria-label="Completed" />
    ) : ev.status === "checked_in" ? (
      <span className="relative mt-px inline-flex h-2 w-2 shrink-0 animate-pulse-ring rounded-full bg-violet-500" aria-label="Checked in" />
    ) : ev.status === "in_consultation" ? (
      <Stethoscope size={11.5} className="shrink-0" aria-label="In consultation" />
    ) : noShow ? (
      <UserX size={11.5} className="shrink-0" aria-label="No-show" />
    ) : null;

  return (
    <button
      type="button"
      onPointerDown={onPointerDown}
      onClick={onClick}
      aria-label={`${time12}, ${ev.name}, ${ev.label}, ${APPOINTMENT_STATUS_LABEL[ev.status]}`}
      className={cn(
        "group absolute overflow-hidden rounded-[7px] border-l-[3px] text-left outline-none transition-[box-shadow,opacity,transform] duration-150 focus-visible:ring-2 focus-visible:ring-brand-500",
        cancelled
          ? "z-[1] border-ink-300 bg-muted/90 text-ink-400 hover:bg-muted"
          : noShow
            ? "z-[2] border-rose-300 bg-rose-50/90 text-rose-700/80"
            : requested
              ? "z-[3] border-dashed border-amber-400 bg-amber-50/90 text-amber-900"
              : cn(t.bg, t.border, t.text, "z-[3] ring-1 ring-inset ring-ink-900/[0.04] hover:z-[4] hover:shadow-[0_8px_20px_-10px_rgb(15_23_42/0.45)]"),
        ev.status === "completed" && "opacity-[0.88]",
        draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        selected && "z-[5] shadow-[0_0_0_2px_white,0_0_0_3.5px_var(--color-brand-500)]",
        dragging && "opacity-35",
      )}
      style={{ top, height, left: `calc(${lane.lane * width}% + 3px)`, width: `calc(${width}% - ${lane.lanes > 1 ? 4 : 7}px)` }}
    >
      {tier === 1 ? (
        <div className="flex h-full items-center gap-1 px-1.5 text-[11px] leading-none">
          <span className={cn("truncate font-semibold", cancelled && "line-through")}>{ev.name}</span>
          <span className="shrink-0 tabular opacity-70">{time12.replace(/ (AM|PM)$/, "")}</span>
          {statusMark && <span className="ml-auto">{statusMark}</span>}
        </div>
      ) : (
        <div className="flex h-full flex-col px-2 py-[3px]">
          <div className="flex items-center gap-1 text-[10.5px] font-medium leading-[14px] tabular opacity-75">
            <span className="truncate">{tier === 3 ? formatTimeRange(ev.start, ev.duration) : time12}</span>
            {statusMark && <span className="ml-auto">{statusMark}</span>}
          </div>
          <div className={cn("truncate text-[12px] font-semibold leading-[15px] tracking-[-0.005em]", cancelled && "line-through")}>{ev.name}</div>
          {tier === 3 && <div className="truncate text-[11px] leading-[14px] opacity-75">{cancelled || noShow || requested ? APPOINTMENT_STATUS_LABEL[ev.status] : ev.label}</div>}
          {tier === 3 && doctor && height >= 66 && (
            <div className="mt-auto flex items-center gap-1 pb-0.5 text-[10.5px] opacity-70">
              <span className={cn("h-1.5 w-1.5 rounded-full", t.dot)} />
              <span className="truncate">{doctorName(doctor)}</span>
            </div>
          )}
        </div>
      )}
    </button>
  );
}
