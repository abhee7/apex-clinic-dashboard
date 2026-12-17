import { useMemo, type ReactNode } from "react";
import { CalendarOff } from "lucide-react";
import type { Appointment, Dermatologist, ID } from "@/types";
import { clinicHoursFor } from "@/data/selectors";
import { Button, EmptyState } from "@/components/ui";
import { TONE_CLASSES } from "@/lib/status";
import { cn, formatTime12 } from "@/lib/utils";
import { isSunday, monthGridDates, sameMonth, weekDates } from "@/features/appointments/schedule";
import { TimeGrid, type GridColumn, type MoveTarget } from "./TimeGrid";
import { addDaysISO, toDate, todayISO, WEEKDAYS_SHORT } from "@/lib/dates";

export function groupByDate(list: readonly Appointment[]): Map<string, Appointment[]> {
  const map = new Map<string, Appointment[]>();
  for (const a of list) {
    const arr = map.get(a.date);
    if (arr) arr.push(a);
    else map.set(a.date, [a]);
  }
  for (const arr of map.values()) arr.sort((x, y) => x.time.localeCompare(y.time));
  return map;
}

const countLabel = (n: number) => (n ? `${n} appt${n === 1 ? "" : "s"}` : "No appts");

interface GridViewProps {
  cursor: string;
  appointments: readonly Appointment[]; // already filtered
  allAppointments: readonly Appointment[];
  dermatologists: Dermatologist[];
  hourPx: number;
  selectedId?: string | null;
  onSelect: (a: Appointment) => void;
  onCreate: (slot: { date: string; time: string; dermatologistId?: ID }) => void;
  onMove: (a: Appointment, to: MoveTarget) => void;
  overlay?: ReactNode;
}

/* ================================================================ week */

export function WeekView(props: GridViewProps & { onOpenDay: (date: string) => void }) {
  const { cursor, appointments, onOpenDay } = props;
  const today = todayISO();
  const byDate = useMemo(() => groupByDate(appointments), [appointments]);
  const columns: GridColumn[] = weekDates(cursor).map((date) => {
    const closed = !clinicHoursFor(date);
    const list = byDate.get(date) ?? EMPTY;
    const count = list.filter((a) => a.status !== "Cancelled").length;
    const d = toDate(date);
    const isToday = date === today;
    return {
      key: date,
      date,
      closed,
      isToday,
      appointments: closed ? EMPTY : list,
      header: closed ? (
        <div className="flex flex-col items-center gap-0.5 py-2.5 text-ink-400">
          <span className="text-[10.5px] font-medium uppercase tracking-[0.08em]">{WEEKDAYS_SHORT[d.getDay()]}</span>
          <span className="grid h-7 place-items-center text-[14px] font-semibold tabular">{d.getDate()}</span>
          <span className="text-[10.5px]">Closed</span>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onOpenDay(date)}
          aria-label={`Open ${date} in day view`}
          className="group flex w-full flex-col items-center gap-0.5 py-2.5 transition-colors hover:bg-muted/60"
        >
          <span className={cn("text-[10.5px] font-medium uppercase tracking-[0.08em]", isToday ? "text-brand-700" : "text-ink-400")}>
            {WEEKDAYS_SHORT[d.getDay()]}
          </span>
          <span
            className={cn(
              "grid h-7 min-w-7 place-items-center rounded-full px-1.5 text-[15px] font-semibold tabular transition-colors",
              isToday
                ? "bg-brand-600 text-white shadow-[0_4px_10px_-4px_rgb(13_148_136/0.7)]"
                : date < today
                  ? "text-ink-400 group-hover:bg-ink-900/5"
                  : "text-ink-900 group-hover:bg-ink-900/5",
            )}
          >
            {d.getDate()}
          </span>
          <span className={cn("text-[11px] tabular", count ? "text-ink-500" : "text-ink-300")}>{countLabel(count)}</span>
        </button>
      ),
    };
  });
  return <TimeGrid {...props} columns={columns} template="repeat(6, minmax(112px, 1fr)) 48px" minWidth={64 + 6 * 112 + 48} showDoctor />;
}

const EMPTY: Appointment[] = [];

/* ================================================================= day */

export function DayView(props: GridViewProps & { onNextDay: () => void }) {
  const { cursor, appointments, dermatologists, onNextDay } = props;
  const today = todayISO();
  const list = useMemo(() => appointments.filter((a) => a.date === cursor), [appointments, cursor]);
  const byDerm = useMemo(() => {
    const map = new Map<ID, Appointment[]>();
    for (const a of list) {
      const arr = map.get(a.dermatologistId);
      if (arr) arr.push(a);
      else map.set(a.dermatologistId, [a]);
    }
    return map;
  }, [list]);

  if (isSunday(cursor)) {
    return (
      <EmptyState
        icon={CalendarOff}
        title="The clinic is closed on Sundays"
        description="APEX is open Monday to Friday 12–9 PM and Saturday 11 AM–9 PM."
        action={
          <Button variant="secondary" onClick={onNextDay}>
            Go to Monday
          </Button>
        }
        className="min-h-[460px]"
      />
    );
  }

  const columns: GridColumn[] = dermatologists.map((d) => {
    const items = byDerm.get(d.id) ?? EMPTY;
    const count = items.filter((a) => a.status !== "Cancelled").length;
    const tone = TONE_CLASSES[d.tone];
    return {
      key: d.id,
      date: cursor,
      dermatologistId: d.id,
      isToday: cursor === today,
      appointments: items,
      header: (
        <div className="flex items-center gap-2.5 px-3 py-3">
          <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold ring-2 ring-white", tone.soft, tone.text)}>
            {d.initials}
          </span>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-ink-900">{d.name}</div>
            <div className="truncate text-[11.5px] text-ink-500 tabular">{countLabel(count)}</div>
          </div>
        </div>
      ),
    };
  });
  return (
    <TimeGrid
      {...props}
      columns={columns}
      template={`repeat(${Math.max(1, columns.length)}, minmax(190px, 1fr))`}
      minWidth={64 + Math.max(1, columns.length) * 190}
    />
  );
}

