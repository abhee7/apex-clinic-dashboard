import { CalendarClock, Package, PackageOpen } from "lucide-react";
import { Badge, Card, CardHeader, Table, Td, Th, Tr } from "@/components/ui";
import { useReportPackages, type Period } from "@/data/api/reports";
import { CHART } from "@/lib/status";
import { daysBetween } from "@/lib/dates";
import { formatDate, formatNumber } from "@/lib/utils";
import { ShareBar, money, pctText, rateText, sharePct } from "@/components/charts/chartKit";
import { CellLink, EmptyRow, ROW, StatRow, StatTile, TabError, TabHeader, TabLoading, type CsvRows } from "./parts";

export function PackagesTab({ period, today }: { period: Period; today: string }) {
  const q = useReportPackages(period);
  if (q.error && !q.data) return <TabError error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending || !q.data) return <TabLoading />;
  const d = q.data;
  const byPackage = d.by_package ?? [];
  const expiring = d.expiring_soon ?? [];
  const unused = d.unused ?? [];
  const activeUsedPct = sharePct(Number(d.active_sessions_used) || 0, Number(d.active_sessions_total) || 0);

  const csv = (): CsvRows => [
    ["Package report", `${period.from} to ${period.to}`],
    [],
    ["Metric", "Value"],
    ["Packages sold in period", d.sold_count],
    ["Package sales invoiced (INR)", d.sold_value],
    ["Sessions used in period", d.sessions_used_in_range],
    ["Active packages (now)", d.active_count],
    ["Active sessions used / total", `${d.active_sessions_used} / ${d.active_sessions_total}`],
    ["Overall utilisation %", d.utilisation_pct ?? "n/a"],
    [],
    ["Package (sold in period)", "Sold", "Sessions total", "Sessions used", "Utilisation %"],
    ...byPackage.map((p) => [p.name, p.sold, p.sessions_total, p.sessions_used, p.sessions_total ? Math.round((p.sessions_used / p.sessions_total) * 1000) / 10 : "n/a"]),
    [],
    ["Expiring within 30 days: patient", "Package", "Expires on", "Sessions remaining"],
    ...expiring.map((e) => [e.patient_name, e.package_name, e.expires_on, e.sessions_remaining]),
    [],
    ["Unused for 30+ days: patient", "Package", "Purchased on"],
    ...unused.map((u) => [u.patient_name, u.package_name, u.purchased_on]),
  ];

  return (
    <div className="space-y-4 lg:space-y-5">
      <TabHeader
        title="Treatment packages"
        description="Sales and sessions in the period, plus the current state of active packages (expiring and unused lists are as of today)."
        csv={csv}
        csvName="packages"
        period={period}
      />
      <StatRow>
        <StatTile label="Packages sold" value={formatNumber(Number(d.sold_count) || 0)} hint="in period" />
        <StatTile label="Package sales" value={money(Number(d.sold_value) || 0)} hint="invoiced, incl. tax" />
        <StatTile label="Sessions used" value={formatNumber(Number(d.sessions_used_in_range) || 0)} hint="in period" />
        <StatTile label="Active packages" value={formatNumber(Number(d.active_count) || 0)} hint={`${formatNumber(Number(d.active_sessions_used) || 0)} of ${formatNumber(Number(d.active_sessions_total) || 0)} sessions used`} />
        <StatTile label="Utilisation" value={rateText(d.utilisation_pct)} hint="sessions used ÷ sold, all packages" />
      </StatRow>

      <div className={ROW}>
        <Card className="flex flex-col overflow-hidden md:col-span-12 xl:col-span-7">
          <CardHeader icon={Package} title="Utilisation by package" subtitle="Packages sold in the period and how much of them has been used" />
          <Table className="min-w-[520px]">
            <thead>
              <tr>
                <Th>Package</Th>
                <Th className="text-right">Sold</Th>
                <Th className="text-right">Sessions</Th>
                <Th className="w-[34%]">Used</Th>
              </tr>
            </thead>
            <tbody>
              {byPackage.length === 0 ? (
                <EmptyRow cols={4}>No packages sold in this period.</EmptyRow>
              ) : (
                byPackage.map((p, i) => {
                  const pct = sharePct(p.sessions_used, p.sessions_total);
                  return (
                    <Tr key={p.package_id}>
                      <Td className="font-medium text-ink-900">{p.name}</Td>
                      <Td className="text-right tabular">{formatNumber(p.sold)}</Td>
                      <Td className="text-right tabular">
                        {formatNumber(p.sessions_used)} / {formatNumber(p.sessions_total)}
                      </Td>
                      <Td>
                        <div className="flex items-center gap-2">
                          <ShareBar pct={pct} color={CHART.teal} className="flex-1" delay={i * 40} />
                          <span className="w-10 text-right text-[12px] text-ink-500 tabular">{pctText(pct)}</span>
                        </div>
                      </Td>
                    </Tr>
                  );
                })
              )}
            </tbody>
          </Table>
          {Number(d.active_sessions_total) > 0 && (
            <div className="mt-auto border-t border-line px-5 py-4">
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="text-ink-600">All active packages</span>
                <span className="font-semibold text-ink-900 tabular">{pctText(activeUsedPct)} used</span>
              </div>
              <ShareBar pct={activeUsedPct} color={CHART.navy} className="mt-2" />
            </div>
          )}
        </Card>

        <Card className="flex flex-col overflow-hidden md:col-span-12 xl:col-span-5">
          <CardHeader icon={CalendarClock} title="Expiring in the next 30 days" subtitle="Active packages with sessions left" />
          <Table className="min-w-[400px]">
            <thead>
              <tr>
                <Th>Patient</Th>
                <Th>Expires</Th>
                <Th className="text-right">Left</Th>
              </tr>
            </thead>
            <tbody>
              {expiring.length === 0 ? (
                <EmptyRow cols={3}>No active packages expire in the next 30 days.</EmptyRow>
              ) : (
                expiring.map((e) => {
                  const days = daysBetween(today, e.expires_on);
                  return (
                    <Tr key={e.patient_package_id}>
                      <Td>
                        <CellLink to={`/packages?id=${e.patient_package_id}`} className="text-ink-900">
                          {e.patient_name}
                        </CellLink>
                        <span className="block truncate text-[11.5px] text-ink-400">{e.package_name}</span>
                      </Td>
                      <Td className="whitespace-nowrap">
                        <span className="tabular">{formatDate(e.expires_on)}</span>
                        <Badge tone={days <= 7 ? "rose" : "amber"} size="sm" className="ml-2">
                          {days <= 0 ? "today" : `${days}d`}
                        </Badge>
                      </Td>
                      <Td className="text-right font-semibold text-ink-900 tabular">{formatNumber(e.sessions_remaining)}</Td>
                    </Tr>
                  );
                })
              )}
            </tbody>
          </Table>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader icon={PackageOpen} title="Bought but not started" subtitle="Active packages with no session used, purchased more than 30 days ago" />
        <Table className="min-w-[480px]">
          <thead>
            <tr>
              <Th>Patient</Th>
              <Th>Package</Th>
              <Th>Purchased</Th>
              <Th className="text-right">Waiting</Th>
            </tr>
          </thead>
          <tbody>
            {unused.length === 0 ? (
              <EmptyRow cols={4}>Every package bought over a month ago has been started.</EmptyRow>
            ) : (
              unused.map((u) => (
                <Tr key={u.patient_package_id}>
                  <Td>
                    <CellLink to={`/packages?id=${u.patient_package_id}`} className="text-ink-900">
                      {u.patient_name}
                    </CellLink>
                  </Td>
                  <Td>{u.package_name}</Td>
                  <Td className="tabular">{formatDate(u.purchased_on)}</Td>
                  <Td className="text-right tabular">{formatNumber(daysBetween(u.purchased_on, today))} days</Td>
                </Tr>
              ))
            )}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
