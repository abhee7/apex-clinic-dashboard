import { useId, useMemo } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Repeat } from "lucide-react";
import { Card, CardHeader, ChartTooltip, Legend } from "@/components/ui";
import type { MonthPoint } from "@/data/selectors";
import { CHART } from "@/lib/status";
import { cn, formatNumber } from "@/lib/utils";
import { ANIM_MS, AXIS, ChartEmpty, Figure, GRID, LINE_CURSOR, fmtCount, monthLabel, monthName, pctText, sharePct } from "@/components/charts/chartKit";

/** Two smooth series: new registrations vs returning patients per month. Reused by Reports. */
export function PatientMixPlot({ data, height }: { data: MonthPoint[]; height?: number }) {
  const gid = useId().replace(/:/g, "");
  return (
    <div style={height ? { height } : undefined} className={height ? "w-full" : "min-h-[200px] w-full flex-1"}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 10, left: -6, bottom: 0 }}>
          <defs>
            <linearGradient id={`new-${gid}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={CHART.teal} stopOpacity={0.18} />
              <stop offset="100%" stopColor={CHART.teal} stopOpacity={0} />
            </linearGradient>
            <linearGradient id={`ret-${gid}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={CHART.champagne} stopOpacity={0.2} />
              <stop offset="100%" stopColor={CHART.champagne} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid {...GRID} />
          <XAxis dataKey="key" {...AXIS} tickFormatter={(k: string) => monthName(k)} interval="preserveStartEnd" minTickGap={6} />
          <YAxis {...AXIS} width={34} allowDecimals={false} />
          <Tooltip cursor={LINE_CURSOR} content={<ChartTooltip format={fmtCount} labelFormat={monthLabel} />} />
          <Area
            type="monotone"
            dataKey="newPatients"
            name="New"
            stroke={CHART.teal}
            strokeWidth={2}
            fill={`url(#new-${gid})`}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff", fill: CHART.teal }}
            animationDuration={ANIM_MS}
          />
          <Area
            type="monotone"
            dataKey="returningPatients"
            name="Returning"
            stroke={CHART.champagne}
            strokeWidth={2}
            fill={`url(#ret-${gid})`}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff", fill: CHART.champagne }}
            animationDuration={ANIM_MS}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PatientMixChart({ series, className }: { series: MonthPoint[]; className?: string }) {
  const data = useMemo(() => series.slice(-6), [series]);
  const newCount = data.reduce((s, p) => s + p.newPatients, 0);
  const returning = data.reduce((s, p) => s + p.returningPatients, 0);
  const share = sharePct(returning, newCount + returning);

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader icon={Repeat} title="New vs returning patients" subtitle="Last 6 months" />
      <div className="px-5">
        <Figure value={pctText(share)}>
          <span className="text-[12px] text-ink-500">returning share of patients</span>
        </Figure>
      </div>
      <div className="flex flex-1 flex-col justify-end px-2 pb-4 pt-3 sm:px-3">
        {newCount + returning === 0 ? (
          <div className="px-3">
            <ChartEmpty height={200} title="No patient activity yet" />
          </div>
        ) : (
          <PatientMixPlot data={data} />
        )}
        <Legend
          className="mt-2 px-3"
          items={[
            { label: "New", color: CHART.teal, value: formatNumber(newCount) },
            { label: "Returning", color: CHART.champagne, value: formatNumber(returning) },
          ]}
        />
      </div>
    </Card>
  );
}
