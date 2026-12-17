import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Legend, ChartTooltip } from "@/components/ui";
import type { ReportAppointments } from "@/data/db";
import { CHART } from "@/lib/status";
import { formatNumber } from "@/lib/utils";
import { ANIM_MS, AXIS, BAR_CURSOR, GRID, bucketLabel, bucketTick, fmtCount, rollupByMonth } from "./chartKit";

export interface TrendPoint extends Record<string, unknown> {
  date: string;
  completed: number;
  no_show: number;
  cancelled: number;
  open: number;
}

/** Daily (or monthly for ranges over 92 days) appointment outcomes from report_appointments.by_day. */
export function useTrendPoints(r: ReportAppointments | undefined): TrendPoint[] {
  return useMemo(() => {
    const rows: TrendPoint[] = (r?.by_day ?? []).map((d) => {
      const booked = Number(d.booked) || 0;
      const completed = Number(d.completed) || 0;
      const noShow = Number(d.no_show) || 0;
      const cancelled = Number(d.cancelled) || 0;
      return { date: String(d.date), completed, no_show: noShow, cancelled, open: Math.max(0, booked - completed - noShow - cancelled) };
    });
    return rows.length > 92 ? rollupByMonth(rows, "date") : rows;
  }, [r]);
}

export function AppointmentTrendPlot({ data, height = 220 }: { data: TrendPoint[]; height?: number }) {
  const totals = data.reduce(
    (s, p) => ({ completed: s.completed + p.completed, no_show: s.no_show + p.no_show, cancelled: s.cancelled + p.cancelled, open: s.open + p.open }),
    { completed: 0, no_show: 0, cancelled: 0, open: 0 },
  );
  return (
    <>
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: -6, bottom: 0 }} barCategoryGap="24%">
            <CartesianGrid {...GRID} />
            <XAxis dataKey="date" {...AXIS} tickFormatter={bucketTick} interval="preserveStartEnd" minTickGap={10} />
            <YAxis {...AXIS} width={34} allowDecimals={false} />
            <Tooltip cursor={BAR_CURSOR} content={<ChartTooltip format={fmtCount} labelFormat={bucketLabel} />} />
            <Bar dataKey="completed" name="Completed" stackId="a" fill={CHART.teal} maxBarSize={22} animationDuration={ANIM_MS} />
            <Bar dataKey="open" name="Upcoming / in progress" stackId="a" fill={CHART.tealLight} maxBarSize={22} animationDuration={ANIM_MS} />
            <Bar dataKey="no_show" name="No-show" stackId="a" fill={CHART.rose} maxBarSize={22} animationDuration={ANIM_MS} />
            <Bar dataKey="cancelled" name="Cancelled" stackId="a" fill={CHART.champagne} radius={[5, 5, 0, 0]} maxBarSize={22} animationDuration={ANIM_MS} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Legend
        className="mt-2 px-3"
        items={[
          { label: "Completed", color: CHART.teal, value: formatNumber(totals.completed) },
          { label: "Upcoming", color: CHART.tealLight, value: formatNumber(totals.open) },
          { label: "No-show", color: CHART.rose, value: formatNumber(totals.no_show) },
          { label: "Cancelled", color: CHART.champagne, value: formatNumber(totals.cancelled) },
        ]}
      />
    </>
  );
}
