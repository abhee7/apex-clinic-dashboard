import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Wallet } from "lucide-react";
import { Button, Card, CardHeader, ChartTooltip, Legend } from "@/components/ui";
import { paymentMethodSplit, type MonthPoint } from "@/data/selectors";
import type { DB } from "@/types";
import { CHART } from "@/lib/status";
import { cn, formatINR, formatINRCompact } from "@/lib/utils";
import { ANIM_MS, AXIS, BAR_CURSOR, ChartEmpty, Figure, GRID, monthLabel, monthName, pctText, sharePct } from "@/components/charts/chartKit";

export function CollectionsCard({ db, series, className }: { db: DB; series: MonthPoint[]; className?: string }) {
  const navigate = useNavigate();
  const data = useMemo(() => series.slice(-6), [series]);
  const methods = useMemo(() => paymentMethodSplit(db, 30), [db]);
  const collected = data.reduce((s, p) => s + p.revenue, 0);
  const outstanding = data.reduce((s, p) => s + p.outstanding, 0);
  const rate = sharePct(collected, collected + outstanding);
  const methodTotal = methods.reduce((s, m) => s + m.amount, 0);
  const topMethod = methods[0];

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader
        icon={Wallet}
        title="Payment collection"
        subtitle="Collected vs outstanding, last 6 months"
        action={
          <Button variant="ghost" size="xs" onClick={() => navigate("/payments")}>
            Payments
          </Button>
        }
      />
      <div className="px-5">
        <Figure value={pctText(rate)}>
          <span className="text-[12px] text-ink-500">
            collected · <span className="font-semibold text-ink-800 tabular">{formatINR(outstanding)}</span> still due
          </span>
        </Figure>
      </div>
      <div className="flex flex-1 flex-col justify-end px-2 pb-4 pt-3 sm:px-3">
        {collected + outstanding === 0 ? (
          <div className="px-3">
            <ChartEmpty height={200} title="No invoices yet" />
          </div>
        ) : (
          <div className="min-h-[200px] w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="30%">
                <CartesianGrid {...GRID} />
                <XAxis dataKey="key" {...AXIS} tickFormatter={(k: string) => monthName(k)} />
                <YAxis {...AXIS} width={48} tickFormatter={(v: number) => formatINRCompact(v)} />
                <Tooltip cursor={BAR_CURSOR} content={<ChartTooltip format={formatINR} labelFormat={monthLabel} />} />
                <Bar dataKey="revenue" name="Collected" stackId="p" fill={CHART.teal} maxBarSize={20} animationDuration={ANIM_MS} />
                <Bar dataKey="outstanding" name="Outstanding" stackId="p" fill={CHART.champagne} radius={[5, 5, 0, 0]} maxBarSize={20} animationDuration={ANIM_MS} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-3">
          <Legend
            items={[
              { label: "Collected", color: CHART.teal },
              { label: "Outstanding", color: CHART.champagne },
            ]}
          />
          {topMethod && methodTotal > 0 && (
            <span className="text-[11.5px] text-ink-500">
              {topMethod.method} leads at <span className="font-semibold text-ink-800 tabular">{pctText(sharePct(topMethod.amount, methodTotal))}</span> (30d)
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}
