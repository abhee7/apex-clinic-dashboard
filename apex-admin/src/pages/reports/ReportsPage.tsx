import { useMemo } from "react";
import { CalendarCheck2, Download, Printer, Repeat, Wallet } from "lucide-react";
import { Button, Card, CardHeader, Legend, PageHeader, Segmented, Skeleton, SkeletonCard, useToast } from "@/components/ui";
import { useData } from "@/data/store";
import { usePersistentState, useSimulatedLoading } from "@/lib/hooks";
import { CHART } from "@/lib/status";
import { downloadCSV, formatDate, formatINR, formatINRCompact, formatNumber } from "@/lib/utils";
import { ChartEmpty, Figure, monthName, pctText, sharePct } from "@/components/charts/chartKit";
import { PatientMixPlot } from "@/components/charts/PatientMixChart";
import { DermatologistPerformance } from "./DermatologistPerformance";
import { DonutCard, type DonutSlice } from "./DonutCard";
import { LeadSources } from "./LeadSources";
import { PERIODS, PERIOD_MONTHS, buildReport, type PeriodKey, type ReportData } from "./reportData";
import { RevenueByMonth } from "./RevenueByMonth";
import { RevenueByTreatment } from "./RevenueByTreatment";
import { SummaryStrip } from "./SummaryStrip";
import { TreatmentTable } from "./TreatmentTable";

const ROW = "grid grid-cols-1 gap-4 md:grid-cols-12 lg:gap-5";

/* Print: hide app chrome + page controls, flatten shadows. Only mounted while Reports is open. */
const PRINT_CSS = `
@media print {
  aside, header, [data-print-hide] { display: none !important; }
  html, body { background: #fff !important; }
  main { padding: 0 !important; max-width: none !important; }
  [data-report] .shadow-card { box-shadow: none !important; border: 1px solid #ebe8e1; }
  [data-report] .rounded-2xl { break-inside: avoid; }
  [data-report] .scroll-thin { overflow: visible !important; }
}
`;

const METHOD_COLOR: Record<string, string> = {
  UPI: CHART.teal,
  Cash: CHART.champagne,
  Card: CHART.navy,
  "Net Banking": CHART.sage,
};

function periodLabel(months: number): string {
  return `${months} months`;
}

function rangeText(r: ReportData): string {
  const first = r.series[0]?.key;
  const last = r.series[r.series.length - 1]?.key;
  if (!first || !last) return "";
  const sameYear = first.slice(0, 4) === last.slice(0, 4);
  return `${sameYear ? monthName(first) : monthName(first, true)} – ${monthName(last, true)}`;
}

function exportSummary(r: ReportData, period: PeriodKey): void {
  const s = r.summary;
  const prior = (v: number): number | string => (s.hasPrior ? v : "n/a");
  const rows: (string | number)[][] = [
    ["APEX Speciality Clinic: performance report"],
    ["Period", `${formatDate(r.from)} to ${formatDate(r.to)} (${period})`],
    [],
    ["Metric", "This period", "Previous period", "Change %"],
    ["Revenue collected (INR)", s.revenue.value, prior(s.revenue.previous), s.revenue.change ?? ""],
    ["Consultations completed", s.completed.value, prior(s.completed.previous), s.completed.change ?? ""],
    ["New patients", s.newPatients.value, prior(s.newPatients.previous), s.newPatients.change ?? ""],
    ["Lead conversion (%)", s.conversion.value, prior(s.conversion.previous), s.conversion.change ?? ""],
    ["Avg revenue per visit (INR)", s.avgPerVisit.value, prior(s.avgPerVisit.previous), s.avgPerVisit.change ?? ""],
    ["Outstanding (INR)", s.outstanding.value, prior(s.outstanding.previous), s.outstanding.change ?? ""],
    [],
    ["Month", "Collected (INR)", "Billed (INR)", "Outstanding (INR)", "Completed", "Cancelled", "No-show", "New patients", "Returning patients", "Enquiries", "Converted"],
    ...r.series.map((p) => [
      monthName(p.key, true),
      p.revenue,
      p.billed,
      p.outstanding,
      p.completed,
      p.cancelled,
      p.noShow,
      p.newPatients,
      p.returningPatients,
      p.leads,
      p.converted,
    ]),
    [],
    ["Lead source", "Enquiries", "Converted", "Conversion %"],
    ...r.sources.map((x) => [x.source, x.count, x.converted, x.count ? Math.round((x.converted / x.count) * 1000) / 10 : 0]),
    [],
    ["Dermatologist", "Visits", "Collected (INR)"],
    ...r.derms.map((d) => [d.dermatologist.name, d.appointments, d.revenue]),
    [],
    ["Payment method", "Collected (INR)"],
    ...r.methods.map((m) => [m.method, m.amount]),
  ];
  downloadCSV(`apex-report-${period.toLowerCase()}-${r.to}.csv`, rows);
}

