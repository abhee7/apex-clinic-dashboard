/* Period-scoped report metrics, derived locally from the shared selectors. */
import {
  dermatologistLoad,
  leadsBySource,
  monthlySeries,
  outstandingOf,
  paymentMethodSplit,
  pctChange,
  treatmentDistribution,
  type MonthPoint,
  type TreatmentStat,
} from "@/data/selectors";
import type { DB, Dermatologist, LeadSource, PaymentMethod } from "@/types";
import { daysBetween, isoToLocalDate, todayISO } from "@/lib/dates";

export type PeriodKey = "3M" | "6M" | "12M";
export const PERIODS: { value: PeriodKey; label: string }[] = [
  { value: "3M", label: "3M" },
  { value: "6M", label: "6M" },
  { value: "12M", label: "12M" },
];
export const PERIOD_MONTHS: Record<PeriodKey, number> = { "3M": 3, "6M": 6, "12M": 12 };

export interface SummaryMetric {
  value: number;
  previous: number;
  change: number | null;
}

export interface ReportSummary {
  revenue: SummaryMetric;
  completed: SummaryMetric;
  newPatients: SummaryMetric;
  conversion: SummaryMetric; // % ; change in points
  avgPerVisit: SummaryMetric;
  outstanding: SummaryMetric;
  leads: number;
  converted: number;
  /** False when data history doesn't cover the previous window; changes are then null. */
  hasPrior: boolean;
}

export interface Outcomes {
  completed: number;
  cancelled: number;
  noShow: number;
  total: number;
}

export interface ReportData {
  months: number;
  from: string; // YYYY-MM-DD
  to: string;
  days: number;
  series: MonthPoint[];
  summary: ReportSummary;
  treatments: TreatmentStat[];
  sources: Array<{ source: LeadSource; count: number; converted: number }>;
  methods: Array<{ method: PaymentMethod; amount: number }>;
  derms: Array<{ dermatologist: Dermatologist; appointments: number; revenue: number }>;
  outcomes: Outcomes;
}

const sum = (rows: MonthPoint[], pick: (p: MonthPoint) => number): number => rows.reduce((s, p) => s + pick(p), 0);
const rate = (part: number, total: number): number => (total > 0 ? Math.round((part / total) * 1000) / 10 : 0);

/** Defensive cap so an outlier never renders as e.g. +4988%. */
function capChange(change: number | null): number | null {
  if (change == null || !isFinite(change)) return null;
  return Math.max(-999, Math.min(999, change));
}

/** Earliest local date with any appointment, payment or lead; null when there is no data. */
function dataStart(db: DB): string | null {
  let min: string | null = null;
  const consider = (d: string): void => {
    if (d && (min === null || d < min)) min = d;
  };
  for (const a of db.appointments) consider(a.date);
  for (const p of db.payments) consider(p.date);
  for (const l of db.leads) consider(isoToLocalDate(l.createdAt));
  return min;
}

export function buildReport(db: DB, months: number, now: Date = new Date()): ReportData {
  const to = todayISO(now);
  const from = todayISO(new Date(now.getFullYear(), now.getMonth() - (months - 1), 1));
  const days = daysBetween(from, to) + 1;

  const both = monthlySeries(db, months * 2, now);
  const prev = both.slice(0, months);
  const series = both.slice(months);

  const revenue = sum(series, (p) => p.revenue);
  const prevRevenue = sum(prev, (p) => p.revenue);
  const completed = sum(series, (p) => p.completed);
  const prevCompleted = sum(prev, (p) => p.completed);
  const leads = sum(series, (p) => p.leads);
  const converted = sum(series, (p) => p.converted);
  const conv = rate(converted, leads);
  const prevConv = rate(sum(prev, (p) => p.converted), sum(prev, (p) => p.leads));
  const avg = completed ? Math.round(revenue / completed) : 0;
  const prevAvg = prevCompleted ? Math.round(prevRevenue / prevCompleted) : 0;

  const prevFrom = prev[0] ? `${prev[0].key}-01` : from;
  let outstanding = 0;
  let prevOutstanding = 0;
  for (const p of db.payments) {
    if (p.date >= from && p.date <= to) outstanding += outstandingOf(p);
    else if (p.date >= prevFrom && p.date < from) prevOutstanding += outstandingOf(p);
  }

  // Only compare when the data history covers (almost) the whole previous window.
  const start = dataStart(db);
  const prevDays = daysBetween(prevFrom, from);
  const covered = start ? daysBetween(start > prevFrom ? start : prevFrom, from) : 0;
  const hasPrior = start !== null && prevDays > 0 && covered / prevDays >= 0.9;
  const metric = (value: number, previous: number): SummaryMetric => ({
    value,
    previous,
    change: hasPrior ? capChange(pctChange(value, previous)) : null,
  });

  const summary: ReportSummary = {
    revenue: metric(revenue, prevRevenue),
    completed: metric(completed, prevCompleted),
    newPatients: metric(sum(series, (p) => p.newPatients), sum(prev, (p) => p.newPatients)),
    conversion: {
      value: conv,
      previous: prevConv,
      change: hasPrior && (leads || prevConv) ? capChange(Math.round((conv - prevConv) * 10) / 10) : null,
    },
    avgPerVisit: metric(avg, prevAvg),
    outstanding: metric(outstanding, prevOutstanding),
    leads,
    converted,
    hasPrior,
  };

  // Treatments: reuse the shared selector on a period-scoped view of the data.
  const scoped: DB = { ...db, appointments: db.appointments.filter((a) => a.date >= from && a.date <= to) };
  const treatments = treatmentDistribution(scoped).sort((a, b) => b.revenue - a.revenue || b.patients - a.patients);

  const outcomes: Outcomes = { completed: 0, cancelled: 0, noShow: 0, total: 0 };
  for (const a of scoped.appointments) {
    if (a.status === "Completed") outcomes.completed++;
    else if (a.status === "Cancelled") outcomes.cancelled++;
    else if (a.status === "No-show") outcomes.noShow++;
    else continue;
    outcomes.total++;
  }

  return {
    months,
    from,
    to,
    days,
    series,
    summary,
    treatments,
    sources: leadsBySource(db, days, now),
    methods: paymentMethodSplit(db, days, now),
    derms: dermatologistLoad(db, days, now).sort((a, b) => b.revenue - a.revenue || b.appointments - a.appointments),
    outcomes,
  };
}
