import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CheckCircle2, Plus, UserX } from "lucide-react";
import type { Appointment, Dermatologist, ID } from "@/types";
import { clinicHoursFor, findConflictIn } from "@/data/selectors";
import { TONE_CLASSES } from "@/lib/status";
import { clamp, cn, formatTime12 } from "@/lib/utils";
import {
  GRID_END,
  GRID_START,
  SLOT_STEP,
  dermTone,
  formatTimeRange,
  isPastSlot,
  layoutLanes,
  nowMinutes,
  type LaneInfo,
} from "@/features/appointments/schedule";
import { minutesToTime, timeToMinutes, todayISO } from "@/lib/dates";

/* =====================================================================
   Shared time grid for Week (one column per day) and Day (one column per
   dermatologist) views. Handles event layout (lanes), the "now" line,
   click-to-book on empty slots and pointer-based drag to reschedule.
   ===================================================================== */

export interface GridColumn {
  key: string;
  date: string;
  dermatologistId?: ID;
  closed?: boolean;
  isToday?: boolean;
  header: ReactNode;
  appointments: Appointment[];
}

export interface MoveTarget {
  date: string;
  time: string;
  dermatologistId: ID;
}

interface DragState {
  id: ID;
  colKey: string;
  start: number;
}

const GUTTER = 64;
const DRAG_THRESHOLD = 5;

export function canDrag(a: Appointment): boolean {
  return a.status !== "Completed" && a.status !== "Cancelled";
}

