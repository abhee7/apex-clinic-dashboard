import { useNavigate } from "react-router-dom";
import {
  CalendarClock,
  CircleCheck,
  HandCoins,
  IndianRupee,
  Inbox,
  Stethoscope,
  Target,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { KpiCard } from "@/components/ui";
import type { Kpi, KpiKey } from "@/data/selectors";
import { CHART } from "@/lib/status";
import { formatINR, formatINRCompact, formatNumber, formatPercent } from "@/lib/utils";

type Accent = "teal" | "navy" | "champagne" | "sage" | "rose" | "sky";

interface KpiDef {
  key: KpiKey;
  label: string;
  icon: LucideIcon;
  caption: string;
  to: string;
  accent: Accent;
  spark: string;
  format: (v: number) => string;
  invert?: boolean;
  /** Show the change in percentage points instead of % (for rates). */
  points?: boolean;
}

const DEFS: KpiDef[] = [
  { key: "totalPatients", label: "Total Patients", icon: UsersRound, caption: "vs last mo", to: "/patients", accent: "teal", spark: CHART.teal, format: formatNumber },
  { key: "newEnquiries", label: "New Enquiries", icon: Inbox, caption: "vs last wk", to: "/leads", accent: "sky", spark: CHART.sky, format: formatNumber },
  { key: "todaysConsultations", label: "Today's Consultations", icon: Stethoscope, caption: "vs last wk", to: "/appointments", accent: "navy", spark: CHART.navy, format: formatNumber },
  { key: "upcomingAppointments", label: "Upcoming Appointments", icon: CalendarClock, caption: "next 7d", to: "/appointments", accent: "sage", spark: CHART.sage, format: formatNumber },
  { key: "completedConsultations", label: "Completed Consultations", icon: CircleCheck, caption: "vs last mo", to: "/appointments", accent: "teal", spark: CHART.teal, format: formatNumber },
  {
    key: "monthlyRevenue",
    label: "Monthly Revenue",
    icon: IndianRupee,
    caption: "vs last mo",
    to: "/payments",
    accent: "champagne",
    spark: CHART.champagne,
    format: (v) => (v >= 10_00_000 ? formatINRCompact(v) : formatINR(v)),
  },
  {
    key: "pendingPayments",
    label: "Pending Payments",
    icon: HandCoins,
    caption: "vs last mo",
    to: "/payments",
    accent: "rose",
    spark: CHART.rose,
    format: (v) => (v >= 10_00_000 ? formatINRCompact(v) : formatINR(v)),
    invert: true,
  },
  { key: "conversionRate", label: "Lead Conversion Rate", icon: Target, caption: "vs prior 90d", to: "/reports", accent: "navy", spark: CHART.navy, format: (v) => formatPercent(v), points: true },
];

function pointsChange(k: Kpi): number | null {
  if (!k.previous && !k.value) return null;
  return Math.round((k.value - k.previous) * 10) / 10;
}

export function KpiGrid({ kpis }: { kpis: Record<KpiKey, Kpi> }) {
  const navigate = useNavigate();
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:gap-5 xl:grid-cols-4">
      {DEFS.map((d, i) => {
        const k = kpis[d.key];
        return (
          <KpiCard
            key={d.key}
            label={d.label}
            value={d.format(k.value)}
            icon={d.icon}
            change={d.points ? pointsChange(k) : k.change}
            invertTrend={d.invert}
            spark={k.spark}
            sparkColor={d.spark}
            caption={d.caption}
            accent={d.accent}
            onClick={() => navigate(d.to)}
            delay={i * 0.04}
          />
        );
      })}
    </div>
  );
}
