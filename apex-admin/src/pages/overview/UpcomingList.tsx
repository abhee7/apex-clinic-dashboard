import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { CalendarClock, CalendarPlus } from "lucide-react";
import { Button, Card, CardHeader, EmptyState } from "@/components/ui";
import { dermatologistById, upcomingAppointments } from "@/data/selectors";
import type { DB } from "@/types";
import { TONE_CLASSES } from "@/lib/status";
import { cn, formatTime12 } from "@/lib/utils";
import { addDaysISO, todayISO, toDate } from "@/lib/dates";

const monthFmt = new Intl.DateTimeFormat("en-IN", { month: "short" });
const dayFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short" });

function relativeDay(date: string): string {
  const today = todayISO();
  if (date === today) return "Today";
  if (date === addDaysISO(today, 1)) return "Tomorrow";
  return dayFmt.format(toDate(date));
}

export function UpcomingList({ db, className }: { db: DB; className?: string }) {
  const navigate = useNavigate();
  const items = useMemo(() => upcomingAppointments(db, 6), [db]);

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader
        icon={CalendarClock}
        title="Upcoming appointments"
        subtitle="Next confirmed and scheduled visits"
        action={
          <Button variant="ghost" size="xs" onClick={() => navigate("/appointments")}>
            View all
          </Button>
        }
      />
      {items.length === 0 ? (
        <EmptyState
          compact
          icon={CalendarClock}
          title="Nothing coming up"
          description="New bookings will appear here."
          action={
            <Button variant="subtle" size="sm" icon={CalendarPlus} onClick={() => navigate("/appointments?new=1")}>
              Schedule
            </Button>
          }
        />
      ) : (
        <ul className="flex-1 space-y-0.5 px-2.5 pb-3">
          {items.map((a, i) => {
            const d = toDate(a.date);
            const derm = dermatologistById(db, a.dermatologistId);
            const isToday = a.date === todayISO();
            return (
              <motion.li
                key={a.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.05 + i * 0.04, ease: [0.22, 1, 0.36, 1] }}
              >
                <button
                  onClick={() => navigate(`/appointments?id=${a.id}&date=${a.date}`)}
                  className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-canvas"
                >
                  <span
                    className={cn(
                      "grid h-11 w-11 shrink-0 place-items-center rounded-xl text-center leading-none ring-1 ring-inset",
                      isToday ? "bg-brand-50 text-brand-800 ring-brand-600/15" : "bg-muted text-ink-700 ring-ink-900/[0.04]",
                    )}
                  >
                    <span>
                      <span className="block text-[15px] font-semibold tracking-[-0.02em] tabular">{d.getDate()}</span>
                      <span className="mt-0.5 block text-[10px] font-medium uppercase tracking-[0.06em] opacity-70">{monthFmt.format(d)}</span>
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-ink-900">{a.patientName}</span>
                    <span className="block truncate text-[12px] text-ink-500">{a.treatment}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[12.5px] font-semibold text-ink-800 tabular">{formatTime12(a.time)}</span>
                    <span className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-ink-400">
                      {derm && <span className={cn("h-1.5 w-1.5 rounded-full", TONE_CLASSES[derm.tone].dot)} title={derm.name} />}
                      {relativeDay(a.date)}
                    </span>
                  </span>
                </button>
              </motion.li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
