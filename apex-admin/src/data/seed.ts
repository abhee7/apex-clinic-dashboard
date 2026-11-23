/* =====================================================================
   Deterministic demo data, generated RELATIVE TO TODAY so the dashboard
   always looks current. Same `now` → identical DB.
   All people are fictional: phones "90000xxxxx", emails @example.com.
   ===================================================================== */
import {
  APPOINTMENT_DURATION,
  SERVICE_CATEGORY,
  SERVICE_PRICE,
  type Activity,
  type Appointment,
  type AppointmentStatus,
  type AppointmentType,
  type ClinicSettings,
  type DB,
  type Dermatologist,
  type Gender,
  type Lead,
  type LeadNote,
  type LeadSource,
  type LeadStatus,
  type NoteKind,
  type Patient,
  type Payment,
  type PaymentMethod,
  type PaymentStatus,
  type PreferredTime,
  type Service,
} from "../types";
import { createRng, type Rng } from "./rng";
import { addDaysISO, clinicHoursFor, daysBetween, formatINR, formatTime12, minutesToTime, toDate, toDateTime, todayISO } from "./selectors";

const DAY_MS = 86_400_000;
const MIN_MS = 60_000;
const SEED = 0x5eed_a9e7;

/* ------------------------------------------------------------ fixtures */

export const SEED_DERMATOLOGISTS: Dermatologist[] = [
  { id: "DR-1", name: "Dr Prernaa Suryataley", title: "Consultant Dermatologist", initials: "PS", tone: "teal" },
  { id: "DR-2", name: "Dr Kavya Menon", title: "Associate Dermatologist", initials: "KM", tone: "sage" },
  { id: "DR-3", name: "Dr Arjun Rao", title: "Cosmetic Dermatologist", initials: "AR", tone: "champagne" },
];

export function defaultSettings(): ClinicSettings {
  return {
    clinicName: "APEX Speciality Clinic",
    tagline: "Dermatology · Hair · Aesthetics",
    phone: "+91 84079 85261",
    email: "hello@apexclinic.example",
    address: "1st Floor, Plot 51, Swami Vivekanand Road, Bibwewadi",
    city: "Pune 411037",
    hours: "Mon–Fri 12–9 PM · Sat 11 AM–9 PM · Sun closed",
    consultationFee: 500,
    adminName: "Dr Prernaa Suryataley",
    adminRole: "Clinic Owner",
    adminEmail: "admin@apexclinic.example",
    notifications: { newLead: true, appointmentReminders: true, paymentReceipts: true, dailySummary: false },
  };
}

interface NameGroup {
  weight: number;
  female: readonly string[];
  male: readonly string[];
  surnames: readonly string[];
}

const NAME_GROUPS: readonly NameGroup[] = [
  {
    weight: 40, // Marathi
    female: ["Sneha", "Ananya", "Neha", "Tanvi", "Rutuja", "Gauri", "Mrunal", "Janhavi", "Sakshi", "Pallavi", "Apurva", "Shruti", "Aditi", "Swati", "Komal", "Manasi", "Prajakta"],
    male: ["Aditya", "Rohan", "Omkar", "Pranav", "Aniket", "Tejas", "Hrishikesh", "Sachin", "Yash", "Chinmay", "Saurabh"],
    surnames: ["Patil", "Kulkarni", "Deshpande", "Joshi", "Bhosale", "Gokhale", "Pawar", "Jadhav", "Kale", "Deshmukh", "Chavan", "Shinde", "Sawant", "Apte", "Ranade", "Chitale", "Gadgil", "Karve"],
  },
  {
    weight: 18, // Gujarati / Marwari
    female: ["Riya", "Pooja", "Hetal", "Dhruvi", "Krupa", "Khushi", "Nidhi", "Bhavna", "Isha", "Jinal"],
    male: ["Kabir", "Siddharth", "Harsh", "Parth", "Jay", "Kunal", "Dhaval", "Mihir"],
    surnames: ["Shah", "Mehta", "Jain", "Agarwal", "Patel", "Desai", "Thakkar", "Parekh", "Trivedi", "Doshi"],
  },
  {
    weight: 15, // South Indian
    female: ["Meera", "Ishita", "Divya", "Lakshmi", "Revathi", "Keerthi", "Aishwarya", "Deepa", "Anjali", "Shalini"],
    male: ["Varun", "Vivek", "Vikram", "Rahul", "Karthik", "Nikhil", "Pradeep"],
    surnames: ["Iyer", "Nair", "Pillai", "Reddy", "Kamath", "Hegde", "Krishnan", "Srinivasan", "Shetty", "Naidu"],
  },
  {
    weight: 14, // North Indian
    female: ["Simran", "Harleen", "Priya", "Shreya", "Nikita", "Radhika", "Tanya", "Muskan"],
    male: ["Gaurav", "Manish", "Akash", "Ritesh", "Karan", "Sahil", "Rajat"],
    surnames: ["Sharma", "Verma", "Gupta", "Kapoor", "Malhotra", "Singh", "Sethi", "Arora", "Bajaj"],
  },
  {
    weight: 10, // Muslim
    female: ["Zoya", "Ayesha", "Sana", "Fatima", "Alisha", "Mehreen", "Nazia"],
    male: ["Farhan", "Imran", "Sameer", "Arif", "Faizan", "Salman"],
    surnames: ["Shaikh", "Khan", "Qureshi", "Sayyed", "Ansari", "Inamdar", "Mulla"],
  },
  {
    weight: 3, // Bengali
    female: ["Ankita", "Moumita", "Rimjhim"],
    male: ["Sourav", "Abhishek", "Arnab"],
    surnames: ["Mukherjee", "Banerjee", "Bose", "Das", "Chatterjee"],
  },
];

const FEATURED: ReadonlyArray<readonly [string, string, Gender]> = [
  ["Sneha", "Patil", "Female"],
  ["Riya", "Shah", "Female"],
  ["Aditya", "Kulkarni", "Male"],
  ["Meera", "Iyer", "Female"],
  ["Farhan", "Shaikh", "Male"],
  ["Ananya", "Deshpande", "Female"],
  ["Kabir", "Mehta", "Male"],
  ["Pooja", "Joshi", "Female"],
  ["Neha", "Bhosale", "Female"],
  ["Rohan", "Gokhale", "Male"],
  ["Ishita", "Nair", "Female"],
  ["Siddharth", "Jain", "Male"],
  ["Tanvi", "Pawar", "Female"],
  ["Zoya", "Khan", "Female"],
  ["Harsh", "Agarwal", "Male"],
];

/** Base concern weights, with per-gender multipliers for men. */
const CONCERN_WEIGHTS: ReadonlyArray<readonly [Service, number, number]> = [
  // service, weight, male multiplier
  ["Acne and Pimple Treatment", 16, 1.1],
  ["Pigmentation Treatment", 13, 0.7],
  ["Hair Fall Consultation", 12, 2.0],
  ["Laser Hair Reduction", 12, 0.45],
  ["Anti-Aging Treatment", 9, 0.6],
  ["Chemical Peels", 9, 0.5],
  ["Acne Scar Treatment", 6, 1.4],
  ["Melasma Treatment", 5, 0.15],
  ["Skin Rejuvenation", 5, 0.5],
  ["Dandruff and Scalp Treatment", 3, 1.5],
  ["Skin Allergy Consultation", 3, 1],
  ["General Skin Consultation", 3, 1],
  ["Eczema and Psoriasis Consultation", 2, 1],
  ["Mole and Wart Consultation", 2, 1.2],
  ["Cosmetic Dermatology", 1, 0.6],
];

/** gap = typical days between visits; active = days a treatment plan runs. */
const PLAN: Record<Service, { gap: readonly [number, number]; active: readonly [number, number] }> = {
  "Acne and Pimple Treatment": { gap: [14, 28], active: [60, 180] },
  "Acne Scar Treatment": { gap: [28, 42], active: [90, 210] },
  "Pigmentation Treatment": { gap: [21, 35], active: [90, 200] },
  "Melasma Treatment": { gap: [21, 35], active: [120, 240] },
  "Hair Fall Consultation": { gap: [28, 45], active: [90, 210] },
  "Dandruff and Scalp Treatment": { gap: [21, 35], active: [30, 90] },
  "Skin Allergy Consultation": { gap: [10, 21], active: [14, 60] },
  "Eczema and Psoriasis Consultation": { gap: [21, 42], active: [60, 200] },
  "Anti-Aging Treatment": { gap: [30, 60], active: [120, 300] },
  "Chemical Peels": { gap: [14, 28], active: [60, 180] },
  "Laser Hair Reduction": { gap: [28, 42], active: [150, 280] },
  "Skin Rejuvenation": { gap: [21, 35], active: [60, 200] },
  "Mole and Wart Consultation": { gap: [14, 21], active: [14, 45] },
  "Cosmetic Dermatology": { gap: [28, 42], active: [60, 200] },
  "General Skin Consultation": { gap: [21, 45], active: [14, 60] },
};

