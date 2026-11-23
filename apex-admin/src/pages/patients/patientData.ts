import { SERVICE_CATEGORY, type Appointment, type DB, type ID, type Patient, type ServiceCategory } from "@/types";
import { billedOf, monthlySeries, outstandingOf, pctChange, toDateTime, todayISO } from "@/data/selectors";

/** One directory row: a patient plus the derived numbers the table needs (single pass over db). */
export interface PatientRow {
  patient: Patient;
  category: ServiceCategory;
  visits: number;
  lastConsultation?: string; // YYYY-MM-DD
  next?: Appointment;
  outstanding: number;
  billed: number;
}

interface Agg {
  visits: number;
  last?: string;
  next?: Appointment;
  outstanding: number;
  billed: number;
}

export function buildPatientRows(db: DB, now: Date = new Date()): PatientRow[] {
  const nowMs = now.getTime();
  const agg = new Map<ID, Agg>();
  const get = (id: ID): Agg => {
    let a = agg.get(id);
    if (!a) {
      a = { visits: 0, outstanding: 0, billed: 0 };
      agg.set(id, a);
    }
    return a;
  };
  for (const a of db.appointments) {
    if (!a.patientId) continue;
    const s = get(a.patientId);
    if (a.status === "Completed") {
      s.visits++;
      if (!s.last || a.date > s.last) s.last = a.date;
    } else if ((a.status === "Scheduled" || a.status === "Confirmed") && toDateTime(a.date, a.time).getTime() >= nowMs) {
      if (!s.next || a.date + a.time < s.next.date + s.next.time) s.next = a;
    }
  }
  for (const p of db.payments) {
    if (!p.patientId) continue;
    const s = get(p.patientId);
    s.outstanding += outstandingOf(p);
    s.billed += billedOf(p);
  }
  return db.patients.map((patient) => {
    const s = agg.get(patient.id);
    return {
      patient,
      category: SERVICE_CATEGORY[patient.concern] ?? "Skin",
      visits: s?.visits ?? 0,
      lastConsultation: s?.last,
      next: s?.next,
      outstanding: s?.outstanding ?? 0,
      billed: s?.billed ?? 0,
    };
  });
}

export type PatientSort = "lastVisit" | "visits" | "newest" | "name" | "outstanding";

export const SORT_OPTIONS: { value: PatientSort; label: string }[] = [
  { value: "lastVisit", label: "Last visit" },
  { value: "visits", label: "Most visits" },
  { value: "newest", label: "Newest" },
  { value: "name", label: "Name" },
  { value: "outstanding", label: "Outstanding" },
];

export function sortRows(rows: PatientRow[], sort: PatientSort): PatientRow[] {
  const out = [...rows];
  switch (sort) {
    case "lastVisit":
      return out.sort((a, b) => (b.lastConsultation ?? "").localeCompare(a.lastConsultation ?? "") || b.patient.registeredAt.localeCompare(a.patient.registeredAt));
    case "visits":
      return out.sort((a, b) => b.visits - a.visits || a.patient.name.localeCompare(b.patient.name));
    case "newest":
      return out.sort((a, b) => b.patient.registeredAt.localeCompare(a.patient.registeredAt));
    case "name":
      return out.sort((a, b) => a.patient.name.localeCompare(b.patient.name));
    case "outstanding":
      return out.sort((a, b) => b.outstanding - a.outstanding || a.patient.name.localeCompare(b.patient.name));
  }
}

export function matchesQuery(p: Patient, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const digits = needle.replace(/\D/g, "");
  if (digits.length >= 3 && p.phone.includes(digits)) return true;
  return [p.name, p.id, p.email].some((f) => f !== undefined && f.toLowerCase().includes(needle));
}

/* ---------------------------------------------------------- summary strip */

export interface PatientSummary {
  total: number;
  totalChange: number | null;
  totalSpark: number[];
  newThisMonth: number;
  newChange: number | null;
  newSpark: number[];
  returningRate: number; // %
  returningSpark: number[];
  avgVisits: number;
}

export function patientSummary(db: DB, rows: PatientRow[], now: Date = new Date()): PatientSummary {
  const series = monthlySeries(db, 8, now);
  const monthStart = todayISO(new Date(now.getFullYear(), now.getMonth(), 1));
  const today = todayISO(now);
  const prevStart = todayISO(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const prevLastDay = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
  const prevEnd = todayISO(new Date(now.getFullYear(), now.getMonth() - 1, Math.min(now.getDate(), prevLastDay)));

  let newThisMonth = 0;
  let newPrev = 0;
  for (const p of db.patients) {
    const d = todayISO(new Date(p.registeredAt));
    if (d >= monthStart && d <= today) newThisMonth++;
    else if (d >= prevStart && d <= prevEnd) newPrev++;
  }

  // cumulative registered patients at the end of each month in the series
  const regDates = db.patients.map((p) => todayISO(new Date(p.registeredAt)));
  const totalSpark = series.map((m) => regDates.filter((d) => d.slice(0, 7) <= m.key).length);
  const monthAgo = todayISO(new Date(now.getTime() - 30 * 86_400_000));
  const totalPrev = regDates.filter((d) => d <= monthAgo).length;

  const withVisit = rows.filter((r) => r.visits >= 1).length;
  const returning = rows.filter((r) => r.visits >= 2).length;
  const totalVisits = rows.reduce((s, r) => s + r.visits, 0);

  return {
    total: db.patients.length,
    totalChange: pctChange(db.patients.length, totalPrev),
    totalSpark,
    newThisMonth,
    newChange: pctChange(newThisMonth, newPrev),
    newSpark: series.map((m) => m.newPatients),
    returningRate: withVisit ? (returning / withVisit) * 100 : 0,
    returningSpark: series.map((m) => (m.completed ? (m.returningPatients / m.completed) * 100 : 0)),
    avgVisits: db.patients.length ? totalVisits / db.patients.length : 0,
  };
}

/** "28 · Female" */
export function ageGender(p: Pick<Patient, "age" | "gender">): string {
  const parts = [p.age ? `${p.age} yrs` : undefined, p.gender].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}
