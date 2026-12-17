/* Period presets for the Overview and Reports date filters. Dates are clinic dates (YYYY-MM-DD). */
import { addDaysISO, daysBetween, isValidISODate, startOfWeekISO, toDate, todayISO } from "@/lib/dates";
import { formatDate, formatDateShort } from "@/lib/utils";
import type { Period } from "@/data/api/reports";

export type PresetKey = "today" | "week" | "month" | "last30" | "lastMonth" | "last90" | "fy" | "last12m" | "custom";

export const PRESET_LABEL: Record<PresetKey, string> = {
  today: "Today",
  week: "This week",
  month: "This month",
  last30: "Last 30 days",
  lastMonth: "Last month",
  last90: "Last 90 days",
  fy: "This financial year",
  last12m: "Last 12 months",
  custom: "Custom",
};

/** Short labels for segmented controls. */
export const PRESET_SHORT: Record<PresetKey, string> = {
  today: "Today",
  week: "Week",
  month: "Month",
  last30: "30 days",
  lastMonth: "Last month",
  last90: "90 days",
  fy: "FY",
  last12m: "12 months",
  custom: "Custom",
};

export interface PeriodState {
  preset: PresetKey;
  from?: string;
  to?: string;
}

/** Max span accepted by the SQL report functions (assert_report_range). */
export const MAX_SPAN_DAYS = 3660;

function firstOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function resolvePeriod(state: PeriodState, today: string): Period {
  switch (state.preset) {
    case "today":
      return { from: today, to: today };
    case "week":
      return { from: startOfWeekISO(today), to: today };
    case "month":
      return { from: firstOfMonth(today), to: today };
    case "last30":
      return { from: addDaysISO(today, -29), to: today };
    case "lastMonth": {
      const end = addDaysISO(firstOfMonth(today), -1);
      return { from: firstOfMonth(end), to: end };
    }
    case "last90":
      return { from: addDaysISO(today, -89), to: today };
    case "fy": {
      const d = toDate(today);
      const startYear = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; // Indian FY: 1 Apr – 31 Mar
      return { from: `${startYear}-04-01`, to: today };
    }
    case "last12m": {
      const d = toDate(firstOfMonth(today));
      d.setMonth(d.getMonth() - 11);
      return { from: todayISO(d), to: today };
    }
    case "custom": {
      const from = state.from && isValidISODate(state.from) ? state.from : addDaysISO(today, -29);
      const to = state.to && isValidISODate(state.to) ? state.to : today;
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

export function periodDays(p: Period): number {
  return daysBetween(p.from, p.to) + 1;
}

/** "17 Dec 2026" or "1 – 17 Dec 2026" or "28 Nov – 17 Dec 2026". */
export function periodText(p: Period): string {
  if (p.from === p.to) return formatDate(p.from);
  if (p.from.slice(0, 4) !== p.to.slice(0, 4)) return `${formatDate(p.from)} – ${formatDate(p.to)}`;
  if (p.from.slice(0, 7) === p.to.slice(0, 7)) return `${toDate(p.from).getDate()} – ${formatDate(p.to)}`;
  return `${formatDateShort(p.from)} – ${formatDate(p.to)}`;
}

/** Caption for a KPI compared with the RPC's previous period. */
export function previousCaption(prevFrom: string | undefined, prevTo: string | undefined): string {
  if (!prevFrom || !prevTo) return "vs previous period";
  return prevFrom === prevTo ? `vs ${formatDateShort(prevFrom)}` : `vs ${formatDateShort(prevFrom)} – ${formatDateShort(prevTo)}`;
}

export function isValidPeriodState(v: unknown): v is PeriodState {
  return typeof v === "object" && v !== null && typeof (v as PeriodState).preset === "string" && (v as PeriodState).preset in PRESET_LABEL;
}