function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function TimeGrid({
  columns,
  template,
  minWidth,
  hourPx,
  dermatologists,
  allAppointments,
  selectedId,
  onSelect,
  onCreate,
  onMove,
  overlay,
  showDoctor,
}: {
  columns: GridColumn[];
  /** grid-template-columns for the data columns (the time gutter is added) */
  template: string;
  minWidth: number;
  hourPx: number;
  dermatologists: Dermatologist[];
  allAppointments: readonly Appointment[];
  selectedId?: string | null;
  onSelect: (a: Appointment) => void;
  onCreate: (slot: { date: string; time: string; dermatologistId?: ID }) => void;
  onMove: (a: Appointment, to: MoveTarget) => void;
  overlay?: ReactNode;
  showDoctor?: boolean;
}) {
  const now = useNow();
  const scrollRef = useRef<HTMLDivElement>(null);
  const colEls = useRef(new Map<string, HTMLDivElement>());
  const suppressClick = useRef(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const latest = useRef({ columns, hourPx, onMove });
  latest.current = { columns, hourPx, onMove };
  const session = useRef<{ cleanup: () => void } | null>(null);
  const totalHeight = ((GRID_END - GRID_START) / 60) * hourPx;
  const nowMin = nowMinutes(now);
  const hasToday = columns.some((c) => c.isToday);
  const showNow = hasToday && nowMin >= GRID_START && nowMin <= GRID_END;

  // Scroll so "now" (or opening time) is in view when the visible range changes.
  const columnsKey = columns.map((c) => c.key).join("|");
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = showNow ? ((nowMin - GRID_START) / 60) * hourPx - el.clientHeight / 3 : 0;
    el.scrollTop = Math.max(0, target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnsKey, hourPx]);

  useEffect(() => () => session.current?.cleanup(), []);

  const registerEl = (key: string, el: HTMLDivElement | null) => {
    if (el) colEls.current.set(key, el);
    else colEls.current.delete(key);
  };

  /* ---------------------------------------------------------- drag */
  const beginDrag = (e: ReactPointerEvent<HTMLElement>, a: Appointment, colKey: string) => {
    if (e.button !== 0 || e.pointerType === "touch" || !canDrag(a)) return;
    const el = colEls.current.get(colKey);
    if (!el) return;
    session.current?.cleanup();
    const rect = el.getBoundingClientRect();
    const pointerMin = GRID_START + ((e.clientY - rect.top) / hourPx) * 60;
    const s = {
      startX: e.clientX,
      startY: e.clientY,
      grab: pointerMin - timeToMinutes(a.time),
      active: false,
      target: null as { key: string; start: number } | null,
    };

    const finish = (commit: boolean) => {
      cleanup();
      setDrag(null);
      if (!s.active) return;
      suppressClick.current = true;
      window.setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      if (!commit || !s.target) return;
      const col = latest.current.columns.find((c) => c.key === s.target?.key);
      if (!col) return;
      const time = minutesToTime(s.target.start);
      const dermatologistId = col.dermatologistId ?? a.dermatologistId;
      if (col.date === a.date && time === a.time && dermatologistId === a.dermatologistId) return;
      latest.current.onMove(a, { date: col.date, time, dermatologistId });
    };

    const move = (ev: PointerEvent) => {
      if (!s.active) {
        if (Math.hypot(ev.clientX - s.startX, ev.clientY - s.startY) < DRAG_THRESHOLD) return;
        s.active = true;
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
      }
      ev.preventDefault();
      const { columns: cols, hourPx: hp } = latest.current;
      // Nearest open column horizontally (so dragging slightly outside still works).
      let best: { col: GridColumn; rect: DOMRect; dist: number } | null = null;
      for (const c of cols) {
        if (c.closed) continue;
        const cel = colEls.current.get(c.key);
        if (!cel) continue;
        const r = cel.getBoundingClientRect();
        const dist = ev.clientX < r.left ? r.left - ev.clientX : ev.clientX > r.right ? ev.clientX - r.right : 0;
        if (!best || dist < best.dist) best = { col: c, rect: r, dist };
      }
      if (!best) return;
      const hours = clinicHoursFor(best.col.date);
      if (!hours) return;
      let start = GRID_START + ((ev.clientY - best.rect.top) / hp) * 60 - s.grab;
      start = Math.round(start / SLOT_STEP) * SLOT_STEP;
      start = clamp(start, hours.open, hours.close - a.duration);
      if (!s.target || s.target.key !== best.col.key || s.target.start !== start) {
        s.target = { key: best.col.key, start };
        setDrag({ id: a.id, colKey: best.col.key, start });
      }
      // Gentle auto-scroll near the edges of the scroll container.
      const sc = scrollRef.current;
      if (sc) {
        const r = sc.getBoundingClientRect();
        if (ev.clientY < r.top + 72) sc.scrollTop -= 14;
        else if (ev.clientY > r.bottom - 40) sc.scrollTop += 14;
        if (ev.clientX < r.left + GUTTER + 24) sc.scrollLeft -= 14;
        else if (ev.clientX > r.right - 24) sc.scrollLeft += 14;
      }
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && s.active) {
        ev.preventDefault();
        ev.stopPropagation();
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

  const handleEventClick = (a: Appointment) => {
    if (suppressClick.current) return;
    onSelect(a);
  };

  const dragAppt = drag ? allAppointments.find((x) => x.id === drag.id) : undefined;

  const hours = Array.from({ length: (GRID_END - GRID_START) / 60 + 1 }, (_, i) => GRID_START / 60 + i);
  const gridTemplateColumns = `${GUTTER}px ${template}`;

  return (
    <div className="relative">
      <div ref={scrollRef} className="scroll-thin relative max-h-[calc(100dvh-240px)] min-h-[460px] overflow-auto">
        <div style={{ minWidth, display: "grid", gridTemplateColumns }}>
          {/* header row */}
          <div className="sticky left-0 top-0 z-30 flex items-end justify-end border-b border-line bg-surface px-2 pb-2 text-[10.5px] font-medium text-ink-400">
            IST
          </div>
          {columns.map((c) => (
            <div key={`h-${c.key}`} className={cn("sticky top-0 z-20 border-b border-l border-line bg-surface/95 backdrop-blur", c.closed && "bg-muted/80")}>
              {c.header}
            </div>
          ))}

          {/* time gutter */}
          <div className="sticky left-0 z-10 bg-surface" style={{ height: totalHeight }}>
            {hours.map((h, i) => (
              <span
                key={h}
                className={cn(
                  "absolute right-2.5 text-[11px] font-medium text-ink-400 tabular",
                  i === 0 ? "translate-y-1" : i === hours.length - 1 ? "-translate-y-full" : "-translate-y-1/2",
                )}
                style={{ top: i * hourPx }}
              >
                {formatTime12(`${String(h).padStart(2, "0")}:00`).replace(":00", "")}
              </span>
            ))}
            {showNow && (
              <span
                className="absolute right-1.5 z-10 -translate-y-1/2 rounded-full bg-rose-500 px-1.5 py-px text-[10px] font-semibold text-white tabular shadow-sm"
                style={{ top: ((nowMin - GRID_START) / 60) * hourPx }}
              >
                {formatTime12(minutesToTime(nowMin)).replace(/ (AM|PM)$/, "")}
              </span>
            )}
          </div>

          {/* columns */}
          {columns.map((c) => {
            const ghost =
              drag && dragAppt && drag.colKey === c.key
                ? {
                    appt: dragAppt,
                    start: drag.start,
                    conflict: findConflictIn(
                      allAppointments,
                      c.date,
                      minutesToTime(drag.start),
                      dragAppt.duration,
                      c.dermatologistId ?? dragAppt.dermatologistId,
                      dragAppt.id,
                    ),
                  }
                : null;
            return (
              <ColumnBody
                key={c.key}
                column={c}
                hourPx={hourPx}
                totalHeight={totalHeight}
                dermatologists={dermatologists}
                selectedId={selectedId}
                draggingId={drag?.id}
                ghost={ghost}
                nowMin={showNow && c.isToday ? nowMin : null}
                showDoctor={showDoctor}
                registerEl={registerEl}
                onEventPointerDown={beginDrag}
                onEventClick={handleEventClick}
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

/* ------------------------------------------------------------ column */

function ColumnBody({
  column,
  hourPx,
  totalHeight,
  dermatologists,
  selectedId,
  draggingId,
  ghost,
  nowMin,
  showDoctor,
  registerEl,
  onEventPointerDown,
  onEventClick,
  onCreate,
}: {
  column: GridColumn;
  hourPx: number;
  totalHeight: number;
  dermatologists: Dermatologist[];
  selectedId?: string | null;
  draggingId?: ID;
  ghost: { appt: Appointment; start: number; conflict?: Appointment } | null;
  nowMin: number | null;
  showDoctor?: boolean;
  registerEl: (key: string, el: HTMLDivElement | null) => void;
  onEventPointerDown: (e: ReactPointerEvent<HTMLElement>, a: Appointment, colKey: string) => void;
  onEventClick: (a: Appointment) => void;
  onCreate: (slot: { date: string; time: string; dermatologistId?: ID }) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const lanes = useMemo(() => layoutLanes(column.appointments), [column.appointments]);
  const hours = clinicHoursFor(column.date);
  const isPastDay = column.date < todayISO();
  const y = (min: number) => ((min - GRID_START) / 60) * hourPx;

  const background = {
    height: totalHeight,
    backgroundImage:
      "linear-gradient(to bottom, var(--color-line) 1px, transparent 1px), linear-gradient(to bottom, rgb(15 23 42 / 0.028) 1px, transparent 1px)",
    backgroundSize: `100% ${hourPx}px, 100% ${hourPx / 2}px`,
  };

  if (column.closed || !hours) {
    return (
      <div className="relative border-l border-line bg-muted/60" style={background}>
        <div
          className="absolute inset-0"
          style={{ backgroundImage: "repeating-linear-gradient(135deg, rgb(15 23 42 / 0.035) 0 6px, transparent 6px 12px)" }}
        />
        <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-90 whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.18em] text-ink-400">
          Closed
        </span>
      </div>
    );
  }

  const slotFromEvent = (clientY: number, el: HTMLElement): number | null => {
    const r = el.getBoundingClientRect();
    const min = GRID_START + Math.floor((((clientY - r.top) / hourPx) * 60) / SLOT_STEP) * SLOT_STEP;
    if (min < hours.open || min + SLOT_STEP > hours.close) return null;
    if (isPastSlot(column.date, minutesToTime(min + SLOT_STEP - 1))) return null;
    return min;
  };

  return (
    <div
      ref={(el) => registerEl(column.key, el)}
      className={cn("relative border-l border-line", isPastDay && "bg-canvas/60", column.isToday && "bg-brand-50/[0.18]")}
      style={background}
    >
      {/* before-opening shading (weekdays open at 12) */}
      {hours.open > GRID_START && (
        <div
          className="absolute inset-x-0 top-0 flex items-end justify-center pb-1.5"
          style={{
            height: y(hours.open),
            backgroundImage: "repeating-linear-gradient(135deg, rgb(15 23 42 / 0.03) 0 6px, transparent 6px 12px)",
          }}
        >
          <span className="text-[10.5px] text-ink-400">Opens {formatTime12(minutesToTime(hours.open))}</span>
        </div>
      )}

      {/* click-to-book layer */}
      <div
        className="absolute inset-x-0"
        style={{ top: y(hours.open), height: y(hours.close) - y(hours.open) }}
        onPointerMove={(e) => {
          if (draggingId || e.pointerType === "touch") return;
          const m = slotFromEvent(e.clientY, e.currentTarget);
          setHover((h) => (h === m ? h : m));
        }}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          const m = slotFromEvent(e.clientY, e.currentTarget);
          if (m == null) return;
          onCreate({ date: column.date, time: minutesToTime(m), dermatologistId: column.dermatologistId });
        }}
      >
        {hover != null && !draggingId && (
          <div
            className="pointer-events-none absolute inset-x-1 flex items-center gap-1 rounded-md bg-brand-50/90 px-1.5 text-[11px] font-medium text-brand-700 ring-1 ring-inset ring-brand-500/30"
            style={{ top: y(hover) - y(hours.open), height: (SLOT_STEP / 60) * hourPx * 2 - 2 }}
          >
            <Plus size={11} strokeWidth={2.5} />
            {formatTime12(minutesToTime(hover))}
          </div>
        )}
      </div>

      {/* events */}
      {column.appointments.map((a) => (
        <EventBlock
          key={a.id}
          a={a}
          lane={lanes.get(a.id) ?? { lane: 0, lanes: 1 }}
          top={y(timeToMinutes(a.time))}
          height={Math.max((a.duration / 60) * hourPx - 2, 14)}
          tone={dermTone(dermatologists, a.dermatologistId)}
          derm={showDoctor ? dermatologists.find((d) => d.id === a.dermatologistId) : undefined}
          selected={selectedId === a.id}
          dragging={draggingId === a.id}
          onPointerDown={(e) => onEventPointerDown(e, a, column.key)}
          onClick={() => onEventClick(a)}
        />
      ))}

      {/* drag ghost */}
      {ghost && (
        <div
          className={cn(
            "pointer-events-none absolute inset-x-1 z-20 overflow-hidden rounded-[7px] border-2 border-dashed px-2 py-1 text-[11.5px] font-medium shadow-pop",
            ghost.conflict ? "border-rose-400 bg-rose-50/95 text-rose-700" : "border-brand-500 bg-white/95 text-brand-800",
          )}
          style={{ top: y(ghost.start), height: Math.max((ghost.appt.duration / 60) * hourPx - 2, 18) }}
        >
          <div className="truncate tabular">{formatTimeRange(minutesToTime(ghost.start), ghost.appt.duration)}</div>
          {(ghost.appt.duration / 60) * hourPx > 30 && (
            <div className="truncate text-[11px] opacity-80">
              {ghost.conflict ? `Overlaps ${ghost.conflict.patientName}` : ghost.appt.patientName}
            </div>
          )}
        </div>
      )}

      {/* now line */}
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

/* ------------------------------------------------------------- event */

function EventBlock({
  a,
  lane,
  top,
  height,
  tone,
  derm,
  selected,
  dragging,
  onPointerDown,
  onClick,
}: {
  a: Appointment;
  lane: LaneInfo;
  top: number;
  height: number;
  tone: keyof typeof TONE_CLASSES;
  derm?: Dermatologist;
  selected: boolean;
  dragging: boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onClick: () => void;
}) {
  const t = TONE_CLASSES[tone];
  const cancelled = a.status === "Cancelled";
  const noShow = a.status === "No-show";
  const completed = a.status === "Completed";
  const checkedIn = a.status === "Checked-in";
  const draggable = canDrag(a);
  const width = 100 / lane.lanes;
  const time12 = formatTime12(a.time);
  const tier = height < 30 ? 1 : height < 50 ? 2 : 3;

  const statusMark = completed ? (
    <CheckCircle2 size={11.5} className="shrink-0" aria-label="Completed" />
  ) : checkedIn ? (
    <span className="relative mt-px inline-flex h-2 w-2 shrink-0 rounded-full bg-violet-500 animate-pulse-ring" aria-label="Checked in" />
  ) : noShow ? (
    <UserX size={11.5} className="shrink-0" aria-label="No-show" />
  ) : null;

  return (
    <button
      type="button"
      onPointerDown={onPointerDown}
      onClick={onClick}
      aria-label={`${time12}, ${a.patientName}, ${a.type}, ${a.status}`}
      className={cn(
        "group absolute overflow-hidden rounded-[7px] border-l-[3px] text-left outline-none transition-[box-shadow,opacity,transform] duration-150 focus-visible:ring-2 focus-visible:ring-brand-500",
        cancelled
          ? "z-[1] border-ink-300 bg-muted/90 text-ink-400 hover:bg-muted"
          : noShow
            ? "z-[2] border-rose-300 bg-rose-50/90 text-rose-700/80 hover:shadow-[0_6px_16px_-10px_rgb(15_23_42/0.4)]"
            : cn(t.bg, t.border, t.text, "z-[3] ring-1 ring-inset ring-ink-900/[0.04] hover:z-[4] hover:shadow-[0_8px_20px_-10px_rgb(15_23_42/0.45)]"),
        completed && "opacity-[0.88]",
        draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        selected && "z-[5] shadow-[0_0_0_2px_white,0_0_0_3.5px_var(--color-brand-500)]",
        dragging && "opacity-35",
      )}
      style={{
        top,
        height,
        left: `calc(${lane.lane * width}% + 3px)`,
        width: `calc(${width}% - ${lane.lanes > 1 ? 4 : 7}px)`,
      }}
    >
      {tier === 1 ? (
        <div className="flex h-full items-center gap-1 px-1.5 text-[11px] leading-none">
          <span className={cn("truncate font-semibold", cancelled && "line-through")}>{a.patientName}</span>
          <span className="shrink-0 tabular opacity-70">{time12.replace(/ (AM|PM)$/, "")}</span>
          {statusMark && <span className="ml-auto">{statusMark}</span>}
        </div>
      ) : (
        <div className="flex h-full flex-col px-2 py-[3px]">
          <div className="flex items-center gap-1 text-[10.5px] font-medium leading-[14px] tabular opacity-75">
            <span className="truncate">{tier === 3 ? formatTimeRange(a.time, a.duration) : time12}</span>
            {statusMark && <span className="ml-auto">{statusMark}</span>}
          </div>
          <div className={cn("truncate text-[12px] font-semibold leading-[15px] tracking-[-0.005em]", cancelled && "line-through")}>
            {a.patientName}
          </div>
          {tier === 3 && (
            <div className="truncate text-[11px] leading-[14px] opacity-75">{noShow ? "No-show" : cancelled ? "Cancelled" : a.type}</div>
          )}
          {tier === 3 && derm && height >= 66 && (
            <div className="mt-auto flex items-center gap-1 pb-0.5 text-[10.5px] opacity-70">
              <span className={cn("h-1.5 w-1.5 rounded-full", t.dot)} />
              <span className="truncate">{derm.name.replace(/^Dr\.?\s+/, "Dr ")}</span>
            </div>
          )}
        </div>
      )}
    </button>
  );
}
