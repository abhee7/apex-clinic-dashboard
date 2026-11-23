/* =====================================================================
   Data store: localStorage-backed DB + the DataApi (see src/types.ts).
   Every mutation is a pure "op" (db, args, now) → { db, result }, run
   against a ref so several calls in one event handler never lose writes.
   ===================================================================== */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  APPOINTMENT_DURATION,
  APPOINTMENT_STATUSES,
  APPOINTMENT_TYPES,
  DB_KEY,
  GENDERS,
  LEAD_SOURCES,
  LEAD_STATUSES,
  PAYMENT_METHODS,
  PREFERRED_TIMES,
  SERVICES,
  WEBSITE_LEADS_KEY,
  type Activity,
  type Appointment,
  type AppointmentStatus,
  type ClinicSettings,
  type DataApi,
  type DB,
  type ID,
  type Lead,
  type LeadStatus,
  type NewAppointment,
  type NewLead,
  type NewPatient,
  type NewPayment,
  type NoteKind,
  type Patient,
  type Payment,
  type PaymentMethod,
  type PaymentStatus,
  type Result,
  type Service,
} from "../types";
import { createSeedDB, defaultSettings } from "./seed";
import {
  clinicHoursError,
  findConflictIn,
  formatINR,
  formatTime12,
  isActiveAppointment,
  isValidISODate,
  isValidPhone,
  isValidTime,
  normalizePhone,
  toDate,
  todayISO,
} from "./selectors";
import { importWebsiteLeads, makeActivity, makeNote, nextId, pushActivities, readWebsiteRows } from "./websiteSync";

/* ============================================================ helpers */

type Op<T> = { db: DB; result: T };

const ok = <T,>(value: T): Result<T> => ({ ok: true, value });
const fail = <T,>(error: string): Result<T> => ({ ok: false, error });

