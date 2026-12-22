import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { fetchPage, must, istDayRange } from "@/data/api/common";
import { openConsultation } from "@/data/api/security";
import { useAuth } from "@/auth";
import type { AppointmentStatus, AppointmentType, ConcernArea, ConsultationRow, ConsultationStatus, PatientRow, PrescriptionStatus } from "@/data/db";
import { clinicToday, safeSearchTerm } from "@/features/patients/format";

/*
 * Consultations (clinical; dermatologists write their own, owner/admin read, everyone else nothing).
 * Business rules live in Postgres: drafts only for checked-in appointments, finalise via
 * finalise_consultation(), finalised rows are immutable (addenda instead), reads are logged with log_access().
 */

export const CONSULTATIONS_KEY = ["consultations"] as const;

export type ConsultPatient = Pick<PatientRow, "id" | "full_name" | "patient_no" | "gender" | "date_of_birth" | "age_years" | "phone_e164" | "status">;
const PATIENT_COLS = "id, full_name, patient_no, gender, date_of_birth, age_years, phone_e164, status";

/** Editable structured fields of a consultation. */
export const CONSULTATION_FIELDS = [
  "chief_complaint",
  "duration_of_concern",
  "concern_area",
  "medical_history",
  "allergies",
  "examination",
  "diagnosis",
  "treatment_plan",
  "follow_up_advice",
  "follow_up_date",
  "clinical_notes",
] as const;
export type ConsultationField = (typeof CONSULTATION_FIELDS)[number];
export type ConsultationValues = {
  [K in ConsultationField]: K extends "concern_area" ? ConcernArea | "" : string;
};

export function toValues(c: ConsultationRow): ConsultationValues {
  return {
    chief_complaint: c.chief_complaint ?? "",
    duration_of_concern: c.duration_of_concern ?? "",
    concern_area: c.concern_area ?? "",
    medical_history: c.medical_history ?? "",
    allergies: c.allergies ?? "",
    examination: c.examination ?? "",
    diagnosis: c.diagnosis ?? "",
    treatment_plan: c.treatment_plan ?? "",
    follow_up_advice: c.follow_up_advice ?? "",
    follow_up_date: c.follow_up_date ?? "",
    clinical_notes: c.clinical_notes ?? "",
  };
}

function toUpdate(v: ConsultationValues) {
  const t = (s: string) => (s.trim() ? s : null);
  return {
    chief_complaint: t(v.chief_complaint),
    duration_of_concern: t(v.duration_of_concern),
    concern_area: v.concern_area || null,
    medical_history: t(v.medical_history),
    allergies: t(v.allergies),
    examination: t(v.examination),
    diagnosis: t(v.diagnosis),
    treatment_plan: t(v.treatment_plan),
    follow_up_advice: t(v.follow_up_advice),
    follow_up_date: v.follow_up_date || null,
    clinical_notes: t(v.clinical_notes),
  };
}

/* ------------------------------------------------------------------- queue */

export interface QueueAppointment {
  id: string;
  appt_no: string;
  type: AppointmentType;
  starts_at: string;
  status: AppointmentStatus;
  patient: ConsultPatient | null;
  consultation: { id: string; status: ConsultationStatus } | null;
}

/** Today's appointments for the signed-in dermatologist that are (about to be) seen. */
export function useConsultationQueue(dermatologistId: string | undefined) {
  return useQuery({
    queryKey: ["consultations", "queue", dermatologistId, clinicToday()],
    enabled: !!dermatologistId,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { from, to } = istDayRange(clinicToday());
      const res = await db()
        .from("appointments")
        .select(`id, appt_no, type, starts_at, status, patient:patients(${PATIENT_COLS}), consultation:consultations(id, status)`)
        .eq("dermatologist_id", dermatologistId!)
        .gte("starts_at", from)
        .lte("starts_at", to)
        .in("status", ["confirmed", "checked_in", "in_consultation", "completed"])
        .order("starts_at");
      const rows = must(res) as unknown as (Omit<QueueAppointment, "consultation"> & { consultation: QueueAppointment["consultation"] | QueueAppointment["consultation"][] })[];
      return rows.map((r) => ({ ...r, consultation: Array.isArray(r.consultation) ? (r.consultation[0] ?? null) : r.consultation })) as QueueAppointment[];
    },
  });
}

/* -------------------------------------------------------------------- list */

export interface ConsultationListFilters {
  scope: "mine" | "all";
  status: ConsultationStatus | "all";
  from: string;
  to: string;
  q: string;
  patientId: string | null;
  page: number;
  pageSize: number;
}

export interface ConsultationListRow {
  id: string;
  status: ConsultationStatus;
  consulted_at: string;
  updated_at: string;
  finalised_at: string | null;
  chief_complaint: string | null;
  diagnosis: string | null;
  dermatologist_id: string;
  appointment_id: string;
  patients: ConsultPatient;
}

