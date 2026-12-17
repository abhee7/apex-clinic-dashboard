import { useMemo } from "react";
import { motion } from "framer-motion";
import { Avatar } from "@/components/ui";
import { cn, formatINR, formatPhone, formatTime12 } from "@/lib/utils";
import { minutesToTime } from "@/lib/dates";
import { AppointmentStatusBadge } from "@/features/appointments/bits";
import { doctorName, formatDuration, formatLongDate, isInactiveStatus, istToday, relativeDayLabel, type ToneClasses } from "@/features/appointments/schedule";
import { apptPhone } from "@/data/api/appointments";
import { expectedFees, groupByDate, type CalEvent } from "./calendar";

/** Agenda: the visible range grouped by day with sticky date headers. Default on phones. */
export function AgendaView({
  dates,
  events,
  toneOf,
  nameOf,
  selectedId,
  onSelect,
}: {
  dates: string[];
  events: readonly CalEvent[];
  toneOf: (id: string | null) => ToneClasses;
  nameOf: (id: string | null) => string | null;
  selectedId?: string | null;
  onSelect: (e: CalEvent) => void;
}) {
  const today = istToday();
  const byDate = useMemo(() => groupByDate(events), [events]);
  const groups = dates.map((date) => ({ date, items: byDate.get(date) ?? [] })).filter((g) => g.items.length > 0);

  return (
    <div>
      {groups.map((g, gi) => {
        const rel = relativeDayLabel(g.date, today);
        const active = g.items.filter((e) => !isInactiveStatus(e.status));
        return (
          <section key={g.date} className={cn(gi > 0 && "border-t border-line")}>
            <div className={cn("sticky top-16 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur sm:px-5", gi === 0 && "rounded-t-2xl")}>
              <div className="flex min-w-0 items-center gap-2">
                <span className={cn("truncate text-[13.5px] font-semibold", g.date === today ? "text-brand-800" : "text-ink-900")}>{formatLongDate(g.date)}</span>
                {rel && <span className={cn("rounded-full px-2 py-px text-[11px] font-medium", g.date === today ? "bg-brand-600 text-white" : "bg-ink-900/5 text-ink-500")}>{rel}</span>}
              </div>
              <span className="shrink-0 text-[12px] text-ink-500 tabular">
                {active.length} appt{active.length === 1 ? "" : "s"} · {formatINR(expectedFees(g.items))}
              </span>
            </div>
            <ul className="divide-y divide-line/80">
              {g.items.map((e, i) => {
                const tone = toneOf(e.dermId);
                const off = isInactiveStatus(e.status);
                const doctor = nameOf(e.dermId);
                const phone = apptPhone(e.a);
                return (
                  <motion.li key={e.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: Math.min(i, 8) * 0.025, ease: [0.22, 1, 0.36, 1] }}>
                    <button
                      type="button"
                      onClick={() => onSelect(e)}
                      className={cn(
                        "grid w-full grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-canvas sm:px-5 md:grid-cols-[84px_minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,1fr)_84px_130px] md:gap-4",
                        selectedId === e.id && "bg-brand-50/40",
                        off && "opacity-70",
                      )}
                    >
                      <div className="flex items-stretch gap-2.5">
                        <span className={cn("w-[3px] shrink-0 rounded-full", off ? "bg-ink-300" : tone.dot)} />
                        <div>
                          <div className={cn("text-[13px] font-semibold text-ink-900 tabular", off && "line-through")}>{formatTime12(minutesToTime(e.start))}</div>
                          <div className="text-[11.5px] text-ink-400 tabular">{formatDuration(e.duration)}</div>
                        </div>
                      </div>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={e.name} size="sm" className="hidden sm:inline-grid" />
                        <div className="min-w-0">
                          <div className={cn("truncate text-[13.5px] font-medium text-ink-900", off && "line-through")}>{e.name}</div>
                          <div className="truncate text-[12px] text-ink-500 tabular">
                            <span className="md:hidden">
                              {e.label} · {doctor ? doctorName(doctor) : "Unassigned"}
                            </span>
                            <span className="hidden md:inline">{phone ? formatPhone(phone) : e.a.appt_no}</span>
                          </div>
                        </div>
                      </div>
                      <div className="hidden min-w-0 md:block">
                        <div className="truncate text-[13px] text-ink-800">{e.label}</div>
                        <div className="truncate text-[12px] text-ink-500">{e.a.appt_no}</div>
                      </div>
                      <div className="hidden min-w-0 items-center gap-2 md:flex">
                        <span className={cn("h-2 w-2 shrink-0 rounded-full", tone.dot)} />
                        <span className="truncate text-[12.5px] text-ink-700">{doctor ? doctorName(doctor) : "Unassigned"}</span>
                      </div>
                      <div className="hidden text-right text-[13px] font-medium text-ink-900 tabular md:block">{e.a.fee != null ? formatINR(Number(e.a.fee)) : "—"}</div>
                      <div className="flex justify-end">
                        <AppointmentStatusBadge status={e.status} size="sm" />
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