const includes = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === "string" && (list as readonly string[]).includes(v);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayLabel = (iso: string): string => {
  const d = toDate(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

function cleanName(raw: unknown, label = "Name"): Result<string> {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (name.length < 2) return fail(`${label} must be at least 2 characters.`);
  if (name.length > 80) return fail(`${label} is too long (80 characters max).`);
  return ok(name);
}

function cleanPhone(raw: unknown): Result<string> {
  const digits = normalizePhone(typeof raw === "string" || typeof raw === "number" ? String(raw) : "");
  if (!isValidPhone(digits)) return fail("Enter a valid 10-digit Indian mobile number (starting with 6–9).");
  return ok(digits);
}

function cleanEmail(raw: unknown): Result<string | undefined> {
  if (raw === undefined || raw === null) return ok(undefined);
  if (typeof raw !== "string") return fail("Enter a valid email address.");
  const email = raw.trim().toLowerCase();
  if (!email) return ok(undefined);
  // no URL / header metacharacters, so the address is safe inside mailto: links
  if (email.length > 120 || !/^[^\s@?&=#<>"(),;:\\/]+@[^\s@?&=#<>"(),;:\\/]+\.[^\s@?&=#<>"(),;:\\/]{2,}$/.test(email))
    return fail("Enter a valid email address.");
  return ok(email);
}

function cleanAge(raw: unknown): Result<number | undefined> {
  if (raw === undefined || raw === null || raw === "") return ok(undefined);
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || Math.round(n) < 1 || Math.round(n) > 110) return fail("Age must be between 1 and 110.");
  return ok(Math.round(n));
}

function cleanText(raw: unknown, max: number): string | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.trim().slice(0, max);
  return s ? s : undefined;
}

/** Drops keys whose value is undefined (keeps stored JSON tidy). */
function compact<T extends object>(obj: T): T {
  const out = { ...obj };
  for (const k of Object.keys(out) as Array<keyof T>) if (out[k] === undefined) delete out[k];
  return out;
}

function derivePaymentStatus(amount: number, paid: number, explicit?: PaymentStatus): PaymentStatus {
  if (explicit === "Refunded") return "Refunded";
  if (paid >= amount) return "Paid";
  if (paid > 0) return "Partial";
  return "Pending";
}

const byDateTime = (a: Appointment, b: Appointment): number => (a.date + a.time).localeCompare(b.date + b.time);

function withActivity(db: DB, activity: Activity): DB {
  return { ...db, activities: pushActivities(db.activities, activity) };
}

function replaceById<T extends { id: ID }>(list: readonly T[], item: T): T[] {
  return list.map((x) => (x.id === item.id ? item : x));
}

function dermName(db: DB, id: ID): string {
  return db.dermatologists.find((d) => d.id === id)?.name ?? "The dermatologist";
}

/* ============================================================== leads */

const SOURCE_NOTE: Record<string, string> = {
  Website: "Received via website enquiry form",
  Instagram: "Enquiry via Instagram DM",
  WhatsApp: "Enquiry via WhatsApp",
  "Walk-in": "Walk-in enquiry at the front desk",
  Phone: "Incoming call enquiry",
  Referral: "Referred by an existing patient",
  Manual: "Lead added manually",
};

function addLeadOp(db: DB, input: NewLead, now: Date): Op<Result<Lead>> {
  const name = cleanName(input.name);
  if (!name.ok) return { db, result: name };
  const phone = cleanPhone(input.phone);
  if (!phone.ok) return { db, result: phone };
  const email = cleanEmail(input.email);
  if (!email.ok) return { db, result: email };
  const age = cleanAge(input.age);
  if (!age.ok) return { db, result: age };
  if (!includes(SERVICES, input.concern)) return { db, result: fail("Please choose a concern.") };
  if (!includes(LEAD_SOURCES, input.source)) return { db, result: fail("Please choose a lead source.") };
  const status: LeadStatus = includes(LEAD_STATUSES, input.status) ? input.status : "New";
  if (input.preferredDate && !isValidISODate(input.preferredDate)) return { db, result: fail("Preferred date is not valid.") };

  const createdAt = input.createdAt && !Number.isNaN(Date.parse(input.createdAt)) ? new Date(input.createdAt).toISOString() : now.toISOString();
  const alloc = nextId(db.counters, "lead", now);
  const lead: Lead = compact({
    ...input,
    id: alloc.id,
    name: name.value,
    phone: phone.value,
    email: email.value,
    age: age.value,
    gender: includes(GENDERS, input.gender) ? input.gender : undefined,
    preferredTime: includes(PREFERRED_TIMES, input.preferredTime) ? input.preferredTime : undefined,
    message: cleanText(input.message, 1000),
    status,
    createdAt,
    notes: [makeNote("system", SOURCE_NOTE[input.source] ?? "Lead added", createdAt)],
  });
  const next: DB = {
    ...db,
    counters: alloc.counters,
    leads: [lead, ...db.leads],
  };
  return {
    db: withActivity(next, makeActivity("lead", `New lead: ${lead.name}`, { detail: `${lead.source} · ${lead.concern}`, refId: lead.id })),
    result: ok(lead),
  };
}

function updateLeadOp(db: DB, id: ID, patch: Partial<Omit<Lead, "id">>, now: Date): Op<Result<Lead>> {
  const lead = db.leads.find((l) => l.id === id);
  if (!lead) return { db, result: fail("Lead not found.") };
  const merged: Lead = { ...lead, ...patch, id };
  if ("name" in patch) {
    const r = cleanName(patch.name);
    if (!r.ok) return { db, result: r };
    merged.name = r.value;
  }
  if ("phone" in patch) {
    const r = cleanPhone(patch.phone);
    if (!r.ok) return { db, result: r };
    merged.phone = r.value;
  }
  if ("email" in patch) {
    const r = cleanEmail(patch.email);
    if (!r.ok) return { db, result: r };
    merged.email = r.value;
  }
  if ("age" in patch) {
    const r = cleanAge(patch.age);
    if (!r.ok) return { db, result: r };
    merged.age = r.value;
  }
  if (!includes(SERVICES, merged.concern)) return { db, result: fail("Please choose a concern.") };
  if (!includes(LEAD_SOURCES, merged.source)) return { db, result: fail("Please choose a lead source.") };
  if (!includes(LEAD_STATUSES, merged.status)) return { db, result: fail("Unknown lead status.") };
  if (merged.preferredDate && !isValidISODate(merged.preferredDate)) return { db, result: fail("Preferred date is not valid.") };
  if ("message" in patch) merged.message = cleanText(patch.message, 1000);

  const statusChanged = merged.status !== lead.status;
  if (statusChanged && merged.status === "Converted" && !merged.patientId) {
    // convert through the proper flow (creates/links the patient)
    const base: DB = { ...db, leads: replaceById(db.leads, compact({ ...merged, status: lead.status })) };
    const conv = convertLeadOp(base, id, now);
    if (!conv.result.ok) return { db, result: conv.result };
    const final = conv.db.leads.find((l) => l.id === id);
    return { db: conv.db, result: final ? ok(final) : fail("Lead not found.") };
  }
  if (statusChanged) {
    merged.notes = [makeNote("status", `Status changed from ${lead.status} to ${merged.status}`, now.toISOString()), ...merged.notes];
  }
  const saved = compact(merged);
  const next: DB = { ...db, leads: replaceById(db.leads, saved) };
  const title = statusChanged ? `${saved.name} moved to ${saved.status}` : `Lead details updated: ${saved.name}`;
  return { db: withActivity(next, makeActivity("lead", title, { refId: id })), result: ok(saved) };
}

function setLeadStatusOp(db: DB, id: ID, status: LeadStatus, now: Date): Op<void> {
  const lead = db.leads.find((l) => l.id === id);
  if (!lead || lead.status === status || !includes(LEAD_STATUSES, status)) return { db, result: undefined };
  if (status === "Converted" && !lead.patientId) {
    const conv = convertLeadOp(db, id, now);
    return { db: conv.db, result: undefined };
  }
  const updated: Lead = {
    ...lead,
    status,
    notes: [makeNote("status", `Status changed from ${lead.status} to ${status}`, now.toISOString()), ...lead.notes],
  };
  const next: DB = { ...db, leads: replaceById(db.leads, updated) };
  return {
    db: withActivity(next, makeActivity("lead", `${lead.name} moved to ${status}`, { detail: `Was ${lead.status}`, refId: id })),
    result: undefined,
  };
}

function deleteLeadOp(db: DB, id: ID): Op<void> {
  const lead = db.leads.find((l) => l.id === id);
  if (!lead) return { db, result: undefined };
  const next: DB = {
    ...db,
    leads: db.leads.filter((l) => l.id !== id),
    patients: db.patients.map((p) => (p.leadId === id ? compact({ ...p, leadId: undefined }) : p)),
    appointments: db.appointments.map((a) => (a.leadId === id ? compact({ ...a, leadId: undefined }) : a)),
  };
  return { db: withActivity(next, makeActivity("lead", `Lead deleted: ${lead.name}`, { refId: id })), result: undefined };
}

const CONTACT_KINDS: readonly NoteKind[] = ["call", "whatsapp", "email"];

function addLeadNoteOp(db: DB, id: ID, text: string, kind: NoteKind, now: Date): Op<void> {
  const lead = db.leads.find((l) => l.id === id);
  const body = cleanText(text, 1000);
  if (!lead || !body) return { db, result: undefined };
  const nowIso = now.toISOString();
  const isContact = CONTACT_KINDS.includes(kind);
  const notes = [makeNote(kind, body, nowIso), ...lead.notes];
  const updated: Lead = { ...lead, notes };
  if (isContact) {
    updated.lastContactedAt = nowIso;
    if (lead.status === "New") {
      updated.status = "Contacted";
      updated.notes = [makeNote("status", "Status changed from New to Contacted", nowIso), ...notes];
    }
  }
  const title =
    kind === "call"
      ? `Call logged with ${lead.name}`
      : kind === "whatsapp"
        ? `WhatsApp message logged for ${lead.name}`
        : kind === "email"
          ? `Email logged for ${lead.name}`
          : `Note added for ${lead.name}`;
  const next: DB = { ...db, leads: replaceById(db.leads, updated) };
  return { db: withActivity(next, makeActivity("lead", title, { detail: body.slice(0, 120), refId: id })), result: undefined };
}

function convertLeadOp(db: DB, id: ID, now: Date): Op<Result<Patient>> {
  const lead = db.leads.find((l) => l.id === id);
  if (!lead) return { db, result: fail("Lead not found.") };
  const existingLinked = lead.patientId ? db.patients.find((p) => p.id === lead.patientId) : undefined;
  if (lead.status === "Converted" && existingLinked) return { db, result: ok(existingLinked) };

  let patients = db.patients;
  let counters = db.counters;
  let patient = existingLinked ?? db.patients.find((p) => p.phone === lead.phone);
  const nowIso = now.toISOString();
  let linkedExisting = false;
  if (patient) {
    linkedExisting = true;
    if (!patient.leadId || !patient.source) {
      const linked: Patient = { ...patient, leadId: patient.leadId ?? lead.id, source: patient.source ?? lead.source };
      patients = replaceById(patients, linked);
      patient = linked;
    }
  } else {
    const name = cleanName(lead.name);
    if (!name.ok) return { db, result: name };
    const phone = cleanPhone(lead.phone);
    if (!phone.ok) return { db, result: phone };
    const alloc = nextId(counters, "patient", now);
    counters = alloc.counters;
    patient = compact<Patient>({
      id: alloc.id,
      name: name.value,
      phone: phone.value,
      email: lead.email,
      age: lead.age,
      gender: lead.gender,
      registeredAt: nowIso,
      concern: lead.concern,
      treatments: [],
      leadId: lead.id,
      source: lead.source,
    });
    patients = [patient, ...patients];
  }
  const pid = patient.id;
  const pname = patient.name;
  const updatedLead: Lead = {
    ...lead,
    status: "Converted",
    patientId: pid,
    notes: [
      makeNote("status", linkedExisting ? `Converted, linked to existing patient ${pid}` : `Converted to patient ${pid}`, nowIso),
      ...lead.notes,
    ],
  };
  const linkedApptIds = new Set<ID>();
  const appointments = db.appointments.map((a) => {
    if (a.leadId === lead.id && !a.patientId) {
      linkedApptIds.add(a.id);
      return { ...a, patientId: pid, patientName: pname };
    }
    return a;
  });
  const payments = db.payments.map((p) =>
    p.appointmentId && linkedApptIds.has(p.appointmentId) && !p.patientId ? { ...p, patientId: pid } : p,
  );
  // treatments from already-completed appointments of this lead
  const completedTreatments = appointments
    .filter((a) => linkedApptIds.has(a.id) && a.status === "Completed")
    .map((a) => a.treatment);
  if (completedTreatments.length) {
    const p = patients.find((x) => x.id === pid);
    if (p) {
      const treatments = [...p.treatments];
      for (const t of completedTreatments) if (!treatments.includes(t)) treatments.push(t);
      patient = { ...p, treatments };
      patients = replaceById(patients, patient);
    }
  }
  const next: DB = {
    ...db,
    counters,
    patients,
    appointments,
    payments,
    leads: replaceById(db.leads, updatedLead),
  };
  return {
    db: withActivity(next, makeActivity("patient", "Lead converted to patient", { detail: `${pname} · ${pid}`, refId: pid })),
    result: ok(patient),
  };
}

/* =========================================================== patients */

function validTreatments(list: unknown): Service[] {
  if (!Array.isArray(list)) return [];
  const out: Service[] = [];
  for (const t of list) if (includes(SERVICES, t) && !out.includes(t)) out.push(t);
  return out;
}

function addPatientOp(db: DB, input: NewPatient, now: Date): Op<Result<Patient>> {
  const name = cleanName(input.name);
  if (!name.ok) return { db, result: name };
  const phone = cleanPhone(input.phone);
  if (!phone.ok) return { db, result: phone };
  const email = cleanEmail(input.email);
  if (!email.ok) return { db, result: email };
  const age = cleanAge(input.age);
  if (!age.ok) return { db, result: age };
  if (!includes(SERVICES, input.concern)) return { db, result: fail("Please choose a primary concern.") };
  const dup = db.patients.find((p) => p.phone === phone.value);
  if (dup) return { db, result: fail(`A patient with this phone number already exists (${dup.id}).`) };

  const alloc = nextId(db.counters, "patient", now);
  const registeredAt =
    input.registeredAt && !Number.isNaN(Date.parse(input.registeredAt)) ? new Date(input.registeredAt).toISOString() : now.toISOString();
  const patient: Patient = compact({
    ...input,
    id: alloc.id,
    name: name.value,
    phone: phone.value,
    email: email.value,
    age: age.value,
    gender: includes(GENDERS, input.gender) ? input.gender : undefined,
    source: includes(LEAD_SOURCES, input.source) ? input.source : undefined,
    notes: cleanText(input.notes, 500),
    registeredAt,
    treatments: validTreatments(input.treatments),
  });
  const next: DB = { ...db, counters: alloc.counters, patients: [patient, ...db.patients] };
  return {
    db: withActivity(next, makeActivity("patient", `New patient registered: ${patient.name}`, { detail: patient.concern, refId: patient.id })),
    result: ok(patient),
  };
}

function updatePatientOp(db: DB, id: ID, patch: Partial<Omit<Patient, "id">>): Op<Result<Patient>> {
  const patient = db.patients.find((p) => p.id === id);
  if (!patient) return { db, result: fail("Patient not found.") };
  const merged: Patient = { ...patient, ...patch, id };
  if ("name" in patch) {
    const r = cleanName(patch.name);
    if (!r.ok) return { db, result: r };
    merged.name = r.value;
  }
  if ("phone" in patch) {
    const r = cleanPhone(patch.phone);
    if (!r.ok) return { db, result: r };
    const dup = db.patients.find((p) => p.phone === r.value && p.id !== id);
    if (dup) return { db, result: fail(`A patient with this phone number already exists (${dup.id}).`) };
    merged.phone = r.value;
  }
  if ("email" in patch) {
    const r = cleanEmail(patch.email);
    if (!r.ok) return { db, result: r };
    merged.email = r.value;
  }
  if ("age" in patch) {
    const r = cleanAge(patch.age);
    if (!r.ok) return { db, result: r };
    merged.age = r.value;
  }
  if ("notes" in patch) merged.notes = cleanText(patch.notes, 500);
  if ("treatments" in patch) merged.treatments = validTreatments(patch.treatments);
  if (!includes(SERVICES, merged.concern)) return { db, result: fail("Please choose a primary concern.") };
  const saved = compact(merged);

  const renamed = saved.name !== patient.name;
  const rephoned = saved.phone !== patient.phone;
  const next: DB = {
    ...db,
    patients: replaceById(db.patients, saved),
    appointments:
      renamed || rephoned
        ? db.appointments.map((a) => (a.patientId === id ? { ...a, patientName: saved.name, phone: saved.phone } : a))
        : db.appointments,
    payments: renamed ? db.payments.map((p) => (p.patientId === id ? { ...p, patientName: saved.name } : p)) : db.payments,
  };
  return {
    db: withActivity(next, makeActivity("patient", `Patient details updated: ${saved.name}`, { refId: id })),
    result: ok(saved),
  };
}

function deletePatientOp(db: DB, id: ID): Op<void> {
  const patient = db.patients.find((p) => p.id === id);
  if (!patient) return { db, result: undefined };
  const next: DB = {
    ...db,
    patients: db.patients.filter((p) => p.id !== id),
    appointments: db.appointments.map((a) => (a.patientId === id ? compact({ ...a, patientId: undefined }) : a)),
    payments: db.payments.map((p) => (p.patientId === id ? compact({ ...p, patientId: undefined }) : p)),
    leads: db.leads.map((l) => (l.patientId === id ? compact({ ...l, patientId: undefined }) : l)),
  };
  return {
    db: withActivity(next, makeActivity("patient", `Patient record deleted: ${patient.name}`, { detail: id })),
    result: undefined,
  };
}

/* ======================================================= appointments */

function conflictMessage(db: DB, conflict: Appointment): string {
  return `${dermName(db, conflict.dermatologistId)} already has ${conflict.patientName} at ${formatTime12(conflict.time)}.`;
}

/** Hours + double-booking checks for an appointment as it would be saved. */
function slotError(db: DB, a: Appointment, excludeId?: ID): string | null {
  if (!isValidISODate(a.date)) return "Please choose a valid date.";
  if (!isValidTime(a.time)) return "Please choose a valid time.";
  if (!Number.isInteger(a.duration) || a.duration < 5 || a.duration > 480) return "Duration must be between 5 and 480 minutes.";
  if (!isActiveAppointment(a.status)) return null;
  const hoursErr = clinicHoursError(a.date, a.time, a.duration);
  if (hoursErr) return hoursErr;
  const conflict = findConflictIn(db.appointments, a.date, a.time, a.duration, a.dermatologistId, excludeId);
  return conflict ? conflictMessage(db, conflict) : null;
}

/** Side effects of entering a status (currently: Completed → invoice + treatments). */
function applyStatusEffects(db: DB, appt: Appointment, now: Date): { db: DB; detail?: string } {
  if (appt.status !== "Completed") return { db };
  let next = db;
  let detail: string | undefined;
  if (appt.fee > 0 && !db.payments.some((p) => p.appointmentId === appt.id)) {
    const pay = nextId(next.counters, "payment", now);
    const inv = nextId(pay.counters, "invoice", now);
    const payment: Payment = compact({
      id: pay.id,
      invoiceNo: inv.id,
      patientId: appt.patientId,
      patientName: appt.patientName,
      appointmentId: appt.id,
      description: appt.treatment,
      amount: appt.fee,
      paid: 0,
      status: "Pending",
      date: appt.date,
    });
    next = { ...next, counters: inv.counters, payments: [payment, ...next.payments] };
    detail = `Invoice ${payment.invoiceNo} raised · ${formatINR(payment.amount)} pending`;
  }
  if (appt.patientId) {
    const p = next.patients.find((x) => x.id === appt.patientId);
    if (p && !p.treatments.includes(appt.treatment)) {
      next = { ...next, patients: replaceById(next.patients, { ...p, treatments: [...p.treatments, appt.treatment] }) };
    }
  }
  return { db: next, detail };
}

function statusTitle(status: AppointmentStatus, name: string): string {
  switch (status) {
    case "Completed":
      return `Consultation completed: ${name}`;
    case "Cancelled":
      return `Appointment cancelled: ${name}`;
    case "No-show":
      return `Marked as no-show: ${name}`;
    case "Checked-in":
      return `${name} checked in`;
    case "Confirmed":
      return `Appointment confirmed for ${name}`;
    case "Scheduled":
      return `Appointment rescheduled for ${name}`;
  }
}

function insertSorted(list: readonly Appointment[], appt: Appointment): Appointment[] {
  return [...list.filter((a) => a.id !== appt.id), appt].sort(byDateTime);
}

function addAppointmentOp(db: DB, input: NewAppointment, now: Date): Op<Result<Appointment>> {
  const name = cleanName(input.patientName, "Patient name");
  if (!name.ok) return { db, result: name };
  const phone = cleanPhone(input.phone);
  if (!phone.ok) return { db, result: phone };
  if (!includes(APPOINTMENT_TYPES, input.type)) return { db, result: fail("Please choose an appointment type.") };
  if (!includes(SERVICES, input.treatment)) return { db, result: fail("Please choose a treatment.") };
  if (!db.dermatologists.some((d) => d.id === input.dermatologistId)) return { db, result: fail("Please choose a dermatologist.") };
  if (!isValidISODate(input.date)) return { db, result: fail("Please choose a valid date.") };
  if (input.date < todayISO(now)) return { db, result: fail("Appointments can't be booked for a past date.") };
  const fee = Math.round(Number(input.fee));
  if (!Number.isFinite(fee) || fee < 0) return { db, result: fail("Fee can't be negative.") };
  const status: AppointmentStatus = includes(APPOINTMENT_STATUSES, input.status) ? input.status : "Scheduled";

  // links: explicit patient → lead's patient → patient with the same phone
  const lead = input.leadId ? db.leads.find((l) => l.id === input.leadId) : undefined;
  let patient = input.patientId ? db.patients.find((p) => p.id === input.patientId) : undefined;
  if (!patient && lead?.patientId) patient = db.patients.find((p) => p.id === lead.patientId);
  if (!patient && !lead) patient = db.patients.find((p) => p.phone === phone.value);

  const alloc = nextId(db.counters, "appointment", now);
  const appt: Appointment = compact({
    ...input,
    id: alloc.id,
    patientId: patient?.id,
    leadId: lead?.id,
    patientName: name.value,
    phone: phone.value,
    duration: input.duration ?? APPOINTMENT_DURATION[input.type],
    fee,
    status,
    notes: cleanText(input.notes, 500),
    createdAt: now.toISOString(),
  });
  const err = slotError(db, appt);
  if (err) return { db, result: fail(err) };

  let next: DB = { ...db, counters: alloc.counters, appointments: insertSorted(db.appointments, appt) };
  if (lead && lead.status !== "Converted" && lead.status !== "Booked") {
    const updatedLead: Lead = {
      ...lead,
      status: "Booked",
      notes: [
        makeNote("status", `Booked ${appt.type.toLowerCase()} for ${dayLabel(appt.date)}, ${formatTime12(appt.time)}`, now.toISOString()),
        ...lead.notes,
      ],
    };
    next = { ...next, leads: replaceById(next.leads, updatedLead) };
  }
  const effects = applyStatusEffects(next, appt, now);
  next = effects.db;
  const detail = `${appt.type} · ${dayLabel(appt.date)}, ${formatTime12(appt.time)} · ${dermName(db, appt.dermatologistId)}`;
  return {
    db: withActivity(next, makeActivity("appointment", `Appointment booked for ${appt.patientName}`, { detail, refId: appt.id })),
    result: ok(appt),
  };
}

function updateAppointmentOp(db: DB, id: ID, patch: Partial<Omit<Appointment, "id">>, now: Date): Op<Result<Appointment>> {
  const old = db.appointments.find((a) => a.id === id);
  if (!old) return { db, result: fail("Appointment not found.") };
  const merged: Appointment = { ...old, ...patch, id };
  if ("patientName" in patch) {
    const r = cleanName(patch.patientName, "Patient name");
    if (!r.ok) return { db, result: r };
    merged.patientName = r.value;
  }
  if ("phone" in patch) {
    const r = cleanPhone(patch.phone);
    if (!r.ok) return { db, result: r };
    merged.phone = r.value;
  }
  if (!includes(APPOINTMENT_TYPES, merged.type)) return { db, result: fail("Please choose an appointment type.") };
  if (!includes(SERVICES, merged.treatment)) return { db, result: fail("Please choose a treatment.") };
  if (!includes(APPOINTMENT_STATUSES, merged.status)) return { db, result: fail("Unknown appointment status.") };
  if (!db.dermatologists.some((d) => d.id === merged.dermatologistId)) return { db, result: fail("Please choose a dermatologist.") };
  if ("type" in patch && patch.type !== old.type && !("duration" in patch)) merged.duration = APPOINTMENT_DURATION[merged.type];
  if ("fee" in patch) {
    const fee = Math.round(Number(patch.fee));
    if (!Number.isFinite(fee) || fee < 0) return { db, result: fail("Fee can't be negative.") };
    merged.fee = fee;
  }
  if ("notes" in patch) merged.notes = cleanText(patch.notes, 500);

  const slotChanged =
    merged.date !== old.date ||
    merged.time !== old.time ||
    merged.duration !== old.duration ||
    merged.dermatologistId !== old.dermatologistId ||
    (isActiveAppointment(merged.status) && !isActiveAppointment(old.status));
  if (slotChanged) {
    const err = slotError(db, merged, id);
    if (err) return { db, result: fail(err) };
  }
  const saved = compact(merged);
  let next: DB = { ...db, appointments: insertSorted(db.appointments, saved) };
  const statusChanged = saved.status !== old.status;
  let detail: string | undefined;
  if (statusChanged) {
    const effects = applyStatusEffects(next, saved, now);
    next = effects.db;
    detail = effects.detail;
  }
  const rescheduled = saved.date !== old.date || saved.time !== old.time;
  const title = statusChanged
    ? statusTitle(saved.status, saved.patientName)
    : rescheduled
      ? `Appointment rescheduled for ${saved.patientName}`
      : `Appointment updated for ${saved.patientName}`;
  if (!detail && rescheduled) detail = `${dayLabel(saved.date)}, ${formatTime12(saved.time)} · ${dermName(db, saved.dermatologistId)}`;
  return { db: withActivity(next, makeActivity("appointment", title, { detail, refId: id })), result: ok(saved) };
}

function setAppointmentStatusOp(db: DB, id: ID, status: AppointmentStatus, now: Date): Op<void> {
  const old = db.appointments.find((a) => a.id === id);
  if (!old || old.status === status || !includes(APPOINTMENT_STATUSES, status)) return { db, result: undefined };
  const saved: Appointment = { ...old, status };
  // re-activating a cancelled / no-show visit must not double-book its slot (callers check findConflict first)
  if (isActiveAppointment(status) && !isActiveAppointment(old.status) && slotError(db, saved, id)) return { db, result: undefined };
  const base: DB = { ...db, appointments: replaceById(db.appointments, saved) };
  const effects = applyStatusEffects(base, saved, now);
  const title = status === "Scheduled" ? `Appointment set to scheduled: ${saved.patientName}` : statusTitle(status, saved.patientName);
  return {
    db: withActivity(effects.db, makeActivity("appointment", title, { detail: effects.detail ?? `${saved.type} · ${saved.treatment}`, refId: id })),
    result: undefined,
  };
}

function deleteAppointmentOp(db: DB, id: ID): Op<void> {
  const appt = db.appointments.find((a) => a.id === id);
  if (!appt) return { db, result: undefined };
  const next: DB = {
    ...db,
    appointments: db.appointments.filter((a) => a.id !== id),
    payments: db.payments.map((p) => (p.appointmentId === id ? compact({ ...p, appointmentId: undefined }) : p)),
  };
  return {
    db: withActivity(next, makeActivity("appointment", `Appointment deleted: ${appt.patientName}`, { detail: `${appt.type} · ${dayLabel(appt.date)}` })),
    result: undefined,
  };
}

/* =========================================================== payments */

function cleanAmount(raw: unknown, label: string, allowZero: boolean): Result<number> {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return fail(`${label} must be a number.`);
  const v = Math.round(n);
  if (allowZero ? v < 0 : v <= 0) return fail(allowZero ? `${label} can't be negative.` : `${label} must be more than ₹0.`);
  return ok(v);
}

function addPaymentOp(db: DB, input: NewPayment, now: Date): Op<Result<Payment>> {
  const name = cleanName(input.patientName, "Patient name");
  if (!name.ok) return { db, result: name };
  const description = cleanText(input.description, 200);
  if (!description) return { db, result: fail("Please add a description.") };
  const amount = cleanAmount(input.amount, "Amount", false);
  if (!amount.ok) return { db, result: amount };
  const paid = cleanAmount(input.paid ?? 0, "Paid amount", true);
  if (!paid.ok) return { db, result: paid };
  if (paid.value > amount.value) return { db, result: fail("Paid amount can't be more than the bill amount.") };
  if (!isValidISODate(input.date)) return { db, result: fail("Please choose a valid invoice date.") };
  if (input.method !== undefined && !includes(PAYMENT_METHODS, input.method)) return { db, result: fail("Please choose a payment method.") };

  const appt = input.appointmentId ? db.appointments.find((a) => a.id === input.appointmentId) : undefined;
  const patient = input.patientId ? db.patients.find((p) => p.id === input.patientId) : undefined;
  const pay = nextId(db.counters, "payment", now);
  const inv = nextId(pay.counters, "invoice", now);
  const status = derivePaymentStatus(amount.value, paid.value, input.status);
  const payment: Payment = compact({
    ...input,
    id: pay.id,
    invoiceNo: inv.id,
    patientId: patient?.id ?? appt?.patientId,
    appointmentId: appt?.id,
    patientName: name.value,
    description,
    amount: amount.value,
    paid: paid.value,
    status,
    paidAt: paid.value > 0 ? (input.paidAt ?? now.toISOString()) : input.paidAt,
  });
  const next: DB = { ...db, counters: inv.counters, payments: [payment, ...db.payments] };
  const title =
    payment.paid > 0 && status !== "Refunded"
      ? `Payment of ${formatINR(payment.paid)} received from ${payment.patientName}`
      : `Invoice ${payment.invoiceNo} created for ${payment.patientName}`;
  return {
    db: withActivity(next, makeActivity("payment", title, { detail: `${payment.description} · ${payment.invoiceNo}`, refId: payment.id })),
    result: ok(payment),
  };
}

function updatePaymentOp(db: DB, id: ID, patch: Partial<Omit<Payment, "id" | "invoiceNo">>, now: Date): Op<Result<Payment>> {
  const old = db.payments.find((p) => p.id === id);
  if (!old) return { db, result: fail("Payment not found.") };
  const merged: Payment = { ...old, ...patch, id, invoiceNo: old.invoiceNo };
  if ("patientName" in patch) {
    const r = cleanName(patch.patientName, "Patient name");
    if (!r.ok) return { db, result: r };
    merged.patientName = r.value;
  }
  if ("description" in patch) {
    const d = cleanText(patch.description, 200);
    if (!d) return { db, result: fail("Please add a description.") };
    merged.description = d;
  }
  const amount = cleanAmount(merged.amount, "Amount", false);
  if (!amount.ok) return { db, result: amount };
  const paid = cleanAmount(merged.paid, "Paid amount", true);
  if (!paid.ok) return { db, result: paid };
  if (paid.value > amount.value) return { db, result: fail("Paid amount can't be more than the bill amount.") };
  if (!isValidISODate(merged.date)) return { db, result: fail("Please choose a valid invoice date.") };
  if (merged.method !== undefined && !includes(PAYMENT_METHODS, merged.method)) return { db, result: fail("Please choose a payment method.") };
  merged.amount = amount.value;
  merged.paid = paid.value;

  const explicit: PaymentStatus | undefined =
    patch.status === "Refunded" || (patch.status === undefined && old.status === "Refunded") ? "Refunded" : undefined;
  merged.status = derivePaymentStatus(merged.amount, merged.paid, explicit);
  if (merged.paid > old.paid && !("paidAt" in patch)) merged.paidAt = now.toISOString();
  const saved = compact(merged);

  const next: DB = { ...db, payments: replaceById(db.payments, saved) };
  let title: string;
  if (saved.status === "Refunded" && old.status !== "Refunded")
    title = saved.paid > 0 ? `Refund of ${formatINR(saved.paid)} issued to ${saved.patientName}` : `Invoice ${saved.invoiceNo} marked refunded`;
  else if (saved.paid > old.paid) title = `Payment of ${formatINR(saved.paid - old.paid)} received from ${saved.patientName}`;
  else title = `Invoice ${saved.invoiceNo} updated`;
  return { db: withActivity(next, makeActivity("payment", title, { detail: `${saved.description} · ${saved.invoiceNo}`, refId: id })), result: ok(saved) };
}

function recordCollectionOp(db: DB, id: ID, amountRaw: number, method: PaymentMethod, now: Date): Op<Result<Payment>> {
  const old = db.payments.find((p) => p.id === id);
  if (!old) return { db, result: fail("Payment not found.") };
  if (old.status === "Refunded") return { db, result: fail("This invoice has been refunded.") };
  const amount = cleanAmount(amountRaw, "Amount", false);
  if (!amount.ok) return { db, result: amount };
  if (!includes(PAYMENT_METHODS, method)) return { db, result: fail("Please choose a payment method.") };
  const due = old.amount - old.paid;
  if (due <= 0) return { db, result: fail("This invoice is already fully paid.") };
  const collected = Math.min(amount.value, due);
  const paid = old.paid + collected;
  const saved: Payment = { ...old, paid, method, paidAt: now.toISOString(), status: derivePaymentStatus(old.amount, paid) };
  const next: DB = { ...db, payments: replaceById(db.payments, saved) };
  return {
    db: withActivity(
      next,
      makeActivity("payment", `Payment of ${formatINR(collected)} received from ${saved.patientName}`, {
        detail: `${method} · ${saved.invoiceNo}${saved.status === "Partial" ? ` · ${formatINR(saved.amount - saved.paid)} due` : ""}`,
        refId: id,
      }),
    ),
    result: ok(saved),
  };
}

function deletePaymentOp(db: DB, id: ID): Op<void> {
  const p = db.payments.find((x) => x.id === id);
  if (!p) return { db, result: undefined };
  const next: DB = { ...db, payments: db.payments.filter((x) => x.id !== id) };
  return {
    db: withActivity(next, makeActivity("payment", `Invoice ${p.invoiceNo} deleted`, { detail: `${p.patientName} · ${formatINR(p.amount)}` })),
    result: undefined,
  };
}

/* ========================================================== settings */

function updateSettingsOp(db: DB, patch: Partial<ClinicSettings>): Op<void> {
  const settings: ClinicSettings = {
    ...db.settings,
    ...patch,
    notifications: { ...db.settings.notifications, ...(patch.notifications ?? {}) },
  };
  if (!Number.isFinite(settings.consultationFee) || settings.consultationFee < 0) settings.consultationFee = db.settings.consultationFee;
  settings.consultationFee = Math.round(settings.consultationFee);
  const next: DB = { ...db, settings };
  return { db: withActivity(next, makeActivity("system", "Clinic settings updated")), result: undefined };
}

function freshDB(now: Date): DB {
  const seeded = createSeedDB(now);
  return importWebsiteLeads(seeded, readWebsiteRows(), now).db;
}

/** The pure operations behind DataApi, exported for tests/tools. Each returns { db, result }. */
export const dataOps = {
  addLead: addLeadOp,
  updateLead: updateLeadOp,
  setLeadStatus: setLeadStatusOp,
  deleteLead: deleteLeadOp,
  addLeadNote: addLeadNoteOp,
  convertLead: convertLeadOp,
  addPatient: addPatientOp,
  updatePatient: updatePatientOp,
  deletePatient: deletePatientOp,
  addAppointment: addAppointmentOp,
  updateAppointment: updateAppointmentOp,
  setAppointmentStatus: setAppointmentStatusOp,
  deleteAppointment: deleteAppointmentOp,
  addPayment: addPaymentOp,
  updatePayment: updatePaymentOp,
  recordCollection: recordCollectionOp,
  deletePayment: deletePaymentOp,
  updateSettings: updateSettingsOp,
} as const;

/* ======================================================= persistence */

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function isDB(v: unknown): v is DB {
  if (!isRecord(v) || v.version !== 1) return false;
  const arrays = ["leads", "patients", "appointments", "payments", "dermatologists", "activities", "importedWebsiteIds"] as const;
  if (!arrays.every((k) => Array.isArray(v[k]))) return false;
  if (!Array.isArray(v.dermatologists) || v.dermatologists.length === 0) return false;
  if (!isRecord(v.settings)) return false;
  const c = v.counters;
  if (!isRecord(c)) return false;
  return (["lead", "patient", "appointment", "payment", "invoice"] as const).every((k) => typeof c[k] === "number");
}

/** Fills settings keys that may be missing from older saves. */
function normalizeDB(db: DB): DB {
  const defaults = defaultSettings();
  return {
    ...db,
    settings: { ...defaults, ...db.settings, notifications: { ...defaults.notifications, ...(db.settings.notifications ?? {}) } },
  };
}

function parseDB(raw: string | null): DB | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isDB(parsed) ? normalizeDB(parsed) : null;
  } catch {
    return null;
  }
}

