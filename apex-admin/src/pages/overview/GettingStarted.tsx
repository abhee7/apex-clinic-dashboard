import { Link } from "react-router-dom";
import { ArrowRight, Check, Rocket } from "lucide-react";
import { Card, CardHeader } from "@/components/ui";
import type { SetupState } from "@/data/api/reports";
import { cn, formatNumber } from "@/lib/utils";
import { ShareBar } from "@/components/charts/chartKit";
import { CHART } from "@/lib/status";

interface Step {
  key: string;
  title: string;
  hint: string;
  done: boolean;
  to: string;
}

export function setupSteps(s: SetupState): Step[] {
  return [
    {
      key: "contact",
      title: "Add clinic contact details",
      hint: "Phone and address print on invoices and prescriptions.",
      done: s.contactDone,
      to: "/settings?tab=clinic",
    },
    {
      key: "hours",
      title: "Set opening hours",
      hint: "Bookings are only allowed inside clinic hours.",
      done: s.hoursDone,
      to: "/settings?tab=hours",
    },
    {
      key: "services",
      title: s.activeServices === 0 ? "Add your services" : "Set service prices",
      hint:
        s.activeServices === 0
          ? "Services drive bookings, invoices and reports."
          : s.unpricedServices > 0
            ? `${formatNumber(s.unpricedServices)} active service${s.unpricedServices === 1 ? " has" : "s have"} no price yet.`
            : "Every active service has a price.",
      done: s.activeServices > 0 && s.unpricedServices === 0,
      to: "/settings?tab=services",
    },
    {
      key: "derm",
      title: "Add a dermatologist",
      hint: "Appointments are booked against a dermatologist's calendar.",
      done: s.activeDermatologists > 0,
      to: "/staff",
    },
    {
      key: "team",
      title: "Invite your team",
      hint: "Give receptionists and staff their own sign-in.",
      done: s.activeStaff > 1,
      to: "/staff",
    },
  ];
}

/** Owner/admin checklist, shown only while some real configuration is missing. */
export function GettingStarted({ state, className }: { state: SetupState; className?: string }) {
  const steps = setupSteps(state);
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  return (
    <Card className={cn("overflow-hidden", className)}>
      <CardHeader
        icon={Rocket}
        title="Getting started"
        subtitle={`${done} of ${steps.length} set up · this card disappears once everything is configured`}
      />
      <div className="px-5 pb-2">
        <ShareBar pct={(done / steps.length) * 100} color={CHART.teal} />
      </div>
      <ul className="grid grid-cols-1 gap-1 p-2.5 sm:grid-cols-2 xl:grid-cols-5">
        {steps.map((s) => (
          <li key={s.key}>
            <Link
              to={s.to}
              className={cn(
                "group flex h-full items-start gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-canvas focus-visible:bg-canvas focus-visible:outline-none",
                s.done && "opacity-70",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ring-1 ring-inset",
                  s.done ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-transparent ring-line-strong",
                )}
              >
                <Check size={12} strokeWidth={3} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("flex items-center gap-1 text-[13px] font-medium", s.done ? "text-ink-500 line-through decoration-ink-300" : "text-ink-900")}>
                  {s.title}
                  {!s.done && <ArrowRight size={13} className="text-ink-400 transition-transform group-hover:translate-x-0.5" />}
                </span>
                <span className="mt-0.5 block text-[12px] leading-snug text-ink-500">{s.hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
