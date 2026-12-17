import { Fragment, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { CalendarDays, CalendarPlus, Moon } from "lucide-react";
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, SkeletonCard } from "@/components/ui";
import { useAuth } from "@/auth";
import { can } from "@/lib/permissions";
import { cn, formatTime12 } from "@/lib/utils";
import { clinicMinutes, clinicTime, type DirectoryEntry, type ScheduleItem } from "@/data/api/reports";
import { APPT_STATUS, APPT_TYPE, toneDot } from "@/components/charts/labels";
import { ChartError } from "@/components/charts/chartKit";

const nowFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

function NowMarker() {
  return (
    <li aria-label="Current time" className="relative flex items-center gap-3 py-1.5 pl-[77px]">
      <span className="absolute left-[77px] top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-500 ring-[3px] ring-rose-100" />
      <span className="ml-3 h-px flex-1 bg-gradient-to-r from-rose-400/70 to-rose-400/0" />
      <span className="rounded-full bg-rose-50 px-2 py-px text-[11px] font-semibold uppercase tracking-[0.04em] text-rose-600 tabular">
        Now · {nowFmt.format(new Date())}
      </span>
    </li>
  );
}

function shortDoctor(name: string): string {
  const parts = name.replace(/^Dr\.?\s+/i, "").trim().split(/\s+/);
  return `Dr ${parts.slice(0, 2).join(" ")}`;
}

function ScheduleRow({ a, derm, past, index }: { a: ScheduleItem; derm: DirectoryEntry | undefined; past: boolean; index: number }) {
  const navigate = useNavigate();
  const muted = a.status === "cancelled" || a.status === "no_show";
  const minutes = Math.max(0, Math.round((new Date(a.ends_at).getTime() - new Date(a.starts_at).getTime()) / 60000));
  const st = APPT_STATUS[a.status];
  return (
    <motion.li
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.05 + Math.min(index, 10) * 0.035, ease: [0.22, 1, 0.36, 1] }}
      className="relative"
    >
      <button
        onClick={() => navigate(`/appointments?id=${a.id}`)}
        className="group flex w-full items-start gap-3 rounded-xl py-2 pr-2 text-left transition-colors hover:bg-canvas focus-visible:bg-canvas focus-visible:outline-none"
      >
        <div className="w-[56px] shrink-0 pt-[7px] text-right">
          <div className={cn("text-[12.5px] font-semibold tabular", past ? "text-ink-400" : "text-ink-900")}>{formatTime12(clinicTime(a.starts_at))}</div>
          {minutes > 0 && <div className="text-[11px] text-ink-400 tabular">{minutes} min</div>}
        </div>
        <div className="relative flex w-[18px] shrink-0 justify-center pt-[11px]">
          <span className={cn("relative z-[1] h-2.5 w-2.5 rounded-full ring-[3px] ring-white", past ? "bg-ink-300" : toneDot(derm?.calendar_tone))} />
        </div>
        <div className={cn("flex min-w-0 flex-1 items-start gap-2.5", muted && "opacity-60")}>
          <Avatar name={a.patient_name} size="sm" className="mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className={cn("truncate text-[13px] font-medium", muted ? "text-ink-500 line-through decoration-ink-300" : "text-ink-900")}>
                {a.patient_name}
              </span>
              <Badge tone={st.tone} dot size="sm">
                {st.label}
              </Badge>
            </div>
            <div className="mt-0.5 truncate text-[12px] text-ink-500">{a.service_name ?? APPT_TYPE[a.type]}</div>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11.5px] text-ink-400">
              {a.service_name && <span className="truncate">{APPT_TYPE[a.type]}</span>}
              {a.service_name && <span className="text-ink-300">·</span>}
              {derm ? (
                <span className="inline-flex min-w-0 items-center gap-1" title={derm.full_name}>
                  <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", toneDot(derm.calendar_tone))} />
                  <span className="truncate">{shortDoctor(derm.full_name)}</span>
                </span>
              ) : (
                <span className="truncate italic">No dermatologist assigned</span>
              )}
            </div>
          </div>
        </div>
      </button>
    </motion.li>
  );
}

export function TodaySchedule({
  items,
  loading,
  error,
  onRetry,
  directory,
  closedLabel,
  today,
  className,
}: {
  items: ScheduleItem[] | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  directory: DirectoryEntry[] | undefined;
  /** non-null when the clinic is closed all day today (weekly hours or holiday) */
  closedLabel: string | null;
  today: string;
  className?: string;
}) {
  const navigate = useNavigate();
  const { role } = useAuth();
  const byId = useMemo(() => new Map((directory ?? []).map((d) => [d.id, d])), [directory]);
  const list = items ?? [];
  const nowMin = clinicMinutes();
  const markerAt = list.findIndex((a) => clinicMinutes(a.starts_at) > nowMin);
  const insertAt = markerAt === -1 ? list.length : markerAt;
  const done = list.filter((a) => a.status === "completed").length;
  const active = list.filter((a) => a.status !== "cancelled").length;

  if (loading && !items) return <SkeletonCard lines={6} className={className} />;

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader
        icon={CalendarDays}
        title="Today's schedule"
        subtitle={list.length ? `${active} booked · ${done} completed` : closedLabel ? "Clinic closed" : "Nothing booked yet"}
        action={
          <Button variant="ghost" size="xs" onClick={() => navigate("/appointments")}>
            Calendar
          </Button>
        }
      />
      <div className="relative min-h-[280px] flex-1">
        {error ? (
          <div className="px-5 pb-5">
            <ChartError error={error} onRetry={onRetry} height={240} />
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            compact
            icon={closedLabel ? Moon : CalendarPlus}
            title={closedLabel ? "Clinic closed today" : "No appointments today"}
            description={closedLabel ?? "The day is open. Confirmed bookings for today will appear here."}
            action={
              can(role, "appointment.manage") ? (
                <Button variant="subtle" size="sm" icon={CalendarPlus} onClick={() => navigate(`/appointments?new=1&date=${today}`)}>
                  Schedule appointment
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="scroll-thin max-h-[460px] overflow-y-auto px-3 pb-4 xl:absolute xl:inset-0 xl:max-h-none">
            <ol className="relative">
              <span aria-hidden className="absolute bottom-3 left-[77px] top-3 w-px -translate-x-1/2 bg-line" />
              {list.map((a, i) => (
                <Fragment key={a.id}>
                  {i === insertAt && <NowMarker />}
                  <ScheduleRow a={a} derm={a.dermatologist_id ? byId.get(a.dermatologist_id) : undefined} past={i < insertAt} index={i} />
                </Fragment>
              ))}
              {insertAt === list.length && <NowMarker />}
            </ol>
          </div>
        )}
      </div>
    </Card>
  );
}
