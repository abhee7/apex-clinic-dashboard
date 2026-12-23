import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { fetchPage, istDayRange, must } from "@/data/api/common";
import { INDEX_MAX_LIMIT, listPrescriptionIndex, openPrescription } from "@/data/api/security";
import { patientIdsForSearch } from "@/data/api/consultations";
import { useAuth } from "@/auth";
import type { MedicationRoute, PrescriptionIndexRow, PrescriptionRow, PrescriptionStatus, Tables, TablesInsert } from "@/data/db";
import { safeSearchTerm } from "@/features/patients/format";
import type { ConsultPatient } from "@/data/api/consultations";

/*
 * Digital prescriptions. Dermatologists write their own drafts; finalising (finalise_prescription)
 * assigns the RX number and locks the record; corrections go through void_prescription(), which can
 * create a linked draft replacement (replaces_id). Receptionists can only read finalised ones (RLS).
 */

export const PRESCRIPTIONS_KEY = ["prescriptions"] as const;
const PATIENT_COLS = "id, full_name, patient_no, gender, date_of_birth, age_years, phone_e164, status";

export type PrescriptionItem = Tables<"prescription_items">;
export type MedicationFavourite = Tables<"medication_favourites">;

/** A medicine line being edited (id is generated client-side so it is stable before saving). */
export interface ItemDraft {
  id: string;
  medication_name: string;
  strength: string;
  dosage: string;
  frequency: string;
  duration: string;
  route: MedicationRoute;
  instructions: string;
}

export interface HeaderDraft {
  diagnosis: string;
  general_instructions: string;
  follow_up_advice: string;
  follow_up_date: string;
}

export function itemToDraft(i: Pick<PrescriptionItem, "medication_name" | "strength" | "dosage" | "frequency" | "duration" | "route" | "instructions"> & { id?: string }): ItemDraft {
  return {
    id: i.id ?? crypto.randomUUID(),
    medication_name: i.medication_name,
    strength: i.strength ?? "",
    dosage: i.dosage ?? "",
    frequency: i.frequency ?? "",
    duration: i.duration ?? "",
    route: i.route,
    instructions: i.instructions ?? "",
  };
}

export function blankItem(): ItemDraft {
  return { id: crypto.randomUUID(), medication_name: "", strength: "", dosage: "", frequency: "", duration: "", route: "topical", instructions: "" };
}

/* -------------------------------------------------------------------- list */

export interface PrescriptionListFilters {
  q: string;
  patientId: string | null;
  status: PrescriptionStatus | "all";
  from: string;
  to: string;
  dermatologistId: string | "all";
  page: number;
  pageSize: number;
}

export interface PrescriptionListRow {
  id: string;
  rx_no: string | null;
  status: PrescriptionStatus;
  diagnosis: string | null;
  created_at: string;
  finalised_at: string | null;
  dermatologist_id: string;
  consultation_id: string | null;
  patients: ConsultPatient;
}

function indexToListRow(r: PrescriptionIndexRow): PrescriptionListRow {
  return {
    id: r.id,
    rx_no: r.rx_no,
    status: r.status,
    diagnosis: null, // metadata only for owner/admin
    created_at: r.created_at,
    finalised_at: r.finalised_at,
    dermatologist_id: r.dermatologist_id,
    consultation_id: r.consultation_id,
    patients: { id: r.patient_id, full_name: r.patient_name, patient_no: r.patient_no, gender: null, date_of_birth: null, age_years: null, phone_e164: "", status: "active" },
  };
}

/**
 * Owner/admin: list_prescription_index (metadata only). Filters the RPC doesn't take (dermatologist,
 * RX number, patient search) are applied to at most 200 rows per matched patient and paged here.
 */
