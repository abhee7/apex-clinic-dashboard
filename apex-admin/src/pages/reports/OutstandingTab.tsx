import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Hourglass, Receipt } from "lucide-react";
import { Badge, Card, CardHeader, ChartTooltip, EmptyState, Input, Pagination, PAGE_SIZE, Table, Td, Th, Tr, clampPage } from "@/components/ui";
import { useReportOutstanding } from "@/data/api/reports";
import type { ReportOutstandingRow } from "@/data/db";
import type { BadgeTone } from "@/lib/status";
import { CHART } from "@/lib/status";
import { formatDate, formatINR, formatINRCompact, formatNumber } from "@/lib/utils";
import { ANIM_MS, AXIS, BAR_CURSOR, GRID, money } from "@/components/charts/chartKit";
import { CellLink, ROW, StatRow, StatTile, TabError, TabHeader, TabLoading, type CsvRows } from "./parts";

const BUCKETS: { key: ReportOutstandingRow["bucket"]; label: string; color: string; tone: BadgeTone }[] = [
  { key: "0-30", label: "0–30 days", color: CHART.teal, tone: "teal" },
  { key: "31-60", label: "31–60 days", color: CHART.champagne, tone: "champagne" },
  { key: "61-90", label: "61–90 days", color: "#e8a06f", tone: "amber" },
  { key: "90+", label: "Over 90 days", color: CHART.rose, tone: "rose" },
];

