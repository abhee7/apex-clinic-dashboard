/* =====================================================================
   Pure selectors and helpers (no React). Safe to call on every render.
   All calendar dates are LOCAL "YYYY-MM-DD" strings; never derive them
   from toISOString() (that would shift dates across the IST offset).
   ===================================================================== */
import {
  LEAD_SOURCES,
  PAYMENT_METHODS,
  SERVICE_CATEGORY,
  type Appointment,
  type AppointmentStatus,
  type DB,
  type Dermatologist,
  type ID,
  type Lead,
  type LeadSource,
  type Patient,
  type Payment,
  type PaymentMethod,
  type Service,
  type ServiceCategory,
} from "../types";

/* ---------------------------------------------------------------- dates */

const DAY_MS = 86_400_000;
const pad2 = (n: number): string => String(n).padStart(2, "0");

/** Local calendar date "YYYY-MM-DD". */
export function todayISO(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Parse "YYYY-MM-DD" as a LOCAL date (midnight). Invalid input → Invalid Date. */
export function toDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return new Date(NaN);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Local date + "HH:mm" → Date. */
export function toDateTime(dateISO: string, time: string): Date {
  const d = toDate(dateISO);
  const mins = timeToMinutes(time);
  d.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return d;
}

/** "YYYY-MM-DD" shifted by n calendar days. */
export function addDaysISO(iso: string, n: number): string {
  const d = toDate(iso);
  d.setDate(d.getDate() + n);
  return todayISO(d);
}

/** Whole calendar days from a to b (b - a). */
export function daysBetween(aISO: string, bISO: string): number {
  return Math.round((toDate(bISO).getTime() - toDate(aISO).getTime()) / DAY_MS);
}

export function isValidISODate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = toDate(iso);
  return !Number.isNaN(d.getTime()) && todayISO(d) === iso;
}

export function isValidTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":");
  return Number(h) * 60 + Number(m);
}

