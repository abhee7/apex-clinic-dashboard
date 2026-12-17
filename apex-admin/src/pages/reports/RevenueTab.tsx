import { useMemo, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarDays, Layers, LineChart, Stethoscope, Wallet } from "lucide-react";
import { Card, CardHeader, ChartTooltip, Input, Legend, Skeleton, Table, Td, Th, Tr } from "@/components/ui";
import { useReportCollections, useReportRevenue, type Period } from "@/data/api/reports";
import type { PaymentMethod, ReportRevenueRow } from "@/data/db";
import { CHART } from "@/lib/status";
import { cn, formatINR, formatINRCompact, formatNumber } from "@/lib/utils";
import {
  ANIM_MS,
  AXIS,
  BAR_CURSOR,
  ChartEmpty,
  ChartError,
  GRID,
  ShareBar,
  bucketLabel,
  bucketTick,
  money,
  pctText,
  sharePct,
} from "@/components/charts/chartKit";
import { DonutCard } from "@/components/charts/DonutCard";
import { PAYMENT_METHOD } from "@/components/charts/labels";
import { periodDays } from "@/components/charts/period";
import { EmptyRow, ROW, StatRow, StatTile, TabError, TabHeader, TabLoading, type CsvRows } from "./parts";

const sum = (rows: ReportRevenueRow[] | undefined, k: "invoiced" | "collected" | "refunded" | "net" | "txn_count") =>
  (rows ?? []).reduce((s, r) => s + (Number(r[k]) || 0), 0);

