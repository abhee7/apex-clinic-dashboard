/* Shared Recharts styling + small chart helpers for the Overview and Reports pages. */
import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, RotateCw } from "lucide-react";
import { Button, ChartTooltip } from "@/components/ui";
import { errorMessage } from "@/lib/supabase";
import { CHART } from "@/lib/status";
import { cn, formatINR, formatINRCompact, formatNumber } from "@/lib/utils";
import { MONTHS_SHORT, toDate } from "@/lib/dates";

export const ANIM_MS = 900;

/** Axis defaults: no lines, quiet ticks. Spread into <XAxis>/<YAxis>. */
export const AXIS = { axisLine: false, tickLine: false, tickMargin: 8, tick: { fontSize: 11.5, fill: CHART.ink } } as const;

/** Dashed, subtle horizontal grid only. Spread into <CartesianGrid>. */
export const GRID = { strokeDasharray: "3 5", vertical: false, stroke: CHART.grid } as const;

/** Soft cursor for bar charts. */
export const BAR_CURSOR = { fill: "rgb(15 23 42 / 0.035)", radius: 6 } as const;
/** Hairline cursor for line/area charts. */
export const LINE_CURSOR = { stroke: "rgb(15 23 42 / 0.12)", strokeWidth: 1, strokeDasharray: "3 3" } as const;

/** "2026-11" → "Nov" (or "Nov 2026" when long). */
export function monthName(key: string | number, long = false): string {
  const [y, m] = String(key).split("-").map(Number);
  const name = MONTHS_SHORT[(m || 1) - 1] ?? String(key);
  return long ? `${name} ${y}` : name;
}

/** Tick label for a bucket key: "2026-12-05" → "5 Dec", "2026-12" → "Dec". */
export function bucketTick(key: string | number): string {
  const k = String(key);
  if (/^\d{4}-\d{2}-\d{2}$/.test(k)) {
    const d = toDate(k);
    return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
  }
  if (/^\d{4}-\d{2}$/.test(k)) return monthName(k);
  return k;
}

/** Tooltip header for a bucket key: "Sat, 5 Dec 2026" or "Dec 2026". */
export function bucketLabel(key: string | number): string {
  const k = String(key);
  if (/^\d{4}-\d{2}-\d{2}$/.test(k)) {
    return new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(toDate(k));
  }
  if (/^\d{4}-\d{2}$/.test(k)) return monthName(k, true);
  return k;
}

export const fmtCount = (v: number): string => formatNumber(v);
/** ₹ in full below 10 lakh, compact above. */
export const money = (v: number): string => (Math.abs(v) >= 10_00_000 ? formatINRCompact(v) : formatINR(v));

export function sharePct(part: number, total: number): number {
  return total > 0 ? (part / total) * 100 : 0;
}

/** Percentage text with sensible precision ("42%", "4.5%", "0%"). */
export function pctText(value: number | null | undefined): string {
  if (value == null || !isFinite(value) || value <= 0) return "0%";
  if (value >= 10) return `${Math.round(value)}%`;
  return `${value.toFixed(1).replace(/\.0$/, "")}%`;
}

/** Rate from the database (null = no denominator) → "—" or "12.5%". */
export function rateText(value: number | null | undefined): string {
  return value == null ? "—" : pctText(Number(value));
}

/**
 * Group daily rows into calendar months (sum of numeric fields) when a range is long.
 * `dateKey` holds "YYYY-MM-DD"; the result's dateKey holds "YYYY-MM".
 */
export function rollupByMonth<T extends Record<string, unknown>>(rows: T[], dateKey: keyof T): T[] {
  const out = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    const m = String(r[dateKey]).slice(0, 7);
    const acc = out.get(m) ?? { [dateKey]: m };
    for (const [k, v] of Object.entries(r)) {
      if (k === dateKey) continue;
      if (typeof v === "number") acc[k] = ((acc[k] as number | undefined) ?? 0) + v;
    }
    out.set(m, acc);
  }
  return [...out.values()] as T[];
}

/* ---------- Pie tooltip: Recharts pie payloads don't carry the slice colour ---------- */
interface PieTooltipEntry {
  name?: string | number;
  value?: number | string | (number | string)[];
  color?: string;
  payload?: Record<string, unknown>;
}
export function PieTooltip({
  active,
  payload,
  format,
}: {
  active?: boolean;
  payload?: PieTooltipEntry[];
  format?: (v: number, name?: string) => string;
}) {
  const withColor = payload?.map((p) => {
    const c = p.payload?.color;
    return { ...p, color: typeof c === "string" ? c : p.color };
  });
  return <ChartTooltip active={active} payload={withColor} format={format} />;
}

/* ---------- Big figure used in chart card headers ---------- */
export function Figure({ value, children, className }: { value: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-2.5 gap-y-1", className)}>
      <span className="text-[26px] font-semibold leading-none tracking-[-0.035em] text-ink-950 tabular">{value}</span>
      {children}
    </div>
  );
}

/* ---------- Thin share bar ---------- */
export function ShareBar({ pct, color, className, delay = 0 }: { pct: number; color: string; className?: string; delay?: number }) {
  const w = Math.max(0, Math.min(100, pct));
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-ink-900/[0.05]", className)}>
      <motion.div
        className="h-full rounded-full"
        style={{ background: color }}
        initial={{ width: 0 }}
        animate={{ width: `${w}%` }}
        transition={{ duration: 0.7, delay: 0.1 + delay / 1000, ease: [0.22, 1, 0.36, 1] }}
      />
    </div>
  );
}

/* ---------- Donut centre label ---------- */
export function DonutCentre({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center">
      <div className="text-center">
        <div className="text-[22px] font-semibold leading-none tracking-[-0.03em] text-ink-950 tabular">{value}</div>
        <div className="mt-1 text-[11.5px] font-medium text-ink-500">{label}</div>
      </div>
    </div>
  );
}

/* ---------- Empty chart placeholder ---------- */
export function ChartEmpty({ height = 220, title, hint }: { height?: number; title: string; hint?: string }) {
  return (
    <div style={{ height }} className="grid place-items-center rounded-xl bg-muted/60 bg-grid px-6 text-center">
      <div>
        <p className="text-[13px] font-medium text-ink-700">{title}</p>
        {hint && <p className="mt-1 text-[12px] text-ink-500">{hint}</p>}
      </div>
    </div>
  );
}

/* ---------- Inline error with retry (for any card that failed to load) ---------- */
export function ChartError({ error, onRetry, height = 160, className }: { error: unknown; onRetry?: () => void; height?: number; className?: string }) {
  return (
    <div style={{ minHeight: height }} className={cn("grid place-items-center rounded-xl bg-rose-50/50 px-6 py-6 text-center", className)}>
      <div>
        <AlertTriangle size={17} className="mx-auto text-rose-500" />
        <p className="mt-2 text-[13px] font-medium text-ink-800">Couldn't load this section</p>
        <p className="mt-0.5 text-[12px] text-ink-500">{errorMessage(error)}</p>
        {onRetry && (
          <Button variant="secondary" size="xs" icon={RotateCw} className="mt-3" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    </div>
  );
}
