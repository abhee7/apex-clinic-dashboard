import { useEffect, useMemo, useState } from "react";
import { Info } from "lucide-react";
import { Card } from "@/components/ui";
import { useAuth } from "@/auth";
import { canOpen } from "@/lib/permissions";
import { usePersistentState } from "@/lib/hooks";
import { toDate, WEEKDAYS_LONG } from "@/lib/dates";
import { formatINR, formatNumber, pluralize } from "@/lib/utils";
import { useRealtimeInvalidate } from "@/data/api/common";
import {
  clinicMinutes,
  clinicToday,
  useClinicStatus,
  useDaySchedule,
  usePendingEnquiries,
  useReportAppointments,
  useReportLeads,
  useReportOverview,
  useSetupState,
  useStaffDirectory,
} from "@/data/api/reports";
import { ChartError } from "@/components/charts/chartKit";
import { PeriodPicker } from "@/components/charts/PeriodPicker";
import { PRESET_LABEL, isValidPeriodState, periodText, resolvePeriod, type PeriodState } from "@/components/charts/period";
import { AppointmentTrends } from "./AppointmentTrends";
import { GettingStarted } from "./GettingStarted";
import { KpiGrid } from "./KpiGrid";
import { LeadFunnel } from "./LeadFunnel";
import { OverviewHeader, clinicOpenState } from "./OverviewHeader";
import { KpiGridSkeleton } from "./OverviewSkeleton";
import { PatientMix } from "./PatientMix";
import { PendingEnquiries } from "./PendingEnquiries";
import { RevenueChart } from "./RevenueChart";
import { TodaySchedule } from "./TodaySchedule";
import { TreatmentDonut } from "./TreatmentDonut";

/** Row grid: 1 column on phones, 12 from tablet up. Cards stretch to equal heights per row. */
const ROW = "grid grid-cols-1 gap-4 md:grid-cols-12 lg:gap-5";
const DEFAULT_PERIOD: PeriodState = { preset: "month" };
const PRESETS = ["today", "week", "month", "last30"] as const;

/** Ticks every minute so the greeting, open/closed chip and "now" marker stay current (and the date flips at midnight). */
function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

const REALTIME_KEYS = [["overview"], ["reports"]];