export function RevenueTab({ period, today }: { period: Period; today: string }) {
  const groupBy = periodDays(period) > 92 ? "month" : "day";
  const trend = useReportRevenue(period, groupBy);
  const byService = useReportRevenue(period, "service");
  const byDerm = useReportRevenue(period, "dermatologist");
  const byMethod = useReportRevenue(period, "payment_method");

  if (trend.error && !trend.data) return <TabError error={trend.error} onRetry={() => void trend.refetch()} />;
  if (trend.isPending) return <TabLoading />;

  const rows = trend.data ?? [];
  const invoiced = sum(rows, "invoiced");
  const collected = sum(rows, "collected");
  const refunded = sum(rows, "refunded");
  const net = sum(rows, "net");
  const payments = sum(rows, "txn_count");

  const csv = (): CsvRows => [
    ["Revenue report", `${period.from} to ${period.to}`],
    [],
    [groupBy === "day" ? "Date" : "Month", "Invoiced (INR)", "Collected (INR)", "Refunded (INR)", "Net (INR)", "Payments"],
    ...rows.map((r) => [r.bucket, r.invoiced, r.collected, r.refunded, r.net, r.txn_count]),
    ["Total", invoiced, collected, refunded, net, payments],
    [],
    ["Service / item", "Invoiced incl. tax (INR)", "Invoice lines"],
    ...(byService.data ?? []).map((r) => [r.label, r.invoiced, r.txn_count]),
    [],
    ["Dermatologist", "Invoiced (INR)", "Invoices"],
    ...(byDerm.data ?? []).map((r) => [r.label, r.invoiced, r.txn_count]),
    [],
    ["Payment method", "Collected (INR)", "Refunded (INR)", "Net (INR)", "Payments"],
    ...(byMethod.data ?? []).map((r) => [r.label, r.collected, r.refunded, r.net, r.txn_count]),
  ];

  return (
    <div className="space-y-4 lg:space-y-5">
      <TabHeader
        title="Revenue"
        description="Invoiced amounts by issue date (issued invoices only), payments by date received and refunds by refund date."
        csv={csv}
        csvName="revenue"
        period={period}
      />
      <StatRow>
        <StatTile label="Invoiced" value={money(invoiced)} hint="issued, non-void invoices" />
        <StatTile label="Collected" value={money(collected)} hint={`${formatNumber(payments)} payments`} />
        <StatTile label="Refunded" value={money(refunded)} tone={refunded > 0 ? "warn" : "default"} />
        <StatTile label="Net collected" value={money(net)} hint="collected minus refunds" />
        <StatTile label="Collection ratio" value={invoiced > 0 ? pctText(sharePct(net, invoiced)) : "—"} hint="net collected ÷ invoiced" />
      </StatRow>

      <div className={ROW}>
        <Card className="flex flex-col md:col-span-12 xl:col-span-8">
          <CardHeader icon={LineChart} title={groupBy === "day" ? "Revenue by day" : "Revenue by month"} subtitle="Net collected (bars) against invoiced (line)" />
          <div className="flex flex-1 flex-col justify-end px-2 pb-4 sm:px-3">
            {invoiced === 0 && collected === 0 && refunded === 0 ? (
              <div className="px-3">
                <ChartEmpty height={260} title="No revenue in this period" hint="Issue invoices and record payments in Billing to see them here." />
              </div>
            ) : (
              <>
                <div className="h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barCategoryGap="22%">
                      <CartesianGrid {...GRID} />
                      <XAxis dataKey="bucket" {...AXIS} tickFormatter={bucketTick} interval="preserveStartEnd" minTickGap={10} />
                      <YAxis {...AXIS} width={52} tickFormatter={(v: number) => formatINRCompact(v)} />
                      <Tooltip cursor={BAR_CURSOR} content={<ChartTooltip format={formatINR} labelFormat={bucketLabel} />} />
                      <Bar dataKey="net" name="Net collected" fill={CHART.teal} radius={[4, 4, 0, 0]} maxBarSize={24} animationDuration={ANIM_MS} />
                      <Line type="monotone" dataKey="invoiced" name="Invoiced" stroke={CHART.navy} strokeWidth={1.6} dot={false} animationDuration={ANIM_MS} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                <Legend
                  className="mt-2 px-3"
                  items={[
                    { label: "Net collected", color: CHART.teal, value: formatINRCompact(net) },
                    { label: "Invoiced", color: CHART.navy, value: formatINRCompact(invoiced) },
                  ]}
                />
              </>
            )}
          </div>
        </Card>
        <MethodCard rows={byMethod.data} loading={byMethod.isPending} error={byMethod.error} onRetry={() => void byMethod.refetch()} className="md:col-span-12 xl:col-span-4" />
      </div>

      <div className={ROW}>
        <ServiceCard rows={byService.data} loading={byService.isPending} error={byService.error} onRetry={() => void byService.refetch()} className="md:col-span-12 xl:col-span-7" />
        <DermCard rows={byDerm.data} loading={byDerm.isPending} error={byDerm.error} onRetry={() => void byDerm.refetch()} className="md:col-span-12 xl:col-span-5" />
      </div>

      <DayEndCard defaultDate={period.to < today ? period.to : today} today={today} />
    </div>
  );
}

type SectionProps = { rows: ReportRevenueRow[] | undefined; loading: boolean; error: unknown; onRetry: () => void; className?: string };

function SectionBody({ loading, error, onRetry, children }: { loading: boolean; error: unknown; onRetry: () => void; children: ReactNode }) {
  if (error) return <ChartError error={error} onRetry={onRetry} height={200} />;
  if (loading) return <Skeleton className="h-[200px] w-full rounded-xl" />;
  return <>{children}</>;
}

function MethodCard({ rows, loading, error, onRetry, className }: SectionProps) {
  const slices = (rows ?? []).map((r) => {
    const meta = PAYMENT_METHOD[r.bucket as PaymentMethod];
    return { name: meta?.label ?? r.label, value: Number(r.net) || 0, color: meta?.color ?? CHART.ink };
  });
  const total = slices.reduce((s, x) => s + Math.max(0, x.value), 0);
  return (
    <DonutCard
      className={className}
      icon={Wallet}
      title="Payment methods"
      subtitle="Net collected by method"
      slices={slices.map((s) => ({ ...s, value: Math.max(0, s.value) }))}
      centreValue={formatINRCompact(total)}
      centreLabel="net collected"
      format={formatINRCompact}
      tooltipFormat={formatINR}
      emptyTitle="No payments in this period"
      body={loading || error ? <SectionBody loading={loading} error={error} onRetry={onRetry}>{null}</SectionBody> : undefined}
      footer={
        <ul className="space-y-1 text-[12px] text-ink-500">
          {(rows ?? [])
            .filter((r) => (Number(r.refunded) || 0) > 0)
            .map((r) => (
              <li key={r.bucket} className="flex justify-between">
                <span>{r.label} refunds</span>
                <span className="font-medium text-ink-700 tabular">{formatINR(Number(r.refunded))}</span>
              </li>
            ))}
          <li className="flex justify-between">
            <span>Payments recorded</span>
            <span className="font-medium text-ink-700 tabular">{formatNumber((rows ?? []).reduce((s, r) => s + r.txn_count, 0))}</span>
          </li>
        </ul>
      }
    />
  );
}

