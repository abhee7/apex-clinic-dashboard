import { Stethoscope } from "lucide-react";
import { Card, CardHeader, Skeleton } from "@/components/ui";
import type { ReportAppointments } from "@/data/db";
import { cn, formatNumber } from "@/lib/utils";
import { ChartEmpty, ChartError, Figure, rateText } from "@/components/charts/chartKit";
import { AppointmentTrendPlot, useTrendPoints } from "@/components/charts/AppointmentTrendPlot";

export function AppointmentTrends({
  data,
  loading,
  error,
  onRetry,
  periodLabel,
  className,
}: {
  data: ReportAppointments | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  periodLabel: string;
  className?: string;
}) {
  const points = useTrendPoints(data);
  const booked = Number(data?.booked) || 0;

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader icon={Stethoscope} title="Appointment trends" subtitle={`Booked appointments by outcome, ${periodLabel.toLowerCase()}`} />
      <div className="px-5">
        {loading && !data ? (
          <Skeleton className="h-7 w-40" />
        ) : (
          <Figure value={formatNumber(booked)}>
            <span className="text-[12px] text-ink-500">
              booked · no-show <span className="font-semibold text-ink-800 tabular">{rateText(data?.no_show_rate)}</span> · cancelled{" "}
              <span className="font-semibold text-ink-800 tabular">{rateText(data?.cancellation_rate)}</span>
            </span>
          </Figure>
        )}
      </div>
      <div className="flex flex-1 flex-col justify-end px-2 pb-4 pt-3 sm:px-3">
        {error ? (
          <div className="px-3">
            <ChartError error={error} onRetry={onRetry} height={220} />
          </div>
        ) : loading && !data ? (
          <div className="px-3">
            <Skeleton className="h-[220px] w-full rounded-xl" />
          </div>
        ) : booked === 0 ? (
          <div className="px-3">
            <ChartEmpty height={220} title="No booked appointments in this period" hint="Confirmed, completed, cancelled and no-show visits are counted here." />
          </div>
        ) : (
          <AppointmentTrendPlot data={points} />
        )}
      </div>
    </Card>
  );
}
