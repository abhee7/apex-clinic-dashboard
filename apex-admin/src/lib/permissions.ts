/*
 * UI-side role model. It only decides what to SHOW; the database enforces the same rules with
 * Row Level Security (see docs/production-design.md §4), so hiding a button is never the protection.
 */
export type StaffRole = "owner" | "admin" | "dermatologist" | "receptionist" | "staff";

export const ROLE_LABEL: Record<StaffRole, string> = {
  owner: "Clinic owner",
  admin: "Administrator",
  dermatologist: "Dermatologist",
  receptionist: "Receptionist",
  staff: "Clinic staff",
};

export type Area =
  | "overview"
  | "leads"
  | "appointments"
  | "patients"
  | "consultations"
  | "prescriptions"
  | "billing"
  | "inventory"
  | "packages"
  | "reports"
  | "staff"
  | "settings"
  | "audit";

const ALL: StaffRole[] = ["owner", "admin", "dermatologist", "receptionist", "staff"];
const ADMIN: StaffRole[] = ["owner", "admin"];

/** Which roles can open each area. */
export const AREA_ROLES: Record<Area, StaffRole[]> = {
  overview: ALL,
  leads: ALL,
  appointments: ALL,
  patients: ALL,
  consultations: ["owner", "admin", "dermatologist"],
  prescriptions: ["owner", "admin", "dermatologist", "receptionist"],
  billing: ALL,
  inventory: ALL,
  packages: ALL,
  reports: ["owner", "admin", "dermatologist"],
  staff: ADMIN,
  settings: ALL, // everyone sees their own profile; clinic-wide tabs are admin-only inside the page
  audit: ADMIN,
};

/** Fine-grained actions the UI needs to decide on. Mirrors the RLS matrix. */
export type Action =
  | "lead.write"
  | "appointment.manage" // confirm/reschedule/cancel/assign
  | "appointment.clinicalStatus" // check-in → in consultation → completed (own)
  | "patient.write"
  | "patient.merge"
  | "consultation.write"
  | "prescription.write"
  | "invoice.write"
  | "invoice.voidRefund"
  | "package.sell"
  | "package.manageCatalogue"
  | "inventory.manageItems"
  | "inventory.recordSale"
  | "inventory.recordConsumption"
  | "settings.clinic"
  | "staff.manage"
  | "lead.export" // bulk CSV of enquiries (personal data): owner/admin, logged with log_export
  | "invoice.export" // bulk CSV of invoices: owner/admin, logged with log_export
  | "document.delete" // soft-delete patient documents (delete_patient_document)
  | "lead.erase"; // permanent erasure of an enquiry (data-protection request)

const ACTION_ROLES: Record<Action, StaffRole[]> = {
  "lead.write": ["owner", "admin", "receptionist"],
  "appointment.manage": ["owner", "admin", "receptionist"],
  "appointment.clinicalStatus": ["owner", "admin", "dermatologist", "receptionist"],
  "patient.write": ["owner", "admin", "dermatologist", "receptionist"],
  "patient.merge": ADMIN,
  "consultation.write": ["dermatologist"],
  "prescription.write": ["dermatologist"],
  "invoice.write": ["owner", "admin", "receptionist"],
  "invoice.voidRefund": ADMIN,
  "package.sell": ["owner", "admin", "receptionist"],
  "package.manageCatalogue": ADMIN,
  "inventory.manageItems": ADMIN,
  "inventory.recordSale": ["owner", "admin", "receptionist"],
  "inventory.recordConsumption": ["owner", "admin", "dermatologist", "staff"],
  "settings.clinic": ADMIN,
  "staff.manage": ADMIN,
  "lead.export": ADMIN,
  "invoice.export": ADMIN,
  "document.delete": ["owner", "admin", "dermatologist", "receptionist"], // receptionist: non-clinical categories only

  "lead.erase": ADMIN,
};

export function canOpen(role: StaffRole | undefined, area: Area) {
  return !!role && AREA_ROLES[area].includes(role);
}

export function can(role: StaffRole | undefined, action: Action) {
  return !!role && ACTION_ROLES[action].includes(role);
}