function exportTreatments(r: ReportData, period: PeriodKey): void {
  const total = r.treatments.reduce((s, t) => s + t.revenue, 0);
  downloadCSV(`apex-treatments-${period.toLowerCase()}-${r.to}.csv`, [
    ["Service", "Category", "Patients", "Visits", "Revenue (INR)", "Share of revenue %"],
    ...r.treatments.map((t) => [t.service, t.category, t.patients, t.appointments, t.revenue, total ? Math.round((t.revenue / total) * 1000) / 10 : 0]),
  ]);
}

function ReportsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading reports" className="space-y-4 lg:space-y-5">
      <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-3 lg:gap-5 2xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-2xl bg-surface p-5 shadow-card">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-4 h-7 w-28" />
            <Skeleton className="mt-3 h-3 w-20" />
          </div>
        ))}
      </div>
      <div className={ROW}>
        <SkeletonCard chart className="md:col-span-12 xl:col-span-8" />
        <SkeletonCard chart className="md:col-span-12 xl:col-span-4" />
        <SkeletonCard chart className="md:col-span-12 xl:col-span-6" />
        <SkeletonCard chart className="md:col-span-6 xl:col-span-3" />
        <SkeletonCard chart className="md:col-span-6 xl:col-span-3" />
      </div>
    </div>
  );
}

