import { Sparkles } from "lucide-react";
import { Skeleton } from "@/components/ui";
import type { ReportAppointments } from "@/data/db";
import { formatNumber } from "@/lib/utils";
import { ChartError } from "@/components/charts/chartKit";
import { DonutCard, type DonutSlice } from "@/components/charts/DonutCard";
import { CATEGORY } from "@/components/charts/labels";

/** Treatment categories of booked appointments (report_appointments.by_category). */
export function categorySlices(data: ReportAppointments | undefined): DonutSlice[] {
  return (data?.by_category ?? [])
    .map((c) => {
      const meta = CATEGORY[c.category] ?? CATEGORY.unspecified;
      return { name: meta.label, value: Number(c.count) || 0, color: meta.color };
    })
    .filter((s) => s.value > 0);
}

export function TreatmentDonut({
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
  const slices = categorySlices(data);
  const total = slices.reduce((s, x) => s + x.value, 0);
  return (
    <DonutCard
      className={className}
      icon={Sparkles}
      title="Treatment categories"
      subtitle={`Booked appointments by service, ${periodLabel.toLowerCase()}`}
      slices={slices}
      centreValue={formatNumber(total)}
      centreLabel="appointments"
      format={formatNumber}
      bars
      emptyTitle="No booked appointments yet"
      emptyHint="Link a service when booking to see Skin, Hair, Cosmetic and Laser demand."
      body={
        error ? (
          <div className="w-full">
            <ChartError error={error} onRetry={onRetry} height={190} />
          </div>
        ) : loading && !data ? (
          <Skeleton className="h-[190px] w-full rounded-xl" />
        ) : undefined
      }
    />
  );
}