export function minutesToTime(mins: number): string {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

/** "HH:mm" + minutes → "HH:mm" (wraps at midnight). */
export function addMinutes(time: string, mins: number): string {
  return minutesToTime(timeToMinutes(time) + mins);
}

/** "16:30" → "4:30 PM" */
export function formatTime12(time: string): string {
  const mins = timeToMinutes(time);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad2(m)} ${suffix}`;
}

/** "YYYY-MM" month key of a local date string or Date. */
export function monthKey(d: Date | string): string {
  const date = typeof d === "string" ? toDate(d) : d;
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Local "YYYY-MM-DD" of an ISO timestamp. */
export function isoToLocalDate(isoTimestamp: string): string {
  return todayISO(new Date(isoTimestamp));
}

/* ---------------------------------------------------------- formatting */

const inrFormatter = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
/** 3500 → "₹3,500" */
export function formatINR(n: number): string {
  return `₹${inrFormatter.format(Math.round(n))}`;
}

/* -------------------------------------------------------- clinic hours */

export interface ClinicHours {
  open: number; // minutes from midnight
  close: number;
}

/** Mon–Fri 12:00–21:00, Sat 11:00–21:00, Sun closed (null). */
export function clinicHoursFor(dateISO: string): ClinicHours | null {
  const day = toDate(dateISO).getDay();
  if (Number.isNaN(day) || day === 0) return null;
  if (day === 6) return { open: 11 * 60, close: 21 * 60 };
  return { open: 12 * 60, close: 21 * 60 };
}

/** Human error if the slot is outside clinic hours, else null. */
export function clinicHoursError(dateISO: string, time: string, duration: number): string | null {
  const hours = clinicHoursFor(dateISO);
  if (!hours) return "The clinic is closed on Sundays. Please choose another day.";
  const start = timeToMinutes(time);
  const end = start + duration;
  if (start < hours.open) return `The clinic opens at ${formatTime12(minutesToTime(hours.open))} on this day.`;
  if (end > hours.close) return `This appointment would end after closing time (${formatTime12(minutesToTime(hours.close))}).`;
  return null;
}

/** Statuses that occupy a dermatologist's slot. */
export function isActiveAppointment(status: AppointmentStatus): boolean {
  return status !== "Cancelled" && status !== "No-show";
}

/** Same dermatologist, same date, overlapping, not cancelled/no-show. */
export function findConflictIn(
  appointments: readonly Appointment[],
  date: string,
  time: string,
  duration: number,
  dermatologistId: ID,
  excludeId?: ID,
): Appointment | undefined {
  const start = timeToMinutes(time);
  const end = start + Math.max(1, duration);
  return appointments.find((a) => {
    if (a.id === excludeId || a.date !== date || a.dermatologistId !== dermatologistId) return false;
    if (!isActiveAppointment(a.status)) return false;
    const s = timeToMinutes(a.time);
    const e = s + Math.max(1, a.duration);
    return start < e && s < end;
  });
}

/* --------------------------------------------------------------- phone */

/** Strip non-digits, a leading "91" on 12 digits or a leading "0" on 11 digits. */
export function normalizePhone(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

export function isValidPhone(digits: string): boolean {
  return /^[6-9]\d{9}$/.test(digits);
}

/* ------------------------------------------------------------- lookups */

export function dermatologistById(db: DB, id: ID | undefined): Dermatologist | undefined {
  return id ? db.dermatologists.find((d) => d.id === id) : undefined;
}
export function patientById(db: DB, id: ID | undefined): Patient | undefined {
  return id ? db.patients.find((p) => p.id === id) : undefined;
}
export function leadById(db: DB, id: ID | undefined): Lead | undefined {
  return id ? db.leads.find((l) => l.id === id) : undefined;
}
export function appointmentById(db: DB, id: ID | undefined): Appointment | undefined {
  return id ? db.appointments.find((a) => a.id === id) : undefined;
}
export function paymentById(db: DB, id: ID | undefined): Payment | undefined {
  return id ? db.payments.find((p) => p.id === id) : undefined;
}

/* --------------------------------------------------------------- money */

/** Collected amount that counts as revenue (refunded invoices count as 0). */
export function collectedOf(p: Payment): number {
  return p.status === "Refunded" ? 0 : p.paid;
}
/** Billed amount that counts (refunded invoices count as 0). */
export function billedOf(p: Payment): number {
  return p.status === "Refunded" ? 0 : p.amount;
}
/** Amount still to be collected. */
export function outstandingOf(p: Payment): number {
  return p.status === "Pending" || p.status === "Partial" ? Math.max(0, p.amount - p.paid) : 0;
}

/* ---------------------------------------------------------------- KPIs */

export type Kpi = {
  value: number;
  previous: number;
  change: number | null; // % vs previous period, null if previous 0
  spark: number[]; // 8–12 points oldest → newest
};

export type KpiKey =
  | "totalPatients"
  | "newEnquiries"
  | "todaysConsultations"
  | "upcomingAppointments"
  | "completedConsultations"
  | "monthlyRevenue"
  | "pendingPayments"
  | "conversionRate";

const round1 = (n: number): number => Math.round(n * 10) / 10;

export function pctChange(value: number, previous: number): number | null {
  if (!previous) return null;
  return round1(((value - previous) / previous) * 100);
}

function kpi(value: number, previous: number, spark: number[]): Kpi {
  return { value, previous, change: pctChange(value, previous), spark };
}

const ts = (iso: string): number => new Date(iso).getTime();

function apptStartMs(a: Appointment): number {
  return toDateTime(a.date, a.time).getTime();
}

function sumPaidBetween(payments: readonly Payment[], fromISO: string, toISO: string): number {
  let s = 0;
  for (const p of payments) if (p.date >= fromISO && p.date <= toISO) s += collectedOf(p);
  return s;
}

function countCompletedBetween(appts: readonly Appointment[], fromISO: string, toISO: string): number {
  let c = 0;
  for (const a of appts) if (a.status === "Completed" && a.date >= fromISO && a.date <= toISO) c++;
  return c;
}

/** Approximate outstanding balance at a past moment, using paidAt as the collection time. */
function outstandingAt(payments: readonly Payment[], atMs: number): number {
  const atISO = todayISO(new Date(atMs));
  let s = 0;
  for (const p of payments) {
    // invoices raised on/after that calendar day didn't exist yet at that moment
    if (p.status === "Refunded" || p.date >= atISO) continue;
    const collectedBefore = p.paidAt && ts(p.paidAt) <= atMs ? p.paid : 0;
    s += Math.max(0, p.amount - collectedBefore);
  }
  return s;
}

function conversionBetween(leads: readonly Lead[], fromMs: number, toMs: number): number {
  let total = 0;
  let conv = 0;
  for (const l of leads) {
    const t = ts(l.createdAt);
    if (t > fromMs && t <= toMs) {
      total++;
      if (l.status === "Converted") conv++;
    }
  }
  return total ? round1((conv / total) * 100) : 0;
}

/**
 * Last month's comparable month-to-date window: the same number of elapsed clinic days
 * (Sundays skipped), cut at the current time of day on its final day. This keeps
 * "this month vs last month" fair regardless of how Sundays fall or how far today has run.
 */
export function sameWindowLastMonth(now: Date = new Date()): { from: string; to: string; cutoffMin: number } {
  const today = todayISO(now);
  let elapsed = 0;
  for (let d = todayISO(new Date(now.getFullYear(), now.getMonth(), 1)); d <= today; d = addDaysISO(d, 1)) {
    if (clinicHoursFor(d)) elapsed++;
  }
  const from = todayISO(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const prevEnd = todayISO(new Date(now.getFullYear(), now.getMonth(), 0));
  let to = addDaysISO(from, -1);
  let k = 0;
  for (let d = from; d <= prevEnd && k < elapsed; d = addDaysISO(d, 1)) {
    if (clinicHoursFor(d)) {
      k++;
      to = d;
    }
  }
  const cutoffMin = clinicHoursFor(today) && k === elapsed ? now.getHours() * 60 + now.getMinutes() : 24 * 60;
  return { from, to, cutoffMin };
}

function completedInWindow(db: DB, w: { from: string; to: string; cutoffMin: number }): number {
  let c = 0;
  for (const a of db.appointments) {
    if (a.status !== "Completed" || a.date < w.from || a.date > w.to) continue;
    if (a.date === w.to && timeToMinutes(a.time) + a.duration > w.cutoffMin) continue;
    c++;
  }
  return c;
}

function collectedInWindow(db: DB, w: { from: string; to: string; cutoffMin: number }): number {
  const apptEnd = new Map<ID, number>();
  for (const a of db.appointments) if (a.date === w.to) apptEnd.set(a.id, timeToMinutes(a.time) + a.duration);
  let s = 0;
  for (const p of db.payments) {
    if (p.date < w.from || p.date > w.to) continue;
    if (p.date === w.to) {
      const end = p.appointmentId ? apptEnd.get(p.appointmentId) : undefined;
      const paidMin = p.paidAt ? new Date(p.paidAt).getHours() * 60 + new Date(p.paidAt).getMinutes() : undefined;
      const minute = end ?? paidMin;
      if (minute !== undefined && minute > w.cutoffMin) continue;
    }
    s += collectedOf(p);
  }
  return s;
}

export function getKpis(db: DB, now: Date = new Date()): Record<KpiKey, Kpi> {
  const nowMs = now.getTime();
  const today = todayISO(now);
  const monthStart = todayISO(new Date(now.getFullYear(), now.getMonth(), 1));
  const prevWin = sameWindowLastMonth(now);

  // totalPatients: spark = cumulative count at the end of each of the last 10 weeks
  const regTimes = db.patients.map((p) => ts(p.registeredAt));
  const countRegBefore = (ms: number): number => regTimes.filter((t) => t <= ms).length;
  const patientsSpark: number[] = [];
  for (let i = 9; i >= 0; i--) patientsSpark.push(countRegBefore(nowMs - i * 7 * DAY_MS));
  const totalPatients = kpi(db.patients.length, countRegBefore(nowMs - 30 * DAY_MS), patientsSpark);

  // newEnquiries: last 7 days vs the 7 before; spark = daily, last 10 days
  const leadTimes = db.leads.map((l) => ts(l.createdAt));
  const leadsIn = (from: number, to: number): number => leadTimes.filter((t) => t > from && t <= to).length;
  const enquirySpark: number[] = [];
  for (let i = 9; i >= 0; i--) {
    const day = addDaysISO(today, -i);
    enquirySpark.push(db.leads.filter((l) => isoToLocalDate(l.createdAt) === day).length);
  }
  const newEnquiries = kpi(
    leadsIn(nowMs - 7 * DAY_MS, nowMs),
    leadsIn(nowMs - 14 * DAY_MS, nowMs - 7 * DAY_MS),
    enquirySpark,
  );

  // todaysConsultations: today excl. cancelled vs same weekday last week; spark = last 10 clinic days
  const dayCount = (day: string): number =>
    db.appointments.filter((a) => a.date === day && a.status !== "Cancelled").length;
  const todaySpark: number[] = [];
  for (let i = 0, day = today; todaySpark.length < 10 && i < 30; i++, day = addDaysISO(day, -1)) {
    if (clinicHoursFor(day)) todaySpark.unshift(dayCount(day));
  }
  const todaysConsultations = kpi(dayCount(today), dayCount(addDaysISO(today, -7)), todaySpark);

  // upcomingAppointments: Scheduled/Confirmed starting within the next 7 days vs the 7 after
  const upcomingIn = (from: number, to: number): number =>
    db.appointments.filter((a) => {
      if (a.status !== "Scheduled" && a.status !== "Confirmed") return false;
      const s = apptStartMs(a);
      return s > from && s <= to;
    }).length;
  const upcomingSpark: number[] = [];
  for (let i = 0; i < 10; i++) {
    const day = addDaysISO(today, i);
    upcomingSpark.push(
      db.appointments.filter(
        (a) => a.date === day && (a.status === "Scheduled" || a.status === "Confirmed") && apptStartMs(a) > nowMs,
      ).length,
    );
  }
  const upcomingAppointments = kpi(
    upcomingIn(nowMs, nowMs + 7 * DAY_MS),
    upcomingIn(nowMs + 7 * DAY_MS, nowMs + 14 * DAY_MS),
    upcomingSpark,
  );

  // rolling 30-day windows (oldest → newest) for completed + revenue sparks
  const windows: Array<{ from: string; to: string }> = [];
  for (let i = 7; i >= 0; i--) {
    windows.push({ from: addDaysISO(today, -30 * (i + 1) + 1), to: addDaysISO(today, -30 * i) });
  }

  const completedConsultations = kpi(
    countCompletedBetween(db.appointments, monthStart, today),
    completedInWindow(db, prevWin),
    windows.map((w) => countCompletedBetween(db.appointments, w.from, w.to)),
  );

  const monthlyRevenue = kpi(
    sumPaidBetween(db.payments, monthStart, today),
    collectedInWindow(db, prevWin),
    windows.map((w) => sumPaidBetween(db.payments, w.from, w.to)),
  );

  const pendingNow = db.payments.reduce((s, p) => s + outstandingOf(p), 0);
  const pendingSpark: number[] = [];
  for (let i = 9; i >= 1; i--) pendingSpark.push(outstandingAt(db.payments, nowMs - i * 7 * DAY_MS));
  pendingSpark.push(pendingNow);
  const pendingPayments = kpi(pendingNow, outstandingAt(db.payments, nowMs - 30 * DAY_MS), pendingSpark);

  // matured cohort: leads created 14–104 days ago (recent, still-in-progress enquiries excluded)
  const MATURE = 14 * DAY_MS;
  const COHORT = 90 * DAY_MS;
  const conversionSpark: number[] = [];
  for (let i = 9; i >= 0; i--) {
    const end = nowMs - MATURE - i * 7 * DAY_MS;
    conversionSpark.push(conversionBetween(db.leads, end - COHORT, end));
  }
  const conversionRate = kpi(
    conversionBetween(db.leads, nowMs - MATURE - COHORT, nowMs - MATURE),
    conversionBetween(db.leads, nowMs - MATURE - 2 * COHORT, nowMs - MATURE - COHORT),
    conversionSpark,
  );

  return {
    totalPatients,
    newEnquiries,
    todaysConsultations,
    upcomingAppointments,
    completedConsultations,
    monthlyRevenue,
    pendingPayments,
    conversionRate,
  };
}

/* ------------------------------------------------------ monthly series */

export interface MonthPoint {
  key: string; // "YYYY-MM"
  label: string; // "Jun"
  revenue: number; // collected (by invoice date), refunds excluded
  billed: number;
  outstanding: number;
  consultations: number; // non-cancelled appointments (incl. no-shows)
  completed: number;
  cancelled: number;
  noShow: number;
  newPatients: number;
  returningPatients: number; // distinct patients with a completed appt that month who had an earlier completed appt
  leads: number;
  converted: number; // leads created that month that are now Converted
}

export function monthlySeries(db: DB, months = 8, now: Date = new Date()): MonthPoint[] {
  const points: MonthPoint[] = [];
  const index = new Map<string, MonthPoint>();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const p: MonthPoint = {
      key: monthKey(d),
      label: MONTH_LABELS[d.getMonth()],
      revenue: 0,
      billed: 0,
      outstanding: 0,
      consultations: 0,
      completed: 0,
      cancelled: 0,
      noShow: 0,
      newPatients: 0,
      returningPatients: 0,
      leads: 0,
      converted: 0,
    };
    points.push(p);
    index.set(p.key, p);
  }

  for (const pay of db.payments) {
    const p = index.get(pay.date.slice(0, 7));
    if (!p) continue;
    p.revenue += collectedOf(pay);
    p.billed += billedOf(pay);
    p.outstanding += outstandingOf(pay);
  }

  // first completed date per patient, to tell returning from first-time visits
  const completedSorted = db.appointments
    .filter((a) => a.status === "Completed" && a.patientId)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const firstCompleted = new Map<ID, string>();
  for (const a of completedSorted) {
    if (a.patientId && !firstCompleted.has(a.patientId)) firstCompleted.set(a.patientId, a.date);
  }
  const returningSets = new Map<string, Set<ID>>();

  for (const a of db.appointments) {
    const p = index.get(a.date.slice(0, 7));
    if (!p) continue;
    if (a.status === "Cancelled") p.cancelled++;
    else p.consultations++;
    if (a.status === "No-show") p.noShow++;
    if (a.status === "Completed") {
      p.completed++;
      const first = a.patientId ? firstCompleted.get(a.patientId) : undefined;
      if (a.patientId && first && first < a.date) {
        let set = returningSets.get(p.key);
        if (!set) {
          set = new Set<ID>();
          returningSets.set(p.key, set);
        }
        set.add(a.patientId);
      }
    }
  }
  for (const [key, set] of returningSets) {
    const p = index.get(key);
    if (p) p.returningPatients = set.size;
  }

  for (const pt of db.patients) {
    const p = index.get(monthKey(new Date(pt.registeredAt)));
    if (p) p.newPatients++;
  }
  for (const l of db.leads) {
    const p = index.get(monthKey(new Date(l.createdAt)));
    if (!p) continue;
    p.leads++;
    if (l.status === "Converted") p.converted++;
  }
  return points;
}

/* ------------------------------------------------ distribution & funnels */

export interface TreatmentStat {
  service: Service;
  category: ServiceCategory;
  patients: number; // distinct
  appointments: number;
  revenue: number;
}

/** Based on COMPLETED appointments; revenue = collected on their linked payments. Only services with ≥1 appointment. */
export function treatmentDistribution(db: DB): TreatmentStat[] {
  const paidByAppt = new Map<ID, number>();
  for (const p of db.payments) {
    if (p.appointmentId) paidByAppt.set(p.appointmentId, (paidByAppt.get(p.appointmentId) ?? 0) + collectedOf(p));
  }
  const map = new Map<Service, { patients: Set<string>; appointments: number; revenue: number }>();
  for (const a of db.appointments) {
    if (a.status !== "Completed") continue;
    let s = map.get(a.treatment);
    if (!s) {
      s = { patients: new Set<string>(), appointments: 0, revenue: 0 };
      map.set(a.treatment, s);
    }
    s.patients.add(a.patientId ?? `phone:${a.phone}`);
    s.appointments++;
    s.revenue += paidByAppt.get(a.id) ?? 0;
  }
  return [...map.entries()]
    .map(([service, s]) => ({
      service,
      category: SERVICE_CATEGORY[service],
      patients: s.patients.size,
      appointments: s.appointments,
      revenue: s.revenue,
    }))
    .sort((a, b) => b.patients - a.patients || b.revenue - a.revenue);
}

export type FunnelStage = "Enquiries" | "Contacted" | "Booked" | "Converted";

function leadsWithinDays(db: DB, days: number, now: Date = new Date()): Lead[] {
  const from = now.getTime() - days * DAY_MS;
  return db.leads.filter((l) => ts(l.createdAt) > from);
}

function hadContact(l: Lead): boolean {
  return Boolean(l.lastContactedAt) || l.notes.some((n) => n.kind === "call" || n.kind === "whatsapp" || n.kind === "email");
}

/** Cumulative funnel for leads created in the last `days` days. */
export function leadFunnel(db: DB, days = 90, now: Date = new Date()): Array<{ stage: FunnelStage; count: number }> {
  let enquiries = 0;
  let contacted = 0;
  let booked = 0;
  let converted = 0;
  for (const l of leadsWithinDays(db, days, now)) {
    enquiries++;
    switch (l.status) {
      case "Converted":
        converted++;
        booked++;
        contacted++;
        break;
      case "Booked":
        booked++;
        contacted++;
        break;
      case "Contacted":
      case "Follow-up":
        contacted++;
        break;
      case "Lost":
        if (hadContact(l)) contacted++;
        break;
      case "New":
        break;
    }
  }
  return [
    { stage: "Enquiries", count: enquiries },
    { stage: "Contacted", count: contacted },
    { stage: "Booked", count: booked },
    { stage: "Converted", count: converted },
  ];
}

/** All sources (zero counts included), sorted by count desc. */
export function leadsBySource(
  db: DB,
  days = 90,
  now: Date = new Date(),
): Array<{ source: LeadSource; count: number; converted: number }> {
  const rows = LEAD_SOURCES.map((source) => ({ source, count: 0, converted: 0 }));
  const idx = new Map<LeadSource, (typeof rows)[number]>(rows.map((r) => [r.source, r]));
  for (const l of leadsWithinDays(db, days, now)) {
    const r = idx.get(l.source);
    if (!r) continue;
    r.count++;
    if (l.status === "Converted") r.converted++;
  }
  return rows.sort((a, b) => b.count - a.count);
}

/** Collected amount by method for payments invoiced in the last `days` days (refunds excluded). All methods, desc. */
export function paymentMethodSplit(
  db: DB,
  days = 30,
  now: Date = new Date(),
): Array<{ method: PaymentMethod; amount: number }> {
  const from = addDaysISO(todayISO(now), -(days - 1));
  const to = todayISO(now);
  const rows = PAYMENT_METHODS.map((method) => ({ method, amount: 0 }));
  const idx = new Map<PaymentMethod, (typeof rows)[number]>(rows.map((r) => [r.method, r]));
  for (const p of db.payments) {
    if (!p.method || p.date < from || p.date > to) continue;
    const r = idx.get(p.method);
    if (r) r.amount += collectedOf(p);
  }
  return rows.sort((a, b) => b.amount - a.amount);
}

/** Non-cancelled appointments in the last `days` days (up to today) per dermatologist, with collected revenue. */
export function dermatologistLoad(
  db: DB,
  days = 30,
  now: Date = new Date(),
): Array<{ dermatologist: Dermatologist; appointments: number; revenue: number }> {
  const from = addDaysISO(todayISO(now), -(days - 1));
  const to = todayISO(now);
  const paidByAppt = new Map<ID, number>();
  for (const p of db.payments) {
    if (p.appointmentId) paidByAppt.set(p.appointmentId, (paidByAppt.get(p.appointmentId) ?? 0) + collectedOf(p));
  }
  return db.dermatologists.map((dermatologist) => {
    let appointments = 0;
    let revenue = 0;
    for (const a of db.appointments) {
      if (a.dermatologistId !== dermatologist.id || a.date < from || a.date > to || a.status === "Cancelled") continue;
      appointments++;
      revenue += paidByAppt.get(a.id) ?? 0;
    }
    return { dermatologist, appointments, revenue };
  });
}

/* ------------------------------------------------------------ schedules */

const byDateTime = (a: Appointment, b: Appointment): number => (a.date + a.time).localeCompare(b.date + b.time);

/** Scheduled/Confirmed appointments starting after now, soonest first. */
export function upcomingAppointments(db: DB, limit = 6, now: Date = new Date()): Appointment[] {
  const nowMs = now.getTime();
  return db.appointments
    .filter((a) => (a.status === "Scheduled" || a.status === "Confirmed") && apptStartMs(a) >= nowMs)
    .sort(byDateTime)
    .slice(0, limit);
}

/** All of today's appointments (every status), by time. */
export function todaysSchedule(db: DB, now: Date = new Date()): Appointment[] {
  const today = todayISO(now);
  return db.appointments.filter((a) => a.date === today).sort(byDateTime);
}

/** Appointments on a given date (every status), by time. */
export function appointmentsOn(db: DB, dateISO: string): Appointment[] {
  return db.appointments.filter((a) => a.date === dateISO).sort(byDateTime);
}

/* ------------------------------------------------------------ patients */

export interface PatientStats {
  appointments: Appointment[]; // newest first
  payments: Payment[]; // newest first
  visits: number; // completed
  totalBilled: number;
  totalPaid: number;
  outstanding: number;
  lastConsultation?: string; // YYYY-MM-DD
  nextAppointment?: Appointment;
}

export function getPatientStats(db: DB, patientId: ID, now: Date = new Date()): PatientStats {
  const appointments = db.appointments.filter((a) => a.patientId === patientId).sort((a, b) => byDateTime(b, a));
  const payments = db.payments
    .filter((p) => p.patientId === patientId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.invoiceNo.localeCompare(a.invoiceNo));
  const completed = appointments.filter((a) => a.status === "Completed");
  const nowMs = now.getTime();
  const next = appointments
    .filter((a) => (a.status === "Scheduled" || a.status === "Confirmed") && apptStartMs(a) >= nowMs)
    .sort(byDateTime)[0];
  return {
    appointments,
    payments,
    visits: completed.length,
    totalBilled: payments.reduce((s, p) => s + billedOf(p), 0),
    totalPaid: payments.reduce((s, p) => s + collectedOf(p), 0),
    outstanding: payments.reduce((s, p) => s + outstandingOf(p), 0),
    lastConsultation: completed[0]?.date,
    nextAppointment: next,
  };
}

/* -------------------------------------------------------------- search */

export interface SearchResults {
  leads: Lead[];
  patients: Patient[];
  appointments: Appointment[];
}

export function searchAll(db: DB, q: string, max = 5): SearchResults {
  const needle = q.trim().toLowerCase();
  if (!needle) return { leads: [], patients: [], appointments: [] };
  const digits = needle.replace(/\D/g, "");
  const phoneHit = (phone: string): boolean => digits.length >= 3 && phone.includes(digits);
  const textHit = (...fields: Array<string | undefined>): boolean =>
    fields.some((f) => f !== undefined && f.toLowerCase().includes(needle));

  const leads: Lead[] = [];
  for (const l of db.leads) {
    if (leads.length >= max) break;
    if (textHit(l.name, l.id, l.email, l.concern, l.websiteRef) || phoneHit(l.phone)) leads.push(l);
  }
  const patients: Patient[] = [];
  for (const p of db.patients) {
    if (patients.length >= max) break;
    if (textHit(p.name, p.id, p.email, p.concern) || phoneHit(p.phone)) patients.push(p);
  }
  const appointments = db.appointments
    .filter((a) => textHit(a.patientName, a.id, a.treatment, a.type) || phoneHit(a.phone))
    .sort((a, b) => byDateTime(b, a))
    .slice(0, max);
  return { leads, patients, appointments };
}