async function prescriptionIndexPage(f: PrescriptionListFilters) {
  const base = { p_status: f.status === "all" ? null : f.status, p_from: f.from || null, p_to: f.to || null };
  const term = safeSearchTerm(f.q);
  const rxTerm = term && /^rx[-\s]?\d+$/i.test(term) ? term.replace(/\D/g, "") : "";
  const clientSide = !!term || f.dermatologistId !== "all";
  if (!clientSide) {
    const r = await listPrescriptionIndex({ ...base, p_patient_id: f.patientId, p_limit: f.pageSize, p_offset: (f.page - 1) * f.pageSize });
    return { rows: r.rows.map(indexToListRow), total: r.total };
  }
  const patientIds = f.patientId ? [f.patientId] : term && !rxTerm ? await patientIdsForSearch(term) : [null];
  let all = (await Promise.all(patientIds.map((id) => listPrescriptionIndex({ ...base, p_patient_id: id, p_limit: INDEX_MAX_LIMIT, p_offset: 0 })))).flatMap((r) => r.rows);
  if (rxTerm) all = all.filter((r) => (r.rx_no ?? "").includes(rxTerm));
  if (f.dermatologistId !== "all") all = all.filter((r) => r.dermatologist_id === f.dermatologistId);
  all.sort((a, b) => b.created_at.localeCompare(a.created_at));
  const start = (f.page - 1) * f.pageSize;
  return { rows: all.slice(start, start + f.pageSize).map(indexToListRow), total: all.length };
}

export function usePrescriptionList(f: PrescriptionListFilters) {
  const { role } = useAuth();
  const viaIndex = role === "owner" || role === "admin";
  return useQuery({
    queryKey: ["prescriptions", "list", f, viaIndex],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      if (viaIndex) return prescriptionIndexPage(f);
      let q = db()
        .from("prescriptions")
        .select(`id, rx_no, status, diagnosis, created_at, finalised_at, dermatologist_id, consultation_id, patients!inner(${PATIENT_COLS})`, { count: "exact" });
      if (f.status !== "all") q = q.eq("status", f.status);
      if (f.patientId) q = q.eq("patient_id", f.patientId);
      if (f.dermatologistId !== "all") q = q.eq("dermatologist_id", f.dermatologistId);
      if (f.from) q = q.gte("created_at", istDayRange(f.from).from);
      if (f.to) q = q.lte("created_at", istDayRange(f.to).to);
      const term = safeSearchTerm(f.q);
      if (term) {
        if (/^rx[-\s]?\d+$/i.test(term)) q = q.ilike("rx_no", `%${term.replace(/\D/g, "")}%`);
        else q = q.or(`full_name.ilike.%${term}%,patient_no.ilike.%${term}%`, { referencedTable: "patients" });
      }
      const ordered = q.order("created_at", { ascending: false });
      const r = await fetchPage<PrescriptionListRow>((from, to) => ordered.range(from, to), f.page, f.pageSize);
      return { rows: r.rows, total: r.total };
    },
  });
}

/* ------------------------------------------------------------------ detail */

export interface PrescriptionDetail extends PrescriptionRow {
  patient: ConsultPatient;
  items: PrescriptionItem[];
  consultation: { id: string; appointment_id: string; consulted_at: string } | null;
}

export function usePrescription(id: string | null | undefined) {
  // Owner/admin have no direct SELECT on prescriptions: open_prescription logs the access and returns it.
  const { role } = useAuth();
  const viaRpc = role === "owner" || role === "admin";
  return useQuery({
    queryKey: ["prescriptions", "detail", id, viaRpc],
    enabled: !!id,
    staleTime: viaRpc ? Infinity : 0,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (viaRpc) {
        const r = await openPrescription(id!, "open");
        const patient = must(await db().from("patients").select(PATIENT_COLS).eq("id", r.prescription.patient_id).maybeSingle());
        return {
          ...r.prescription,
          patient,
          items: [...(r.items ?? [])].sort((a, b) => a.position - b.position),
          consultation: null, // consultations are read through open_consultation (linked from the consultation page)
        } as unknown as PrescriptionDetail;
      }
      const row = must(
        await db()
          .from("prescriptions")
          .select(`*, patient:patients(${PATIENT_COLS}), items:prescription_items(*), consultation:consultations(id, appointment_id, consulted_at)`)
          .eq("id", id!)
          .maybeSingle(),
      ) as unknown as PrescriptionDetail | null;
      if (row) row.items = [...(row.items ?? [])].sort((a, b) => a.position - b.position);
      return row;
    },
  });
}

