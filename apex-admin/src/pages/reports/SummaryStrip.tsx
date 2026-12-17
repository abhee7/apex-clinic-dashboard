import { CalendarCheck2, CircleCheck, Inbox, IndianRupee, Target, UserRoundPlus } from "lucide-react";
import { KpiCard, Skeleton } from "@/components/ui";
import type { Kpi, ReportOverview } from "@/data/db";
import { formatNumber } from "@/lib/utils";
import { ChartError, money, rateText } from "@/components/charts/chartKit";
import { previousCaption } from "@/components/charts/period";

function pts(k: Kpi | undefined): number | null {
  if (!k || k.value == null || k.previous == null) return null;
  return Math.round((Number(k.value) - Number(k.previous)) * 10) / 10;
}

/** Period headline figures from report_overview; changes only when the prior period has data. */
export function SummaryStrip({
  data,
  loading,
  error,
  onRetry,
  showMoney,
}: {
  data: ReportOverview | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  showMoney: boolean;
}) {
  if (error && !data) return <ChartError error={error} onRetry={onRetry} height={120} className="bg-surface shadow-card" />;
  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-3 lg:gap-5 2xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-2xl bg-surface p-5 shadow-card">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-4 h-7 w-28" />
            <Skeleton className="mt-3 h-3 w-20" />
          </div>
        ))}
      </div>
    );
  }
  if (!data) return null;
  const prev = previousCaption(data.previous_from, data.previous_to);
  const cap = (change: number | null) => (change == null ? "no prior data" : prev);
  const conv = pts(data.lead_conversion_rate);
  const n = (k: Kpi) => (k.value == null ? "—" : formatNumber(Number(k.value)));
  const ch = (k: Kpi) => (k.change_pct == null ? null : Number(k.change_pct));

  const cards = [
    ...(showMoney
      ? [{ label: "Revenue collected", value: data.revenue_collected.value == null ? "—" : money(Number(data.revenue_collected.value)), icon: IndianRupee, change: ch(data.revenue_collected), accent: "teal" as const, suffix: "%" }]
      : []),
    { label: "Appointments booked", value: n(data.appointments), icon: CalendarCheck2, change: ch(data.appointments), accent: "navy" as const, suffix: "%" },
    { label: "Consultations completed", value: n(data.completed_consultations), icon: CircleCheck, change: ch(data.completed_consultations), accent: "sage" as const, suffix: "%" },
    { label: "New patients", value: n(data.new_patients), icon: UserRoundPlus, change: ch(data.new_patients), accent: "sky" as const, suffix: "%" },
    { label: "New enquiries", value: n(data.new_enquiries), icon: Inbox, change: ch(data.new_enquiries), accent: "champagne" as const, suffix: "%" },
    { label: "Lead conversion", value: rateText(data.lead_conversion_rate.value), icon: Target, change: conv, accent: "navy" as const, suffix: " pts" },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-3 lg:gap-5 2xl:grid-cols-6">
      {cards.map((c, i) => (
        <KpiCard
          key={c.label}
          label={c.label}
          value={c.value}
          icon={c.icon}
          change={c.change}
          caption={c.suffix === " pts" && c.change != null ? `pts ${prev}` : cap(c.change)}
          accent={c.accent}
          delay={i * 0.04}
        />
      ))}
    </div>
  );
}
