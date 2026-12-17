import { useId, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { IndianRupee } from "lucide-react";
import { Card, CardHeader, ChartTooltip, Legend, Segmented, Skeleton, Trend } from "@/components/ui";
import type { Kpi } from "@/data/db";
import { useReportRevenue, type Period } from "@/data/api/reports";
import { CHART } from "@/lib/status";
import { cn, formatINR, formatINRCompact } from "@/lib/utils";
import { toDate, todayISO } from "@/lib/dates";
import { ANIM_MS, AXIS, ChartEmpty, ChartError, Figure, GRID, LINE_CURSOR, bucketLabel, bucketTick } from "@/components/charts/chartKit";
import { periodDays, previousCaption } from "@/components/charts/period";

type Mode = "12m" | "period";

function twelveMonths(p: Period): Period {
  const d = toDate(`${p.to.slice(0, 7)}-01`);
  d.setMonth(d.getMonth() - 11);
  return { from: todayISO(d), to: p.to };
}

export function RevenueChart({
  period,
  periodLabel,
  kpi,
  prevFrom,
  prevTo,
  className,
}: {
  period: Period;
  periodLabel: string;
  kpi: Kpi | undefined;
  prevFrom?: string;
  prevTo?: string;
  className?: string;
}) {
  const [mode, setMode] = useState<Mode>("12m");
  const gid = useId().replace(/:/g, "");
  const range = mode === "12m" ? twelveMonths(period) : period;
  const groupBy = mode === "12m" || periodDays(period) > 92 ? "month" : "day";
  const q = useReportRevenue(range, groupBy);
  const data = useMemo(
    () => (q.data ?? []).map((r) => ({ key: r.bucket, net: r.net ?? 0, invoiced: r.invoiced ?? 0, refunded: r.refunded ?? 0 })),
    [q.data],
  );
  const net = data.reduce((s, p) => s + p.net, 0);
  const invoiced = data.reduce((s, p) => s + p.invoiced, 0);
  const refunded = data.reduce((s, p) => s + p.refunded, 0);
  const empty = data.every((p) => p.net === 0 && p.invoiced === 0 && p.refunded === 0);
  const change = kpi?.change_pct == null ? null : Number(kpi.change_pct);

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader
        icon={IndianRupee}
        title={mode === "12m" ? "Monthly revenue" : "Revenue in period"}
        subtitle={mode === "12m" ? "Net collected and invoiced, last 12 months" : `Net collected and invoiced, ${periodLabel.toLowerCase()}`}
        action={
          <Segmented
            size="sm"
            ariaLabel="Revenue view"
            options={[
              { value: "12m", label: "12 months" },
              { value: "period", label: "Period" },
            ]}
            value={mode}
            onChange={setMode}
          />
        }
      />
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-5 pb-1">
        <div>
          <p className="mb-1.5 text-[12px] font-medium text-ink-500">{mode === "12m" ? "Net collected, 12 months" : "Net collected"}</p>
          {q.isPending ? (
            <Skeleton className="h-7 w-32" />
          ) : (
            <Figure value={formatINR(net)}>
              {mode === "period" && (
                <>
                  <Trend change={change} />
                  <span className="text-[11.5px] text-ink-400">{change == null ? "no prior data" : previousCaption(prevFrom, prevTo)}</span>
                </>
              )}
            </Figure>
          )}
        </div>
        <div className="flex gap-6 text-right">
          <div>
            <p className="text-[11.5px] text-ink-500">Invoiced</p>
            <p className="mt-0.5 text-[14px] font-semibold text-ink-900 tabular">{formatINRCompact(invoiced)}</p>
          </div>
          <div>
            <p className="text-[11.5px] text-ink-500">Refunds</p>
            <p className="mt-0.5 text-[14px] font-semibold text-ink-900 tabular">{formatINRCompact(refunded)}</p>
          </div>
        </div>
      </div>
      <div className="flex flex-1 flex-col justify-end px-2 pb-4 pt-3 sm:px-3">
        {q.error ? (
          <div className="px-3">
            <ChartError error={q.error} onRetry={() => void q.refetch()} height={260} />
          </div>
        ) : q.isPending ? (
          <div className="px-3">
            <Skeleton className="h-[260px] w-full rounded-xl" />
          </div>
        ) : empty ? (
          <div className="px-3">
            <ChartEmpty height={260} title="No revenue recorded yet" hint="Payments and issued invoices appear here as soon as they are recorded in Billing." />
          </div>
        ) : (
          <div className={cn("h-[260px] w-full transition-opacity", q.isPlaceholderData && "opacity-60")}>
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
                <XAxis dataKey="key" {...AXIS} tickFormatter={bucketTick} interval="preserveStartEnd" minTickGap={10} />
                <YAxis {...AXIS} width={52} tickFormatter={(v: number) => formatINRCompact(v)} />
                <Tooltip cursor={LINE_CURSOR} content={<ChartTooltip format={formatINR} labelFormat={bucketLabel} />} />
                <Area
                  type="monotone"
                  dataKey="net"
                  name="Net collected"
                  stroke={CHART.teal}
                  strokeWidth={2.25}
                  fill={`url(#rev-${gid})`}
                  animationDuration={ANIM_MS}
                  dot={data.length === 1}
                  activeDot={{ r: 4.5, strokeWidth: 2, stroke: "#fff", fill: CHART.teal }}
                />
                <Line
                  type="monotone"
                  dataKey="invoiced"
                  name="Invoiced"
                  stroke={CHART.navy}
                  strokeWidth={1.4}
                  strokeOpacity={0.75}
                  dot={data.length === 1}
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
            { label: "Net collected", color: CHART.teal, value: formatINRCompact(net) },
            { label: "Invoiced", color: CHART.navy, value: formatINRCompact(invoiced) },
          ]}
        />
      </div>
    </Card>
  );
}