/** The prescription that replaced a voided one (if any). */
export function useReplacement(id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["prescriptions", "replacement", id],
    enabled: !!id && enabled,
    queryFn: async () => must(await db().from("prescriptions").select("id, rx_no, status").eq("replaces_id", id!).maybeSingle()) as Pick<PrescriptionRow, "id" | "rx_no" | "status"> | null,
  });
}

export function useReplacedRx(replacesId: string | null | undefined) {
  return useQuery({
    queryKey: ["prescriptions", "replaced", replacesId],
    enabled: !!replacesId,
    queryFn: async () => must(await db().from("prescriptions").select("id, rx_no, voided_reason").eq("id", replacesId!).maybeSingle()) as Pick<PrescriptionRow, "id" | "rx_no" | "voided_reason"> | null,
  });
}

/** My recent consultations to start a prescription from. */
export function useMyRecentConsultations(meId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["prescriptions", "consultation-choices", meId],
    enabled: !!meId && enabled,
    queryFn: async () =>
      must(
        await db()
          .from("consultations")
          .select(`id, status, consulted_at, diagnosis, chief_complaint, patients!inner(${PATIENT_COLS})`)
          .eq("dermatologist_id", meId!)
          .order("consulted_at", { ascending: false })
          .limit(30),
      ) as unknown as { id: string; status: string; consulted_at: string; diagnosis: string | null; chief_complaint: string | null; patients: ConsultPatient }[],
  });
}

/**
 * Open a draft for a consultation: reuses my existing draft for it (no duplicates on refresh),
 * otherwise creates one with diagnosis and follow-up prefilled from the consultation.
 */
export function useCreatePrescriptionFromConsultation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ consultationId, meId }: { consultationId: string; meId: string }) => {
      const existing = must(
        await db().from("prescriptions").select("id").eq("consultation_id", consultationId).eq("dermatologist_id", meId).eq("status", "draft").order("created_at", { ascending: false }).limit(1),
      ) as { id: string }[];
      if (existing.length) return existing[0].id;
      const c = must(
        await db().from("consultations").select("id, patient_id, diagnosis, follow_up_advice, follow_up_date").eq("id", consultationId).maybeSingle(),
      ) as { id: string; patient_id: string; diagnosis: string | null; follow_up_advice: string | null; follow_up_date: string | null } | null;
      if (!c) throw new Error("Consultation not found.");
      const row = must(
        await db()
          .from("prescriptions")
          .insert({
            patient_id: c.patient_id,
            consultation_id: c.id,
            dermatologist_id: meId,
            diagnosis: c.diagnosis,
            follow_up_advice: c.follow_up_advice,
            follow_up_date: c.follow_up_date,
          })
          .select("id")
          .single(),
      ) as { id: string };
      return row.id;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PRESCRIPTIONS_KEY });
      void qc.invalidateQueries({ queryKey: ["patients"] });
    },
  });
}

/* ------------------------------------------------------------------- saving */

const nul = (s: string) => (s.trim() ? s.trim() : null);

/** Conflict-safe header save; returns the new updated_at or null when it changed elsewhere. */
export async function savePrescriptionHeader(id: string, h: HeaderDraft, knownUpdatedAt: string, force = false) {
  let stamp = knownUpdatedAt;
  if (force) {
    const cur = must(await db().from("prescriptions").select("updated_at, status").eq("id", id).single()) as { updated_at: string; status: string };
    if (cur.status !== "draft") throw new Error("This prescription is no longer a draft.");
    stamp = cur.updated_at;
  }
  const res = await db()
    .from("prescriptions")
    .update({ diagnosis: nul(h.diagnosis), general_instructions: nul(h.general_instructions), follow_up_advice: nul(h.follow_up_advice), follow_up_date: h.follow_up_date || null })
    .eq("id", id)
    .eq("updated_at", stamp)
    .eq("status", "draft")
    .select("updated_at")
    .maybeSingle();
  if (res.error) throw res.error;
  return (res.data as { updated_at: string } | null)?.updated_at ?? null;
}

type ItemSnapshot = Map<string, string>;
const itemKey = (i: ItemDraft, position: number) =>
  JSON.stringify([position, i.medication_name.trim(), nul(i.strength), nul(i.dosage), nul(i.frequency), nul(i.duration), i.route, nul(i.instructions)]);

