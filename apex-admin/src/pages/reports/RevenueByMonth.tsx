import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3 } from "lucide-react";
import { Card, CardHeader, ChartTooltip, Legend } from "@/components/ui";
import type { MonthPoint } from "@/data/selectors";
import { CHART } from "@/lib/status";
import { cn, formatINR, formatINRCompact, formatNumber } from "@/lib/utils";
import { ANIM_MS, AXIS, BAR_CURSOR, ChartEmpty, GRID, monthLabel, monthName } from "@/components/charts/chartKit";

const fmt = (v: number, name?: string): string => (name === "Completed visits" ? formatNumber(v) : formatINR(v));

export function RevenueByMonth({ series, className }: { series: MonthPoint[]; className?: string }) {
  const revenue = series.reduce((s, p) => s + p.revenue, 0);
  const billed = series.reduce((s, p) => s + p.billed, 0);
  const visits = series.reduce((s, p) => s + p.completed, 0);
  const best = series.reduce<MonthPoint | undefined>((b, p) => (!b || p.revenue > b.revenue ? p : b), undefined);
  const empty = revenue === 0 && billed === 0;

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader
        icon={BarChart3}
        title="Revenue by month"
        subtitle="Collected revenue with completed visits"
        action={
          best && best.revenue > 0 ? (
            <span className="hidden text-right text-[12px] text-ink-500 sm:block">
              Best month <span className="font-semibold text-ink-800">{monthName(best.key, true)}</span>
              <span className="ml-1.5 font-semibold text-brand-700 tabular">{formatINRCompact(best.revenue)}</span>
            </span>
          ) : undefined
        }
      />
      <div className="flex flex-1 flex-col justify-end px-2 pb-4 sm:px-3">
        {empty ? (
          <div className="px-3">
            <ChartEmpty height={280} title="No revenue in this period" hint="Try a longer period." />
          </div>
        ) : (
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="30%">
                <CartesianGrid {...GRID} />
                <XAxis dataKey="key" {...AXIS} tickFormatter={(k: string) => monthName(k)} />
                <YAxis yAxisId="inr" {...AXIS} width={52} tickFormatter={(v: number) => formatINRCompact(v)} />
                <YAxis yAxisId="count" orientation="right" {...AXIS} width={32} allowDecimals={false} />
                <Tooltip cursor={BAR_CURSOR} content={<ChartTooltip format={fmt} labelFormat={monthLabel} />} />
                <Bar yAxisId="inr" dataKey="revenue" name="Collected" fill={CHART.teal} radius={[6, 6, 0, 0]} maxBarSize={34} animationDuration={ANIM_MS} />
                <Line
                  yAxisId="count"
                  type="monotone"
                  dataKey="completed"
                  name="Completed visits"
                  stroke={CHART.navy}
                  strokeWidth={1.75}
                  dot={{ r: 2.5, strokeWidth: 0, fill: CHART.navy }}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff", fill: CHART.navy }}
                  animationDuration={ANIM_MS}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
        <Legend
          className="mt-2 px-3"
          items={[
            { label: "Collected", color: CHART.teal, value: formatINRCompact(revenue) },
            { label: "Completed visits", color: CHART.navy, value: formatNumber(visits) },
          ]}
        />
      </div>
    </Card>
  );
}
