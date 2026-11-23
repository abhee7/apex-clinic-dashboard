/* =====================================================================
   APEX Speciality Clinic: shared domain contract.
   Every module codes against these types. Change only via the main agent.
   Dates: "YYYY-MM-DD" (local) for calendar dates, ISO strings for timestamps.
   Money: whole rupees (INR), integers.
   ===================================================================== */

export type ID = string;

/* ---------- Services (treatment catalogue) ---------- */
export const SERVICES = [
  "Acne and Pimple Treatment",
  "Acne Scar Treatment",
  "Pigmentation Treatment",
  "Melasma Treatment",
  "Hair Fall Consultation",
  "Dandruff and Scalp Treatment",
  "Skin Allergy Consultation",
  "Eczema and Psoriasis Consultation",
  "Anti-Aging Treatment",
  "Chemical Peels",
  "Laser Hair Reduction",
  "Skin Rejuvenation",
  "Mole and Wart Consultation",
  "Cosmetic Dermatology",
  "General Skin Consultation",
] as const;
export type Service = (typeof SERVICES)[number];

export type ServiceCategory = "Skin" | "Hair" | "Cosmetic" | "Laser";
export const SERVICE_CATEGORY: Record<Service, ServiceCategory> = {
  "Acne and Pimple Treatment": "Skin",
  "Acne Scar Treatment": "Cosmetic",
  "Pigmentation Treatment": "Skin",
  "Melasma Treatment": "Skin",
  "Hair Fall Consultation": "Hair",
  "Dandruff and Scalp Treatment": "Hair",
  "Skin Allergy Consultation": "Skin",
  "Eczema and Psoriasis Consultation": "Skin",
  "Anti-Aging Treatment": "Cosmetic",
  "Chemical Peels": "Cosmetic",
  "Laser Hair Reduction": "Laser",
  "Skin Rejuvenation": "Cosmetic",
  "Mole and Wart Consultation": "Skin",
  "Cosmetic Dermatology": "Cosmetic",
  "General Skin Consultation": "Skin",
};

/** Typical charge for one session/visit of each service, INR. Used by seed + suggested fees. */
export const SERVICE_PRICE: Record<Service, number> = {
  "Acne and Pimple Treatment": 1500,
  "Acne Scar Treatment": 6500,
  "Pigmentation Treatment": 3500,
  "Melasma Treatment": 4000,
  "Hair Fall Consultation": 800,
  "Dandruff and Scalp Treatment": 1800,
  "Skin Allergy Consultation": 700,
  "Eczema and Psoriasis Consultation": 900,
  "Anti-Aging Treatment": 12000,
  "Chemical Peels": 3000,
  "Laser Hair Reduction": 4500,
  "Skin Rejuvenation": 5500,
  "Mole and Wart Consultation": 1200,
  "Cosmetic Dermatology": 8000,
  "General Skin Consultation": 500,
};

