import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, ArrowLeftRight, CalendarX2, PackageMinus } from "lucide-react";
import { Badge, Card, CardHeader, ChartTooltip, Legend, Table, Td, Th, Tr } from "@/components/ui";
import { useReportInventory, type Period } from "@/data/api/reports";
import { CHART } from "@/lib/status";
import { daysBetween } from "@/lib/dates";
import { cn, formatDate, formatNumber } from "@/lib/utils";
import { ANIM_MS, AXIS, BAR_CURSOR, ChartEmpty, fmtCount, money } from "@/components/charts/chartKit";
import { CellLink, EmptyRow, ROW, StatRow, StatTile, TabError, TabHeader, TabLoading, type CsvRows } from "./parts";

export function InventoryTab({ period, today }: { period: Period; today: string }) {
  const q = useReportInventory(period);
  const usage = useMemo(
    () =>
      (q.data?.movements ?? [])
        .map((m) => ({ name: m.name, consumed: Number(m.consumed) || 0, sold: Number(m.sold) || 0 }))
        .filter((m) => m.consumed + m.sold > 0)
        .sort((a, b) => b.consumed + b.sold - (a.consumed + a.sold))
        .slice(0, 10),
    [q.data],
  );

  if (q.error && !q.data) return <TabError error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending || !q.data) return <TabLoading />;
  const d = q.data;
  const low = d.low_stock ?? [];
  const expiry = d.near_expiry ?? [];
  const moves = d.movements ?? [];
  const expiredBatches = expiry.filter((e) => e.expired).length;

  const csv = (): CsvRows => [
    ["Inventory report", `movements ${period.from} to ${period.to}; stock as of today`],
    [],
    ["Metric", "Value"],
    ["Stock valuation at cost (INR)", d.valuation],
    ["Items in stock", d.items_in_stock],
    ["Expired stock still on hand (INR)", d.expired_value],
    ["Items at or below reorder level", low.length],
    [],
    ["Item", "Purchased", "Sold", "Consumed", "Written off", "Adjusted / returned"],
    ...moves.map((m) => [m.name, m.purchased, m.sold, m.consumed, m.written_off, m.adjusted]),
    [],
    ["Low stock item", "On hand", "Reorder level"],
    ...low.map((l) => [l.name, l.on_hand, l.reorder_level]),
    [],
    ["Expiring item", "Batch", "Expiry date", "Qty on hand", "Expired"],
    ...expiry.map((e) => [e.name, e.batch_no, e.expiry_date, e.qty_on_hand, e.expired ? "yes" : "no"]),
  ];

  return (
    <div className="space-y-4 lg:space-y-5">
      <TabHeader
        title="Inventory"
        description="Stock movements in the period; valuation, low stock and expiry reflect stock on hand today (valued at batch cost)."
        csv={csv}
        csvName="inventory"
        period={period}
      />
      <StatRow>
        <StatTile label="Stock valuation" value={money(Number(d.valuation) || 0)} hint="at cost, on hand now" />
        <StatTile label="Items in stock" value={formatNumber(Number(d.items_in_stock) || 0)} />
        <StatTile label="Low stock" value={formatNumber(low.length)} tone={low.length ? "warn" : "default"} hint="at or below reorder level" />
        <StatTile label="Expiring ≤ 60 days" value={formatNumber(expiry.length - expiredBatches)} tone={expiry.length - expiredBatches ? "warn" : "default"} hint="batches" />
        <StatTile label="Expired on hand" value={money(Number(d.expired_value) || 0)} tone={Number(d.expired_value) > 0 ? "bad" : "default"} hint={`${formatNumber(expiredBatches)} batches to write off`} />
      </StatRow>

      <div className={ROW}>
        <Card className="flex flex-col md:col-span-12 xl:col-span-7">
          <CardHeader icon={PackageMinus} title="Consumption and sales" subtitle="Top items by quantity used in treatments or sold" />
          <div className="flex flex-1 flex-col justify-end px-2 pb-4 sm:px-3">
            {usage.length === 0 ? (
              <div className="px-3">
                <ChartEmpty height={240} title="No consumption or sales in this period" hint="Record consumption from Inventory or an appointment." />
              </div>
            ) : (
              <>
                <div style={{ height: Math.max(180, usage.length * 32) }} className="w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={usage} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }} barCategoryGap="26%">
                      <CartesianGrid strokeDasharray="3 5" horizontal={false} stroke={CHART.grid} />
                      <XAxis type="number" {...AXIS} allowDecimals={false} />
                      <YAxis type="category" dataKey="name" {...AXIS} width={140} tickFormatter={(v: string) => (v.length > 20 ? `${v.slice(0, 19)}…` : v)} />
                      <Tooltip cursor={BAR_CURSOR} content={<ChartTooltip format={fmtCount} />} />
                      <Bar dataKey="consumed" name="Consumed" stackId="u" fill={CHART.teal} maxBarSize={18} animationDuration={ANIM_MS} />
                      <Bar dataKey="sold" name="Sold" stackId="u" fill={CHART.champagne} radius={[0, 4, 4, 0]} maxBarSize={18} animationDuration={ANIM_MS} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <Legend
                  className="mt-2 px-3"
                  items={[
                    { label: "Consumed", color: CHART.teal },
                    { label: "Sold", color: CHART.champagne },
                  ]}
                />
              </>
            )}
          </div>
        </Card>

        <Card className="flex flex-col overflow-hidden md:col-span-12 xl:col-span-5">
          <CardHeader icon={AlertTriangle} title="Low stock" subtitle="At or below the reorder level" />
          <Table className="min-w-[340px]">
            <thead>
              <tr>
                <Th>Item</Th>
                <Th className="text-right">On hand</Th>
                <Th className="text-right">Reorder at</Th>
              </tr>
            </thead>
            <tbody>
              {low.length === 0 ? (
                <EmptyRow cols={3}>Everything is above its reorder level.</EmptyRow>
              ) : (
                low.map((l) => (
                  <Tr key={l.item_id}>
                    <Td>
                      <CellLink to={`/inventory?id=${l.item_id}`} className="text-ink-900">
                        {l.name}
                      </CellLink>
                    </Td>
                    <Td className={cn("text-right font-semibold tabular", Number(l.on_hand) <= 0 ? "text-rose-600" : "text-amber-700")}>{formatNumber(Number(l.on_hand))}</Td>
                    <Td className="text-right tabular">{formatNumber(Number(l.reorder_level))}</Td>
                  </Tr>
                ))
              )}
            </tbody>
          </Table>
        </Card>
      </div>

      <div className={ROW}>
        <Card className="flex flex-col overflow-hidden md:col-span-12 xl:col-span-5">
          <CardHeader icon={CalendarX2} title="Expiry watch" subtitle="Batches on hand that are expired or expire within 60 days" />
          <Table className="min-w-[380px]">
            <thead>
              <tr>
                <Th>Item / batch</Th>
                <Th>Expiry</Th>
                <Th className="text-right">Qty</Th>
              </tr>
            </thead>
            <tbody>
              {expiry.length === 0 ? (
                <EmptyRow cols={3}>No batches expire in the next 60 days.</EmptyRow>
              ) : (
                expiry.map((e) => {
                  const days = daysBetween(today, e.expiry_date);
                  return (
                    <Tr key={e.batch_id}>
                      <Td>
                        <CellLink to={`/inventory?id=${e.item_id}`} className="text-ink-900">
                          {e.name}
                        </CellLink>
                        <span className="block text-[11.5px] text-ink-400">Batch {e.batch_no}</span>
                      </Td>
                      <Td className="whitespace-nowrap">
                        <span className="tabular">{formatDate(e.expiry_date)}</span>
                        <Badge tone={e.expired ? "rose" : days <= 30 ? "amber" : "neutral"} size="sm" className="ml-2">
                          {e.expired ? "expired" : `${days}d`}
                        </Badge>
                      </Td>
                      <Td className="text-right tabular">{formatNumber(Number(e.qty_on_hand))}</Td>
                    </Tr>
                  );
                })
              )}
            </tbody>
          </Table>
        </Card>

        <Card className="flex flex-col overflow-hidden md:col-span-12 xl:col-span-7">
          <CardHeader icon={ArrowLeftRight} title="Stock movements" subtitle="Quantities moved in the period, per item" />
          <div className="scroll-thin max-h-[420px] overflow-y-auto">
            <Table className="min-w-[560px]">
              <thead>
                <tr>
                  <Th>Item</Th>
                  <Th className="text-right">Purchased</Th>
                  <Th className="text-right">Sold</Th>
                  <Th className="text-right">Consumed</Th>
                  <Th className="text-right">Written off</Th>
                  <Th className="text-right">Adjusted</Th>
                </tr>
              </thead>
              <tbody>
                {moves.length === 0 ? (
                  <EmptyRow cols={6}>No stock movements in this period.</EmptyRow>
                ) : (
                  moves.map((m) => (
                    <Tr key={m.item_id}>
                      <Td>
                        <CellLink to={`/inventory?id=${m.item_id}`} className="text-ink-900">
                          {m.name}
                        </CellLink>
                      </Td>
                      <Td className="text-right tabular">{formatNumber(Number(m.purchased))}</Td>
                      <Td className="text-right tabular">{formatNumber(Number(m.sold))}</Td>
                      <Td className="text-right tabular">{formatNumber(Number(m.consumed))}</Td>
                      <Td className={cn("text-right tabular", Number(m.written_off) > 0 && "text-rose-600")}>{formatNumber(Number(m.written_off))}</Td>
                      <Td className="text-right tabular">{formatNumber(Number(m.adjusted))}</Td>
                    </Tr>
                  ))
                )}
              </tbody>
            </Table>
          </div>
        </Card>
      </div>
    </div>
  );
}
