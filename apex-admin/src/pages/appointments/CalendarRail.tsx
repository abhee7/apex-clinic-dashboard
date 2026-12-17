import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Clock3, Sparkles } from "lucide-react";
import { useAppointmentsRange, useNextAppointment, apptPersonName, type StaffDirRow } from "@/data/api/appointments";
import { Avatar, Button, Card, CardHeader, Skeleton } from "@/components/ui";
import { cn, formatINR, formatWeekday } from "@/lib/utils";
import { MONTHS_SHORT, startOfWeekISO, toDate } from "@/lib/dates";
import {
  dayAvailability,
  doctorName,
  formatApptTime,
  isInactiveStatus,
  istNowMinutes,
  istParts,
  istToday,
  monthGridDates,
  sameMonth,
  type CalendarView,
  type ScheduleContext,
  type ToneClasses,
} from "@/features/appointments/schedule";
import { expectedFees, toEvent, type CalEvent } from "./calendar";

function MiniCalendar({
  cursor,
  view,
  ctx,
  busy,
  onPick,
}: {
  cursor: string;
  view: CalendarView;
  ctx: ScheduleContext;
  busy: Map<string, number>;
  onPick: (date: string) => void;
}) {
  const [month, setMonth] = useState(cursor);
  useEffect(() => setMonth(cursor), [cursor]);
  const today = istToday();
  const dates = monthGridDates(month);
  const m = toDate(month);
  const weekStart = startOfWeekISO(cursor);
  const shift = (n: number) => {
    const d = new Date(m.getFullYear(), m.getMonth() + n, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`);
  };

  return (
    <Card className="p-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[13.5px] font-semibold text-ink-900">
          {MONTHS_SHORT[m.getMonth()]} {m.getFullYear()}
        </span>
        <div className="flex">
          <Button size="icon-sm" variant="ghost" icon={ChevronLeft} aria-label="Previous month" onClick={() => shift(-1)} className="h-7 w-7" />
          <Button size="icon-sm" variant="ghost" icon={ChevronRight} aria-label="Next month" onClick={() => shift(1)} className="h-7 w-7" />
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[10.5px] font-medium text-ink-400">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <span key={i} className="py-1">
            {d}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {dates.map((date) => {
          const inMonth = sameMonth(date, month);
          const selected = view === "day" ? date === cursor : view === "month" ? false : startOfWeekISO(date) === weekStart;
          const isCursorDay = date === cursor && view === "day";
          const closed = dayAvailability(ctx, date).closed;
          const count = busy.get(date) ?? 0;
          return (
            <button
              key={date}
              type="button"
              onClick={() => onPick(date)}
              aria-label={`${formatWeekday(date)}${count ? `, ${count} appointments` : ""}`}
              className={cn(
                "relative mx-auto grid h-8 w-8 place-items-center rounded-full text-[12px] tabular transition-colors",
                date === today
                  ? "bg-brand-600 font-semibold text-white"
                  : isCursorDay
                    ? "bg-ink-900 font-semibold text-white"
                    : selected
                      ? "bg-brand-50 font-medium text-brand-800"
                      : !inMonth || closed
                        ? "text-ink-300 hover:bg-muted"
                        : "text-ink-700 hover:bg-muted",
              )}
            >
              {toDate(date).getDate()}
              {count > 0 && date !== today && (
                <span className={cn("absolute bottom-[3px] left-1/2 h-1 w-1 -translate-x-1/2 rounded-full", isCursorDay ? "bg-white/80" : count >= 12 ? "bg-brand-600" : "bg-brand-400/70")} />
              )}
            </button>
          );
        })}
      </div>
    </Card>
  );
}

function whenLabel(startsAt: string): string {
  const p = istParts(startsAt);
  const today = istToday();
  if (p.date === today) {
    const diff = p.minutes - istNowMinutes();
    if (diff <= 0) return "Now";
    if (diff < 60) return `In ${diff} min`;
    return `Today, ${formatApptTime(startsAt)}`;
  }
  return `${formatWeekday(p.date)}, ${formatApptTime(startsAt)}`;
}

export function CalendarRail({
  cursor,
  view,
  ctx,
  rangeEvents,
  dermatologists,
  toneOf,
  nameOf,
  onPick,
  onSelect,
}: {
  cursor: string;
  view: CalendarView;
  ctx: ScheduleContext;
  rangeEvents: readonly CalEvent[];
  dermatologists: StaffDirRow[];
  toneOf: (id: string | null) => ToneClasses;
  nameOf: (id: string | null) => string | null;
  onPick: (date: string) => void;
  onSelect: (id: string, startsAt: string) => void;
}) {
  const today = istToday();
  const todayQ = useAppointmentsRange(today, today);
  const next = useNextAppointment();
  const todayEvents = useMemo(() => (todayQ.data ?? []).map(toEvent), [todayQ.data]);
  const busy = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of rangeEvents) if (!isInactiveStatus(e.status)) map.set(e.date, (map.get(e.date) ?? 0) + 1);
    return map;
  }, [rangeEvents]);

  const live = todayEvents.filter((e) => !isInactiveStatus(e.status) && e.status !== "requested");
  const completed = live.filter((e) => e.status === "completed").length;
  const remaining = live.filter((e) => e.status === "confirmed" || e.status === "checked_in" || e.status === "in_consultation").length;
  const pct = live.length ? Math.round((completed / live.length) * 100) : 0;
  const hours = dayAvailability(ctx, today);
  const span = hours.ranges.reduce((s, r) => s + (r.end - r.start), 0);
  const n = next.data;
  const nDoctor = n ? nameOf(n.dermatologist_id) : null;

  return (
    <div className="space-y-4">
      <MiniCalendar cursor={cursor} view={view} ctx={ctx} busy={busy} onPick={onPick} />

      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 px-5 pt-4 text-[12px] font-medium uppercase tracking-[0.06em] text-ink-400">
          <Clock3 size={13} /> Next up
        </div>
        {next.isLoading ? (
          <div className="px-5 pb-4 pt-3">
            <Skeleton className="h-10 w-full" />
          </div>
        ) : n ? (
          <button type="button" onClick={() => onSelect(n.id, n.starts_at)} className="group flex w-full items-center gap-3 px-5 pb-4 pt-3 text-left transition-colors hover:bg-canvas">
            <Avatar name={apptPersonName(n)} size="md" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-semibold text-ink-900">{apptPersonName(n)}</div>
              <div className="truncate text-[12px] text-ink-500">
                {n.service?.name ?? "Consultation"}
                {nDoctor ? ` · ${doctorName(nDoctor)}` : ""}
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-[11.5px] font-medium text-brand-800 ring-1 ring-inset ring-brand-600/15 tabular">{whenLabel(n.starts_at)}</span>
          </button>
        ) : (
          <p className="px-5 pb-4 pt-2 text-[12.5px] text-ink-500">Nothing else scheduled.</p>
        )}
      </Card>

      <Card>
        <CardHeader title="Today at a glance" subtitle={formatWeekday(today)} icon={Sparkles} />
        <div className="px-5 pb-5">
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: "Booked", value: String(live.length) },
              { label: "Completed", value: String(completed) },
              { label: "Remaining", value: String(remaining) },
              { label: "Expected fees", value: formatINR(expectedFees(live)) },
            ].map((s) => (
              <div key={s.label} className="rounded-xl bg-canvas px-3 py-2.5">
                <div className="text-[11.5px] text-ink-500">{s.label}</div>
                <div className="mt-0.5 truncate text-[18px] font-semibold tracking-[-0.02em] text-ink-950 tabular">{todayQ.isLoading ? "—" : s.value}</div>
              </div>
            ))}
          </div>
          <div className="mt-3.5">
            <div className="mb-1.5 flex justify-between text-[11.5px] text-ink-500">
              <span>Day progress</span>
              <span className="tabular">{pct}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-600 transition-[width] duration-700" style={{ width: `${pct}%` }} />
            </div>
          </div>
        </div>
      </Card>

      {dermatologists.length > 0 && (
        <Card>
          <CardHeader title="Dermatologists" subtitle={hours.closed ? hours.reason ?? "Clinic closed today" : "Today's chair time booked"} />
          <ul className="space-y-3.5 px-5 pb-5">
            {dermatologists.map((d) => {
              const mine = live.filter((e) => e.dermId === d.id);
              const minutes = mine.reduce((s, e) => s + e.duration, 0);
              const derSpan = dayAvailability(ctx, today, d.id).ranges.reduce((s, r) => s + (r.end - r.start), 0) || span;
              const p = derSpan ? Math.min(100, Math.round((minutes / derSpan) * 100)) : 0;
              const tone = toneOf(d.id);
              return (
                <li key={d.id}>
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className={cn("h-2 w-2 rounded-full", tone.dot)} />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink-800">{doctorName(d.full_name)}</span>
                    <span className="text-[11.5px] text-ink-500 tabular">
                      {mine.length} · {p}%
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className={cn("h-full rounded-full transition-[width] duration-700", tone.dot)} style={{ width: `${p}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
