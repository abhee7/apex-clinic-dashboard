import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowUpRight, CalendarPlus, Clock, IndianRupee, UserPlus, UserRoundPlus, Zap, type LucideIcon } from "lucide-react";
import { Card, CardHeader } from "@/components/ui";
import { clinicHoursFor, isActiveAppointment } from "@/data/selectors";
import type { DB } from "@/types";
import { cn, formatTime12 } from "@/lib/utils";
import { minutesToTime, timeToMinutes, todayISO } from "@/lib/dates";

interface QuickAction {
  label: string;
  hint: string;
  icon: LucideIcon;
  to: string;
  tone: string;
}

const ACTIONS: QuickAction[] = [
  { label: "Add new lead", hint: "Log an enquiry", icon: UserPlus, to: "/leads?new=1", tone: "bg-sky-50 text-sky-700 ring-sky-600/10" },
  { label: "Schedule appointment", hint: "Book a consultation", icon: CalendarPlus, to: "/appointments?new=1", tone: "bg-brand-50 text-brand-700 ring-brand-600/10" },
  { label: "Add patient", hint: "Register a patient", icon: UserRoundPlus, to: "/patients?new=1", tone: "bg-sage-50 text-sage-700 ring-sage-600/10" },
  { label: "Record payment", hint: "Create an invoice", icon: IndianRupee, to: "/payments?new=1", tone: "bg-champagne-50 text-champagne-700 ring-champagne-500/15" },
];

const SLOT_MIN = 30;

/** Today's opening state and approximate free 30-minute slots left across the team. */
function useClinicToday(db: DB) {
  return useMemo(() => {
    const now = new Date();
    const today = todayISO(now);
    const hours = clinicHoursFor(today);
    if (!hours) return { hours: null, open: false, status: "Closed today", slotsLeft: 0, remaining: 0 };
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const open = nowMin >= hours.open && nowMin < hours.close;
    const windowStart = Math.max(nowMin, hours.open);
    let free = 0;
    let remaining = 0;
    for (const d of db.dermatologists) {
      let booked = 0;
      for (const a of db.appointments) {
        if (a.date !== today || a.dermatologistId !== d.id || !isActiveAppointment(a.status) || a.status === "Completed") continue;
        const s = Math.max(timeToMinutes(a.time), windowStart);
        const e = Math.min(timeToMinutes(a.time) + a.duration, hours.close);
        if (e > s) {
          booked += e - s;
          if (timeToMinutes(a.time) >= nowMin) remaining++;
        }
      }
      free += Math.max(0, hours.close - windowStart - booked);
    }
    const status = open ? "Open now" : nowMin < hours.open ? "Opens later" : "Closed for the day";
    return { hours, open, status, slotsLeft: Math.floor(free / SLOT_MIN), remaining };
  }, [db]);
}

export function QuickActions({ db, className }: { db: DB; className?: string }) {
  const navigate = useNavigate();
  const clinic = useClinicToday(db);

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader icon={Zap} title="Quick actions" />
      <div className="grid grid-cols-1 gap-1.5 px-3 sm:grid-cols-2 md:grid-cols-1">
        {ACTIONS.map((a, i) => (
          <motion.button
            key={a.label}
            onClick={() => navigate(a.to)}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.05 + i * 0.05, ease: [0.22, 1, 0.36, 1] }}
            className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left ring-1 ring-inset ring-transparent transition-[background,box-shadow,transform] duration-200 hover:-translate-y-px hover:bg-white hover:shadow-card-hover hover:ring-line/70"
          >
            <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-[9px] ring-1 ring-inset", a.tone)}>
              <a.icon size={15} strokeWidth={2} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium leading-tight text-ink-900">{a.label}</span>
              <span className="mt-0.5 block truncate text-[11.5px] text-ink-500">{a.hint}</span>
            </span>
            <ArrowUpRight
              size={14}
              className="shrink-0 text-ink-300 transition-[color,transform] duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand-600"
            />
          </motion.button>
        ))}
      </div>

      <div className="mt-auto px-3 pb-3 pt-4">
        <div className="rounded-xl bg-muted/70 px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-700">
              <Clock size={13} className="text-ink-400" />
              Clinic today
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2 py-px text-[11px] font-medium ring-1 ring-inset",
                clinic.open ? "bg-brand-50 text-brand-800 ring-brand-600/15" : "bg-white text-ink-500 ring-ink-900/[0.06]",
              )}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", clinic.open ? "bg-brand-500" : "bg-ink-300")} />
              {clinic.status}
            </span>
          </div>
          {clinic.hours ? (
            <dl className="mt-2.5 grid grid-cols-3 gap-2 text-[11px]">
              <div className="min-w-0">
                <dt className="text-ink-400">Hours</dt>
                <dd className="mt-0.5 truncate font-semibold text-ink-800 tabular">
                  {formatTime12(minutesToTime(clinic.hours.open)).replace(":00", "")}–{formatTime12(minutesToTime(clinic.hours.close)).replace(":00", "")}
                </dd>
              </div>
              <div>
                <dt className="text-ink-400">Still due</dt>
                <dd className="mt-0.5 font-semibold text-ink-800 tabular">{clinic.remaining}</dd>
              </div>
              <div>
                <dt className="text-ink-400">Free slots</dt>
                <dd className="mt-0.5 font-semibold text-ink-800 tabular">{clinic.slotsLeft}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-2 text-[11.5px] text-ink-500">Sundays are kept free. Reopens Monday at 12 PM.</p>
          )}
        </div>
      </div>
    </Card>
  );
}