/** Outstanding is a snapshot "as of" a date (report_outstanding), independent of the period. */
export function OutstandingTab({ today }: { today: string }) {
  const [asOf, setAsOf] = useState(today);
  const [page, setPage] = useState(1);
  const q = useReportOutstanding(asOf);
  const rows = useMemo(() => q.data ?? [], [q.data]);

  const buckets = useMemo(
    () =>
      BUCKETS.map((b) => {
        const inB = rows.filter((r) => r.bucket === b.key);
        return { ...b, count: inB.length, balance: inB.reduce((s, r) => s + r.balance, 0) };
      }),
    [rows],
  );

  const asOfPicker = (
    <label className="flex items-center gap-2 text-[12.5px] text-ink-500">
      As of
      <span className="w-[150px]">
        <Input type="date" aria-label="Outstanding as of" value={asOf} max={today} onChange={(e) => e.target.value && (setAsOf(e.target.value), setPage(1))} />
      </span>
    </label>
  );

  if (q.error && !q.data) return <TabError error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) return <TabLoading />;

  const total = rows.reduce((s, r) => s + r.balance, 0);
  const oldest = rows.reduce((m, r) => Math.max(m, r.age_days), 0);
  const overdue60 = buckets.filter((b) => b.key === "61-90" || b.key === "90+").reduce((s, b) => s + b.balance, 0);
  const p = clampPage(page, rows.length);
  const visible = [...rows].sort((a, b) => b.age_days - a.age_days).slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);

  const csv = (): CsvRows => [
    ["Outstanding invoices as of", asOf],
    [],
    ["Ageing bucket", "Invoices", "Balance (INR)"],
    ...buckets.map((b) => [b.label, b.count, b.balance]),
    ["Total", rows.length, total],
    [],
    ["Invoice", "Patient no", "Patient", "Issued", "Total (INR)", "Paid (INR)", "Balance (INR)", "Age (days)", "Bucket"],
    ...rows.map((r) => [r.invoice_no, r.patient_no, r.patient_name, r.issue_date, r.total, r.paid, r.balance, r.age_days, r.bucket]),
  ];

  return (
    <div className="space-y-4 lg:space-y-5">
      <TabHeader
        title="Outstanding payments"
        description="Issued and partially paid invoices with a balance, aged from their issue date."
        csv={csv}
        csvName="outstanding"
        extra={asOfPicker}
      />
      <StatRow>
        <StatTile label="Total outstanding" value={money(total)} tone={total > 0 ? "warn" : "default"} />
        <StatTile label="Invoices with a balance" value={formatNumber(rows.length)} />
        <StatTile label="Over 60 days" value={money(overdue60)} tone={overdue60 > 0 ? "bad" : "default"} />
        <StatTile label="Oldest" value={rows.length ? `${formatNumber(oldest)} days` : "—"} />
        <StatTile label="Average balance" value={rows.length ? formatINR(total / rows.length) : "—"} />
      </StatRow>

      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={Receipt} title="Nothing outstanding" description={`Every issued invoice was fully paid as of ${formatDate(asOf)}.`} />
        </Card>
      ) : (
        <div className={ROW}>
          <Card className="flex flex-col md:col-span-12 xl:col-span-4">
            <CardHeader icon={Hourglass} title="Ageing" subtitle="Balance by days since issue" />
            <div className="px-2 sm:px-3">
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={buckets} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
                    <CartesianGrid {...GRID} />
                    <XAxis dataKey="label" {...AXIS} interval={0} tickFormatter={(v: string) => v.replace(" days", "d")} />
                    <YAxis {...AXIS} width={50} tickFormatter={(v: number) => formatINRCompact(v)} />
                    <Tooltip cursor={BAR_CURSOR} content={<ChartTooltip format={formatINR} />} />
                    <Bar dataKey="balance" name="Balance" radius={[5, 5, 0, 0]} maxBarSize={36} animationDuration={ANIM_MS}>
                      {buckets.map((b) => (
                        <Cell key={b.key} fill={b.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <ul className="mt-auto space-y-2 px-5 pb-5 pt-3">
              {buckets.map((b) => (
                <li key={b.key} className="flex items-center justify-between text-[12.5px]">
                  <span className="flex items-center gap-2 text-ink-700">
                    <span className="h-2 w-2 rounded-full" style={{ background: b.color }} />
                    {b.label}
                    <span className="text-ink-400">· {formatNumber(b.count)}</span>
                  </span>
                  <span className="font-semibold text-ink-900 tabular">{formatINR(b.balance)}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="flex flex-col overflow-hidden md:col-span-12 xl:col-span-8">
            <CardHeader icon={Receipt} title="Unpaid invoices" subtitle="Oldest first · open an invoice to record a payment" />
            <Table className="min-w-[680px]">
              <thead>
                <tr>
                  <Th>Invoice</Th>
                  <Th>Patient</Th>
                  <Th>Issued</Th>
                  <Th className="text-right">Total</Th>
                  <Th className="text-right">Paid</Th>
                  <Th className="text-right">Balance</Th>
                  <Th className="text-right">Age</Th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const b = BUCKETS.find((x) => x.key === r.bucket) ?? BUCKETS[0];
                  return (
                    <Tr key={r.invoice_id}>
                      <Td>
                        <CellLink to={`/billing?id=${r.invoice_id}`} className="tabular">
                          {r.invoice_no}
                        </CellLink>
                      </Td>
                      <Td>
                        <CellLink to={`/patients?id=${r.patient_id}&tab=billing`} className="text-ink-900">
                          {r.patient_name}
                        </CellLink>
                        <span className="block text-[11.5px] text-ink-400 tabular">{r.patient_no}</span>
                      </Td>
                      <Td className="whitespace-nowrap tabular">{formatDate(r.issue_date)}</Td>
                      <Td className="text-right tabular">{formatINR(r.total)}</Td>
                      <Td className="text-right tabular">{formatINR(r.paid)}</Td>
                      <Td className="text-right font-semibold text-ink-900 tabular">{formatINR(r.balance)}</Td>
                      <Td className="text-right">
                        <Badge tone={b.tone} size="sm">
                          {formatNumber(r.age_days)}d
                        </Badge>
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
            <Pagination page={p} total={rows.length} onChange={setPage} noun="invoices" />
          </Card>
        </div>
      )}
    </div>
  );
}
