import type { DB, Payment, PaymentStatus } from "@/types";
import { billedOf, getKpis, monthlySeries, outstandingOf, pctChange, type Kpi, type MonthPoint } from "@/data/selectors";
import { addDaysISO, todayISO } from "@/lib/dates";

const DAY_MS = 86_400_000;

/** Open (Pending/Partial) invoice count at a past moment, using paidAt as the settlement time. */
function openCountAt(payments: readonly Payment[], atMs: number): number {
  const atISO = todayISO(new Date(atMs));
  let n = 0;
  for (const p of payments) {
    if (p.status === "Refunded" || p.date > atISO) continue;
    if (outstandingOf(p) > 0 || (p.paidAt && new Date(p.paidAt).getTime() > atMs)) n++;
  }
  return n;
}

function avgBilled(payments: readonly Payment[], from: string, to: string): number {
  let sum = 0;
  let n = 0;
  for (const p of payments) {
    if (p.status === "Refunded" || p.date < from || p.date > to) continue;
    sum += billedOf(p);
    n++;
  }
  return n ? sum / n : 0;
}

export interface PaymentKpis {
  collected: Kpi;
  outstanding: Kpi;
  openInvoices: Kpi;
  avgInvoice: Kpi;
  series: MonthPoint[];
}

export function paymentKpis(db: DB, now: Date = new Date()): PaymentKpis {
  const k = getKpis(db, now);
  const series = monthlySeries(db, 8, now);
  const nowMs = now.getTime();
  const today = todayISO(now);
  const monthStart = todayISO(new Date(now.getFullYear(), now.getMonth(), 1));
  const prevStart = todayISO(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const prevLastDay = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
  const prevEnd = todayISO(new Date(now.getFullYear(), now.getMonth() - 1, Math.min(now.getDate(), prevLastDay)));

  const openNow = db.payments.filter((p) => outstandingOf(p) > 0).length;
  const openSpark: number[] = [];
  for (let i = 9; i >= 1; i--) openSpark.push(openCountAt(db.payments, nowMs - i * 7 * DAY_MS));
  openSpark.push(openNow);
  const openPrev = openCountAt(db.payments, nowMs - 30 * DAY_MS);

  const avgNow = avgBilled(db.payments, monthStart, today);
  const avgPrev = avgBilled(db.payments, prevStart, prevEnd);
  const avgSpark = series.map((m) => {
    const [y, mo] = m.key.split("-").map(Number);
    const from = `${m.key}-01`;
    const to = addDaysISO(todayISO(new Date(y, mo, 1)), -1);
    return Math.round(avgBilled(db.payments, from, to));
  });

  return {
    collected: k.monthlyRevenue,
    outstanding: k.pendingPayments,
    openInvoices: { value: openNow, previous: openPrev, change: pctChange(openNow, openPrev), spark: openSpark },
    avgInvoice: { value: avgNow, previous: avgPrev, change: pctChange(avgNow, avgPrev), spark: avgSpark },
    series,
  };
}

/* ---------------------------------------------------------------- filters */

export type DatePreset = "all" | "month" | "30d" | "90d" | "year";
export const DATE_PRESETS: { value: DatePreset; label: string }[] = [
  { value: "all", label: "All time" },
  { value: "month", label: "This month" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "year", label: "This year" },
];

/** Inclusive "YYYY-MM-DD" lower bound for a preset (undefined = no bound). */
export function presetFrom(preset: DatePreset, now: Date = new Date()): string | undefined {
  const today = todayISO(now);
  switch (preset) {
    case "all":
      return undefined;
    case "month":
      return todayISO(new Date(now.getFullYear(), now.getMonth(), 1));
    case "30d":
      return addDaysISO(today, -29);
    case "90d":
      return addDaysISO(today, -89);
    case "year":
      return `${now.getFullYear()}-01-01`;
  }
}

/** Status the store will derive for amount/paid (mirrors the DataApi contract). */
export function derivedStatus(amount: number, paid: number): PaymentStatus {
  if (paid <= 0) return "Pending";
  if (paid >= amount) return "Paid";
  return "Partial";
}
