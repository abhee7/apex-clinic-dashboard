import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Award, Megaphone } from "lucide-react";
import { Badge, Card, CardHeader, ChartTooltip, EmptyState, Legend, SourceBadge, Table, Td, Th, Tr } from "@/components/ui";
import type { LeadSource } from "@/types";
import { CHART } from "@/lib/status";
import { useMediaQuery } from "@/lib/hooks";
import { cn, formatNumber } from "@/lib/utils";
import { ANIM_MS, AXIS, BAR_CURSOR, GRID, ShareBar, fmtCount, pctText, sharePct } from "@/components/charts/chartKit";

type Row = { source: LeadSource; count: number; converted: number };

/** Best = highest conversion among sources with a meaningful sample (≥5 enquiries, else any with enquiries). */
function bestSource(rows: Row[]): LeadSource | undefined {
  const withLeads = rows.filter((r) => r.count > 0);
  const pool = withLeads.filter((r) => r.count >= 5).length ? withLeads.filter((r) => r.count >= 5) : withLeads;
  const best = pool.reduce<Row | undefined>((b, r) => {
    if (!b) return r;
    const rb = b.converted / b.count;
    const rr = r.converted / r.count;
    return rr > rb || (rr === rb && r.converted > b.converted) ? r : b;
  }, undefined);
  return best && best.converted > 0 ? best.source : undefined;
}

export function LeadSources({ sources, className }: { sources: Row[]; className?: string }) {
  const rows = sources.filter((r) => r.count > 0);
  const total = rows.reduce((s, r) => s + r.count, 0);
  const best = bestSource(rows);
  const bestRow = rows.find((r) => r.source === best);
  const wide = useMediaQuery("(min-width: 640px)");

  return (
    <Card className={cn("flex flex-col overflow-hidden", className)}>
      <CardHeader
        icon={Megaphone}
        title="Lead source performance"
        subtitle="Enquiries and conversions by channel"
        action={
          bestRow ? (
            <Badge tone="champagne" className="hidden sm:inline-flex">
              <Award size={12} />
              {bestRow.source} converts best · {pctText(sharePct(bestRow.converted, bestRow.count))}
            </Badge>
          ) : undefined
        }
      />
      {rows.length === 0 ? (
        <EmptyState compact icon={Megaphone} title="No enquiries in this period" description="Lead sources will appear once enquiries arrive." />
      ) : (
        <>
          <div className="px-2 sm:px-3">
            <div className="h-[180px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows} margin={{ top: 8, right: 8, left: -6, bottom: 0 }} barGap={3} barCategoryGap="24%">
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="source" {...AXIS} interval={wide ? 0 : "preserveStartEnd"} />
                  <YAxis {...AXIS} width={34} allowDecimals={false} />
                  <Tooltip cursor={BAR_CURSOR} content={<ChartTooltip format={fmtCount} />} />
                  <Bar dataKey="count" name="Enquiries" fill={CHART.tealLight} radius={[4, 4, 0, 0]} maxBarSize={16} animationDuration={ANIM_MS} />
                  <Bar dataKey="converted" name="Converted" fill={CHART.teal} radius={[4, 4, 0, 0]} maxBarSize={16} animationDuration={ANIM_MS} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <Legend
              className="mb-2 mt-1 px-3"
              items={[
                { label: "Enquiries", color: CHART.tealLight },
                { label: "Converted", color: CHART.teal },
              ]}
            />
          </div>
          <Table className="min-w-[460px]">
            <thead>
              <tr>
                <Th>Source</Th>
                <Th className="text-right">Enquiries</Th>
                <Th className="text-right">Converted</Th>
                <Th className="w-[34%]">Conversion</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const conv = sharePct(r.converted, r.count);
                const isBest = r.source === best;
                return (
                  <Tr key={r.source} className={cn(isBest && "bg-champagne-50/60")}>
                    <Td>
                      <span className="flex items-center gap-2">
                        <SourceBadge source={r.source} />
                        {isBest && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-champagne-700">
                            <Award size={12} /> Best
                          </span>
                        )}
                      </span>
                    </Td>
                    <Td className="text-right tabular">
                      {formatNumber(r.count)}
                      <span className="ml-1.5 text-[11.5px] text-ink-400">{pctText(sharePct(r.count, total))}</span>
                    </Td>
                    <Td className="text-right font-semibold text-ink-900 tabular">{formatNumber(r.converted)}</Td>
                    <Td>
                      <div className="flex items-center gap-3">
                        <ShareBar pct={conv} color={isBest ? CHART.champagne : CHART.teal} className="flex-1" delay={i * 40} />
                        <span className="w-10 shrink-0 text-right text-[12px] font-medium text-ink-700 tabular">{pctText(conv)}</span>
                      </div>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        </>
      )}
    </Card>
  );
}
