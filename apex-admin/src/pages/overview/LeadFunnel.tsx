import { useNavigate } from "react-router-dom";
import { Filter } from "lucide-react";
import { Button, Card, CardHeader, Skeleton, Trend } from "@/components/ui";
import type { Kpi, ReportLeads } from "@/data/db";
import { cn, formatNumber } from "@/lib/utils";
import { ChartEmpty, ChartError, Figure, rateText } from "@/components/charts/chartKit";
import { FunnelBars, leadFunnelStages } from "@/components/charts/Funnel";

/** Percentage-point change for a rate KPI; null when the prior period had no leads. */
export function pointsChange(k: Kpi | undefined): number | null {
  if (!k || k.value == null || k.previous == null) return null;
  return Math.round((Number(k.value) - Number(k.previous)) * 10) / 10;
}

export function LeadFunnel({
  data,
  conversionKpi,
  loading,
  error,
  onRetry,
  periodLabel,
  className,
}: {
  data: ReportLeads | undefined;
  conversionKpi: Kpi | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  periodLabel: string;
  className?: string;
}) {
  const navigate = useNavigate();
  const total = Number(data?.total) || 0;
  const pts = pointsChange(conversionKpi);

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader
        icon={Filter}
        title="Lead conversion"
        subtitle={`Enquiries received, ${periodLabel.toLowerCase()}`}
        action={
          <Button variant="ghost" size="xs" onClick={() => navigate("/leads")}>
            View leads
          </Button>
        }
      />
      <div className="px-5">
        {loading && !data ? (
          <Skeleton className="h-7 w-36" />
        ) : (
          <Figure value={rateText(data?.conversion_rate)}>
            <Trend change={pts} suffix=" pts" />
            <span className="text-[12px] text-ink-500">
              {pts == null ? "no prior data" : "vs previous period"} · of <span className="font-semibold text-ink-800 tabular">{formatNumber(total)}</span>
            </span>
          </Figure>
        )}
      </div>
      <div className="flex flex-1 flex-col justify-center px-5 pb-5 pt-4">
        {error ? (
          <ChartError error={error} onRetry={onRetry} height={220} />
        ) : loading && !data ? (
          <Skeleton className="h-[220px] w-full rounded-xl" />
        ) : !data || total === 0 ? (
          <ChartEmpty height={220} title="No enquiries in this period" hint="New enquiries from every source flow into this funnel." />
        ) : (
          <FunnelBars stages={leadFunnelStages(data)} />
        )}
      </div>
    </Card>
  );
}