function readStoredDB(): { db: DB | null; raw: string | null } {
  try {
    const raw = localStorage.getItem(DB_KEY);
    return { db: parseDB(raw), raw };
  } catch {
    return { db: null, raw: null };
  }
}

/* "Touched" = the user changed something themselves. Untouched demo data is re-seeded
   each new calendar day so the dashboard always looks current. */
const TOUCHED_KEY = "apex.crm.touched";

function isTouched(): boolean {
  try {
    return localStorage.getItem(TOUCHED_KEY) === "1";
  } catch {
    return false;
  }
}
function setTouched(on: boolean): void {
  try {
    if (on) localStorage.setItem(TOUCHED_KEY, "1");
    else localStorage.removeItem(TOUCHED_KEY);
  } catch {
    /* storage unavailable */
  }
}

function loadInitialDB(): DB {
  const now = new Date();
  const stored = readStoredDB().db;
  if (!stored) return createSeedDB(now);
  const seededDay = Number.isNaN(Date.parse(stored.seededAt)) ? "" : todayISO(new Date(stored.seededAt));
  // stale, untouched demo data → silently re-seed for today (website rows re-imported as on reset)
  if (seededDay < todayISO(now) && !isTouched()) return freshDB(now);
  return stored;
}

/* ========================================================== provider */

