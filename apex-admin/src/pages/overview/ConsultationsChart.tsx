import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Stethoscope } from "lucide-react";
import { Card, CardHeader, ChartTooltip, Legend } from "@/components/ui";
import type { MonthPoint } from "@/data/selectors";
import { CHART } from "@/lib/status";
import { cn, formatNumber } from "@/lib/utils";
import { ANIM_MS, AXIS, BAR_CURSOR, ChartEmpty, Figure, GRID, fmtCount, monthLabel, monthName, pctText, sharePct } from "@/components/charts/chartKit";

export function ConsultationsChart({ series, className }: { series: MonthPoint[]; className?: string }) {
  const data = useMemo(() => series.slice(-6), [series]);
  const completed = data.reduce((s, p) => s + p.completed, 0);
  const cancelled = data.reduce((s, p) => s + p.cancelled, 0);
  const noShow = data.reduce((s, p) => s + p.noShow, 0);
  const resolved = completed + cancelled + noShow;
  const empty = resolved === 0;

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader icon={Stethoscope} title="Consultation trends" subtitle="Last 6 months" />
      <div className="px-5">
        <Figure value={formatNumber(completed)}>
          <span className="text-[12px] text-ink-500">
            completed · <span className="font-semibold text-ink-800 tabular">{pctText(sharePct(completed, resolved))}</span> completion rate
          </span>
        </Figure>
      </div>
      <div className="flex flex-1 flex-col justify-end px-2 pb-4 pt-3 sm:px-3">
        {empty ? (
          <div className="px-3">
            <ChartEmpty height={200} title="No consultations yet" />
          </div>
        ) : (
          <div className="min-h-[200px] w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 8, right: 8, left: -6, bottom: 0 }} barCategoryGap="28%">
                <CartesianGrid {...GRID} />
                <XAxis dataKey="key" {...AXIS} tickFormatter={(k: string) => monthName(k)} />
                <YAxis {...AXIS} width={34} allowDecimals={false} />
                <Tooltip cursor={BAR_CURSOR} content={<ChartTooltip format={fmtCount} labelFormat={monthLabel} />} />
                <Bar dataKey="completed" name="Completed" stackId="c" fill={CHART.teal} maxBarSize={22} animationDuration={ANIM_MS} />
                <Bar dataKey="noShow" name="No-show" stackId="c" fill={CHART.rose} maxBarSize={22} animationDuration={ANIM_MS} />
                <Bar dataKey="cancelled" name="Cancelled" stackId="c" fill={CHART.champagne} radius={[5, 5, 0, 0]} maxBarSize={22} animationDuration={ANIM_MS} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        <Legend
          className="mt-2 px-3"
          items={[
            { label: "Completed", color: CHART.teal, value: formatNumber(completed) },
            { label: "No-show", color: CHART.rose, value: formatNumber(noShow) },
            { label: "Cancelled", color: CHART.champagne, value: formatNumber(cancelled) },
          ]}
        />
      </div>
    </Card>
  );
}
