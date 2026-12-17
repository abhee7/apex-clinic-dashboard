import { useMemo } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Award, Filter, Megaphone, TrendingUp, XCircle } from "lucide-react";
import { Badge, Card, CardHeader, ChartTooltip, Legend, Table, Td, Th, Tr } from "@/components/ui";
import { useReportLeads, type Period } from "@/data/api/reports";
import type { LeadStatus } from "@/data/db";
import { CHART } from "@/lib/status";
import { cn, formatNumber } from "@/lib/utils";
import {
  ANIM_MS,
  AXIS,
  BAR_CURSOR,
  ChartEmpty,
  GRID,
  LINE_CURSOR,
  ShareBar,
  bucketLabel,
  bucketTick,
  fmtCount,
  pctText,
  rateText,
  rollupByMonth,
  sharePct,
} from "@/components/charts/chartKit";
import { FunnelBars, leadFunnelStages } from "@/components/charts/Funnel";
import { LEAD_SOURCE, LEAD_STATUS } from "@/components/charts/labels";
import { EmptyRow, ROW, StatRow, StatTile, TabError, TabHeader, TabLoading, type CsvRows } from "./parts";

const STATUS_ORDER: LeadStatus[] = ["new", "contacted", "interested", "appointment_requested", "appointment_scheduled", "converted", "lost"];