type Methods = Omit<DataApi, "db">;

const DataContext = createContext<DataApi | null>(null);

export function DataProvider({ children }: { children: ReactNode }): JSX.Element {
  const [db, setDb] = useState<DB>(loadInitialDB);
  const dbRef = useRef<DB>(db);
  const lastSaved = useRef<string | null>(null);

  const methods = useMemo<Methods>(() => {
    /** Runs an op; `userChange` marks the data as touched (so it is no longer auto-re-seeded). */
    const run = <T,>(op: (current: DB, now: Date) => Op<T>, userChange: boolean): T => {
      const current = dbRef.current;
      const { db: next, result } = op(current, new Date());
      if (next !== current) {
        dbRef.current = next;
        setDb(next);
        if (userChange) setTouched(true);
      }
      return result;
    };
    const exec = <T,>(op: (current: DB, now: Date) => Op<T>): T => run(op, true);
    const syncWebsiteLeads = (): number =>
      run((current, now) => {
        const { db: next, imported } = importWebsiteLeads(current, readWebsiteRows(), now);
        return { db: next, result: imported.length };
      }, false);
    return {
      addLead: (input) => exec((d, now) => addLeadOp(d, input, now)),
      updateLead: (id, patch) => exec((d, now) => updateLeadOp(d, id, patch, now)),
      setLeadStatus: (id, status) => exec((d, now) => setLeadStatusOp(d, id, status, now)),
      deleteLead: (id) => exec((d) => deleteLeadOp(d, id)),
      addLeadNote: (id, text, kind = "note") => exec((d, now) => addLeadNoteOp(d, id, text, kind, now)),
      convertLead: (id) => exec((d, now) => convertLeadOp(d, id, now)),
      addPatient: (input) => exec((d, now) => addPatientOp(d, input, now)),
      updatePatient: (id, patch) => exec((d) => updatePatientOp(d, id, patch)),
      deletePatient: (id) => exec((d) => deletePatientOp(d, id)),
      addAppointment: (input) => exec((d, now) => addAppointmentOp(d, input, now)),
      updateAppointment: (id, patch) => exec((d, now) => updateAppointmentOp(d, id, patch, now)),
      setAppointmentStatus: (id, status) => exec((d, now) => setAppointmentStatusOp(d, id, status, now)),
      deleteAppointment: (id) => exec((d) => deleteAppointmentOp(d, id)),
      findConflict: (date, time, duration, dermatologistId, excludeId) =>
        findConflictIn(dbRef.current.appointments, date, time, duration, dermatologistId, excludeId),
      addPayment: (input) => exec((d, now) => addPaymentOp(d, input, now)),
      updatePayment: (id, patch) => exec((d, now) => updatePaymentOp(d, id, patch, now)),
      recordCollection: (id, amount, method) => exec((d, now) => recordCollectionOp(d, id, amount, method, now)),
      deletePayment: (id) => exec((d) => deletePaymentOp(d, id)),
      updateSettings: (patch) => exec((d) => updateSettingsOp(d, patch)),
      resetDemoData: () => {
        setTouched(false);
        run(
          (_d, now) => ({
            db: withActivity(freshDB(now), makeActivity("system", "Demo data reset", { detail: "Fresh sample data loaded" })),
            result: undefined,
          }),
          false,
        );
      },
      syncWebsiteLeads,
    };
  }, []);

  // persist on every change (skips identical writes, e.g. after a cross-tab reload)
  useEffect(() => {
    let json: string;
    try {
      json = JSON.stringify(db);
    } catch {
      return;
    }
    if (json === lastSaved.current) return;
    lastSaved.current = json;
    try {
      localStorage.setItem(DB_KEY, json);
    } catch {
      /* storage unavailable or full: keep working in memory */
    }
  }, [db]);

  // website enquiries: on mount, on focus, and when the public site writes in another tab
  useEffect(() => {
    methods.syncWebsiteLeads();
    const onFocus = (): void => {
      methods.syncWebsiteLeads();
    };
    const onStorage = (e: StorageEvent): void => {
      if (e.key === WEBSITE_LEADS_KEY) {
        methods.syncWebsiteLeads();
      } else if (e.key === DB_KEY && e.newValue && e.newValue !== lastSaved.current) {
        // another dashboard tab changed the data: adopt it
        const incoming = parseDB(e.newValue);
        if (incoming) {
          lastSaved.current = JSON.stringify(incoming);
          dbRef.current = incoming;
          setDb(incoming);
        }
      }
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
    };
  }, [methods]);

  const value = useMemo<DataApi>(() => ({ db, ...methods }), [db, methods]);
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataApi {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData() must be used inside <DataProvider>. Wrap your app (e.g. in main.tsx) with <DataProvider>.");
  return ctx;
}
