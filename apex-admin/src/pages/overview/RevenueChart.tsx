import { useId, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { IndianRupee } from "lucide-react";
import { Card, CardHeader, ChartTooltip, Legend, Segmented, Trend } from "@/components/ui";
import type { MonthPoint } from "@/data/selectors";
import { CHART } from "@/lib/status";
import { formatINR, formatINRCompact } from "@/lib/utils";
import { ANIM_MS, AXIS, ChartEmpty, Figure, GRID, LINE_CURSOR, monthLabel, monthName } from "@/components/charts/chartKit";

type Range = "6" | "8" | "12";
const RANGES: { value: Range; label: string }[] = [
  { value: "6", label: "6M" },
  { value: "8", label: "8M" },
  { value: "12", label: "12M" },
];

/** `series`: the last 12 months from monthlySeries (computed once by OverviewPage). */
export function RevenueChart({ series, mtdChange, className }: { series: MonthPoint[]; mtdChange: number | null; className?: string }) {
  const [range, setRange] = useState<Range>("8");
  const gid = useId().replace(/:/g, "");
  const data = useMemo(() => series.slice(-Number(range)), [series, range]);
  const current = data[data.length - 1];
  const total = data.reduce((s, p) => s + p.revenue, 0);
  const billedTotal = data.reduce((s, p) => s + p.billed, 0);
  const rate = billedTotal > 0 ? Math.round((total / billedTotal) * 100) : 0;
  const empty = data.every((p) => p.revenue === 0 && p.billed === 0);

  return (
    <Card className={className}>
      <CardHeader
        icon={IndianRupee}
        title="Monthly revenue"
        subtitle="Collected against billed, by invoice month"
        action={<Segmented size="sm" options={RANGES} value={range} onChange={setRange} ariaLabel="Revenue range" />}
      />
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-5 pb-1">
        <div>
          <p className="mb-1.5 text-[12px] font-medium text-ink-500">Collected this month</p>
          <Figure value={formatINR(current?.revenue ?? 0)}>
            <Trend change={mtdChange} />
            <span className="text-[11.5px] text-ink-400">vs same days last month</span>
          </Figure>
        </div>
        <div className="flex gap-6 text-right">
          <div>
            <p className="text-[11.5px] text-ink-500">{range}-month total</p>
            <p className="mt-0.5 text-[14px] font-semibold text-ink-900 tabular">{formatINRCompact(total)}</p>
          </div>
          <div>
            <p className="text-[11.5px] text-ink-500">Collection rate</p>
            <p className="mt-0.5 text-[14px] font-semibold text-ink-900 tabular">{rate}%</p>
          </div>
        </div>
      </div>
      <div className="px-2 pb-4 pt-3 sm:px-3">
        {empty ? (
          <div className="px-3">
            <ChartEmpty height={260} title="No invoices in this range" hint="Revenue appears here once payments are recorded." />
          </div>
        ) : (
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id={`rev-${gid}`} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor={CHART.teal} stopOpacity={0.26} />
                    <stop offset="70%" stopColor={CHART.teal} stopOpacity={0.05} />
                    <stop offset="100%" stopColor={CHART.teal} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid {...GRID} />
                <XAxis dataKey="key" {...AXIS} tickFormatter={(k: string) => monthName(k)} interval="preserveStartEnd" minTickGap={8} />
                <YAxis {...AXIS} width={52} tickFormatter={(v: number) => formatINRCompact(v)} />
                <Tooltip cursor={LINE_CURSOR} content={<ChartTooltip format={formatINR} labelFormat={monthLabel} />} />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  name="Collected"
                  stroke={CHART.teal}
                  strokeWidth={2.25}
                  fill={`url(#rev-${gid})`}
                  animationDuration={ANIM_MS}
                  dot={false}
                  activeDot={{ r: 4.5, strokeWidth: 2, stroke: "#fff", fill: CHART.teal }}
                />
                <Line
                  type="monotone"
                  dataKey="billed"
                  name="Billed"
                  stroke={CHART.navy}
                  strokeWidth={1.4}
                  strokeOpacity={0.75}
                  dot={false}
                  activeDot={{ r: 3.5, strokeWidth: 2, stroke: "#fff", fill: CHART.navy }}
                  animationDuration={ANIM_MS}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
        <Legend
          className="mt-2 px-3"
          items={[
            { label: "Collected", color: CHART.teal, value: formatINRCompact(total) },
            { label: "Billed", color: CHART.navy, value: formatINRCompact(billedTotal) },
          ]}
        />
      </div>
    </Card>
  );
}
