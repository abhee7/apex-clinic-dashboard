import { Fragment, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { CalendarDays, CalendarPlus, Moon } from "lucide-react";
import { AppointmentStatusBadge, Avatar, Button, Card, CardHeader, EmptyState } from "@/components/ui";
import { clinicHoursFor, dermatologistById, todaysSchedule } from "@/data/selectors";
import type { Appointment, DB } from "@/types";
import { TONE_CLASSES } from "@/lib/status";
import { cn, formatTime12 } from "@/lib/utils";
import { todayISO, toDateTime } from "@/lib/dates";

const nowFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });

/** Re-render every minute so the "now" marker moves. */
function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function NowMarker({ now }: { now: Date }) {
  return (
    <li aria-label="Current time" className="relative flex items-center gap-3 py-1.5 pl-[77px]">
      <span className="absolute left-[77px] top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-500 ring-[3px] ring-rose-100" />
      <span className="ml-3 h-px flex-1 bg-gradient-to-r from-rose-400/70 to-rose-400/0" />
      <span className="rounded-full bg-rose-50 px-2 py-px text-[11px] font-semibold uppercase tracking-[0.04em] text-rose-600 tabular">
        Now · {nowFmt.format(now)}
      </span>
    </li>
  );
}

function ScheduleRow({ a, db, past, index }: { a: Appointment; db: DB; past: boolean; index: number }) {
  const navigate = useNavigate();
  const derm = dermatologistById(db, a.dermatologistId);
  const tone = derm ? TONE_CLASSES[derm.tone] : undefined;
  const muted = a.status === "Cancelled" || a.status === "No-show";
  return (
    <motion.li
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.05 + index * 0.035, ease: [0.22, 1, 0.36, 1] }}
      className="relative"
    >
      <button
        onClick={() => navigate(`/appointments?id=${a.id}&date=${a.date}`)}
        className="group flex w-full items-start gap-3 rounded-xl py-2 pr-2 text-left transition-colors hover:bg-canvas"
      >
        <div className="w-[56px] shrink-0 pt-[7px] text-right">
          <div className={cn("text-[12.5px] font-semibold tabular", past ? "text-ink-400" : "text-ink-900")}>{formatTime12(a.time)}</div>
          <div className="text-[11px] text-ink-400 tabular">{a.duration} min</div>
        </div>
        <div className="relative flex w-[18px] shrink-0 justify-center pt-[11px]">
          <span
            className={cn(
              "relative z-[1] h-2.5 w-2.5 rounded-full ring-[3px] ring-white",
              past ? "bg-ink-300" : (tone?.dot ?? "bg-brand-500"),
            )}
          />
        </div>
        <div className={cn("flex min-w-0 flex-1 items-start gap-2.5", muted && "opacity-60")}>
          <Avatar name={a.patientName} size="sm" className="mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className={cn("truncate text-[13px] font-medium", muted ? "text-ink-500 line-through decoration-ink-300" : "text-ink-900")}>
                {a.patientName}
              </span>
              <AppointmentStatusBadge status={a.status} size="sm" />
            </div>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] text-ink-500">
              <span className="truncate">{a.treatment}</span>
            </div>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11.5px] text-ink-400">
              <span className="truncate">{a.type}</span>
              {derm && (
                <>
                  <span className="text-ink-300">·</span>
                  <span className="inline-flex min-w-0 items-center gap-1" title={derm.name}>
                    <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", tone?.dot)} />
                    <span className="truncate">{derm.name.replace(/^Dr\.?\s+/i, "Dr ").split(" ").slice(0, 2).join(" ")}</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </button>
    </motion.li>
  );
}

export function TodaySchedule({ db, className }: { db: DB; className?: string }) {
  const navigate = useNavigate();
  const now = useNow();
  const today = todayISO(now);
  const items = useMemo(() => todaysSchedule(db, now), [db, now]);
  const closed = clinicHoursFor(today) === null;
  const nowMs = now.getTime();
  const markerAt = items.findIndex((a) => toDateTime(a.date, a.time).getTime() > nowMs);
  const insertAt = markerAt === -1 ? items.length : markerAt;
  const done = items.filter((a) => a.status === "Completed").length;
  const active = items.filter((a) => a.status !== "Cancelled").length;

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader
        icon={CalendarDays}
        title="Today's schedule"
        subtitle={items.length ? `${active} booked · ${done} completed` : closed ? "Clinic closed" : "Nothing booked yet"}
        action={
          <Button variant="ghost" size="xs" onClick={() => navigate(`/appointments?date=${today}`)}>
            Calendar
          </Button>
        }
      />
      <div className="relative min-h-[280px] flex-1">
        {items.length === 0 ? (
          <EmptyState
            compact
            icon={closed ? Moon : CalendarPlus}
            title={closed ? "Clinic closed today" : "No consultations today"}
            description={closed ? "Sundays are kept free. The clinic reopens tomorrow at 12 PM." : "The day is open. Book a consultation to get started."}
            action={
              <Button variant="subtle" size="sm" icon={CalendarPlus} onClick={() => navigate("/appointments?new=1")}>
                Schedule appointment
              </Button>
            }
          />
        ) : (
          <div className="scroll-thin max-h-[460px] overflow-y-auto px-3 pb-4 xl:absolute xl:inset-0 xl:max-h-none">
            <ol className="relative">
              <span aria-hidden className="absolute bottom-3 left-[77px] top-3 w-px -translate-x-1/2 bg-line" />
              {items.map((a, i) => (
                <Fragment key={a.id}>
                  {i === insertAt && <NowMarker now={now} />}
                  <ScheduleRow a={a} db={db} past={i < insertAt} index={i} />
                </Fragment>
              ))}
              {insertAt === items.length && <NowMarker now={now} />}
            </ol>
          </div>
        )}
      </div>
    </Card>
  );
}
