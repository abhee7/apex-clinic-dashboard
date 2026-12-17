import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Sparkles } from "lucide-react";
import { Card, CardHeader, ChartTooltip } from "@/components/ui";
import type { TreatmentStat } from "@/data/selectors";
import { CHART } from "@/lib/status";
import { cn, formatINRCompact, formatINR } from "@/lib/utils";
import { ANIM_MS, AXIS, BAR_CURSOR, ChartEmpty } from "@/components/charts/chartKit";

/** Shorten long service names for the axis; full name stays in the tooltip. */
function shortName(s: string): string {
  return s
    .replace(" Consultation", "")
    .replace(" Treatment", "")
    .replace(" and ", " & ");
}

export function RevenueByTreatment({ treatments, className }: { treatments: TreatmentStat[]; className?: string }) {
  const rows = treatments
    .filter((t) => t.revenue > 0)
    .slice(0, 10)
    .map((t) => ({ name: t.service, short: shortName(t.service), revenue: t.revenue }));
  const height = Math.max(220, rows.length * 34 + 16);

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader icon={Sparkles} title="Revenue by treatment" subtitle="Top 10 by collected revenue" />
      <div className="flex flex-1 flex-col justify-center px-2 pb-4 sm:px-3">
        {rows.length === 0 ? (
          <div className="px-3">
            <ChartEmpty height={220} title="No treatment revenue in this period" />
          </div>
        ) : (
          <div style={{ height }} className="w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }} barCategoryGap="26%">
                <XAxis type="number" {...AXIS} tickFormatter={(v: number) => formatINRCompact(v)} />
                <YAxis type="category" dataKey="short" {...AXIS} width={132} interval={0} />
                <Tooltip
                  cursor={BAR_CURSOR}
                  content={<ChartTooltip format={formatINR} labelFormat={(l) => rows.find((r) => r.short === l)?.name ?? String(l)} />}
                />
                <Bar dataKey="revenue" name="Collected" radius={[0, 6, 6, 0]} maxBarSize={18} animationDuration={ANIM_MS}>
                  {rows.map((r, i) => (
                    <Cell key={r.name} fill={CHART.teal} fillOpacity={1 - i * 0.065} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </Card>
  );
}
