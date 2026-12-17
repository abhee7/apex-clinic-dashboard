import { useId, useMemo } from "react";
import { motion } from "framer-motion";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Repeat } from "lucide-react";
import { Card, CardHeader, ChartTooltip, Legend, Skeleton } from "@/components/ui";
import type { ReportAppointments, SeriesPoint } from "@/data/db";
import { CHART } from "@/lib/status";
import { cn, formatNumber } from "@/lib/utils";
import { ANIM_MS, ChartEmpty, ChartError, Figure, LINE_CURSOR, bucketLabel, fmtCount, pctText, rollupByMonth, sharePct } from "@/components/charts/chartKit";

/** Daily new registrations from report_overview.series.new_patients (monthly over 92 days). */
function RegistrationTrend({ series }: { series: SeriesPoint[] | undefined }) {
  const gid = useId().replace(/:/g, "");
  const data = useMemo(() => {
    const rows = (series ?? []).map((p) => ({ date: String(p.date), value: Number(p.value) || 0 }));
    return rows.length > 92 ? rollupByMonth(rows, "date") : rows;
  }, [series]);
  if (data.length < 2 || data.every((p) => p.value === 0)) return null;
  return (
    <div className="mb-4 mt-4">
      <p className="mb-1 text-[11.5px] font-medium text-ink-500">New registrations over the period</p>
      <div className="h-[64px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 4, right: 2, left: 2, bottom: 0 }}>
            <defs>
              <linearGradient id={`reg-${gid}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={CHART.sky} stopOpacity={0.25} />
                <stop offset="100%" stopColor={CHART.sky} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="date" hide />
            <Tooltip cursor={LINE_CURSOR} content={<ChartTooltip format={fmtCount} labelFormat={bucketLabel} />} />
            <Area type="monotone" dataKey="value" name="New patients" stroke={CHART.sky} strokeWidth={1.75} fill={`url(#reg-${gid})`} dot={false} animationDuration={ANIM_MS} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/**
 * New vs returning patients seen in the period (report_appointments: patients with a completed visit;
 * "new" = their first ever completed visit fell in the period). Totals only: the RPC has no series.
 */
export function PatientMix({
  data,
  newRegistrations,
  registrationSeries,
  loading,
  error,
  onRetry,
  periodLabel,
  className,
}: {
  data: ReportAppointments | undefined;
  newRegistrations: number | null;
  registrationSeries?: SeriesPoint[];
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  periodLabel: string;
  className?: string;
}) {
  const fresh = Number(data?.new_patients_seen) || 0;
  const returning = Number(data?.returning_patients_seen) || 0;
  const total = fresh + returning;
  const newPct = sharePct(fresh, total);

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader icon={Repeat} title="New vs returning patients" subtitle={`Patients seen, ${periodLabel.toLowerCase()}`} />
      <div className="flex flex-1 flex-col px-5 pb-5">
        {error ? (
          <ChartError error={error} onRetry={onRetry} height={200} />
        ) : loading && !data ? (
          <>
            <Skeleton className="h-7 w-28" />
            <Skeleton className="mt-6 h-[120px] w-full rounded-xl" />
          </>
        ) : total === 0 ? (
          <>
            <Figure value="0">
              <span className="text-[12px] text-ink-500">patients seen</span>
            </Figure>
            <div className="mt-4 flex-1">
              <ChartEmpty height={160} title="No completed visits in this period" hint="Patients appear here once a consultation is marked completed." />
            </div>
            <RegistrationTrend series={registrationSeries} />
          </>
        ) : (
          <>
            <Figure value={formatNumber(total)}>
              <span className="text-[12px] text-ink-500">
                patients seen · <span className="font-semibold text-ink-800 tabular">{pctText(sharePct(returning, total))}</span> returning
              </span>
            </Figure>
            <div className="mt-6 flex h-3 w-full overflow-hidden rounded-full bg-ink-900/[0.05]">
              <motion.div
                className="h-full"
                style={{ background: CHART.teal }}
                initial={{ width: 0 }}
                animate={{ width: `${newPct}%` }}
                transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
              />
              <motion.div
                className="h-full"
                style={{ background: CHART.champagne }}
                initial={{ width: 0 }}
                animate={{ width: `${100 - newPct}%` }}
                transition={{ duration: 0.8, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
            <Legend
              className="mt-3"
              items={[
                { label: "First visit", color: CHART.teal, value: formatNumber(fresh) },
                { label: "Returning", color: CHART.champagne, value: formatNumber(returning) },
              ]}
            />
            <RegistrationTrend series={registrationSeries} />
            <div className="mt-auto grid grid-cols-2 gap-3 border-t border-line pt-4 text-[12px]">
              <div>
                <p className="text-ink-500">First-visit share</p>
                <p className="mt-0.5 text-[15px] font-semibold text-ink-900 tabular">{pctText(newPct)}</p>
              </div>
              <div>
                <p className="text-ink-500">New registrations</p>
                <p className="mt-0.5 text-[15px] font-semibold text-ink-900 tabular">{newRegistrations == null ? "—" : formatNumber(newRegistrations)}</p>
              </div>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