const CROSS_SELL: Partial<Record<Service, readonly Service[]>> = {
  "Acne and Pimple Treatment": ["Acne Scar Treatment", "Chemical Peels"],
  "Pigmentation Treatment": ["Chemical Peels", "Skin Rejuvenation"],
  "Melasma Treatment": ["Chemical Peels", "Pigmentation Treatment"],
  "Hair Fall Consultation": ["Dandruff and Scalp Treatment"],
  "Dandruff and Scalp Treatment": ["Hair Fall Consultation"],
  "Anti-Aging Treatment": ["Skin Rejuvenation", "Cosmetic Dermatology"],
  "Chemical Peels": ["Skin Rejuvenation", "Pigmentation Treatment"],
  "Laser Hair Reduction": ["Skin Rejuvenation"],
  "Skin Rejuvenation": ["Chemical Peels", "Anti-Aging Treatment"],
  "Acne Scar Treatment": ["Chemical Peels"],
};

const LEAD_SOURCE_WEIGHTS: ReadonlyArray<readonly [LeadSource, number]> = [
  ["Website", 30],
  ["Instagram", 20],
  ["WhatsApp", 15],
  ["Walk-in", 12],
  ["Phone", 10],
  ["Referral", 9],
  ["Manual", 4],
];

const SOURCE_NOTE: Record<LeadSource, string> = {
  Website: "Received via website enquiry form",
  Instagram: "Enquiry via Instagram DM",
  WhatsApp: "Enquiry via WhatsApp",
  "Walk-in": "Walk-in enquiry at the front desk",
  Phone: "Incoming call enquiry",
  Referral: "Referred by an existing patient",
  Manual: "Lead added manually",
};

const MESSAGES: Partial<Record<Service, readonly string[]>> = {
  "Laser Hair Reduction": ["How many sessions for underarms?", "Want to know the cost of full arms laser", "Upper lip and chin. How many sessions?"],
  "Acne and Pimple Treatment": ["Pimples on forehead and cheeks for a few months", "Frequent breakouts, would like a consultation"],
  "Acne Scar Treatment": ["Old acne scars on cheeks", "Interested in MNRF for scars"],
  "Pigmentation Treatment": ["Dark spots on cheeks", "Uneven skin tone after a beach holiday"],
  "Melasma Treatment": ["Brown patches on cheeks, want a check-up"],
  "Hair Fall Consultation": ["Hair fall since 3 months", "Interested in GFC treatment"],
  "Dandruff and Scalp Treatment": ["Itchy scalp and dandruff"],
  "Anti-Aging Treatment": ["Fine lines around the eyes, enquiry for Botox", "Want to know about skin boosters"],
  "Chemical Peels": ["Enquiry about a chemical peel for dull skin"],
  "Skin Rejuvenation": ["Hydrafacial before a family function", "Looking for a glow facial package"],
  "Skin Allergy Consultation": ["Recurring rash, need an appointment"],
  "Eczema and Psoriasis Consultation": ["Dry itchy patches, want a consultation"],
  "Mole and Wart Consultation": ["Want a mole on the neck checked", "Cost of skin tag removal?"],
  "Cosmetic Dermatology": ["Enquiry about microblading"],
  "General Skin Consultation": ["Want a general skin check-up", "Which treatment is right for oily skin?"],
};