/** Persist the medicine lines by diff against what the server has (`saved`, updated in place). Lines without a name are not saved yet. */
export async function savePrescriptionItems(prescriptionId: string, items: ItemDraft[], saved: ItemSnapshot) {
  const desired = items.filter((i) => i.medication_name.trim());
  const upserts: TablesInsert<"prescription_items">[] = [];
  const next: ItemSnapshot = new Map();
  desired.forEach((i, idx) => {
    const key = itemKey(i, idx + 1);
    next.set(i.id, key);
    if (saved.get(i.id) !== key)
      upserts.push({
        id: i.id,
        prescription_id: prescriptionId,
        position: idx + 1,
        medication_name: i.medication_name.trim().slice(0, 200),
        strength: nul(i.strength),
        dosage: nul(i.dosage),
        frequency: nul(i.frequency),
        duration: nul(i.duration),
        route: i.route,
        instructions: nul(i.instructions),
      });
  });
  const removed = [...saved.keys()].filter((id) => !next.has(id));
  if (removed.length) {
    const { error } = await db().from("prescription_items").delete().in("id", removed);
    if (error) throw error;
    removed.forEach((id) => saved.delete(id));
  }
  if (upserts.length) {
    const { error } = await db()
      .from("prescription_items")
      .upsert(upserts, { onConflict: "id" });
    if (error) throw error;
  }
  saved.clear();
  next.forEach((v, k) => saved.set(k, v));
}

export function snapshotOf(items: PrescriptionItem[]): ItemSnapshot {
  const m: ItemSnapshot = new Map();
  items.forEach((i) => m.set(i.id, itemKey(itemToDraft(i), i.position)));
  return m;
}

export function useFinalisePrescription() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => must(await db().rpc("finalise_prescription", { p_prescription_id: id })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PRESCRIPTIONS_KEY });
      void qc.invalidateQueries({ queryKey: ["patients"] });
    },
  });
}

export function useVoidPrescription() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason, reissue }: { id: string; reason: string; reissue: boolean }) => {
      const { data, error } = await db().rpc("void_prescription", { p_prescription_id: id, p_reason: reason.trim(), p_create_replacement: reissue });
      if (error) throw error;
      return (data as string | null) ?? null;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PRESCRIPTIONS_KEY });
      void qc.invalidateQueries({ queryKey: ["patients"] });
    },
  });
}

export function useDeleteDraftPrescription() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db().from("prescriptions").delete().eq("id", id).eq("status", "draft");
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: PRESCRIPTIONS_KEY }),
  });
}

/* --------------------------------------------------------------- favourites */

export function useFavourites(enabled: boolean) {
  return useQuery({
    queryKey: ["prescriptions", "favourites"],
    enabled,
    queryFn: async () => must(await db().from("medication_favourites").select("*").order("medication_name")) as MedicationFavourite[],
  });
}

export function useAddFavourite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (i: ItemDraft) =>
      must(
        await db()
          .from("medication_favourites")
          .insert({
            medication_name: i.medication_name.trim(),
            strength: nul(i.strength),
            dosage: nul(i.dosage),
            frequency: nul(i.frequency),
            duration: nul(i.duration),
            route: i.route,
            instructions: nul(i.instructions),
          })
          .select("id")
          .single(),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["prescriptions", "favourites"] }),
  });
}

export function useDeleteFavourite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db().from("medication_favourites").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["prescriptions", "favourites"] }),
  });
}

/* ---------------------------------------------------------------- letterhead */

export function useClinicLetterhead() {
  return useQuery({
    queryKey: ["prescriptions", "letterhead"],
    staleTime: 10 * 60_000,
    queryFn: async () =>
      must(await db().from("clinic_settings").select("name, legal_name, address, phone, email, prescription_footer").maybeSingle()) as {
        name: string;
        legal_name: string | null;
        address: string | null;
        phone: string | null;
        email: string | null;
        prescription_footer: string | null;
      } | null,
  });
}

export function logPrescriptionAccess(id: string, purpose = "view") {
  void db().rpc("log_access", { p_table: "prescriptions", p_row_id: id, p_purpose: purpose });
}
