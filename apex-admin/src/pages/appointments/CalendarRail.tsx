import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Clock3, Sparkles } from "lucide-react";
import type { Appointment, DB } from "@/types";
import { clinicHoursFor, isActiveAppointment, todaysSchedule, upcomingAppointments } from "@/data/selectors";
import { Avatar, Button, Card, CardHeader } from "@/components/ui";
import { TONE_CLASSES } from "@/lib/status";
import { cn, formatINR, formatTime12, formatWeekday } from "@/lib/utils";
import { monthGridDates, sameMonth, type CalendarView } from "@/features/appointments/schedule";
import { toDate, todayISO, timeToMinutes, MONTHS_SHORT, startOfWeekISO } from "@/lib/dates";

/* ---------------------------------------------------------- mini month */

function MiniCalendar({
  db,
  cursor,
  view,
  onPick,
}: {
  db: DB;
  cursor: string;
  view: CalendarView;
  onPick: (date: string) => void;
}) {
  const [month, setMonth] = useState(cursor);
  useEffect(() => setMonth(cursor), [cursor]);
  const today = todayISO();
  const dates = monthGridDates(month);
  const busy = useMemo(() => {
    const set = new Map<string, number>();
    for (const a of db.appointments) if (isActiveAppointment(a.status)) set.set(a.date, (set.get(a.date) ?? 0) + 1);
    return set;
  }, [db.appointments]);
  const m = toDate(month);
  const weekStart = startOfWeekISO(cursor);
  const shift = (n: number) => setMonth(todayISO(new Date(m.getFullYear(), m.getMonth() + n, 1)));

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
          const isCursor = date === cursor && view !== "month";
          const closed = !clinicHoursFor(date);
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
                  : isCursor && view === "day"
                    ? "bg-ink-900 font-semibold text-white"
                    : selected
                      ? "bg-brand-50 font-medium text-brand-800"
                      : !inMonth
                        ? "text-ink-300 hover:bg-muted"
                        : closed
                          ? "text-ink-300 hover:bg-muted"
                          : "text-ink-700 hover:bg-muted",
              )}
            >
              {toDate(date).getDate()}
              {count > 0 && date !== today && (
                <span
                  className={cn(
                    "absolute bottom-[3px] left-1/2 h-1 w-1 -translate-x-1/2 rounded-full",
                    isCursor && view === "day" ? "bg-white/80" : count >= 12 ? "bg-brand-600" : "bg-brand-400/70",
                  )}
                />
              )}
            </button>
          );
        })}
      </div>
    </Card>
  );
}

/* ----------------------------------------------------- today at a glance */

function TodayGlance({ db }: { db: DB }) {
  const list = todaysSchedule(db).filter((a) => a.status !== "Cancelled");
  const completed = list.filter((a) => a.status === "Completed").length;
  const remaining = list.filter((a) => a.status === "Scheduled" || a.status === "Confirmed" || a.status === "Checked-in").length;
  const expected = list.filter((a) => a.status !== "No-show").reduce((s, a) => s + a.fee, 0);
  const pct = list.length ? Math.round((completed / list.length) * 100) : 0;
  const stats = [
    { label: "Booked", value: String(list.length) },
    { label: "Completed", value: String(completed) },
    { label: "Remaining", value: String(remaining) },
    { label: "Expected", value: formatINR(expected) },
  ];
  return (
    <Card>
      <CardHeader title="Today at a glance" subtitle={formatWeekday(todayISO())} icon={Sparkles} />
      <div className="px-5 pb-5">
        <div className="grid grid-cols-2 gap-2">
          {stats.map((s) => (
            <div key={s.label} className="rounded-xl bg-canvas px-3 py-2.5">
              <div className="text-[11.5px] text-ink-500">{s.label}</div>
              <div className="mt-0.5 truncate text-[18px] font-semibold tracking-[-0.02em] text-ink-950 tabular">{s.value}</div>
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
  );
}

/* ------------------------------------------------------ dermatologist load */

function DermLoad({ db }: { db: DB }) {
  const today = todayISO();
  const hours = clinicHoursFor(today);
  const span = hours ? hours.close - hours.open : 0;
  return (
    <Card>
      <CardHeader title="Dermatologists" subtitle={hours ? "Today's chair time booked" : "Clinic closed today"} />
      <ul className="space-y-3.5 px-5 pb-5">
        {db.dermatologists.map((d) => {
          const appts = db.appointments.filter((a) => a.date === today && a.dermatologistId === d.id && isActiveAppointment(a.status));
          const minutes = appts.reduce((s, a) => s + a.duration, 0);
          const pct = span ? Math.min(100, Math.round((minutes / span) * 100)) : 0;
          const tone = TONE_CLASSES[d.tone];
          return (
            <li key={d.id}>
              <div className="mb-1.5 flex items-center gap-2">
                <span className={cn("h-2 w-2 rounded-full", tone.dot)} />
                <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink-800">{d.name}</span>
                <span className="text-[11.5px] text-ink-500 tabular">
                  {appts.length} · {pct}%
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className={cn("h-full rounded-full transition-[width] duration-700", tone.dot)} style={{ width: `${pct}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/* ------------------------------------------------------------- next up */

function whenLabel(a: Appointment, now = new Date()): string {
  const today = todayISO(now);
  if (a.date === today) {
    const diff = timeToMinutes(a.time) - (now.getHours() * 60 + now.getMinutes());
    if (diff <= 0) return "Now";
    if (diff < 60) return `In ${diff} min`;
    return `Today, ${formatTime12(a.time)}`;
  }
  return `${formatWeekday(a.date)}, ${formatTime12(a.time)}`;
}

function NextUp({ db, onSelect }: { db: DB; onSelect: (a: Appointment) => void }) {
  const next = upcomingAppointments(db, 1)[0];
  const derm = next ? db.dermatologists.find((d) => d.id === next.dermatologistId) : undefined;
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 px-5 pt-4 text-[12px] font-medium uppercase tracking-[0.06em] text-ink-400">
        <Clock3 size={13} /> Next up
      </div>
      {next ? (
        <button
          type="button"
          onClick={() => onSelect(next)}
          className="group flex w-full items-center gap-3 px-5 pb-4 pt-3 text-left transition-colors hover:bg-canvas"
        >
          <Avatar name={next.patientName} size="md" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14px] font-semibold text-ink-900">{next.patientName}</div>
            <div className="truncate text-[12px] text-ink-500">
              {next.type}
              {derm ? ` · ${derm.name}` : ""}
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-[11.5px] font-medium text-brand-800 ring-1 ring-inset ring-brand-600/15 tabular">
            {whenLabel(next)}
          </span>
        </button>
      ) : (
        <p className="px-5 pb-4 pt-2 text-[12.5px] text-ink-500">Nothing else scheduled. A calm moment.</p>
      )}
    </Card>
  );
}

export function CalendarRail({
  db,
  cursor,
  view,
  onPick,
  onSelect,
}: {
  db: DB;
  cursor: string;
  view: CalendarView;
  onPick: (date: string) => void;
  onSelect: (a: Appointment) => void;
}) {
  return (
    <div className="space-y-4">
      <MiniCalendar db={db} cursor={cursor} view={view} onPick={onPick} />
      <NextUp db={db} onSelect={onSelect} />
      <TodayGlance db={db} />
      <DermLoad db={db} />
    </div>
  );
}
