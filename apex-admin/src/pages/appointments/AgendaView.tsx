import { useMemo } from "react";
import { motion } from "framer-motion";
import type { Appointment, Dermatologist } from "@/types";
import { todayISO } from "@/data/selectors";
import { AppointmentStatusBadge, Avatar } from "@/components/ui";
import { TONE_CLASSES } from "@/lib/status";
import { cn, formatINR, formatPhone, formatTime12 } from "@/lib/utils";
import { formatDuration, formatLongDate, relativeDayLabel, weekDates } from "@/features/appointments/schedule";
import { groupByDate } from "./CalendarViews";

/** Agenda: the visible week grouped by day with sticky date headers. Default on phones. */
export function AgendaView({
  cursor,
  appointments,
  dermatologists,
  selectedId,
  onSelect,
}: {
  cursor: string;
  appointments: readonly Appointment[];
  dermatologists: Dermatologist[];
  selectedId?: string | null;
  onSelect: (a: Appointment) => void;
}) {
  const today = todayISO();
  const byDate = useMemo(() => groupByDate(appointments), [appointments]);
  const groups = weekDates(cursor)
    .map((date) => ({ date, items: byDate.get(date) ?? [] }))
    .filter((g) => g.items.length > 0);
  const dermOf = (id: string) => dermatologists.find((d) => d.id === id);

  return (
    <div>
      {groups.map((g, gi) => {
        const rel = relativeDayLabel(g.date, today);
        const active = g.items.filter((a) => a.status !== "Cancelled");
        const revenue = active.filter((a) => a.status !== "No-show").reduce((s, a) => s + a.fee, 0);
        return (
          <section key={g.date} className={cn(gi > 0 && "border-t border-line")}>
            <div
              className={cn(
                "sticky top-16 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur sm:px-5",
                gi === 0 && "rounded-t-2xl",
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className={cn("truncate text-[13.5px] font-semibold", g.date === today ? "text-brand-800" : "text-ink-900")}>
                  {formatLongDate(g.date)}
                </span>
                {rel && (
                  <span
                    className={cn(
                      "rounded-full px-2 py-px text-[11px] font-medium",
                      g.date === today ? "bg-brand-600 text-white" : "bg-ink-900/5 text-ink-500",
                    )}
                  >
                    {rel}
                  </span>
                )}
              </div>
              <span className="shrink-0 text-[12px] text-ink-500 tabular">
                {active.length} appt{active.length === 1 ? "" : "s"} · {formatINR(revenue)}
              </span>
            </div>
            <ul className="divide-y divide-line/80">
              {g.items.map((a, i) => {
                const derm = dermOf(a.dermatologistId);
                const tone = TONE_CLASSES[derm?.tone ?? "teal"];
                const cancelled = a.status === "Cancelled";
                return (
                  <motion.li
                    key={a.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, delay: Math.min(i, 8) * 0.025, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <button
                      type="button"
                      onClick={() => onSelect(a)}
                      className={cn(
                        "grid w-full grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-canvas sm:px-5 md:grid-cols-[84px_minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,1fr)_84px_116px] md:gap-4",
                        selectedId === a.id && "bg-brand-50/40",
                        cancelled && "opacity-70",
                      )}
                    >
                      <div className="flex items-stretch gap-2.5">
                        <span className={cn("w-[3px] shrink-0 rounded-full", cancelled ? "bg-ink-300" : tone.dot)} />
                        <div>
                          <div className={cn("text-[13px] font-semibold text-ink-900 tabular", cancelled && "line-through")}>
                            {formatTime12(a.time)}
                          </div>
                          <div className="text-[11.5px] text-ink-400 tabular">{formatDuration(a.duration)}</div>
                        </div>
                      </div>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={a.patientName} size="sm" className="hidden sm:inline-grid" />
                        <div className="min-w-0">
                          <div className={cn("truncate text-[13.5px] font-medium text-ink-900", cancelled && "line-through")}>{a.patientName}</div>
                          <div className="truncate text-[12px] text-ink-500 tabular">
                            <span className="md:hidden">
                              {a.type} · {derm?.name ?? "—"}
                            </span>
                            <span className="hidden md:inline">{formatPhone(a.phone)}</span>
                          </div>
                        </div>
                      </div>
                      <div className="hidden min-w-0 md:block">
                        <div className="truncate text-[13px] text-ink-800">{a.type}</div>
                        <div className="truncate text-[12px] text-ink-500">{a.treatment}</div>
                      </div>
                      <div className="hidden min-w-0 items-center gap-2 md:flex">
                        <span className={cn("h-2 w-2 shrink-0 rounded-full", tone.dot)} />
                        <span className="truncate text-[12.5px] text-ink-700">{derm?.name ?? "—"}</span>
                      </div>
                      <div className="hidden text-right text-[13px] font-medium text-ink-900 tabular md:block">{formatINR(a.fee)}</div>
                      <div className="flex justify-end">
                        <AppointmentStatusBadge status={a.status} size="sm" />
                      </div>
                    </button>
                  </motion.li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
