import { useNavigate } from "react-router-dom";
import { CalendarPlus, UserPlus } from "lucide-react";
import { Button, PageHeader } from "@/components/ui";
import { clinicHoursFor } from "@/data/selectors";
import { cn, formatINR, formatTime12 } from "@/lib/utils";
import { minutesToTime, todayISO } from "@/lib/dates";

const longDate = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function greetingFor(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** "Dr Prernaa Suryataley" → "Dr Prernaa"; "Neha Kulkarni" → "Neha". */
export function displayName(adminName: string): string {
  const raw = (adminName || "").trim();
  const isDr = /^dr\.?\s+/i.test(raw);
  const first = raw.replace(/^dr\.?\s+/i, "").split(/\s+/)[0] ?? "";
  if (!first) return "";
  return isDr ? `Dr ${first}` : first;
}

function ClinicStatus({ now }: { now: Date }) {
  const hours = clinicHoursFor(todayISO(now));
  const mins = now.getHours() * 60 + now.getMinutes();
  const open = hours != null && mins >= hours.open && mins < hours.close;
  const label = !hours
    ? "Closed today"
    : open
      ? `Open until ${formatTime12(minutesToTime(hours.close))}`
      : mins < hours.open
        ? `Opens at ${formatTime12(minutesToTime(hours.open))}`
        : "Closed for the day";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-px text-[11.5px] font-medium ring-1 ring-inset",
        open ? "bg-brand-50 text-brand-800 ring-brand-600/15" : "bg-ink-900/[0.04] text-ink-500 ring-ink-900/[0.06]",
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", open ? "animate-pulse-ring bg-brand-500" : "bg-ink-300")} />
      {label}
    </span>
  );
}

export function OverviewHeader({
  adminName,
  todayCount,
  newEnquiries,
  pending,
}: {
  adminName: string;
  todayCount: number;
  newEnquiries: number;
  pending: number;
}) {
  const navigate = useNavigate();
  const now = new Date();
  const name = displayName(adminName);
  const parts = [
    `${todayCount} ${todayCount === 1 ? "consultation" : "consultations"} today`,
    newEnquiries > 0 ? `${newEnquiries} new ${newEnquiries === 1 ? "enquiry" : "enquiries"} waiting` : "no new enquiries waiting",
    pending > 0 ? `${formatINR(pending)} pending` : "all payments collected",
  ];

  return (
    <PageHeader
      eyebrow={
        <span className="flex flex-wrap items-center gap-2">
          <span>{longDate.format(now)}</span>
          <ClinicStatus now={now} />
        </span>
      }
      title={
        <>
          {greetingFor(now.getHours())}
          {name && <>, <span className="text-brand-800">{name}</span></>}
        </>
      }
      description={
        <span className="tabular">
          {parts.map((p, i) => (
            <span key={p}>
              {i > 0 && <span className="mx-1.5 text-ink-300">·</span>}
              {i === 0 ? p.charAt(0).toUpperCase() + p.slice(1) : p}
            </span>
          ))}
        </span>
      }
      actions={
        <>
          <Button variant="secondary" icon={UserPlus} onClick={() => navigate("/leads?new=1")}>
            Add lead
          </Button>
          <Button variant="primary" icon={CalendarPlus} onClick={() => navigate("/appointments?new=1")}>
            Schedule appointment
          </Button>
        </>
      }
    />
  );
}