export function useConsultationList(f: ConsultationListFilters, meId: string | undefined) {
  return useQuery({
    queryKey: ["consultations", "list", f, meId],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = db()
        .from("consultations")
        .select(`id, status, consulted_at, updated_at, finalised_at, chief_complaint, diagnosis, dermatologist_id, appointment_id, patients!inner(${PATIENT_COLS})`, { count: "exact" });
      if (f.scope === "mine" && meId) q = q.eq("dermatologist_id", meId);
      if (f.status !== "all") q = q.eq("status", f.status);
      if (f.patientId) q = q.eq("patient_id", f.patientId);
      if (f.from) q = q.gte("consulted_at", istDayRange(f.from).from);
      if (f.to) q = q.lte("consulted_at", istDayRange(f.to).to);
      const term = safeSearchTerm(f.q);
      if (term) q = q.or(`full_name.ilike.%${term}%,patient_no.ilike.%${term}%`, { referencedTable: "patients" });
      const ordered = q.order("consulted_at", { ascending: false });
      const r = await fetchPage<ConsultationListRow>((from, to) => ordered.range(from, to), f.page, f.pageSize);
      return { rows: r.rows, total: r.total };
    },
  });
}

/** The signed-in dermatologist's open drafts (most recent first). */
export function useMyDrafts(meId: string | undefined) {
  return useQuery({
    queryKey: ["consultations", "drafts", meId],
    enabled: !!meId,
    queryFn: async () =>
      must(
        await db()
          .from("consultations")
          .select(`id, status, consulted_at, updated_at, finalised_at, chief_complaint, diagnosis, dermatologist_id, appointment_id, patients!inner(${PATIENT_COLS})`)
          .eq("dermatologist_id", meId!)
          .eq("status", "draft")
          .order("updated_at", { ascending: false })
          .limit(20),
      ) as unknown as ConsultationListRow[],
  });
}

/* ------------------------------------------------------------------ detail */

export interface ConsultationDetail extends ConsultationRow {
  patient: ConsultPatient;
  appointment: { id: string; appt_no: string; starts_at: string; status: AppointmentStatus; type: AppointmentType } | null;
}

/** Owner/admin have no direct SELECT on clinical tables: they read through open_consultation (audited). */
function useAuditedClinicalReader() {
  const { role } = useAuth();
  return role === "owner" || role === "admin";
}

export function useConsultation(id: string | null | undefined) {
  const viaRpc = useAuditedClinicalReader();
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["consultations", "detail", id, viaRpc],
    enabled: !!id,
    staleTime: viaRpc ? Infinity : 0, // each RPC read writes an access-log row: don't refetch needlessly
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (viaRpc) {
        const r = await openConsultation<ConsultationRow>(id!, "open");
        const c = r.consultation;
        qc.setQueryData(["consultations", "addenda", id], r.addenda ?? []);
        const [patient, appointment] = await Promise.all([
          db().from("patients").select(PATIENT_COLS).eq("id", c.patient_id).maybeSingle(),
          db().from("appointments").select("id, appt_no, starts_at, status, type").eq("id", c.appointment_id).maybeSingle(),
        ]);
        return { ...c, patient: must(patient), appointment: must(appointment) } as unknown as ConsultationDetail;
      }
      return must(
        await db()
          .from("consultations")
          .select(`*, patient:patients(${PATIENT_COLS}), appointment:appointments(id, appt_no, starts_at, status, type)`)
          .eq("id", id!)
          .maybeSingle(),
      ) as unknown as ConsultationDetail | null;
    },
  });
}

export interface AppointmentForConsult {
  id: string;
  appt_no: string;
  starts_at: string;
  status: AppointmentStatus;
  type: AppointmentType;
  dermatologist_id: string | null;
  patient: ConsultPatient | null;
  consultation: { id: string } | { id: string }[] | null;
}

/** Appointment + any existing consultation, for ?appointmentId= deep links. */
export function useAppointmentForConsult(appointmentId: string | null | undefined) {
  return useQuery({
    queryKey: ["consultations", "appointment", appointmentId],
    enabled: !!appointmentId,
    queryFn: async () =>
      must(
        await db()
          .from("appointments")
          .select(`id, appt_no, starts_at, status, type, dermatologist_id, patient:patients(${PATIENT_COLS}), consultation:consultations(id)`)
          .eq("id", appointmentId!)
          .maybeSingle(),
      ) as unknown as AppointmentForConsult | null,
  });
}

