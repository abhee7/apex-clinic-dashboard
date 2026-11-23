import { useMemo } from "react";
import { motion } from "framer-motion";
import { Lock, Users } from "lucide-react";
import { useData } from "@/data/store";
import { dermatologistLoad } from "@/data/selectors";
import { Card, EmptyState } from "@/components/ui";
import { TONE_CLASSES } from "@/lib/status";
import { cn, formatINR, formatNumber } from "@/lib/utils";

export function TeamTab() {
  const { db } = useData();
  const now = new Date();
  const monthLabel = now.toLocaleDateString("en-IN", { month: "long" });
  // "this month" = from the 1st up to today
  const load = useMemo(() => dermatologistLoad(db, new Date().getDate()), [db]);
  const totalAppts = load.reduce((s, l) => s + l.appointments, 0);

  if (!load.length) {
    return (
      <Card>
        <EmptyState icon={Users} title="No team members" description="Dermatologists added to the clinic will appear here." />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 xl:gap-5">
        {load.map(({ dermatologist: d, appointments, revenue }, i) => {
          const tone = TONE_CLASSES[d.tone];
          const share = totalAppts ? Math.round((appointments / totalAppts) * 100) : 0;
          return (
            <motion.div key={d.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: i * 0.05, ease: [0.22, 1, 0.36, 1] }}>
              <Card className="h-full p-5">
                <div className="flex items-start gap-3.5">
                  <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full text-[15px] font-semibold tracking-wide ring-2 ring-white", tone.soft, tone.text)}>
                    {d.initials}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-ink-900">{d.name}</p>
                    <p className="mt-0.5 truncate text-[12.5px] text-ink-500">{d.title}</p>
                    <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11.5px] text-ink-400">
                      <span className={cn("h-2 w-2 rounded-full", tone.dot)} aria-hidden />
                      Calendar colour · <span className="capitalize">{d.tone}</span>
                    </p>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-line ring-1 ring-line">
                  <div className="bg-canvas/60 px-3.5 py-2.5">
                    <p className="text-[11px] text-ink-400">Appointments · {monthLabel}</p>
                    <p className="mt-0.5 text-[17px] font-semibold tracking-[-0.02em] text-ink-900 tabular">{formatNumber(appointments)}</p>
                  </div>
                  <div className="bg-canvas/60 px-3.5 py-2.5">
                    <p className="text-[11px] text-ink-400">Collected · {monthLabel}</p>
                    <p className="mt-0.5 text-[17px] font-semibold tracking-[-0.02em] text-ink-900 tabular">{formatINR(revenue)}</p>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="flex items-center justify-between text-[11.5px] text-ink-500">
                    <span>Share of clinic appointments</span>
                    <span className="font-medium text-ink-700 tabular">{share}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                    <motion.div
                      className={cn("h-full rounded-full", tone.dot)}
                      initial={{ width: 0 }}
                      animate={{ width: `${share}%` }}
                      transition={{ duration: 0.8, delay: 0.2 + i * 0.05, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </div>
                </div>
              </Card>
            </motion.div>
          );
        })}
      </div>

      <div className="flex items-start gap-3 rounded-2xl bg-champagne-50/70 px-5 py-4 ring-1 ring-inset ring-champagne-200/80">
        <Lock size={15} className="mt-0.5 shrink-0 text-champagne-600" />
        <p className="text-[12.5px] leading-relaxed text-ink-600">
          <span className="font-medium text-ink-800">Read-only in this demo.</span> Inviting team members, roles and permissions, and editing schedules are part of the full version.
        </p>
      </div>
    </div>
  );
}
