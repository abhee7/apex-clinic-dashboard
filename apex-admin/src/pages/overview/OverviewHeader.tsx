import { useNavigate } from "react-router-dom";
import { CalendarPlus, UserPlus } from "lucide-react";
import { Button, PageHeader } from "@/components/ui";
import { useAuth } from "@/auth";
import { can } from "@/lib/permissions";
import { cn, formatTime12 } from "@/lib/utils";
import { timeToMinutes, toDate } from "@/lib/dates";
import type { WeekdayKey } from "@/data/db";
import type { ClinicStatusData } from "@/data/api/reports";

const longDate = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const DAY_KEYS: WeekdayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function greetingFor(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** "Dr Prernaa Suryataley" → "Dr Prernaa"; dermatologists get "Dr"; "Neha Kulkarni" → "Neha". */
export function displayName(fullName: string, isDoctor = false): string {
  const raw = (fullName || "").trim();
  const hasDr = /^dr\.?\s+/i.test(raw);
  const first = raw.replace(/^dr\.?\s+/i, "").split(/\s+/)[0] ?? "";
  if (!first) return "";
  return hasDr || isDoctor ? `Dr ${first}` : first;
}

export interface ClinicOpenState {
  open: boolean;
  label: string;
}

/** Open/closed right now from clinic_settings.weekly_hours and clinic_holidays (clinic time). */
export function clinicOpenState(status: ClinicStatusData, today: string, minutesNow: number): ClinicOpenState {
  if (status.holiday) return { open: false, label: `Closed today · ${status.holiday.reason}` };
  const ranges = (status.weekly_hours?.[DAY_KEYS[toDate(today).getDay()]] ?? [])
    .map(([a, b]) => [timeToMinutes(a), timeToMinutes(b)] as const)
    .sort((x, y) => x[0] - y[0]);
  if (!ranges.length) return { open: false, label: "Closed today" };
  const current = ranges.find(([a, b]) => minutesNow >= a && minutesNow < b);
  const hm = (m: number) => formatTime12(`${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  if (current) return { open: true, label: `Open until ${hm(current[1])}` };
  const next = ranges.find(([a]) => a > minutesNow);
  if (next) return { open: false, label: next === ranges[0] ? `Opens at ${hm(next[0])}` : `Opens again at ${hm(next[0])}` };
  return { open: false, label: "Closed for the day" };
}

function ClinicStatusChip({ state }: { state: ClinicOpenState }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-px text-[11.5px] font-medium ring-1 ring-inset",
        state.open ? "bg-brand-50 text-brand-800 ring-brand-600/15" : "bg-ink-900/[0.04] text-ink-500 ring-ink-900/[0.06]",
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", state.open ? "animate-pulse-ring bg-brand-500" : "bg-ink-300")} />
      {state.label}
    </span>
  );
}

export function OverviewHeader({
  today,
  minutesNow,
  clinicState,
  summary,
}: {
  today: string;
  minutesNow: number;
  clinicState: ClinicOpenState | null;
  /** one-line summary parts built from real counts; null while loading */
  summary: string[] | null;
}) {
  const navigate = useNavigate();
  const { staff, role } = useAuth();
  const name = staff ? displayName(staff.full_name, staff.role === "dermatologist") : "";

  return (
    <PageHeader
      eyebrow={
        <span className="flex flex-wrap items-center gap-2">
          <span>{longDate.format(toDate(today))}</span>
          {clinicState && <ClinicStatusChip state={clinicState} />}
        </span>
      }
      title={
        <>
          {greetingFor(Math.floor(minutesNow / 60))}
          {name && (
            <>
              , <span className="text-brand-800">{name}</span>
            </>
          )}
        </>
      }
      description={
        summary ? (
          <span className="tabular">
            {summary.map((p, i) => (
              <span key={p}>
                {i > 0 && <span className="mx-1.5 text-ink-300">·</span>}
                {i === 0 ? p.charAt(0).toUpperCase() + p.slice(1) : p}
              </span>
            ))}
          </span>
        ) : (
          <span className="inline-block h-3.5 w-72 max-w-full animate-pulse rounded bg-ink-900/[0.06]" />
        )
      }
      actions={
        <>
          {can(role, "lead.write") && (
            <Button variant="secondary" icon={UserPlus} onClick={() => navigate("/leads?new=1")}>
              Add lead
            </Button>
          )}
          {can(role, "appointment.manage") && (
            <Button variant="primary" icon={CalendarPlus} onClick={() => navigate(`/appointments?new=1&date=${today}`)}>
              Schedule appointment
            </Button>
          )}
        </>
      }
    />
  );
}