/* ---------- Leads ---------- */
export const LEAD_SOURCES = ["Website", "Walk-in", "Phone", "WhatsApp", "Instagram", "Referral", "Manual"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_STATUSES = ["New", "Contacted", "Follow-up", "Booked", "Converted", "Lost"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const GENDERS = ["Female", "Male", "Other"] as const;
export type Gender = (typeof GENDERS)[number];

/** Preferred time windows (clinic hours: Mon–Fri 12–9 PM, Sat 11 AM–9 PM, Sun closed). */
export const PREFERRED_TIMES = ["11 AM – 1 PM", "1 PM – 4 PM", "4 PM – 7 PM", "7 PM – 9 PM", "Any time"] as const;
export type PreferredTime = (typeof PREFERRED_TIMES)[number];

export type NoteKind = "note" | "call" | "whatsapp" | "email" | "status" | "system";
export interface LeadNote {
  id: ID;
  at: string; // ISO
  kind: NoteKind;
  text: string;
}

export interface Lead {
  id: ID; // "LD-1042"
  name: string;
  phone: string; // 10-digit Indian mobile, digits only
  email?: string;
  age?: number;
  gender?: Gender;
  concern: Service;
  preferredDate?: string; // YYYY-MM-DD
  preferredTime?: PreferredTime;
  source: LeadSource;
  status: LeadStatus;
  createdAt: string; // ISO
  message?: string;
  notes: LeadNote[]; // newest first
  patientId?: ID; // set once converted
  lastContactedAt?: string; // ISO
  websiteRef?: string; // original id from the public site (e.g. "APX-3K9QZ")
}

/* ---------- Team ---------- */
export type Tone = "teal" | "sage" | "champagne" | "navy" | "rose" | "sky";
export interface Dermatologist {
  id: ID; // "DR-1"
  name: string;
  title: string; // "Consultant Dermatologist"
  initials: string;
  tone: Tone; // calendar colour
}

/* ---------- Patients ---------- */
export interface Patient {
  id: ID; // "PT-2031"
  name: string;
  phone: string;
  email?: string;
  age?: number;
  gender?: Gender;
  registeredAt: string; // ISO
  concern: Service; // primary skin / hair concern
  treatments: Service[]; // previous treatments received
  notes?: string; // short, non-sensitive
  leadId?: ID;
  source?: LeadSource;
}

/* ---------- Appointments ---------- */
export const APPOINTMENT_TYPES = [
  "First Consultation",
  "Follow-up Consultation",
  "Skin Assessment",
  "Hair Consultation",
  "Cosmetic Procedure",
  "Laser Session",
  "Treatment Review",
] as const;
export type AppointmentType = (typeof APPOINTMENT_TYPES)[number];

export const APPOINTMENT_STATUSES = ["Scheduled", "Confirmed", "Checked-in", "Completed", "Cancelled", "No-show"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Default slot length per appointment type, minutes. */
export const APPOINTMENT_DURATION: Record<AppointmentType, number> = {
  "First Consultation": 30,
  "Follow-up Consultation": 15,
  "Skin Assessment": 30,
  "Hair Consultation": 30,
  "Cosmetic Procedure": 60,
  "Laser Session": 45,
  "Treatment Review": 15,
};

export interface Appointment {
  id: ID; // "AP-5120"
  patientId?: ID;
  leadId?: ID;
  patientName: string;
  phone: string;
  type: AppointmentType;
  treatment: Service;
  date: string; // YYYY-MM-DD
  time: string; // "HH:mm" 24h
  duration: number; // minutes
  dermatologistId: ID;
  fee: number; // INR
  status: AppointmentStatus;
  notes?: string;
  createdAt: string; // ISO
}

/* ---------- Payments ---------- */
export const PAYMENT_METHODS = ["UPI", "Cash", "Card", "Net Banking"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ["Paid", "Pending", "Partial", "Refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface Payment {
  id: ID; // "PY-8801"
  invoiceNo: string; // "INV-2026-0412"
  patientId?: ID;
  patientName: string;
  appointmentId?: ID;
  description: string; // usually a Service name
  amount: number; // billed, INR
  paid: number; // collected so far, INR
  method?: PaymentMethod;
  status: PaymentStatus;
  date: string; // YYYY-MM-DD (invoice date)
  paidAt?: string; // ISO, last collection
}

/* ---------- Activity feed ---------- */
export type ActivityKind = "lead" | "appointment" | "patient" | "payment" | "system";
export interface Activity {
  id: ID;
  at: string; // ISO
  kind: ActivityKind;
  title: string; // "New website enquiry from Sneha Patil"
  detail?: string;
  refId?: ID;
}

/* ---------- Settings ---------- */
export interface ClinicSettings {
  clinicName: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  hours: string; // human-readable
  consultationFee: number; // default first-consultation fee, INR
  gstin?: string;
  adminName: string;
  adminRole: string;
  adminEmail: string;
  notifications: {
    newLead: boolean;
    appointmentReminders: boolean;
    paymentReceipts: boolean;
    dailySummary: boolean;
  };
}

/* ---------- Database ---------- */
export interface DB {
  version: 1;
  seededAt: string; // ISO
  leads: Lead[];
  patients: Patient[];
  appointments: Appointment[];
  payments: Payment[];
  dermatologists: Dermatologist[];
  activities: Activity[]; // newest first, capped at 200
  settings: ClinicSettings;
  importedWebsiteIds: string[]; // public-site lead ids already pulled in
  counters: Record<"lead" | "patient" | "appointment" | "payment" | "invoice", number>;
}

/* ---------- Store API (implemented in src/data/store.tsx, consumed via useData()) ---------- */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export type NewLead = Omit<Lead, "id" | "createdAt" | "notes" | "status"> & { status?: LeadStatus; createdAt?: string };
export type NewPatient = Omit<Patient, "id" | "registeredAt" | "treatments"> & { treatments?: Service[]; registeredAt?: string };
export type NewAppointment = Omit<Appointment, "id" | "createdAt" | "status" | "duration"> & { status?: AppointmentStatus; duration?: number };
export type NewPayment = Omit<Payment, "id" | "invoiceNo" | "status"> & { status?: PaymentStatus };

export interface DataApi {
  db: DB;
  /** Leads */
  addLead(input: NewLead): Result<Lead>;
  updateLead(id: ID, patch: Partial<Omit<Lead, "id">>): Result<Lead>;
  setLeadStatus(id: ID, status: LeadStatus): void; // logs a status note + activity
  deleteLead(id: ID): void;
  addLeadNote(id: ID, text: string, kind?: NoteKind): void; // call/whatsapp/email also set lastContactedAt
  /** Creates (or links by phone) a Patient, sets lead status "Converted" + patientId. */
  convertLead(id: ID): Result<Patient>;
  /** Patients */
  addPatient(input: NewPatient): Result<Patient>; // rejects duplicate phone
  updatePatient(id: ID, patch: Partial<Omit<Patient, "id">>): Result<Patient>;
  deletePatient(id: ID): void; // keeps appointments/payments (history) but unlinks
  /** Appointments: reject double-booking the same dermatologist in an overlapping slot, and Sundays/outside hours. */
  addAppointment(input: NewAppointment): Result<Appointment>; // if leadId given and lead not Converted → lead status "Booked"
  updateAppointment(id: ID, patch: Partial<Omit<Appointment, "id">>): Result<Appointment>; // same validation for reschedules
  setAppointmentStatus(id: ID, status: AppointmentStatus): void; // "Completed" auto-creates a Pending payment if none linked
  deleteAppointment(id: ID): void;
  findConflict(date: string, time: string, duration: number, dermatologistId: ID, excludeId?: ID): Appointment | undefined;
  /** Payments */
  addPayment(input: NewPayment): Result<Payment>; // status derived from amount/paid unless "Refunded"
  updatePayment(id: ID, patch: Partial<Omit<Payment, "id" | "invoiceNo">>): Result<Payment>;
  recordCollection(id: ID, amount: number, method: PaymentMethod): Result<Payment>;
  deletePayment(id: ID): void;
  /** Settings & data */
  updateSettings(patch: Partial<ClinicSettings>): void;
  resetDemoData(): void; // re-seed fresh demo data (keeps nothing)
  /** Pulls any new enquiries from the public website (localStorage "apex.leads"). Returns count imported. */
  syncWebsiteLeads(): number;
}

/* ---------- Public-site integration contract ----------
   The public site (apex-clinic/index.html) stores enquiries in localStorage["apex.leads"]
   (JSON array, newest first). Legacy rows have {id, ts, name, phone, interest, pref, heard, msg, page, status}.
   New rows written by the updated booking form ALSO include:
     email?: string, age?: number, gender?: "Female"|"Male"|"Other",
     concern: Service (one of SERVICES), prefDate?: "YYYY-MM-DD", prefTime?: PreferredTime
   The dashboard imports each row once (tracked by DB.importedWebsiteIds) as a Lead with source "Website".
*/
export const WEBSITE_LEADS_KEY = "apex.leads";
export const DB_KEY = "apex.crm.v1";
export const SESSION_KEY = "apex.crm.session";
