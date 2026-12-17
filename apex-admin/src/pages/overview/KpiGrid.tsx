import { useNavigate } from "react-router-dom";
import {
  CalendarCheck2,
  CalendarClock,
  CalendarX2,
  CircleCheck,
  HandCoins,
  Inbox,
  IndianRupee,
  UserRoundPlus,
  UsersRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { KpiCard } from "@/components/ui";
import type { Kpi, ReportOverview, SeriesPoint } from "@/data/db";
import { CHART } from "@/lib/status";
import { formatNumber } from "@/lib/utils";
import { money, rollupByMonth } from "@/components/charts/chartKit";
import { previousCaption } from "@/components/charts/period";

type Accent = "teal" | "navy" | "champagne" | "sage" | "rose" | "sky";

interface Item {
  key: string;
  label: string;
  icon: LucideIcon;
  value: string;
  change: number | null;
  caption: string;
  accent: Accent;
  to: string;
  spark?: number[];
  sparkColor?: string;
  invert?: boolean;
}

const DASH = "—";

function comparable(k: Kpi | undefined, fallback: string, prevCaption: string): { change: number | null; caption: string } {
  if (!k) return { change: null, caption: fallback };
  if (k.change_pct == null) return { change: null, caption: "no prior data" };
  return { change: Number(k.change_pct), caption: prevCaption };
}

/**
 * Sparkline from a report_overview daily series (monthly sums for ranges over 92 days).
 * Only shown with at least two points and some non-zero value: never invented.
 */
function realSpark(series: SeriesPoint[] | undefined): number[] | undefined {
  if (!series) return undefined;
  const rows = series.map((p) => ({ date: String(p.date), value: Number(p.value) || 0 }));
  const values = (rows.length > 92 ? rollupByMonth(rows, "date") : rows).map((p) => p.value);
  if (values.length < 2 || values.every((v) => v === 0)) return undefined;
  return values;
}

export function KpiGrid({
  overview,
  periodLabel,
  revenueLabel,
  showMoney,
  links,
}: {
  overview: ReportOverview | undefined;
  periodLabel: string;
  revenueLabel: string;
  showMoney: boolean;
  links: { completed: string; revenue: string };
}) {
  const navigate = useNavigate();
  const o = overview;
  const prev = previousCaption(o?.previous_from, o?.previous_to);
  const v = (k: Kpi | undefined, fmt: (n: number) => string = formatNumber) => (k?.value == null ? DASH : fmt(Number(k.value)));

  const series = o?.series;
  const items: Item[] = [
    {
      key: "total",
      label: "Registered patients",
      icon: UsersRound,
      value: v(o?.total_patients),
      ...comparable(o?.total_patients, "all time", "vs before this period"),
      accent: "teal",
      to: "/patients",
    },
    {
      key: "new",
      label: "New patients",
      icon: UserRoundPlus,
      value: v(o?.new_patients),
      ...comparable(o?.new_patients, periodLabel, prev),
      accent: "sky",
      to: "/patients",
      spark: realSpark(series?.new_patients),
      sparkColor: CHART.sky,
    },
    {
      key: "today",
      label: "Today's appointments",
      icon: CalendarCheck2,
      value: v(o?.todays_appointments),
      change: null,
      caption: "booked for today",
      accent: "navy",
      to: "/appointments",
    },
    {
      key: "pending",
      label: "Pending requests",
      icon: Inbox,
      value: v(o?.pending_requests),
      change: null,
      caption: "awaiting review now",
      accent: "champagne",
      to: "/appointments?view=requests",
    },
    {
      key: "confirmed",
      label: "Confirmed appointments",
      icon: CalendarClock,
      value: v(o?.upcoming_appointments),
      change: null,
      caption: "next 7 days",
      accent: "sage",
      to: "/appointments",
    },
    {
      key: "completed",
      label: "Completed consultations",
      icon: CircleCheck,
      value: v(o?.completed_consultations),
      ...comparable(o?.completed_consultations, periodLabel, prev),
      accent: "teal",
      to: links.completed,
      spark: realSpark(series?.completed),
      sparkColor: CHART.teal,
    },
    {
      key: "cancelled",
      label: "Cancelled appointments",
      icon: CalendarX2,
      value: v(o?.cancelled_appointments),
      ...comparable(o?.cancelled_appointments, periodLabel, prev),
      accent: "rose",
      to: "/appointments",
      invert: true,
    },
  ];

  if (showMoney) {
    items.push(
      {
        key: "todayRevenue",
        label: "Today's revenue",
        icon: Wallet,
        value: v(o?.todays_revenue, money),
        ...comparable(o?.todays_revenue, "collected today", "vs yesterday"),
        accent: "champagne",
        to: "/billing",
      },
      {
        key: "revenue",
        label: revenueLabel,
        icon: IndianRupee,
        value: v(o?.revenue_collected, money),
        ...comparable(o?.revenue_collected, periodLabel, prev),
        accent: "teal",
        to: links.revenue,
        spark: realSpark(series?.revenue),
        sparkColor: CHART.teal,
      },
      {
        key: "outstanding",
        label: "Outstanding payments",
        icon: HandCoins,
        value: v(o?.outstanding_balance, money),
        change: null,
        caption: "unpaid on issued invoices",
        accent: "rose",
        to: "/billing?status=outstanding",
        invert: true,
      },
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:gap-5 xl:grid-cols-5">
      {items.map((d, i) => (
        <KpiCard
          key={d.key}
          label={d.label}
          value={d.value}
          icon={d.icon}
          change={d.change}
          invertTrend={d.invert}
          spark={d.spark}
          sparkColor={d.sparkColor}
          caption={d.caption}
          accent={d.accent}
          onClick={() => navigate(d.to)}
          delay={i * 0.03}
        />
      ))}
    </div>
  );
}
