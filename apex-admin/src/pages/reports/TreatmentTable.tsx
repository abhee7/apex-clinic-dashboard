import { Download, Table2 } from "lucide-react";
import { Badge, Button, Card, CardHeader, EmptyState, Table, Td, Th, Tr } from "@/components/ui";
import type { TreatmentStat } from "@/data/selectors";
import { CATEGORY_TONE, CHART } from "@/lib/status";
import { cn, formatINR, formatNumber } from "@/lib/utils";
import { ShareBar, pctText, sharePct } from "@/components/charts/chartKit";

export function TreatmentTable({
  treatments,
  onExport,
  className,
}: {
  treatments: TreatmentStat[];
  onExport: () => void;
  className?: string;
}) {
  const total = treatments.reduce((s, t) => s + t.revenue, 0);
  const totals = treatments.reduce(
    (acc, t) => ({ appointments: acc.appointments + t.appointments, patients: acc.patients + t.patients }),
    { appointments: 0, patients: 0 },
  );

  return (
    <Card className={cn("overflow-hidden", className)}>
      <CardHeader
        icon={Table2}
        title="Treatment-wise performance"
        subtitle="Completed visits and collected revenue per service"
        action={
          <Button variant="secondary" size="sm" icon={Download} onClick={onExport} disabled={treatments.length === 0} data-print-hide>
            Export CSV
          </Button>
        }
      />
      {treatments.length === 0 ? (
        <EmptyState compact icon={Table2} title="No completed treatments in this period" description="Choose a longer period to see treatment performance." />
      ) : (
        <Table className="min-w-[720px]">
          <thead>
            <tr>
              <Th>Service</Th>
              <Th>Category</Th>
              <Th className="text-right">Patients</Th>
              <Th className="text-right">Visits</Th>
              <Th className="text-right">Revenue</Th>
              <Th className="w-[22%]">Share of revenue</Th>
            </tr>
          </thead>
          <tbody>
            {treatments.map((t, i) => {
              const share = sharePct(t.revenue, total);
              return (
                <Tr key={t.service}>
                  <Td className="font-medium text-ink-900">{t.service}</Td>
                  <Td>
                    <Badge tone={CATEGORY_TONE[t.category]} size="sm">
                      {t.category}
                    </Badge>
                  </Td>
                  <Td className="text-right tabular">{formatNumber(t.patients)}</Td>
                  <Td className="text-right tabular">{formatNumber(t.appointments)}</Td>
                  <Td className="text-right font-semibold text-ink-900 tabular">{formatINR(t.revenue)}</Td>
                  <Td>
                    <div className="flex items-center gap-3">
                      <ShareBar pct={share} color={CHART.teal} className="flex-1" delay={i * 30} />
                      <span className="w-10 shrink-0 text-right text-[12px] text-ink-500 tabular">{pctText(share)}</span>
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-canvas/60">
              <Td className="border-b-0 font-semibold text-ink-900">Total</Td>
              <Td className="border-b-0 text-[12px] text-ink-500">{treatments.length} services</Td>
              <Td className="border-b-0 text-right text-ink-500 tabular" title="Patients may receive more than one treatment">
                {formatNumber(totals.patients)}
              </Td>
              <Td className="border-b-0 text-right font-semibold text-ink-900 tabular">{formatNumber(totals.appointments)}</Td>
              <Td className="border-b-0 text-right font-semibold text-ink-900 tabular">{formatINR(total)}</Td>
              <Td className="border-b-0" />
            </tr>
          </tfoot>
        </Table>
      )}
    </Card>
  );
}