export default function ReportsPage() {
  const loading = useSimulatedLoading();
  const { db } = useData();
  const toast = useToast();
  const [period, setPeriod] = usePersistentState<PeriodKey>("apex.crm.reportsPeriod", "6M");
  const safePeriod: PeriodKey = PERIOD_MONTHS[period] ? period : "6M";
  const months = PERIOD_MONTHS[safePeriod];
  const report = useMemo(() => buildReport(db, months), [db, months]);
  const label = periodLabel(months);

  const { outcomes, methods, series } = report;
  const outcomeSlices: DonutSlice[] = [
    { name: "Completed", value: outcomes.completed, color: CHART.teal },
    { name: "No-show", value: outcomes.noShow, color: CHART.rose },
    { name: "Cancelled", value: outcomes.cancelled, color: CHART.champagne },
  ];
  const methodSlices: DonutSlice[] = methods.map((m) => ({ name: m.method, value: m.amount, color: METHOD_COLOR[m.method] ?? CHART.ink }));
  const methodTotal = methods.reduce((s, m) => s + m.amount, 0);
  const newCount = series.reduce((s, p) => s + p.newPatients, 0);
  const returning = series.reduce((s, p) => s + p.returningPatients, 0);

  const onExport = () => {
    exportSummary(report, safePeriod);
    toast({ title: "Report exported", description: `${label} summary downloaded as CSV.`, tone: "success" });
  };
  const onExportTreatments = () => {
    exportTreatments(report, safePeriod);
    toast({ title: "Treatment report exported", description: `${report.treatments.length} services downloaded as CSV.`, tone: "success" });
  };

  return (
    <>
      <style>{PRINT_CSS}</style>
      <PageHeader
        eyebrow={`${rangeText(report)} · up to ${formatDate(report.to)}`}
        title="Reports"
        description="Revenue, consultations, enquiries and team performance for the selected period."
        actions={
          <div data-print-hide className="flex flex-wrap items-center gap-2">
            <Segmented options={PERIODS} value={safePeriod} onChange={setPeriod} ariaLabel="Report period" />
            <Button variant="secondary" icon={Download} onClick={onExport}>
              Export CSV
            </Button>
            <Button variant="secondary" size="icon" icon={Printer} aria-label="Print report" title="Print report" onClick={() => window.print()} />
          </div>
        }
      />

      {loading ? (
        <ReportsSkeleton />
      ) : (
        <div data-report className="space-y-4 lg:space-y-5">
          <SummaryStrip summary={report.summary} periodLabel={label} />

          <div className={ROW}>
            <RevenueByMonth series={series} className="h-full md:col-span-12 xl:col-span-8" />
            <Card className="flex h-full flex-col md:col-span-12 xl:col-span-4">
              <CardHeader icon={Repeat} title="New vs returning" subtitle="Registrations and repeat patients by month" />
              <div className="px-5">
                <Figure value={pctText(sharePct(returning, newCount + returning))}>
                  <span className="text-[12px] text-ink-500">returning share</span>
                </Figure>
              </div>
              <div className="flex flex-1 flex-col justify-end px-2 pb-4 pt-3 sm:px-3">
                {newCount + returning === 0 ? (
                  <div className="px-3">
                    <ChartEmpty height={230} title="No patient activity in this period" />
                  </div>
                ) : (
                  <PatientMixPlot data={series} height={230} />
                )}
                <Legend
                  className="mt-2 px-3"
                  items={[
                    { label: "New", color: CHART.teal, value: formatNumber(newCount) },
                    { label: "Returning", color: CHART.champagne, value: formatNumber(returning) },
                  ]}
                />
              </div>
            </Card>
          </div>

          <div className={ROW}>
            <RevenueByTreatment treatments={report.treatments} className="h-full md:col-span-12 xl:col-span-6" />
            <DonutCard
              className="h-full md:col-span-6 xl:col-span-3"
              icon={CalendarCheck2}
              title="Appointment outcomes"
              subtitle="Resolved visits in the period"
              slices={outcomeSlices}
              centreValue={pctText(sharePct(outcomes.completed, outcomes.total))}
              centreLabel="completed"
              format={formatNumber}
              emptyTitle="No resolved appointments yet"
              footer={
                <div className="grid grid-cols-2 gap-3 text-[12px]">
                  <div>
                    <p className="text-ink-500">No-show rate</p>
                    <p className="mt-0.5 text-[14px] font-semibold text-ink-900 tabular">{pctText(sharePct(outcomes.noShow, outcomes.total))}</p>
                  </div>
                  <div>
                    <p className="text-ink-500">Cancellation rate</p>
                    <p className="mt-0.5 text-[14px] font-semibold text-ink-900 tabular">{pctText(sharePct(outcomes.cancelled, outcomes.total))}</p>
                  </div>
                </div>
              }
            />
            <DonutCard
              className="h-full md:col-span-6 xl:col-span-3"
              icon={Wallet}
              title="Payment methods"
              subtitle="Collected amount by method"
              slices={methodSlices}
              centreValue={formatINRCompact(methodTotal)}
              centreLabel="collected"
              format={formatINRCompact}
              tooltipFormat={formatINR}
              emptyTitle="No collections in this period"
              footer={
                methodTotal > 0 && methods[0] ? (
                  <p className="text-[12px] text-ink-500">
                    <span className="font-semibold text-ink-800">{methods[0].method}</span> is the most used method at{" "}
                    <span className="font-semibold text-ink-800 tabular">{pctText(sharePct(methods[0].amount, methodTotal))}</span> of collections.
                  </p>
                ) : undefined
              }
            />
          </div>

          <div className={ROW}>
            <LeadSources sources={report.sources} className="h-full md:col-span-12 xl:col-span-7" />
            <DermatologistPerformance derms={report.derms} className="h-full md:col-span-12 xl:col-span-5" />
          </div>

          <TreatmentTable treatments={report.treatments} onExport={onExportTreatments} />
        </div>
      )}
    </>
  );
}