export default function OverviewPage() {
  const { role } = useAuth();
  const now = useNow();
  const today = clinicToday(now);
  const minutesNow = clinicMinutes(now);

  const [stored, setStored] = usePersistentState<PeriodState>("apex.overview.period", DEFAULT_PERIOD);
  const state: PeriodState =
    isValidPeriodState(stored) && (stored.preset === "custom" || (PRESETS as readonly string[]).includes(stored.preset)) ? stored : DEFAULT_PERIOD;
  const period = useMemo(() => resolvePeriod(state, today), [state, today]);
  const periodLabel = state.preset === "custom" ? periodText(period) : PRESET_LABEL[state.preset];
  const revenueLabel = state.preset === "month" ? "Monthly revenue" : state.preset === "today" ? "Revenue today" : `Revenue, ${periodLabel.toLowerCase()}`;

  const showMoney = canOpen(role, "billing");
  const isAdmin = role === "owner" || role === "admin";

  const ov = useReportOverview(period);
  const ap = useReportAppointments(period);
  const ld = useReportLeads(period);
  const schedule = useDaySchedule(today);
  const enquiries = usePendingEnquiries(today);
  const directory = useStaffDirectory();
  const clinic = useClinicStatus(today);
  const setup = useSetupState(isAdmin);

  useRealtimeInvalidate("appointments", REALTIME_KEYS);
  useRealtimeInvalidate("leads", REALTIME_KEYS);

  const clinicState = clinic.data ? clinicOpenState(clinic.data, today, minutesNow) : null;
  const closedLabel = useMemo(() => {
    if (!clinic.data) return null;
    if (clinic.data.holiday) return `The clinic is closed today for ${clinic.data.holiday.reason}.`;
    const key = (["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const)[toDate(today).getDay()];
    return (clinic.data.weekly_hours?.[key] ?? []).length === 0 ? `The clinic has no opening hours on ${WEEKDAYS_LONG[toDate(today).getDay()]}s.` : null;
  }, [clinic.data, today]);

  const summary = useMemo(() => {
    if (!ov.data) return null;
    const todayCount = Number(ov.data.todays_appointments?.value) || 0;
    const pending = Number(ov.data.pending_requests?.value) || 0;
    const parts = [`${pluralize(todayCount, "appointment")} today`];
    parts.push(pending > 0 ? `${pluralize(pending, "request")} awaiting review` : "no requests waiting");
    if (enquiries.data) {
      const n = enquiries.data.newCount;
      parts.push(n > 0 ? `${formatNumber(n)} new ${n === 1 ? "enquiry" : "enquiries"}` : "no new enquiries");
    }
    const outstanding = Number(ov.data.outstanding_balance?.value) || 0;
    if (showMoney && outstanding > 0) parts.push(`${formatINR(outstanding)} outstanding`);
    return parts;
  }, [ov.data, enquiries.data, showMoney]);

  const links = {
    completed: canOpen(role, "consultations") ? "/consultations" : "/appointments",
    revenue: canOpen(role, "reports") ? "/reports?tab=revenue" : "/billing",
  };
  const apProps = { data: ap.data, loading: ap.isPending, error: ap.error, onRetry: () => void ap.refetch(), periodLabel };

  return (
    <>
      <OverviewHeader today={today} minutesNow={minutesNow} clinicState={clinicState} summary={summary} />

      <div className="space-y-4 lg:space-y-5">
        {isAdmin && setup.data && <GettingStarted state={setup.data} />}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5 text-[12.5px] text-ink-500">
            <Info size={13.5} className="shrink-0 text-ink-400" />
            <span>
              Analytics for <span className="font-medium text-ink-800">{periodText(period)}</span>. Today's schedule, enquiries and today's figures always
              show today.
            </span>
          </p>
          <PeriodPicker presets={[...PRESETS]} value={state} resolved={period} today={today} onChange={setStored} />
        </div>

        {ov.error && !ov.data ? (
          <Card className="p-5">
            <ChartError error={ov.error} onRetry={() => void ov.refetch()} height={140} />
          </Card>
        ) : ov.isPending && !ov.data ? (
          <KpiGridSkeleton count={showMoney ? 10 : 7} />
        ) : (
          <KpiGrid
            overview={ov.data}
            periodLabel={periodLabel.toLowerCase()}
            revenueLabel={revenueLabel}
            showMoney={showMoney}
            links={links}
          />
        )}

        <div className={ROW}>
          {showMoney ? (
            <RevenueChart
              period={period}
              periodLabel={periodLabel}
              kpi={ov.data?.revenue_collected}
              prevFrom={ov.data?.previous_from}
              prevTo={ov.data?.previous_to}
              className="h-full md:col-span-12 xl:col-span-8"
            />
          ) : (
            <AppointmentTrends {...apProps} className="h-full md:col-span-12 xl:col-span-8" />
          )}
          <TodaySchedule
            items={schedule.data}
            loading={schedule.isPending}
            error={schedule.error}
            onRetry={() => void schedule.refetch()}
            directory={directory.data}
            closedLabel={closedLabel}
            today={today}
            className="h-full md:col-span-12 xl:col-span-4"
          />
        </div>

        <div className={ROW}>
          {showMoney && <AppointmentTrends {...apProps} className="h-full md:col-span-12 xl:col-span-7" />}
          <PendingEnquiries
            data={enquiries.data}
            loading={enquiries.isPending}
            error={enquiries.error}
            onRetry={() => void enquiries.refetch()}
            today={today}
            className={showMoney ? "h-full md:col-span-12 xl:col-span-5" : "h-full md:col-span-12"}
          />
        </div>

        <div className={ROW}>
          <LeadFunnel
            data={ld.data}
            conversionKpi={ov.data?.lead_conversion_rate}
            loading={ld.isPending}
            error={ld.error}
            onRetry={() => void ld.refetch()}
            periodLabel={periodLabel}
            className="h-full md:col-span-6 xl:col-span-4"
          />
          <PatientMix
            {...apProps}
            newRegistrations={ov.data?.new_patients?.value == null ? null : Number(ov.data.new_patients.value)}
            registrationSeries={ov.data?.series?.new_patients}
            className="h-full md:col-span-6 xl:col-span-4"
          />
          <TreatmentDonut {...apProps} className="h-full md:col-span-12 xl:col-span-4" />
        </div>
      </div>
    </>
  );
}
