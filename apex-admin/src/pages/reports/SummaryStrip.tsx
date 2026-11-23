import { CircleCheck, HandCoins, IndianRupee, Receipt, Target, UserRoundPlus } from "lucide-react";
import { KpiCard } from "@/components/ui";
import { formatINR, formatINRCompact, formatNumber, formatPercent } from "@/lib/utils";
import type { ReportSummary } from "./reportData";

const money = (v: number): string => (v >= 10_00_000 ? formatINRCompact(v) : formatINR(v));

export function SummaryStrip({ summary, periodLabel }: { summary: ReportSummary; periodLabel: string }) {
  const caption = summary.hasPrior ? `vs previous ${periodLabel}` : "no prior data";
  const cards = [
    { label: "Revenue collected", value: money(summary.revenue.value), icon: IndianRupee, change: summary.revenue.change, accent: "teal" as const },
    { label: "Consultations completed", value: formatNumber(summary.completed.value), icon: CircleCheck, change: summary.completed.change, accent: "sage" as const },
    { label: "New patients", value: formatNumber(summary.newPatients.value), icon: UserRoundPlus, change: summary.newPatients.change, accent: "sky" as const },
    { label: "Lead conversion", value: formatPercent(summary.conversion.value), icon: Target, change: summary.conversion.change, accent: "navy" as const },
    { label: "Avg revenue per visit", value: formatINR(summary.avgPerVisit.value), icon: Receipt, change: summary.avgPerVisit.change, accent: "champagne" as const },
    { label: "Outstanding", value: money(summary.outstanding.value), icon: HandCoins, change: summary.outstanding.change, accent: "rose" as const, invert: true },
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
          invertTrend={c.invert}
          caption={caption}
          accent={c.accent}
          delay={i * 0.04}
        />
      ))}
    </div>
  );
}