function ServiceCard({ rows, loading, error, onRetry, className }: SectionProps) {
  const list = rows ?? [];
  const total = list.reduce((s, r) => s + (Number(r.invoiced) || 0), 0);
  const top = list.slice(0, 8).map((r) => ({ name: r.label, value: Number(r.invoiced) || 0 }));
  return (
    <Card className={cn("flex flex-col overflow-hidden", className)}>
      <CardHeader icon={Layers} title="Revenue by service" subtitle="Invoiced value incl. tax, by service, package or product line" />
      <div className="px-5 pb-4">
        <SectionBody loading={loading} error={error} onRetry={onRetry}>
          {list.length === 0 ? (
            <ChartEmpty height={200} title="No invoiced services in this period" />
          ) : (
            <div style={{ height: Math.max(160, top.length * 34) }} className="w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={top} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }} barCategoryGap="26%">
                  <CartesianGrid strokeDasharray="3 5" horizontal={false} stroke={CHART.grid} />
                  <XAxis type="number" {...AXIS} tickFormatter={(v: number) => formatINRCompact(v)} />
                  <YAxis type="category" dataKey="name" {...AXIS} width={140} tickFormatter={(v: string) => (v.length > 20 ? `${v.slice(0, 19)}…` : v)} />
                  <Tooltip cursor={BAR_CURSOR} content={<ChartTooltip format={formatINR} />} />
                  <Bar dataKey="value" name="Invoiced" fill={CHART.teal} radius={[0, 4, 4, 0]} maxBarSize={18} animationDuration={ANIM_MS} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionBody>
      </div>
      {!loading && !error && list.length > 0 && (
        <div className="scroll-thin max-h-[360px] overflow-y-auto">
          <Table className="min-w-[440px]">
            <thead>
              <tr>
                <Th>Service / item</Th>
                <Th className="text-right">Lines</Th>
                <Th className="text-right">Invoiced</Th>
                <Th className="w-[28%]">Share</Th>
              </tr>
            </thead>
            <tbody>
              {list.map((r, i) => {
                const pct = sharePct(Number(r.invoiced) || 0, total);
                return (
                  <Tr key={r.bucket + i}>
                    <Td className="max-w-[240px] truncate font-medium text-ink-900">{r.label}</Td>
                    <Td className="text-right tabular">{formatNumber(r.txn_count)}</Td>
                    <Td className="text-right font-semibold text-ink-900 tabular">{formatINR(Number(r.invoiced) || 0)}</Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <ShareBar pct={pct} color={CHART.teal} className="flex-1" delay={i * 30} />
                        <span className="w-10 text-right text-[12px] text-ink-500 tabular">{pctText(pct)}</span>
                      </div>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      )}
    </Card>
  );
}

function DermCard({ rows, loading, error, onRetry, className }: SectionProps) {
  const list = rows ?? [];
  const total = list.reduce((s, r) => s + (Number(r.invoiced) || 0), 0);
  return (
    <Card className={cn("flex flex-col overflow-hidden", className)}>
      <CardHeader icon={Stethoscope} title="Revenue by dermatologist" subtitle="Invoices linked to an appointment, by its dermatologist" />
      {loading || error ? (
        <div className="px-5 pb-5">
          <SectionBody loading={loading} error={error} onRetry={onRetry}>
            {null}
          </SectionBody>
        </div>
      ) : (
        <Table className="min-w-[380px]">
          <thead>
            <tr>
              <Th>Dermatologist</Th>
              <Th className="text-right">Invoices</Th>
              <Th className="text-right">Invoiced</Th>
              <Th className="w-[26%]">Share</Th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <EmptyRow cols={4}>No invoices in this period.</EmptyRow>
            ) : (
              list.map((r, i) => {
                const pct = sharePct(Number(r.invoiced) || 0, total);
                return (
                  <Tr key={r.bucket}>
                    <Td className={cn("font-medium", r.bucket === "unassigned" ? "italic text-ink-500" : "text-ink-900")}>{r.label}</Td>
                    <Td className="text-right tabular">{formatNumber(r.txn_count)}</Td>
                    <Td className="text-right font-semibold text-ink-900 tabular">{formatINR(Number(r.invoiced) || 0)}</Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <ShareBar pct={pct} color={CHART.navy} className="flex-1" delay={i * 40} />
                        <span className="w-10 text-right text-[12px] text-ink-500 tabular">{pctText(pct)}</span>
                      </div>
                    </Td>
                  </Tr>
                );
              })
            )}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

function DayEndCard({ defaultDate, today }: { defaultDate: string; today: string }) {
  const [date, setDate] = useState(defaultDate);
  const q = useReportCollections(date);
  const d = q.data;
  const methods = useMemo(() => (d?.by_method ?? []).filter((m) => Number(m.collected) > 0 || Number(m.refunded) > 0), [d]);
  return (
    <Card className="overflow-hidden">
      <CardHeader
        icon={CalendarDays}
        title="Day-end collection summary"
        subtitle="Cash-up for one clinic day: payments received and refunds issued"
        action={
          <div data-print-hide className="w-[160px]">
            <Input type="date" aria-label="Collection date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </div>
        }
      />
      <div className="px-5 pb-5">
        {q.error ? (
          <ChartError error={q.error} onRetry={() => void q.refetch()} height={140} />
        ) : !d ? (
          <Skeleton className="h-[120px] w-full rounded-xl" />
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <dl className="grid grid-cols-2 gap-4">
              {[
                { l: "Collected", v: formatINR(Number(d.collected)), h: `${formatNumber(Number(d.payments_count))} payments` },
                { l: "Refunded", v: formatINR(Number(d.refunded)), h: `${formatNumber(Number(d.refunds_count))} refunds` },
                { l: "Net", v: formatINR(Number(d.net)), h: "collected minus refunds" },
              ].map((x) => (
                <div key={x.l} className="rounded-xl bg-canvas px-4 py-3">
                  <dt className="text-[12px] text-ink-500">{x.l}</dt>
                  <dd className="mt-1 text-[18px] font-semibold text-ink-950 tabular">{x.v}</dd>
                  <dd className="text-[11.5px] text-ink-400">{x.h}</dd>
                </div>
              ))}
            </dl>
            <Table>
              <thead>
                <tr>
                  <Th>Method</Th>
                  <Th className="text-right">Payments</Th>
                  <Th className="text-right">Collected</Th>
                  <Th className="text-right">Refunded</Th>
                </tr>
              </thead>
              <tbody>
                {methods.length === 0 ? (
                  <EmptyRow cols={4}>No payments or refunds on this day.</EmptyRow>
                ) : (
                  methods.map((m) => (
                    <Tr key={m.method}>
                      <Td className="font-medium text-ink-900">
                        <span className="inline-flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full" style={{ background: PAYMENT_METHOD[m.method]?.color }} />
                          {PAYMENT_METHOD[m.method]?.label ?? m.method}
                        </span>
                      </Td>
                      <Td className="text-right tabular">{formatNumber(Number(m.count))}</Td>
                      <Td className="text-right font-semibold text-ink-900 tabular">{formatINR(Number(m.collected))}</Td>
                      <Td className="text-right tabular">{formatINR(Number(m.refunded))}</Td>
                    </Tr>
                  ))
                )}
              </tbody>
            </Table>
          </div>
        )}
      </div>
    </Card>
  );
}
