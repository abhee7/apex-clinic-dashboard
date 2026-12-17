import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Download } from "lucide-react";
import { Button, Skeleton, SkeletonCard, useToast } from "@/components/ui";
import { cn, downloadCSV } from "@/lib/utils";
import type { Period } from "@/data/api/reports";
import { ChartError } from "@/components/charts/chartKit";

export const ROW = "grid grid-cols-1 gap-4 md:grid-cols-12 lg:gap-5";

export type CsvRows = (string | number | null | undefined)[][];

/** Tab title + description + CSV export (formula-safe via downloadCSV). */
export function TabHeader({
  title,
  description,
  csv,
  csvName,
  period,
  extra,
}: {
  title: string;
  description: ReactNode;
  /** builds rows lazily; null/undefined while data is loading */
  csv?: (() => CsvRows) | null;
  csvName: string;
  period?: Period;
  extra?: ReactNode;
}) {
  const toast = useToast();
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-ink-900">{title}</h2>
        <p className="mt-0.5 max-w-2xl text-[13px] text-ink-500">{description}</p>
      </div>
      <div data-print-hide className="flex flex-wrap items-center gap-2">
        {extra}
        <Button
          variant="secondary"
          size="sm"
          icon={Download}
          disabled={!csv}
          onClick={() => {
            if (!csv) return;
            const suffix = period ? `${period.from}_to_${period.to}` : new Date().toISOString().slice(0, 10);
            downloadCSV(`apex-${csvName}-${suffix}.csv`, csv());
            toast({ title: "CSV downloaded", description: `${title} for the selected period.`, tone: "success" });
          }}
        >
          Export CSV
        </Button>
      </div>
    </div>
  );
}

/** Compact stat tile (no trend: comparisons live in the summary strip where the RPC provides them). */
export function StatTile({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "default" | "warn" | "bad" }) {
  return (
    <div className="rounded-2xl bg-surface p-4 shadow-card">
      <p className="text-[12px] font-medium text-ink-500">{label}</p>
      <p
        className={cn(
          "mt-2 truncate text-[22px] font-semibold leading-none tracking-[-0.03em] tabular",
          tone === "bad" ? "text-rose-600" : tone === "warn" ? "text-amber-700" : "text-ink-950",
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-2 truncate text-[11.5px] text-ink-400">{hint}</p>}
    </div>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:gap-5 xl:grid-cols-5">{children}</div>;
}

export function TabLoading() {
  return (
    <div aria-busy="true" aria-label="Loading report" className="space-y-4 lg:space-y-5">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:gap-5 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="rounded-2xl bg-surface p-4 shadow-card">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-3 h-6 w-24" />
          </div>
        ))}
      </div>
      <div className={ROW}>
        <SkeletonCard chart className="md:col-span-12 xl:col-span-8" />
        <SkeletonCard chart className="md:col-span-12 xl:col-span-4" />
      </div>
    </div>
  );
}

export function TabError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return <ChartError error={error} onRetry={onRetry} height={240} className="bg-surface shadow-card" />;
}

/** In-app link styled for tables (deep links into other modules). */
export function CellLink({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return (
    <Link to={to} className={cn("font-medium text-brand-700 underline-offset-2 hover:text-brand-800 hover:underline", className)}>
      {children}
    </Link>
  );
}

/** Rows shown in a table body when a section has no data. */
export function EmptyRow({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="px-5 py-8 text-center text-[13px] text-ink-500">
        {children}
      </td>
    </tr>
  );
}