export function LeadsTab({ period }: { period: Period }) {
  const q = useReportLeads(period);
  const daily = useMemo(() => {
    const rows = (q.data?.by_day ?? []).map((d) => ({ date: String(d.date), total: Number(d.total) || 0, converted: Number(d.converted) || 0 }));
    return rows.length > 92 ? rollupByMonth(rows, "date") : rows;
  }, [q.data]);

  if (q.error && !q.data) return <TabError error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending || !q.data) return <TabLoading />;
  const d = q.data;
  const total = Number(d.total) || 0;
  const sources = (d.by_source ?? []).map((s) => ({ ...s, label: LEAD_SOURCE[s.source]?.label ?? s.source, total: Number(s.total) || 0, converted: Number(s.converted) || 0 }));
  const sample = sources.filter((s) => s.total >= 5).length ? sources.filter((s) => s.total >= 5) : sources;
  const best = sample
    .filter((s) => s.converted > 0)
    .sort((a, b) => b.converted / b.total - a.converted / a.total || b.converted - a.converted)[0];
  const open = (["new", "contacted", "interested", "appointment_requested"] as LeadStatus[]).reduce((s, k) => s + (Number(d.by_status?.[k]) || 0), 0);

  const csv = (): CsvRows => [
    ["Lead report (enquiries created in period)", `${period.from} to ${period.to}`],
    [],
    ["Metric", "Value"],
    ["Enquiries", d.total],
    ["Converted", d.converted],
    ["Lost", d.lost],
    ["Conversion rate %", d.conversion_rate ?? "n/a"],
    [],
    ["Source", "Enquiries", "Converted", "Conversion %"],
    ...sources.map((s) => [s.label, s.total, s.converted, s.conversion_rate ?? "n/a"]),
    [],
    ["Current status", "Enquiries"],
    ...STATUS_ORDER.map((s) => [LEAD_STATUS[s].label, Number(d.by_status?.[s]) || 0]),
    [],
    ["Lost reason", "Enquiries"],
    ...(d.lost_reasons ?? []).map((r) => [r.reason ?? "No reason given", r.count]),
    [],
    ["Date", "Enquiries", "Converted"],
    ...(d.by_day ?? []).map((x) => [x.date, x.total, x.converted]),
  ];

  return (
    <div className="space-y-4 lg:space-y-5">
      <TabHeader
        title="Leads and enquiries"
        description="Enquiries created in the period, by their current status. Converted means linked to a patient or an appointment was scheduled."
        csv={csv}
        csvName="leads"
        period={period}
      />
      <StatRow>
        <StatTile label="Enquiries" value={formatNumber(total)} />
        <StatTile label="Converted" value={formatNumber(Number(d.converted) || 0)} />
        <StatTile label="Conversion rate" value={rateText(d.conversion_rate)} />
        <StatTile label="Still open" value={formatNumber(open)} hint="new → appointment requested" />
        <StatTile label="Lost" value={formatNumber(Number(d.lost) || 0)} hint={total ? `${pctText(sharePct(Number(d.lost) || 0, total))} of enquiries` : undefined} />
      </StatRow>

      <div className={ROW}>
        <Card className="flex flex-col md:col-span-12 xl:col-span-4">
          <CardHeader icon={Filter} title="Conversion funnel" subtitle="How far this period's enquiries have progressed" />
          <div className="flex flex-1 flex-col justify-center px-5 pb-5">
            {total === 0 ? <ChartEmpty height={220} title="No enquiries in this period" /> : <FunnelBars stages={leadFunnelStages(d)} />}
          </div>
        </Card>
        <Card className="flex flex-col md:col-span-12 xl:col-span-8">
          <CardHeader icon={TrendingUp} title="Enquiries over time" subtitle="By date received, with those since converted" />
          <div className="flex flex-1 flex-col justify-end px-2 pb-4 sm:px-3">
            {total === 0 ? (
              <div className="px-3">
                <ChartEmpty height={240} title="No enquiries in this period" />
              </div>
            ) : (
              <>
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={daily} margin={{ top: 8, right: 10, left: -6, bottom: 0 }}>
                      <CartesianGrid {...GRID} />
                      <XAxis dataKey="date" {...AXIS} tickFormatter={bucketTick} interval="preserveStartEnd" minTickGap={10} />
                      <YAxis {...AXIS} width={34} allowDecimals={false} />
                      <Tooltip cursor={LINE_CURSOR} content={<ChartTooltip format={fmtCount} labelFormat={bucketLabel} />} />
                      <Area type="monotone" dataKey="total" name="Enquiries" stroke={CHART.tealLight} fill={CHART.tealLight} fillOpacity={0.18} strokeWidth={2} animationDuration={ANIM_MS} />
                      <Area type="monotone" dataKey="converted" name="Converted" stroke={CHART.teal} fill={CHART.teal} fillOpacity={0.2} strokeWidth={2} animationDuration={ANIM_MS} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <Legend
                  className="mt-2 px-3"
                  items={[
                    { label: "Enquiries", color: CHART.tealLight, value: formatNumber(total) },
                    { label: "Converted", color: CHART.teal, value: formatNumber(Number(d.converted) || 0) },
                  ]}
                />
              </>
            )}
          </div>
        </Card>
      </div>

      <div className={ROW}>
        <Card className="flex flex-col overflow-hidden md:col-span-12 xl:col-span-7">
          <CardHeader
            icon={Megaphone}
            title="Lead sources"
            subtitle="Enquiries and conversions by channel"
            action={
              best ? (
                <Badge tone="champagne" className="hidden sm:inline-flex">
                  <Award size={12} />
                  {best.label} converts best · {pctText(sharePct(best.converted, best.total))}
                </Badge>
              ) : undefined
            }
          />
          {sources.length > 0 && (
            <div className="px-2 sm:px-3">
              <div className="h-[180px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={sources} margin={{ top: 8, right: 8, left: -6, bottom: 0 }} barGap={3} barCategoryGap="24%">
                    <CartesianGrid {...GRID} />
                    <XAxis dataKey="label" {...AXIS} interval={0} />
                    <YAxis {...AXIS} width={34} allowDecimals={false} />
                    <Tooltip cursor={BAR_CURSOR} content={<ChartTooltip format={fmtCount} />} />
                    <Bar dataKey="total" name="Enquiries" fill={CHART.tealLight} radius={[4, 4, 0, 0]} maxBarSize={16} animationDuration={ANIM_MS} />
                    <Bar dataKey="converted" name="Converted" fill={CHART.teal} radius={[4, 4, 0, 0]} maxBarSize={16} animationDuration={ANIM_MS} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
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
              {sources.length === 0 ? (
                <EmptyRow cols={4}>No enquiries in this period.</EmptyRow>
              ) : (
                sources.map((s, i) => {
                  const conv = sharePct(s.converted, s.total);
                  const isBest = best?.source === s.source;
                  return (
                    <Tr key={s.source} className={cn(isBest && "bg-champagne-50/60")}>
                      <Td>
                        <Badge tone={LEAD_SOURCE[s.source]?.tone ?? "neutral"} size="sm">
                          {s.label}
                        </Badge>
                      </Td>
                      <Td className="text-right tabular">
                        {formatNumber(s.total)}
                        <span className="ml-1.5 text-[11.5px] text-ink-400">{pctText(sharePct(s.total, total))}</span>
                      </Td>
                      <Td className="text-right font-semibold text-ink-900 tabular">{formatNumber(s.converted)}</Td>
                      <Td>
                        <div className="flex items-center gap-3">
                          <ShareBar pct={conv} color={isBest ? CHART.champagne : CHART.teal} className="flex-1" delay={i * 40} />
                          <span className="w-10 shrink-0 text-right text-[12px] font-medium text-ink-700 tabular">{rateText(s.conversion_rate)}</span>
                        </div>
                      </Td>
                    </Tr>
                  );
                })
              )}
            </tbody>
          </Table>
        </Card>

        <Card className="flex flex-col md:col-span-12 xl:col-span-5">
          <CardHeader icon={Filter} title="Current status" subtitle="Where this period's enquiries stand now" />
          <ul className="space-y-2.5 px-5">
            {STATUS_ORDER.map((s, i) => {
              const n = Number(d.by_status?.[s]) || 0;
              const pct = sharePct(n, total);
              return (
                <li key={s} className="flex items-center gap-3 text-[12.5px]">
                  <span className="w-40 shrink-0 truncate text-ink-700">{LEAD_STATUS[s].label}</span>
                  <ShareBar pct={pct} color={s === "lost" ? "#cbd5e1" : CHART.series[i % CHART.series.length]} className="flex-1" delay={i * 40} />
                  <span className="w-16 shrink-0 text-right tabular text-ink-900">
                    {formatNumber(n)} <span className="text-ink-400">{pctText(pct)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="mt-auto px-5 pb-5 pt-5">
            <p className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-ink-500">
              <XCircle size={13} /> Top lost reasons
            </p>
            {(d.lost_reasons ?? []).length === 0 ? (
              <p className="rounded-xl bg-muted/70 px-4 py-4 text-center text-[12.5px] text-ink-500">No lost enquiries in this period.</p>
            ) : (
              <ul className="divide-y divide-line/70 rounded-xl ring-1 ring-line">
                {(d.lost_reasons ?? []).map((r, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-3 py-2 text-[12.5px]">
                    <span className={cn("truncate", r.reason ? "text-ink-700" : "italic text-ink-400")}>{r.reason || "No reason given"}</span>
                    <span className="font-semibold text-ink-900 tabular">{formatNumber(Number(r.count) || 0)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