/** Create the draft for an appointment (or return the one that already exists). */
export function useStartConsultation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ appointmentId, dermatologistId }: { appointmentId: string; dermatologistId: string }) => {
      const res = await db().from("consultations").insert({ appointment_id: appointmentId, dermatologist_id: dermatologistId }).select("id").single();
      if (res.error) {
        if ((res.error as { code?: string }).code === "23505") {
          const existing = must(await db().from("consultations").select("id").eq("appointment_id", appointmentId).maybeSingle()) as { id: string } | null;
          if (existing) return existing.id;
        }
        throw res.error;
      }
      return res.data.id;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: CONSULTATIONS_KEY }),
  });
}

/**
 * Conflict-safe draft save: the update only applies if the row still has the `updated_at` we last saw.
 * Returns the new updated_at, or null when the row changed elsewhere (or is no longer a draft).
 */
export async function saveConsultationDraft(id: string, values: ConsultationValues, knownUpdatedAt: string) {
  const res = await db().from("consultations").update(toUpdate(values)).eq("id", id).eq("updated_at", knownUpdatedAt).eq("status", "draft").select("updated_at").maybeSingle();
  if (res.error) throw res.error;
  return res.data?.updated_at ?? null;
}

/** Overwrite after a conflict: re-read the current stamp, then save on top of it. */
export async function forceSaveConsultationDraft(id: string, values: ConsultationValues) {
  const cur = must(await db().from("consultations").select("updated_at, status").eq("id", id).single()) as { updated_at: string; status: string };
  if (cur.status !== "draft") throw new Error("This consultation has been finalised and can no longer be edited.");
  return saveConsultationDraft(id, values, cur.updated_at);
}

export function useFinaliseConsultation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => must(await db().rpc("finalise_consultation", { p_consultation_id: id })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: CONSULTATIONS_KEY });
      void qc.invalidateQueries({ queryKey: ["patients"] });
    },
  });
}

export function useDeleteDraftConsultation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db().from("consultations").delete().eq("id", id).eq("status", "draft");
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: CONSULTATIONS_KEY }),
  });
}

/* ------------------------------------------------------- history & addenda */

export type PreviousConsultation = Pick<
  ConsultationRow,
  | "id"
  | "status"
  | "consulted_at"
  | "chief_complaint"
  | "duration_of_concern"
  | "concern_area"
  | "medical_history"
  | "allergies"
  | "examination"
  | "diagnosis"
  | "treatment_plan"
  | "follow_up_advice"
  | "follow_up_date"
  | "dermatologist_id"
  | "finalised_at"
>;

export function usePreviousConsultations(patientId: string | undefined, excludeId: string | undefined) {
  return useQuery({
    queryKey: ["consultations", "previous", patientId, excludeId],
    enabled: !!patientId,
    queryFn: async () => {
      let q = db()
        .from("consultations")
        .select(
          "id, status, consulted_at, chief_complaint, duration_of_concern, concern_area, medical_history, allergies, examination, diagnosis, treatment_plan, follow_up_advice, follow_up_date, dermatologist_id, finalised_at",
        )
        .eq("patient_id", patientId!)
        .order("consulted_at", { ascending: false })
        .limit(30);
      if (excludeId) q = q.neq("id", excludeId);
      return must(await q) as PreviousConsultation[];
    },
  });
}

export function useAddenda(consultationId: string | undefined, enabled = true) {
  // owner/admin: the addenda arrive with open_consultation (seeded into this key by useConsultation)
  const viaRpc = useAuditedClinicalReader();
  return useQuery({
    queryKey: ["consultations", "addenda", consultationId],
    enabled: !!consultationId && enabled && !viaRpc,
    queryFn: async () =>
      must(await db().from("consultation_addenda").select("*").eq("consultation_id", consultationId!).order("created_at")) as {
        id: string;
        consultation_id: string;
        body: string;
        created_by: string | null;
        created_at: string;
      }[],
  });
}

export function useAddAddendum() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ consultationId, body }: { consultationId: string; body: string }) =>
      must(await db().from("consultation_addenda").insert({ consultation_id: consultationId, body: body.trim() }).select("id").single()),
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ["consultations", "addenda", v.consultationId] }),
  });
}

export interface ConsultationRx {
  id: string;
  rx_no: string | null;
  status: PrescriptionStatus;
  created_at: string;
}

export function useConsultationPrescriptions(consultationId: string | undefined) {
  return useQuery({
    queryKey: ["prescriptions", "by-consultation", consultationId],
    enabled: !!consultationId,
    queryFn: async () =>
      must(await db().from("prescriptions").select("id, rx_no, status, created_at").eq("consultation_id", consultationId!).order("created_at", { ascending: false })) as ConsultationRx[],
  });
}

/** Dermatologists' direct reads are logged here; owner/admin reads are logged by open_consultation itself. */
export function logConsultationAccess(id: string, purpose = "view") {
  void db().rpc("log_access", { p_table: "consultations", p_row_id: id, p_purpose: purpose });
}
export { useAuditedClinicalReader };

