import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarCheck2, ClipboardList, Stethoscope } from "lucide-react";
import { Card, CardHeader, ChartTooltip, Table, Td, Th, Tr } from "@/components/ui";
import { useReportAppointments, useStaffDirectory, type Period } from "@/data/api/reports";
import type { AppointmentStatus, AppointmentType } from "@/data/db";
import { CHART } from "@/lib/status";
import { cn, formatNumber } from "@/lib/utils";
import { ANIM_MS, AXIS, BAR_CURSOR, ChartEmpty, ShareBar, fmtCount, pctText, rateText, sharePct } from "@/components/charts/chartKit";
import { AppointmentTrendPlot, useTrendPoints } from "@/components/charts/AppointmentTrendPlot";
import { DonutCard } from "@/components/charts/DonutCard";
import { APPT_STATUS, APPT_STATUS_COLOR, APPT_TYPE, CATEGORY, toneDot } from "@/components/charts/labels";
import { EmptyRow, ROW, StatRow, StatTile, TabError, TabHeader, TabLoading, type CsvRows } from "./parts";

const STATUS_ORDER: AppointmentStatus[] = ["completed", "confirmed", "checked_in", "in_consultation", "requested", "no_show", "cancelled", "rejected"];

export function AppointmentsTab({ period }: { period: Period }) {
  const q = useReportAppointments(period);
  const dir = useStaffDirectory();
  const points = useTrendPoints(q.data);

  if (q.error && !q.data) return <TabError error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending || !q.data) return <TabLoading />;
  const d = q.data;
  const tones = new Map((dir.data ?? []).map((s) => [s.id, s.calendar_tone]));

  const statusSlices = STATUS_ORDER.map((s) => ({ name: APPT_STATUS[s].label, value: Number(d.by_status?.[s]) || 0, color: APPT_STATUS_COLOR[s] })).filter(
    (s) => s.value > 0,
  );
  const types = (Object.entries(d.by_type ?? {}) as [AppointmentType, number][])
    .map(([t, c]) => ({ name: APPT_TYPE[t] ?? t, value: Number(c) || 0 }))
    .filter((t) => t.value > 0)
    .sort((a, b) => b.value - a.value);
  const derms = d.by_dermatologist ?? [];
  const cats = d.by_category ?? [];
  const booked = Number(d.booked) || 0;

  const csv = (): CsvRows => [
    ["Appointment report", `${period.from} to ${period.to}`],
    [],
    ["Metric", "Value"],
    ["All appointments (incl. requests)", d.total],
    ["Booked", d.booked],
    ["Completed", d.completed],
    ["Cancelled", d.cancelled],
    ["No-show", d.no_show],
    ["No-show rate %", d.no_show_rate ?? "n/a"],
    ["Cancellation rate %", d.cancellation_rate ?? "n/a"],
    ["First-visit patients seen", d.new_patients_seen],
    ["Returning patients seen", d.returning_patients_seen],
    [],
    ["Status", "Appointments"],
    ...STATUS_ORDER.map((s) => [APPT_STATUS[s].label, Number(d.by_status?.[s]) || 0]),
    [],
    ["Appointment type", "Booked"],
    ...types.map((t) => [t.name, t.value]),
    [],
    ["Service category", "Booked"],
    ...cats.map((c) => [CATEGORY[c.category]?.label ?? c.category, c.count]),
    [],
    ["Dermatologist", "Booked", "Completed", "No-show", "Completion %"],
    ...derms.map((x) => [x.name ?? "Unassigned", x.booked, x.completed, x.no_show, x.booked ? Math.round((x.completed / x.booked) * 1000) / 10 : "n/a"]),
    [],
    ["Date", "Booked", "Completed", "Cancelled", "No-show"],
    ...(d.by_day ?? []).map((x) => [x.date, x.booked, x.completed, x.cancelled, x.no_show]),
  ];

  return (
    <div className="space-y-4 lg:space-y-5">
      <TabHeader
        title="Appointments"
        description="Appointments starting in the period. Rates are shares of booked appointments (everything except requests and rejections)."
        csv={csv}
        csvName="appointments"
        period={period}
      />
      <StatRow>
        <StatTile label="Booked" value={formatNumber(booked)} hint={`${formatNumber(Number(d.total) || 0)} incl. requests`} />
        <StatTile label="Completed" value={formatNumber(Number(d.completed) || 0)} hint={booked ? `${pctText(sharePct(Number(d.completed) || 0, booked))} of booked` : undefined} />
        <StatTile label="No-show rate" value={rateText(d.no_show_rate)} hint={`${formatNumber(Number(d.no_show) || 0)} no-shows`} tone={(d.no_show_rate ?? 0) > 10 ? "bad" : "default"} />
        <StatTile label="Cancellation rate" value={rateText(d.cancellation_rate)} hint={`${formatNumber(Number(d.cancelled) || 0)} cancelled`} tone={(d.cancellation_rate ?? 0) > 15 ? "warn" : "default"} />
        <StatTile
          label="Patients seen"
          value={formatNumber((Number(d.new_patients_seen) || 0) + (Number(d.returning_patients_seen) || 0))}
          hint={`${formatNumber(Number(d.new_patients_seen) || 0)} first visit · ${formatNumber(Number(d.returning_patients_seen) || 0)} returning`}
        />
      </StatRow>

      <div className={ROW}>
        <Card className="flex flex-col md:col-span-12 xl:col-span-8">
          <CardHeader icon={CalendarCheck2} title="Outcomes over time" subtitle="Booked appointments by outcome" />
          <div className="flex flex-1 flex-col justify-end px-2 pb-4 sm:px-3">
            {booked === 0 ? (
              <div className="px-3">
                <ChartEmpty height={250} title="No booked appointments in this period" />
              </div>
            ) : (
              <AppointmentTrendPlot data={points} height={250} />
            )}
          </div>
        </Card>
        <DonutCard
          className="md:col-span-12 xl:col-span-4"
          icon={ClipboardList}
          title="By status"
          subtitle="All appointments, including requests"
          slices={statusSlices}
          centreValue={formatNumber(Number(d.total) || 0)}
          centreLabel="appointments"
          format={formatNumber}
          emptyTitle="No appointments in this period"
        />
      </div>

      <div className={ROW}>
        <Card className="flex flex-col md:col-span-12 xl:col-span-5">
          <CardHeader icon={ClipboardList} title="By appointment type" subtitle="Booked appointments" />
          <div className="px-2 pb-4 sm:px-3">
            {types.length === 0 ? (
              <div className="px-3">
                <ChartEmpty height={200} title="No booked appointments" />
              </div>
            ) : (
              <div style={{ height: Math.max(160, types.length * 34) }} className="w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={types} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }} barCategoryGap="26%">
                    <CartesianGrid strokeDasharray="3 5" horizontal={false} stroke={CHART.grid} />
                    <XAxis type="number" {...AXIS} allowDecimals={false} />
                    <YAxis type="category" dataKey="name" {...AXIS} width={130} />
                    <Tooltip cursor={BAR_CURSOR} content={<ChartTooltip format={fmtCount} />} />
                    <Bar dataKey="value" name="Booked" fill={CHART.navy} radius={[0, 4, 4, 0]} maxBarSize={18} animationDuration={ANIM_MS} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
          {cats.length > 0 && (
            <div className="mt-auto border-t border-line px-5 py-4">
              <p className="mb-2 text-[12px] font-medium text-ink-500">By service category</p>
              <ul className="space-y-2">
                {cats.map((c) => {
                  const meta = CATEGORY[c.category] ?? CATEGORY.unspecified;
                  const pct = sharePct(Number(c.count) || 0, booked);
                  return (
                    <li key={c.category} className="flex items-center gap-3 text-[12.5px]">
                      <span className="w-32 shrink-0 truncate text-ink-700">{meta.label}</span>
                      <ShareBar pct={pct} color={meta.color} className="flex-1" />
                      <span className="w-16 shrink-0 text-right tabular text-ink-900">
                        {formatNumber(Number(c.count) || 0)} <span className="text-ink-400">{pctText(pct)}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </Card>

        <Card className="flex flex-col overflow-hidden md:col-span-12 xl:col-span-7">
          <CardHeader icon={Stethoscope} title="By dermatologist" subtitle="Booked appointments, completions and no-shows" />
          <Table className="min-w-[520px]">
            <thead>
              <tr>
                <Th>Dermatologist</Th>
                <Th className="text-right">Booked</Th>
                <Th className="text-right">Completed</Th>
                <Th className="text-right">No-show</Th>
                <Th className="w-[28%]">Completion</Th>
              </tr>
            </thead>
            <tbody>
              {derms.length === 0 ? (
                <EmptyRow cols={5}>No booked appointments in this period.</EmptyRow>
              ) : (
                derms.map((x, i) => {
                  const pct = sharePct(x.completed, x.booked);
                  return (
                    <Tr key={x.dermatologist_id ?? `none-${i}`}>
                      <Td className={cn("font-medium", x.dermatologist_id ? "text-ink-900" : "italic text-ink-500")}>
                        <span className="inline-flex items-center gap-2">
                          {x.dermatologist_id && <span className={cn("h-2 w-2 rounded-full", toneDot(tones.get(x.dermatologist_id)))} />}
                          {x.name ?? "Not assigned"}
                        </span>
                      </Td>
                      <Td className="text-right tabular">{formatNumber(x.booked)}</Td>
                      <Td className="text-right font-semibold text-ink-900 tabular">{formatNumber(x.completed)}</Td>
                      <Td className={cn("text-right tabular", x.no_show > 0 && "text-rose-600")}>{formatNumber(x.no_show)}</Td>
                      <Td>
                        <div className="flex items-center gap-2">
                          <ShareBar pct={pct} color={CHART.teal} className="flex-1" delay={i * 40} />
                          <span className="w-10 text-right text-[12px] text-ink-500 tabular">{x.booked ? pctText(pct) : "—"}</span>
                        </div>
                      </Td>
                    </Tr>
                  );
                })
              )}
            </tbody>
          </Table>
        </Card>
      </div>
    </div>
  );
}