const CONTACT_NOTES: ReadonlyArray<readonly [NoteKind, string]> = [
  ["call", "Called and shared consultation fee and clinic timings"],
  ["call", "Spoke on the phone and explained the treatment process"],
  ["whatsapp", "Shared clinic location and available slots on WhatsApp"],
  ["whatsapp", "Sent treatment details and pricing on WhatsApp"],
  ["call", "Called back, interested and checking dates"],
];
const FOLLOW_UP_NOTES = ["Asked us to call back next week", "Wants to discuss with family before booking", "Will confirm after checking work schedule"];
const LOST_NOTES = ["Chose a clinic closer to home", "Not looking for treatment right now", "Budget concerns, shared package options", "No response after three follow-ups", "Only wanted price information"];
const PATIENT_NOTES = [
  "Prefers evening slots",
  "Sensitive skin — patch test before peels",
  "Prefers WhatsApp reminders",
  "Usually visits on Saturdays",
  "Prefers late slots after work",
  "Student, prefers weekend appointments",
  "Prefers Marathi or Hindi",
  "Asked about package pricing",
  "Likes a reminder call the day before",
];
const PREFERRED: readonly PreferredTime[] = ["11 AM – 1 PM", "1 PM – 4 PM", "4 PM – 7 PM", "7 PM – 9 PM", "Any time"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* -------------------------------------------------------- internal model */

interface PersonT {
  first: string;
  name: string;
  phone: string;
  email?: string;
  gender: Gender;
  age: number;
  concern: Service;
}

interface PatientT {
  person: PersonT;
  kind: "established" | "lead" | "direct";
  source: LeadSource;
  registeredAt: string; // ISO (set during simulation for in-window patients)
  firstVisitDate?: string; // in-window patients
  lead?: LeadT;
  primaryDoc: string;
  gap: number;
  activeUntil: string;
  lastVisit?: string;
  lastVisitMs: number;
  hasUpcoming: boolean;
  notes?: string;
  id: string;
}

interface LeadT {
  person: PersonT;
  source: LeadSource;
  status: LeadStatus;
  createdAt: string; // ISO
  lagDays: number; // converted leads: days between enquiry and first visit
  patient?: PatientT;
  message?: string;
  preferredDate?: string;
  preferredTime?: PreferredTime;
  lostBooking?: "Cancelled" | "No-show";
  booking?: ApptT;
  id: string;
}

interface ApptT {
  patient?: PatientT;
  lead?: LeadT;
  name: string;
  phone: string;
  type: AppointmentType;
  treatment: Service;
  date: string;
  time: string;
  duration: number;
  doc: string;
  fee: number;
  status: AppointmentStatus;
  createdAt: string;
  id: string;
}

/* ------------------------------------------------------------- helpers */

const lower = (s: string): string => s.toLowerCase();
const dayLabel = (iso: string): string => {
  const d = toDate(iso);
  return `${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
};
const isClinicDay = (iso: string): boolean => clinicHoursFor(iso) !== null;
const startMs = (date: string, time: string): number => toDateTime(date, time).getTime();
const at = (ms: number): string => new Date(ms).toISOString();

function nextClinicDay(iso: string): string {
  let d = iso;
  while (!isClinicDay(d)) d = addDaysISO(d, 1);
  return d;
}

function makePeople(rng: Rng, count: number): PersonT[] {
  const usedNames = new Set<string>();
  const usedPhones = new Set<string>();
  const usedEmails = new Set<string>();
  const people: PersonT[] = [];

  // concerns by quota (keeps the mix stable); gender then follows the concern
  const concernQueue: Service[] = rng.shuffle(
    apportion(count, CONCERN_WEIGHTS.map(([, w]) => w)).flatMap((n, i) => Array<Service>(n).fill(CONCERN_WEIGHTS[i][0])),
  );
  const femaleShare = (concern: Service): number => {
    const m = CONCERN_WEIGHTS.find(([s]) => s === concern)?.[2] ?? 1;
    return 0.66 / (0.66 + 0.34 * m);
  };

  const ageFor = (concern: Service): number => {
    switch (concern) {
      case "Acne and Pimple Treatment":
        return rng.int(16, 28);
      case "Acne Scar Treatment":
        return rng.int(19, 32);
      case "Anti-Aging Treatment":
        return rng.int(32, 58);
      case "Melasma Treatment":
        return rng.int(26, 48);
      case "Laser Hair Reduction":
        return rng.int(20, 38);
      case "Hair Fall Consultation":
        return rng.int(20, 45);
      default: {
        const r = rng.next();
        if (r < 0.1) return rng.int(16, 19);
        if (r < 0.85) return rng.int(20, 38);
        return rng.int(39, 62);
      }
    }
  };

  const add = (first: string, last: string, gender: Gender, concern: Service): void => {
    const name = `${first} ${last}`;
    if (usedNames.has(name)) return;
    concernQueue.shift();
    usedNames.add(name);
    let phone = "";
    do phone = `90000${rng.int(10000, 99999)}`;
    while (usedPhones.has(phone));
    usedPhones.add(phone);
    let email: string | undefined;
    if (rng.chance(0.7)) {
      let base = `${lower(first)}.${lower(last)}`;
      if (usedEmails.has(base)) base = `${base}${rng.int(2, 99)}`;
      usedEmails.add(base);
      email = `${base}@example.com`;
    }
    people.push({ first, name, phone, email, gender, age: ageFor(concern), concern });
  };

  const nextConcern = (): Service => concernQueue[0] ?? "General Skin Consultation";
  for (const [f, l, g] of FEATURED) add(f, l, g, nextConcern());
  let guard = 0;
  while (people.length < count && guard++ < 10_000) {
    const concern = nextConcern();
    const group = rng.weighted(NAME_GROUPS.map((g) => [g, g.weight] as const));
    const gender: Gender = rng.chance(femaleShare(concern)) ? "Female" : "Male";
    add(rng.pick(gender === "Female" ? group.female : group.male), rng.pick(group.surnames), gender, concern);
  }
  return rng.shuffle(people);
}

/** Splits `total` into integers proportional to weights (largest remainder). */
function apportion(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0) || 1;
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let rest = total - out.reduce((s, n) => s + n, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    out[i]++;
    rest--;
  }
  return out;
}

const roundTo = (n: number, step: number): number => Math.round(n / step) * step;

/* ================================================================ seed */

export function createSeedDB(now: Date = new Date()): DB {
  const rng = createRng(SEED);
  const nowMs = now.getTime();
  const today = todayISO(now);
  const settings = defaultSettings();

  /* ---------- calendar: 8 previous months + current month ---------- */
  const MONTHS = 9;
  const monthStarts: string[] = [];
  for (let m = 0; m < MONTHS; m++) monthStarts.push(todayISO(new Date(now.getFullYear(), now.getMonth() - (MONTHS - 1) + m, 1)));
  const windowStart = monthStarts[0];

  // historical clinic days per month (strictly before today)
  const monthDays: string[][] = monthStarts.map((start) => {
    const days: string[] = [];
    const s = toDate(start);
    const end = todayISO(new Date(s.getFullYear(), s.getMonth() + 1, 0));
    for (let d = start; d <= end && d < today; d = addDaysISO(d, 1)) if (isClinicDay(d)) days.push(d);
    return days;
  });
  const fullMonthClinicDays = (i: number): number => {
    const s = toDate(monthStarts[i]);
    let n = 0;
    for (let d = new Date(s); d.getMonth() === s.getMonth(); d.setDate(d.getDate() + 1)) if (d.getDay() !== 0) n++;
    return n;
  };
  const GROWTH = 1.088; // visit volume growth per month (~5/day → ~9/day over 8 months)
  const monthWeight = monthDays.map((days, i) => Math.pow(GROWTH, i) * (days.length / Math.max(1, fullMonthClinicDays(i))));

  /* ---------- people & roles ---------- */
  const N_ESTABLISHED = 75; // registered before the window
  const N_DIRECT = 25; // walk-ins registered without a lead record
  const N_LEADS = 320;
  const people = makePeople(rng, N_ESTABLISHED + N_DIRECT + N_LEADS);
  let cursor = 0;
  const takePerson = (): PersonT => people[cursor++];
  const dayNumCache = new Map<string, number>();
  /** Cached local day number (fast daysBetween for the hot scheduling loops). */
  const dayNum = (iso: string): number => {
    let v = dayNumCache.get(iso);
    if (v === undefined) {
      v = Math.round(toDate(iso).getTime() / DAY_MS);
      dayNumCache.set(iso, v);
    }
    return v;
  };
  const monthsSince = (iso: string): number => (dayNum(iso) - dayNum(windowStart)) / 30.4;
  const nowMin = now.getHours() * 60 + now.getMinutes();

  // lead sources by quota so the source mix matches the target weights
  const sourceQueue: LeadSource[] = rng.shuffle(
    apportion(N_LEADS, LEAD_SOURCE_WEIGHTS.map(([, w]) => w)).flatMap((n, i) => Array<LeadSource>(n).fill(LEAD_SOURCE_WEIGHTS[i][0])),
  );
  const takeSource = (): LeadSource => sourceQueue.pop() ?? rng.weighted(LEAD_SOURCE_WEIGHTS);

  const primaryDocFor = (concern: Service): string => {
    const cat = SERVICE_CATEGORY[concern];
    if (cat === "Cosmetic" || cat === "Laser") return rng.weighted([["DR-3", 56], ["DR-1", 38], ["DR-2", 6]] as const);
    return rng.weighted([["DR-1", 68], ["DR-2", 30], ["DR-3", 2]] as const);
  };
  const newPatientT = (person: PersonT, kind: PatientT["kind"], source: LeadSource): PatientT => {
    const plan = PLAN[person.concern];
    return {
      person,
      kind,
      source,
      registeredAt: "",
      primaryDoc: primaryDocFor(person.concern),
      gap: rng.int(plan.gap[0], plan.gap[1]),
      activeUntil: "",
      lastVisitMs: 0,
      hasUpcoming: false,
      notes: rng.chance(0.35) ? rng.pick(PATIENT_NOTES) : undefined,
      id: "",
    };
  };
  const planEnd = (person: PersonT, from: string): string => {
    const plan = PLAN[person.concern];
    return rng.chance(0.15) ? addDaysISO(from, rng.int(20, 40)) : addDaysISO(from, rng.int(plan.active[0], plan.active[1]));
  };

  const patients: PatientT[] = [];
  const leads: LeadT[] = [];
  const randomTimeOn = (iso: string, fromMin: number, toMin: number): number =>
    toDate(iso).getTime() + roundTo(rng.int(fromMin, toMin), 5) * MIN_MS;

  // established patients (registered before the window)
  for (let i = 0; i < N_ESTABLISHED; i++) {
    const person = takePerson();
    const p = newPatientT(person, "established", rng.weighted([["Walk-in", 40], ["Referral", 35], ["Phone", 25]] as const));
    p.registeredAt = at(randomTimeOn(addDaysISO(windowStart, -rng.int(30, 200)), 12 * 60, 20 * 60));
    p.lastVisit = addDaysISO(windowStart, -rng.int(3, 35));
    p.lastVisitMs = toDate(p.lastVisit).getTime();
    p.activeUntil = addDaysISO(windowStart, rng.int(60, 420));
    patients.push(p);
  }

  // direct walk-in patients: first visits spread over the window with growth
  const perMonthDirect = apportion(N_DIRECT, monthWeight);
  perMonthDirect.forEach((n, i) => {
    const days = monthDays[i];
    for (let k = 0; k < n && days.length; k++) {
      const person = takePerson();
      const p = newPatientT(person, "direct", rng.chance(0.6) ? "Walk-in" : "Referral");
      p.firstVisitDate = rng.pick(days);
      p.activeUntil = planEnd(person, p.firstVisitDate);
      patients.push(p);
    }
  });

  /* ---------- lead arrivals: ~8%/month growth, deterministic daily split ---------- */
  const arrivalDays: string[] = [];
  for (let d = windowStart; d <= today; d = addDaysISO(d, 1)) arrivalDays.push(d);
  const todayFrac = Math.max(0, Math.min(1, (nowMin - 8 * 60 - 20) / (14 * 60)));
  const arrivalWeights = arrivalDays.map((d) => {
    const wd = toDate(d).getDay();
    let w = Math.pow(1.08, monthsSince(d)) * (wd === 0 ? 0.6 : wd === 6 ? 1.1 : 1) * (0.85 + rng.next() * 0.3);
    if (daysBetween(d, today) <= 6) w *= 1.1;
    if (d === today) w *= todayFrac;
    return w;
  });
  const arrivals: number[] = [];
  apportion(N_LEADS, arrivalWeights).forEach((n, i) => {
    const d = arrivalDays[i];
    for (let k = 0; k < n; k++) {
      arrivals.push(d === today ? toDate(d).getTime() + (8 * 60 + rng.next() * Math.max(0, nowMin - 20 - 8 * 60)) * MIN_MS : randomTimeOn(d, 8 * 60, 22 * 60));
    }
  });
  // keep "new enquiries, last 7 days" modestly ahead of the 7 days before (+5–20%)
  {
    const recentWin = (ms: number): boolean => ms > nowMs - 7 * DAY_MS && ms <= nowMs;
    const prevWin = (ms: number): boolean => ms > nowMs - 14 * DAY_MS && ms <= nowMs - 7 * DAY_MS;
    for (let guard = 0; guard < 30; guard++) {
      const r = arrivals.filter(recentWin).length;
      const p = arrivals.filter(prevWin).length;
      if (r < p + Math.max(1, Math.ceil(p * 0.05))) {
        const i = arrivals.findIndex(prevWin);
        if (i < 0) break;
        arrivals[i] = Math.min(arrivals[i] + 7 * DAY_MS, nowMs - 20 * MIN_MS);
      } else if (r > Math.floor(p * 1.2) && r > p + 1) {
        const i = arrivals.findIndex(recentWin);
        if (i < 0) break;
        arrivals[i] -= 7 * DAY_MS;
      } else break;
    }
  }
  arrivals.sort((a, b) => a - b);

  /* ---------- lead status by age (low-discrepancy allocation) ----------
     Matured leads (28+ days) convert at ~38–43%, slowly improving over time. */
  const STATUSES: readonly LeadStatus[] = ["New", "Contacted", "Follow-up", "Booked", "Converted", "Lost"];
  const statusProbs = (age: number): readonly number[] => {
    if (age <= 1) return [1, 0, 0, 0, 0, 0];
    if (age <= 6) return [0.65, 0.2, 0.05, 0.1, 0, 0];
    if (age <= 13) return [0.08, 0.17, 0.2, 0.2, 0.27, 0.08];
    if (age <= 27) return [0, 0.04, 0.12, 0.04, 0.42, 0.38];
    const pc = 0.38 + 0.05 * Math.max(0, 1 - age / 240);
    return [0, 0, 0, 0, pc, 1 - pc];
  };
  const acc = STATUSES.map(() => 0);
  const given = STATUSES.map(() => 0);
  const assigned: LeadStatus[] = arrivals.map((ms) => {
    const probs = statusProbs(daysBetween(todayISO(new Date(ms)), today));
    let best = -1;
    for (let s = 0; s < STATUSES.length; s++) {
      acc[s] += probs[s];
      if (probs[s] > 0 && (best < 0 || acc[s] - given[s] > acc[best] - given[best])) best = s;
    }
    given[best]++;
    return STATUSES[best];
  });
  // at least 9 New leads (the most recent open ones)
  for (let i = assigned.length - 1, nNew = assigned.filter((s) => s === "New").length; i >= 0 && nNew < 9; i--) {
    const s = assigned[i];
    if (s === "Contacted" || s === "Follow-up" || s === "Booked") {
      assigned[i] = "New";
      nNew++;
    }
  }

  arrivals.forEach((ms, i) => {
    const status = assigned[i];
    const person = takePerson();
    const source = takeSource();
    const created = todayISO(new Date(ms));
    const lead: LeadT = { person, source, status, createdAt: at(ms), lagDays: 0, id: "" };
    if (status === "Converted") {
      const age = daysBetween(created, today);
      let lag = source === "Walk-in" ? 0 : rng.weighted([[1, 30], [2, 25], [3, 15], [4, 10], [6, 10], [9, 10]] as const);
      lag = Math.min(lag, Math.max(0, age - 2));
      let fv = nextClinicDay(addDaysISO(created, lag));
      if (fv >= today) fv = nextClinicDay(created);
      const p = newPatientT(person, "lead", source);
      p.firstVisitDate = fv;
      p.activeUntil = planEnd(person, fv);
      p.lead = lead;
      lead.patient = p;
      lead.lagDays = daysBetween(created, fv);
      patients.push(p);
    }
    leads.push(lead);
  });

  // lead message / preference helpers
  const decorateLead = (lead: LeadT, open: boolean): void => {
    const msgs = MESSAGES[lead.person.concern];
    const chatty = lead.source === "Website" || lead.source === "Instagram" || lead.source === "WhatsApp";
    if (msgs && rng.chance(chatty ? 0.65 : 0.2)) lead.message = rng.pick(msgs);
    if (open && rng.chance(0.6)) {
      lead.preferredDate = nextClinicDay(addDaysISO(today, rng.int(1, 10)));
      lead.preferredTime = rng.pick(PREFERRED);
    } else if (rng.chance(0.3)) lead.preferredTime = rng.pick(PREFERRED);
  };
  for (const l of leads) decorateLead(l, l.status !== "Converted" && l.status !== "Lost");

  // a few lost leads had booked and then cancelled / not turned up
  rng
    .shuffle(leads.filter((l) => l.status === "Lost" && l.source !== "Walk-in" && daysBetween(todayISO(new Date(l.createdAt)), today) >= 10))
    .slice(0, 6)
    .forEach((l, i) => {
      l.lostBooking = i % 2 === 0 ? "No-show" : "Cancelled";
    });

  /* ---------- schedule simulation ---------- */
  const occupied = new Map<string, Array<{ doc: string; s: number; e: number }>>();
  const isFree = (date: string, doc: string, s: number, e: number): boolean =>
    !(occupied.get(date) ?? []).some((o) => o.doc === doc && s < o.e && o.s < e);
  const reserve = (date: string, doc: string, s: number, e: number): void => {
    const list = occupied.get(date) ?? [];
    list.push({ doc, s, e });
    occupied.set(date, list);
  };
  const otherDoc = (primary: string): string =>
    rng.weighted(
      ([["DR-1", 60], ["DR-2", 25], ["DR-3", 15]] as const).filter(([d]) => d !== primary),
    );

  /** Finds a free 15-minute-grid slot; tries the preferred doctor first. */
  const place = (date: string, doc: string, duration: number, minStart?: number): { doc: string; time: string } | null => {
    const hours = clinicHoursFor(date);
    if (!hours) return null;
    const open = Math.max(hours.open, minStart === undefined ? 0 : Math.ceil(minStart / 15) * 15);
    const lastStart = hours.close - duration;
    if (lastStart < open) return null;
    const steps = Math.floor((lastStart - open) / 15);
    const docs = [doc, ...rng.shuffle(SEED_DERMATOLOGISTS.map((d) => d.id).filter((d) => d !== doc))];
    for (const d of docs) {
      for (let attempt = 0; attempt < 24; attempt++) {
        // evenings are busier: 55% of picks skew later in the day
        const f = rng.chance(0.55) ? Math.sqrt(rng.next()) : rng.next();
        const s = open + 15 * Math.min(steps, Math.floor(f * (steps + 1)));
        if (isFree(date, d, s, s + duration)) {
          reserve(date, d, s, s + duration);
          return { doc: d, time: minutesToTime(s) };
        }
      }
    }
    return null;
  };

  /* Revenue steering: keeps each month's average billed per completed visit near
     TARGET_AVG_FEE so revenue follows visit growth (~9%/month) instead of jumping
     with the luck of a few ₹12,000 procedures. steer: +1 need more, -1 need less. */
  // average billed per completed visit, drifting up ~1.8%/month (price + mix)
  const avgFeeFor = (iso: string): number => 2050 * Math.pow(1.0182, monthsSince(iso));
  const monthBilling = new Map<string, { billed: number; visits: number }>();
  const steerFor = (date: string, status: AppointmentStatus): number => {
    if (status !== "Completed") return 0;
    const m = monthBilling.get(date.slice(0, 7)) ?? { billed: 0, visits: 0 };
    const deficit = avgFeeFor(date) * (m.visits + 1) - m.billed;
    return deficit > 2500 ? 1 : deficit < -2500 ? -1 : 0;
  };
  const recordBilling = (date: string, status: AppointmentStatus, fee: number): void => {
    if (status !== "Completed") return;
    const key = date.slice(0, 7);
    const m = monthBilling.get(key) ?? { billed: 0, visits: 0 };
    monthBilling.set(key, { billed: m.billed + fee, visits: m.visits + 1 });
  };

  /** Procedure fee: list price ±15%, rounded to ₹50 (upper/lower half of the band when steering). */
  const priceFee = (s: Service, steer = 0): number => {
    const u = steer > 0 ? 1 + rng.next() * 0.15 : steer < 0 ? 0.85 + rng.next() * 0.15 : 0.85 + rng.next() * 0.3;
    return roundTo(SERVICE_PRICE[s] * u, 50);
  };
  const followFee = (): number => rng.pick([300, 400, 500]);

  const firstVisitFor = (concern: Service): { type: AppointmentType; fee: number } => {
    const cat = SERVICE_CATEGORY[concern];
    if (cat === "Hair" && rng.chance(0.6)) return { type: "Hair Consultation", fee: priceFee(concern) };
    if (cat !== "Hair" && rng.chance(0.2)) return { type: "Skin Assessment", fee: settings.consultationFee };
    return { type: "First Consultation", fee: settings.consultationFee };
  };

  const returningVisitFor = (treatment: Service, steer: number): { type: AppointmentType; fee: number } => {
    const cat = SERVICE_CATEGORY[treatment];
    // low r → procedure branches; steering nudges r without forcing it
    const raw = rng.next();
    const r = steer > 0 ? raw * 0.6 : steer < 0 ? 0.45 + raw * 0.55 : raw;
    const proc = (type: AppointmentType): { type: AppointmentType; fee: number } => ({ type, fee: priceFee(treatment, steer) });
    const follow = (type: AppointmentType = "Follow-up Consultation"): { type: AppointmentType; fee: number } => ({ type, fee: followFee() });
    if (cat === "Laser") return r < 0.85 ? proc("Laser Session") : follow("Treatment Review");
    if (cat === "Cosmetic") return r < 0.78 ? proc("Cosmetic Procedure") : follow("Treatment Review");
    if (cat === "Hair") return r < 0.55 ? proc("Hair Consultation") : follow();
    switch (treatment) {
      case "Pigmentation Treatment":
        return r < 0.35 ? proc("Laser Session") : r < 0.55 ? proc("Cosmetic Procedure") : follow();
      case "Melasma Treatment":
        return r < 0.3 ? proc("Cosmetic Procedure") : r < 0.5 ? proc("Laser Session") : follow();
      case "Acne and Pimple Treatment":
        return r < 0.35 ? proc("Cosmetic Procedure") : r < 0.85 ? follow() : follow("Treatment Review");
      case "Mole and Wart Consultation":
        return r < 0.5 ? proc("Cosmetic Procedure") : follow();
      default:
        return r < 0.75 ? follow() : follow("Treatment Review");
    }
  };

  const appts: ApptT[] = [];
  const bookedOn = new Map<string, Set<PatientT>>();
  const markBooked = (date: string, p: PatientT): void => {
    const set = bookedOn.get(date) ?? new Set<PatientT>();
    set.add(p);
    bookedOn.set(date, set);
  };

  const addReturning = (p: PatientT, date: string, status: AppointmentStatus, createdAtMs: number, minStart?: number): ApptT | null => {
    const cross = CROSS_SELL[p.person.concern];
    const treatment = cross && rng.chance(0.15) ? rng.pick(cross) : p.person.concern;
    const visit = returningVisitFor(treatment, steerFor(date, status));
    const duration = APPOINTMENT_DURATION[visit.type];
    const doc = rng.chance(0.82) ? p.primaryDoc : otherDoc(p.primaryDoc);
    const slot = place(date, doc, duration, minStart);
    if (!slot) return null;
    const a: ApptT = {
      patient: p,
      name: p.person.name,
      phone: p.person.phone,
      type: visit.type,
      treatment,
      date,
      time: slot.time,
      duration,
      doc: slot.doc,
      fee: visit.fee,
      status,
      createdAt: "",
      id: "",
    };
    const start = startMs(date, slot.time);
    a.createdAt = at(Math.min(start - 30 * MIN_MS, Math.max(createdAtMs, p.lastVisitMs + 40 * MIN_MS)));
    appts.push(a);
    markBooked(date, p);
    recordBilling(date, status, a.fee);
    if (status !== "Cancelled") {
      p.lastVisit = date;
      p.lastVisitMs = start;
    }
    return a;
  };

  const registeredBy = (p: PatientT, date: string): boolean =>
    p.kind === "established" || (p.firstVisitDate !== undefined && p.firstVisitDate < date && p.registeredAt !== "");

  const pickReturning = (date: string, minGapFactor: number, relaxed: boolean): PatientT | undefined => {
    const booked = bookedOn.get(date);
    const candidates: Array<readonly [PatientT, number]> = [];
    for (const p of patients) {
      if (!registeredBy(p, date) || booked?.has(p)) continue;
      const since = p.lastVisit ? dayNum(date) - dayNum(p.lastVisit) : 999;
      if (relaxed) {
        // check-ins / reviews: any registered patient not seen for 12+ days (active plans preferred)
        if (since < 12) continue;
        candidates.push([p, date <= p.activeUntil ? 3 : 1]);
        continue;
      }
      if (date > p.activeUntil || since < p.gap * minGapFactor) continue;
      candidates.push([p, Math.pow(Math.min(since, 120) / p.gap, 2)]);
    }
    return candidates.length ? rng.weighted(candidates) : undefined;
  };

  // low-discrepancy status mix: every date window gets ~86% / 9% / 5%
  const STATUS_MIX: ReadonlyArray<readonly [AppointmentStatus, number]> = [["Completed", 0.86], ["Cancelled", 0.09], ["No-show", 0.05]];
  const statusAcc = STATUS_MIX.map(() => rng.next() * 0.5);
  const historicalStatus = (): AppointmentStatus => {
    let best = 0;
    STATUS_MIX.forEach(([, p], i) => {
      statusAcc[i] += p;
      if (statusAcc[i] > statusAcc[best]) best = i;
    });
    statusAcc[best] -= 1;
    return STATUS_MIX[best][0];
  };

  // lost-lead bookings, keyed by date
  const lostBookings = new Map<string, LeadT[]>();
  for (const l of leads) {
    if (!l.lostBooking) continue;
    const d = nextClinicDay(addDaysISO(todayISO(new Date(l.createdAt)), rng.int(2, 6)));
    if (d >= today) {
      l.lostBooking = undefined;
      continue;
    }
    const list = lostBookings.get(d) ?? [];
    list.push(l);
    lostBookings.set(d, list);
  }

  /** Expected appointments on a clinic day: ~5/day 8 months ago → ~9–10/day now; Saturdays busiest. */
  const dailyVolume = (iso: string): number => {
    const wd = toDate(iso).getDay();
    return 4.7 * Math.pow(GROWTH, monthsSince(iso)) * (wd === 6 ? 1.3 : wd === 1 ? 1.05 : 0.91);
  };
  const activeOn = (date: string): number =>
    appts.filter((a) => a.date === date && a.status !== "Cancelled").length;

  const firstsByDate = new Map<string, PatientT[]>();
  for (const p of patients) {
    if (!p.firstVisitDate) continue;
    const list = firstsByDate.get(p.firstVisitDate) ?? [];
    list.push(p);
    firstsByDate.set(p.firstVisitDate, list);
  }

  monthDays.forEach((days) => {
    if (!days.length) return;
    const monthNoise = 0.99 + rng.next() * 0.02;
    const target = days.reduce((s, d) => s + dailyVolume(d), 0) * monthNoise;
    const weights = days.map((d) => dailyVolume(d) * (0.92 + rng.next() * 0.16));
    // deterministic split of the month's volume (keeps any date window comparable)
    const dayCounts = apportion(Math.round(target), weights);
    days.forEach((date, di) => {
      let count = dayCounts[di];

      // 1) first consultations of new patients
      for (const p of firstsByDate.get(date) ?? []) {
        const visit = firstVisitFor(p.person.concern);
        const duration = APPOINTMENT_DURATION[visit.type];
        let slot = place(date, p.primaryDoc, duration);
        let d = date;
        while (!slot) {
          d = nextClinicDay(addDaysISO(d, 1));
          slot = place(d, p.primaryDoc, duration);
        }
        const start = startMs(d, slot.time);
        p.firstVisitDate = d;
        p.registeredAt = at(start);
        p.lastVisit = d;
        p.lastVisitMs = start;
        let createdMs: number;
        if (p.lead) {
          // same-day enquiries (walk-ins) arrive shortly before the visit; others keep their arrival time
          let leadMs = new Date(p.lead.createdAt).getTime();
          if (p.lead.lagDays === 0 || leadMs >= start - 30 * MIN_MS) {
            leadMs = start - rng.int(15, 40) * MIN_MS;
            p.lead.lagDays = 0;
          }
          p.lead.createdAt = at(leadMs);
          createdMs = Math.min(start - 30 * MIN_MS, leadMs + rng.int(1, 20) * 60 * MIN_MS);
          if (p.lead.lagDays === 0) createdMs = leadMs + 5 * MIN_MS;
        } else {
          createdMs = start - 10 * MIN_MS;
        }
        appts.push({
          patient: p,
          lead: p.lead,
          name: p.person.name,
          phone: p.person.phone,
          type: visit.type,
          treatment: p.person.concern,
          date: d,
          time: slot.time,
          duration,
          doc: slot.doc,
          fee: visit.fee,
          status: "Completed",
          createdAt: at(createdMs),
          id: "",
        });
        markBooked(d, p);
        recordBilling(d, "Completed", visit.fee);
        count--;
      }

      // 2) lost leads that booked and dropped out
      for (const l of lostBookings.get(date) ?? []) {
        const slot = place(date, primaryDocFor(l.person.concern), 30);
        if (!slot || !l.lostBooking) continue;
        const a: ApptT = {
          lead: l,
          name: l.person.name,
          phone: l.person.phone,
          type: "First Consultation",
          treatment: l.person.concern,
          date,
          time: slot.time,
          duration: 30,
          doc: slot.doc,
          fee: settings.consultationFee,
          status: l.lostBooking,
          createdAt: at(Math.min(startMs(date, slot.time) - DAY_MS, new Date(l.createdAt).getTime() + rng.int(2, 20) * 60 * MIN_MS)),
          id: "",
        };
        l.booking = a;
        appts.push(a);
      }

      // 3) returning visits
      for (let k = 0; k < count; k++) {
        const p = pickReturning(date, 0.75, false) ?? pickReturning(date, 0, true);
        if (!p) break;
        addReturning(p, date, historicalStatus(), startMs(date, "12:00") - rng.int(2, 14) * DAY_MS);
      }
    });
  });

  /* ---------- today ---------- */
  if (isClinicDay(today)) {
    // a little busier than the same weekday last week (8–15)
    const lastWeek = activeOn(addDaysISO(today, -7));
    const n = Math.max(8, Math.min(15, Math.max(lastWeek + 1, Math.round(lastWeek * 1.08))));
    for (let k = 0; k < n; k++) {
      const p = pickReturning(today, 0.5, false) ?? pickReturning(today, 0, true);
      if (!p) break;
      const a = addReturning(p, today, "Scheduled", nowMs - rng.int(1, 10) * DAY_MS);
      if (!a) continue;
      const s = startMs(today, a.time);
      const e = s + a.duration * MIN_MS;
      if (e <= nowMs) a.status = rng.chance(0.92) ? "Completed" : "No-show";
      else if (s <= nowMs) a.status = "Checked-in";
      else if (s - nowMs < 3 * 60 * MIN_MS) a.status = "Confirmed";
      else a.status = rng.chance(0.6) ? "Confirmed" : "Scheduled";
      a.createdAt = at(Math.min(new Date(a.createdAt).getTime(), nowMs - 30 * MIN_MS));
    }
  }

  /* ---------- upcoming 21 days ---------- */
  // booked leads get their first consultation in the next 1–10 days
  for (const l of leads.filter((x) => x.status === "Booked")) {
    let d = nextClinicDay(addDaysISO(today, rng.int(1, 10)));
    let slot = place(d, primaryDocFor(l.person.concern), 30);
    while (!slot) {
      d = nextClinicDay(addDaysISO(d, 1));
      slot = place(d, primaryDocFor(l.person.concern), 30);
    }
    const createdMs = Math.min(nowMs - 20 * MIN_MS, new Date(l.createdAt).getTime() + rng.int(1, 18) * 60 * MIN_MS);
    const soon = daysBetween(today, d) <= 3;
    const a: ApptT = {
      lead: l,
      name: l.person.name,
      phone: l.person.phone,
      type: "First Consultation",
      treatment: l.person.concern,
      date: d,
      time: slot.time,
      duration: 30,
      doc: slot.doc,
      fee: settings.consultationFee,
      status: soon ? (rng.chance(0.7) ? "Confirmed" : "Scheduled") : rng.chance(0.25) ? "Confirmed" : "Scheduled",
      createdAt: at(createdMs),
      id: "",
    };
    l.booking = a;
    appts.push(a);
  }
  const futureDays: string[] = [];
  for (let i = 1; i <= 21; i++) {
    const d = addDaysISO(today, i);
    if (isClinicDay(d)) futureDays.push(d);
  }
  // already booked share of capacity: ~60% next week, ~50% the week after, ~28% in week 3
  const futureWeights = futureDays.map((d) => {
    const i = daysBetween(today, d);
    return dailyVolume(d) * (i <= 7 ? 0.6 : i <= 14 ? 0.5 : 0.28) * (0.9 + rng.next() * 0.2);
  });
  const futureCounts = apportion(Math.round(futureWeights.reduce((s, w) => s + w, 0)), futureWeights);
  futureDays.forEach((date, i) => {
    for (let k = 0; k < futureCounts[i]; k++) {
      const booked = bookedOn.get(date);
      const candidates: Array<readonly [PatientT, number]> = [];
      for (const p of patients) {
        if (p.hasUpcoming || booked?.has(p) || !registeredBy(p, date) || date > p.activeUntil || p.lastVisit === today) continue;
        const since = p.lastVisit ? dayNum(date) - dayNum(p.lastVisit) : 999;
        if (since < p.gap * 0.6) continue;
        candidates.push([p, Math.pow(Math.min(since, 120) / p.gap, 2)]);
      }
      if (!candidates.length) break;
      const p = rng.weighted(candidates);
      const soon = daysBetween(today, date) <= 3;
      const status: AppointmentStatus = soon ? (rng.chance(0.7) ? "Confirmed" : "Scheduled") : rng.chance(0.25) ? "Confirmed" : "Scheduled";
      const a = addReturning(p, date, status, nowMs - rng.int(1, 9 * 24) * 60 * MIN_MS);
      if (!a) continue;
      a.createdAt = at(Math.min(new Date(a.createdAt).getTime(), nowMs - 20 * MIN_MS));
      p.hasUpcoming = true;
    }
  });
  // keep "upcoming, next 7 days" modestly ahead of the following 7 days (+4–20%)
  {
    const isUpcoming = (a: ApptT): boolean => a.status === "Scheduled" || a.status === "Confirmed";
    const inWin = (a: ApptT, from: number, to: number): boolean => {
      const s = startMs(a.date, a.time);
      return isUpcoming(a) && s > from && s <= to;
    };
    const removable = (a: ApptT): boolean => !a.lead && a.date > today;
    for (let guard = 0; guard < 80; guard++) {
      const nA = appts.filter((a) => inWin(a, nowMs, nowMs + 7 * DAY_MS)).length;
      const nB = appts.filter((a) => inWin(a, nowMs + 7 * DAY_MS, nowMs + 14 * DAY_MS)).length;
      let from: number;
      let to: number;
      if (nA < nB * 1.04 || nA <= nB) [from, to] = [nowMs + 7 * DAY_MS, nowMs + 14 * DAY_MS];
      else if (nA > nB * 1.2 && nA > nB + 1) [from, to] = [nowMs, nowMs + 7 * DAY_MS];
      else break;
      const pool = appts.filter((a) => inWin(a, from, to) && removable(a));
      if (!pool.length) break;
      const victim = rng.pick(pool);
      if (victim.patient) victim.patient.hasUpcoming = false;
      appts.splice(appts.indexOf(victim), 1);
    }
  }

  /* ---------- fee calibration ----------
     Nudges procedure fees (still within list price ±15%) so each week's billed
     revenue ≈ completed visits × the overall average fee (±3%). Revenue then grows
     with visit volume instead of jumping with the procedure mix. */
  const PRICED_TYPES: readonly AppointmentType[] = ["Laser Session", "Cosmetic Procedure", "Hair Consultation"];
  const done = appts.filter((a) => a.status === "Completed" && a.date <= today);
  const byMonth = new Map<string, ApptT[]>(); // keyed by week bucket
  for (const a of done) {
    const key = a.date; // daily buckets + carry keep any date window on target
    const list = byMonth.get(key) ?? [];
    list.push(a);
    byMonth.set(key, list);
  }
  let carry = 0; // residual the previous week could not absorb (error diffusion)
  for (const key of [...byMonth.keys()].sort()) {
    const list = byMonth.get(key) ?? [];
    const target = list.reduce((s, a) => s + avgFeeFor(a.date), 0) * (0.985 + rng.next() * 0.03);
    const before = list.reduce((s, a) => s + a.fee, 0);
    const gap = target + carry - before;
    const adjustable = list.filter((a) => PRICED_TYPES.includes(a.type));
    const band = (a: ApptT): readonly [number, number] => [
      roundTo(SERVICE_PRICE[a.treatment] * 0.85, 50),
      roundTo(SERVICE_PRICE[a.treatment] * 1.15, 50),
    ];
    const capacity = adjustable.reduce((s, a) => {
      const [lo, hi] = band(a);
      return s + (gap > 0 ? Math.max(0, hi - a.fee) : Math.max(0, a.fee - lo));
    }, 0);
    if (capacity) {
      const ratio = Math.min(1, Math.abs(gap) / capacity);
      for (const a of adjustable) {
        const [lo, hi] = band(a);
        a.fee = gap > 0 ? roundTo(a.fee + Math.max(0, hi - a.fee) * ratio, 50) : roundTo(a.fee - Math.max(0, a.fee - lo) * ratio, 50);
      }
    }
    const after = list.reduce((s, a) => s + a.fee, 0);
    carry = Math.max(-40000, Math.min(40000, target + carry - after));
  }

  /* ---------- ids ---------- */
  const leadsSorted = leads.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  leadsSorted.forEach((l, i) => (l.id = `LD-${1001 + i}`));
  const patientsSorted = patients.filter((p) => p.registeredAt !== "").sort((a, b) => a.registeredAt.localeCompare(b.registeredAt));
  patientsSorted.forEach((p, i) => (p.id = `PT-${2001 + i}`));
  const apptsSorted = appts.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time) || a.doc.localeCompare(b.doc));
  apptsSorted.forEach((a, i) => (a.id = `AP-${5001 + i}`));

  /* ---------- appointments ---------- */
  const appointments: Appointment[] = apptsSorted.map((a) => {
    const out: Appointment = {
      id: a.id,
      patientName: a.name,
      phone: a.phone,
      type: a.type,
      treatment: a.treatment,
      date: a.date,
      time: a.time,
      duration: a.duration,
      dermatologistId: a.doc,
      fee: a.fee,
      status: a.status,
      createdAt: a.createdAt,
    };
    if (a.patient?.id) out.patientId = a.patient.id;
    if (a.lead?.id) out.leadId = a.lead.id;
    return out;
  });

  /* ---------- payments ---------- */
  interface PayT {
    a: ApptT;
    status: PaymentStatus;
    paid: number;
    method?: PaymentMethod;
    paidAtMs?: number;
    description: string;
  }
  const method = (): PaymentMethod =>
    rng.weighted([["UPI", 55], ["Card", 20], ["Cash", 20], ["Net Banking", 5]] as const);
  const recentFrom = addDaysISO(today, -42);
  const pays: PayT[] = [];
  // status quotas: ~7.5% Pending, ~4% Partial, ~45% of them in the last 6 weeks.
  // Big-ticket procedures (> ₹6,000) are paid upfront, so never fully pending.
  const completedAll = apptsSorted.filter((a) => a.status === "Completed");
  const pendingSet = new Set<ApptT>();
  const partialSet = new Set<ApptT>();
  const fillQuota = (set: Set<ApptT>, n: number, pool: ApptT[]): void => {
    for (const a of rng.shuffle(pool)) {
      if (set.size >= n) break;
      if (!pendingSet.has(a) && !partialSet.has(a)) set.add(a);
    }
  };
  const nPending = Math.round(completedAll.length * 0.05);
  const nPartial = Math.round(completedAll.length * 0.02);
  const recentPool = completedAll.filter((a) => a.date >= recentFrom);
  const olderPool = completedAll.filter((a) => a.date < recentFrom);
  const todayDone = recentPool.filter((a) => a.date === today && a.fee <= 1800);
  fillQuota(pendingSet, Math.min(2, todayDone.length), todayDone);
  // recent pending are mostly small consult/follow-up bills (settled at the next visit)
  fillQuota(pendingSet, Math.round(nPending * 0.4), recentPool.filter((a) => a.fee <= 1800));
  fillQuota(pendingSet, nPending, olderPool.filter((a) => a.fee <= 6000));
  fillQuota(partialSet, Math.round(nPartial * 0.4), recentPool.filter((a) => a.fee >= 1000 && a.fee <= 5000));
  fillQuota(partialSet, nPartial, olderPool.filter((a) => a.fee >= 1000));

  for (const a of completedAll) {
    const end = startMs(a.date, a.time) + a.duration * MIN_MS;
    const paidAtMs = Math.min(nowMs - MIN_MS, end + rng.int(3, 20) * MIN_MS);
    if (pendingSet.has(a)) pays.push({ a, status: "Pending", paid: 0, description: a.treatment });
    else if (partialSet.has(a)) {
      const paid = Math.min(a.fee - 100, Math.max(100, roundTo(a.fee * (0.4 + rng.next() * 0.3), 100)));
      pays.push({ a, status: "Partial", paid, method: method(), paidAtMs, description: a.treatment });
    } else pays.push({ a, status: "Paid", paid: a.fee, method: method(), paidAtMs, description: a.treatment });
  }
  // Late settlements: some invoices from 1–2 months ago were collected in the last 30 days.
  // They outweigh the dues raised in the last 30 days, so total outstanding is slightly
  // DOWN vs 30 days ago (collections are keeping up).
  {
    const t30 = nowMs - 30 * DAY_MS;
    const t30ISO = todayISO(new Date(t30));
    const recentDue = pays
      .filter((p) => (p.status === "Pending" || p.status === "Partial") && p.a.date >= t30ISO)
      .reduce((s, p) => s + (p.a.fee - p.paid), 0);
    const targetLate = recentDue * (1.05 + rng.next() * 0.05);
    const pool = rng.shuffle(
      pays.filter((p) => p.status === "Paid" && p.a.date >= addDaysISO(today, -75) && p.a.date < t30ISO && p.a.fee <= 6000),
    );
    let sum = 0;
    for (const p of pool) {
      if (sum >= targetLate) break;
      const from = t30 + DAY_MS;
      p.paidAtMs = from + rng.next() * Math.max(0, nowMs - 2 * 60 * MIN_MS - from);
      sum += p.a.fee;
    }
    // background: a few older invoices also settled a week or two after the visit
    for (const p of rng.shuffle(pays.filter((x) => x.status === "Paid" && x.a.date < addDaysISO(today, -75))).slice(0, 25)) {
      p.paidAtMs = startMs(p.a.date, p.a.time) + rng.int(5, 20) * DAY_MS;
    }
  }
  // two refunds: advances on cancelled procedures
  const refundable = apptsSorted.filter(
    (a) => a.status === "Cancelled" && a.patient && a.date < recentFrom && a.fee >= 1000,
  );
  for (const a of rng.shuffle(refundable).slice(0, 2)) {
    pays.push({
      a,
      status: "Refunded",
      paid: a.fee,
      method: rng.chance(0.5) ? "UPI" : "Card",
      paidAtMs: new Date(a.createdAt).getTime() + 10 * MIN_MS,
      description: `${a.treatment} (advance)`,
    });
  }
  pays.sort((x, y) => (x.a.date + x.a.time).localeCompare(y.a.date + y.a.time));
  const payments: Payment[] = pays.map((p, i) => {
    const out: Payment = {
      id: `PY-${8001 + i}`,
      invoiceNo: `INV-${toDate(p.a.date).getFullYear()}-${String(i + 1).padStart(4, "0")}`,
      patientName: p.a.name,
      appointmentId: p.a.id,
      description: p.description,
      amount: p.a.fee,
      paid: p.paid,
      status: p.status,
      date: p.a.date,
    };
    if (p.a.patient?.id) out.patientId = p.a.patient.id;
    if (p.method) out.method = p.method;
    if (p.paidAtMs !== undefined) out.paidAt = at(p.paidAtMs);
    return out;
  });

  /* ---------- patients ---------- */
  const treatmentsOf = new Map<PatientT, Service[]>();
  for (const a of apptsSorted) {
    if (a.status !== "Completed" || !a.patient) continue;
    const list = treatmentsOf.get(a.patient) ?? [];
    if (!list.includes(a.treatment)) list.push(a.treatment);
    treatmentsOf.set(a.patient, list);
  }
  const patientRows: Patient[] = patientsSorted
    .map((p) => {
      const out: Patient = {
        id: p.id,
        name: p.person.name,
        phone: p.person.phone,
        registeredAt: p.registeredAt,
        concern: p.person.concern,
        treatments: treatmentsOf.get(p) ?? [],
        gender: p.person.gender,
        source: p.source,
      };
      if (p.person.email) out.email = p.person.email;
      if (rng.chance(0.95)) out.age = p.person.age;
      if (p.notes) out.notes = p.notes;
      if (p.lead?.id) out.leadId = p.lead.id;
      return out;
    })
    .reverse(); // newest first

  /* ---------- leads (with notes) ---------- */
  const leadRows: Lead[] = leadsSorted
    .map((l) => {
      const notes: LeadNote[] = []; // built oldest first, reversed at the end
      let seq = 0;
      const note = (kind: NoteKind, text: string, ms: number): void => {
        notes.push({ id: `NT-${l.id.slice(3)}-${++seq}`, at: at(Math.min(ms, nowMs - MIN_MS)), kind, text });
      };
      const created = new Date(l.createdAt).getTime();
      note("system", SOURCE_NOTE[l.source], created);
      let lastContact: number | undefined;
      const contact = (ms: number): void => {
        const [kind, text] = rng.pick(CONTACT_NOTES);
        note(kind, text, ms);
        lastContact = Math.min(ms, nowMs - MIN_MS);
      };
      const contactMs = Math.min(nowMs - 5 * MIN_MS, created + rng.int(1, 18) * 60 * MIN_MS);
      switch (l.status) {
        case "Converted": {
          const p = l.patient;
          const reg = p ? new Date(p.registeredAt).getTime() : created;
          if (l.lagDays > 0) {
            const cMs = Math.min(contactMs, reg - 60 * MIN_MS);
            contact(cMs);
            note("status", "Status changed to Booked", cMs + MIN_MS);
          }
          note("status", `Converted to patient ${p?.id ?? ""}`.trim(), reg);
          break;
        }
        case "Lost": {
          const contacted = l.lostBooking !== undefined || rng.chance(0.6);
          if (contacted) contact(contactMs);
          if (l.booking) {
            note("status", `Booked first consultation for ${dayLabel(l.booking.date)}`, contactMs + MIN_MS);
            const bEnd = startMs(l.booking.date, l.booking.time) + 60 * MIN_MS;
            note(
              "note",
              l.booking.status === "No-show" ? "Did not turn up for the consultation" : "Cancelled the consultation",
              bEnd,
            );
            note("status", "Status changed to Lost", bEnd + rng.int(1, 3) * DAY_MS);
          } else {
            const lostMs = (contacted ? contactMs : created) + rng.int(2, 9) * DAY_MS;
            note("note", rng.pick(LOST_NOTES), lostMs);
            note("status", "Status changed to Lost", lostMs + MIN_MS);
          }
          break;
        }
        case "Contacted":
          contact(contactMs);
          note("status", "Status changed to Contacted", contactMs + MIN_MS);
          break;
        case "Follow-up": {
          contact(contactMs);
          note("status", "Status changed to Contacted", contactMs + MIN_MS);
          const fu = Math.min(nowMs - 10 * MIN_MS, contactMs + rng.int(1, 3) * DAY_MS);
          note("call", rng.pick(FOLLOW_UP_NOTES), fu);
          lastContact = Math.min(fu, nowMs - MIN_MS);
          note("status", "Status changed to Follow-up", fu + MIN_MS);
          break;
        }
        case "Booked":
          contact(contactMs);
          if (l.booking) note("status", `Booked first consultation for ${dayLabel(l.booking.date)}`, contactMs + MIN_MS);
          break;
        case "New":
          break;
      }
      notes.sort((a, b) => a.at.localeCompare(b.at));
      const out: Lead = {
        id: l.id,
        name: l.person.name,
        phone: l.person.phone,
        concern: l.person.concern,
        source: l.source,
        status: l.status,
        createdAt: l.createdAt,
        notes: notes.reverse(),
      };
      if (l.person.email) out.email = l.person.email;
      if (rng.chance(0.8)) out.age = l.person.age;
      if (rng.chance(0.85)) out.gender = l.person.gender;
      if (l.preferredDate) out.preferredDate = l.preferredDate;
      if (l.preferredTime) out.preferredTime = l.preferredTime;
      if (l.message) out.message = l.message;
      if (l.patient?.id) out.patientId = l.patient.id;
      if (lastContact !== undefined) out.lastContactedAt = at(lastContact);
      return out;
    })
    .reverse(); // newest first

  /* ---------- activity feed ---------- */
  const docName = (id: string): string => SEED_DERMATOLOGISTS.find((d) => d.id === id)?.name ?? id;
  const events: Array<Omit<Activity, "id">> = [];
  for (const l of leadRows) {
    events.push({
      at: l.createdAt,
      kind: "lead",
      title: l.source === "Website" ? `New website enquiry from ${l.name}` : `New lead: ${l.name}`,
      detail: `${l.source} · ${l.concern}`,
      refId: l.id,
    });
    if (l.status === "Converted" && l.patientId) {
      const p = patientRows.find((x) => x.id === l.patientId);
      if (p) events.push({ at: p.registeredAt, kind: "patient", title: "Lead converted to patient", detail: `${l.name} · ${p.id}`, refId: p.id });
    }
  }
  for (const p of patientRows) {
    if (!p.leadId && p.registeredAt >= at(toDate(windowStart).getTime())) {
      events.push({ at: p.registeredAt, kind: "patient", title: `New patient registered: ${p.name}`, detail: p.concern, refId: p.id });
    }
  }
  for (const a of appointments) {
    const s = startMs(a.date, a.time);
    events.push({
      at: a.createdAt,
      kind: "appointment",
      title: `Appointment booked for ${a.patientName}`,
      detail: `${a.type} · ${dayLabel(a.date)}, ${formatTime12(a.time)} · ${docName(a.dermatologistId)}`,
      refId: a.id,
    });
    if (a.status === "Completed") {
      events.push({ at: at(s + a.duration * MIN_MS), kind: "appointment", title: `Consultation completed: ${a.patientName}`, detail: a.treatment, refId: a.id });
    } else if (a.status === "Cancelled") {
      events.push({ at: at(Math.max(new Date(a.createdAt).getTime() + DAY_MS, s - 6 * 60 * MIN_MS)), kind: "appointment", title: `Appointment cancelled: ${a.patientName}`, detail: `${a.type} · ${dayLabel(a.date)}`, refId: a.id });
    } else if (a.status === "Checked-in") {
      events.push({ at: at(s - 5 * MIN_MS), kind: "appointment", title: `${a.patientName} checked in`, detail: `${a.type} with ${docName(a.dermatologistId)}`, refId: a.id });
    }
  }
  for (const p of payments) {
    if (p.paid > 0 && p.paidAt && p.status !== "Refunded") {
      events.push({
        at: p.paidAt,
        kind: "payment",
        title: `Payment of ${formatINR(p.paid)} received from ${p.patientName}`,
        detail: `${p.method ?? "Payment"} · ${p.invoiceNo}`,
        refId: p.id,
      });
    }
  }
  const nowIso = at(nowMs);
  const activities: Activity[] = events
    .filter((e) => e.at <= nowIso)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 40)
    .map((e, i) => ({ id: `AC-S${String(i + 1).padStart(3, "0")}`, ...e }));

  return {
    version: 1,
    seededAt: nowIso,
    leads: leadRows,
    patients: patientRows,
    appointments,
    payments,
    dermatologists: SEED_DERMATOLOGISTS.map((d) => ({ ...d })),
    activities,
    settings,
    importedWebsiteIds: [],
    counters: {
      lead: 1000 + leadRows.length,
      patient: 2000 + patientRows.length,
      appointment: 5000 + appointments.length,
      payment: 8000 + payments.length,
      invoice: payments.length,
    },
  };
}