/* =============================================================== month */

export function MonthView({
  cursor,
  appointments,
  dermatologists,
  onSelect,
  onOpenDay,
}: {
  cursor: string;
  appointments: readonly Appointment[];
  dermatologists: Dermatologist[];
  onSelect: (a: Appointment) => void;
  onOpenDay: (date: string) => void;
}) {
  const today = todayISO();
  const dates = monthGridDates(cursor);
  const byDate = useMemo(() => groupByDate(appointments), [appointments]);
  const toneOf = (id: ID) => TONE_CLASSES[dermatologists.find((d) => d.id === id)?.tone ?? "teal"];

  return (
    <div>
      <div className="grid grid-cols-7 border-b border-line bg-surface">
        {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
          <div
            key={wd}
            className={cn("px-2 py-2.5 text-center text-[10.5px] font-medium uppercase tracking-[0.08em] sm:text-left sm:px-3", wd === 0 ? "text-ink-300" : "text-ink-400")}
          >
            {WEEKDAYS_SHORT[wd]}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 grid-rows-6">
        {dates.map((date, i) => {
          const d = toDate(date);
          const inMonth = sameMonth(date, cursor);
          const closed = !clinicHoursFor(date);
          const list = byDate.get(date) ?? EMPTY;
          const active = list.filter((a) => a.status !== "Cancelled");
          const shown = list.slice(0, 3);
          const more = list.length - shown.length;
          const isToday = date === today;
          return (
            <div
              key={date}
              role={closed ? undefined : "button"}
              tabIndex={closed ? undefined : 0}
              aria-label={closed ? undefined : `${date}: ${active.length} appointments. Open day view`}
              onClick={closed ? undefined : () => onOpenDay(date)}
              onKeyDown={
                closed
                  ? undefined
                  : (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onOpenDay(date);
                      }
                    }
              }
              className={cn(
                "group relative flex min-h-[76px] flex-col gap-1 border-line p-1.5 outline-none transition-colors sm:min-h-[112px] sm:p-2 2xl:min-h-[128px]",
                i % 7 !== 6 && "border-r",
                i < 35 && "border-b",
                closed ? "bg-muted/50" : "cursor-pointer hover:bg-canvas focus-visible:bg-brand-50/40",
                !inMonth && !closed && "bg-canvas/40",
              )}
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={cn(
                    "grid h-6 min-w-6 place-items-center rounded-full px-1 text-[12.5px] font-semibold tabular",
                    isToday ? "bg-brand-600 text-white" : !inMonth ? "text-ink-300" : closed ? "text-ink-400" : date < today ? "text-ink-500" : "text-ink-900",
                  )}
                >
                  {d.getDate()}
                </span>
                {closed ? (
                  <span className="hidden text-[10.5px] text-ink-400 sm:inline">Closed</span>
                ) : (
                  active.length > 0 && <span className="hidden text-[11px] text-ink-400 tabular sm:inline">{active.length}</span>
                )}
              </div>

              {/* chips (sm+) */}
              <div className="hidden min-w-0 flex-col gap-[3px] sm:flex">
                {shown.map((a) => {
                  const t = toneOf(a.dermatologistId);
                  const cancelled = a.status === "Cancelled";
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect(a);
                      }}
                      className={cn(
                        "flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-[3px] text-left text-[11.5px] transition-colors",
                        cancelled ? "text-ink-400 hover:bg-muted" : a.status === "No-show" ? "text-rose-700 hover:bg-rose-50" : cn("text-ink-700 hover:bg-white hover:shadow-card", !inMonth && "opacity-70"),
                      )}
                    >
                      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", cancelled ? "bg-ink-300" : a.status === "No-show" ? "bg-rose-400" : t.dot)} />
                      <span className="shrink-0 tabular text-ink-400">{formatTime12(a.time).replace(/ (AM|PM)$/, "")}</span>
                      <span className={cn("truncate font-medium", cancelled && "line-through")}>{a.patientName}</span>
                    </button>
                  );
                })}
                {more > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDay(date);
                    }}
                    className="self-start rounded-md px-1.5 py-0.5 text-[11.5px] font-medium text-brand-700 hover:bg-brand-50"
                  >
                    +{more} more
                  </button>
                )}
              </div>

              {/* dots (mobile) */}
              {list.length > 0 && (
                <div className="flex flex-wrap justify-center gap-[3px] sm:hidden">
                  {active.slice(0, 4).map((a) => (
                    <span key={a.id} className={cn("h-1.5 w-1.5 rounded-full", toneOf(a.dermatologistId).dot)} />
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

export function nextMonday(date: string): string {
  let d = addDaysISO(date, 1);
  while (toDate(d).getDay() !== 1) d = addDaysISO(d, 1);
  return d;
}
