import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { useAuth } from "@/auth";
import { fetchPage, must, toE164 } from "@/data/api/common";
import { deletePatientDocument, documentUrl, listConsultationIndex, listPrescriptionIndex } from "@/data/api/security";
import {
  PATIENT_DOCUMENTS_BUCKET,
  PATIENT_DOCUMENT_MAX_BYTES,
  PATIENT_DOCUMENT_MIME_TYPES,
  patientDocumentPath,
  type AppointmentStatus,
  type AppointmentType,
  type DocumentCategory,
  type Gender,
  type InvoiceStatus,
  type LeadSource,
  type PatientPackageStatus,
  type PatientRow,
  type PatientStatus,
  type PaymentMethod,
  type PrescriptionStatus,
  type ConsultationStatus,
  type StaffRole,
  type Tables,
  type TablesInsert,
} from "@/data/db";
import { clinicToday, safeSearchTerm, shiftDay } from "@/features/patients/format";

/*
 * Patients module data layer: directory (server-side search/filter/sort/paging), profile,
 * duplicates + merge, documents (private storage bucket), and the read-only slices of other
 * modules shown on the profile tabs. RLS decides what each role sees.
 */

export const PATIENTS_KEY = ["patients"] as const;

/* --------------------------------------------------------------- staff names */

export interface StaffName {
  id: string;
  full_name: string;
  role: StaffRole;
  registration_no: string | null;
  is_active: boolean;
}

/** Names/registration numbers of all staff (view staff_directory), as a lookup map. */
export function useStaffDirectory() {
  return useQuery({
    queryKey: ["patients", "staff-directory"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const rows = must(await db().from("staff_directory").select("id, full_name, role, registration_no, is_active").order("full_name")) as StaffName[];
      return { list: rows, byId: new Map(rows.map((r) => [r.id, r])) };
    },
  });
}

/* ---------------------------------------------------------------- directory */

export type PatientSort = "newest" | "oldest" | "name_asc" | "name_desc" | "patient_no";
export const PATIENT_SORTS: { value: PatientSort; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "name_asc", label: "Name A–Z" },
  { value: "name_desc", label: "Name Z–A" },
  { value: "patient_no", label: "Patient no." },
];

export interface PatientListFilters {
  q: string;
  status: PatientStatus | "all";
  gender: Gender | "all";
  /** registered from/to, clinic dates YYYY-MM-DD (inclusive) */
  from: string;
  to: string;
  sort: PatientSort;
  page: number;
  pageSize: number;
}

export type PatientListRow = Pick<
  PatientRow,
  | "id"
  | "patient_no"
  | "full_name"
  | "phone_e164"
  | "alt_phone"
  | "email"
  | "date_of_birth"
  | "age_years"
  | "gender"
  | "address_city"
  | "status"
  | "source"
  | "created_at"
>;

const LIST_COLUMNS = "id, patient_no, full_name, phone_e164, alt_phone, email, date_of_birth, age_years, gender, address_city, status, source, created_at";

/** Build the PostgREST or() filter for a search term (name, phone, patient no., email). */
export function patientSearchFilter(raw: string) {
  const term = safeSearchTerm(raw);
  if (!term) return null;
  const like = `%${term}%`;
  const digits = term.replace(/\D/g, "");
  const parts = [`full_name.ilike.${like}`, `patient_no.ilike.${like}`, `email.ilike.${like}`];
  if (digits.length >= 3) {
    const tail = digits.length > 10 ? digits.slice(-10) : digits;
    parts.push(`phone_e164.ilike.%${tail}%`, `alt_phone.ilike.%${tail}%`);
  }
  return parts.join(",");
}

export function usePatientList(f: PatientListFilters) {
  return useQuery({
    queryKey: ["patients", "list", f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = db().from("patients").select(LIST_COLUMNS, { count: "exact" });
      const or = patientSearchFilter(f.q);
      if (or) q = q.or(or);
      if (f.status === "all") q = q.neq("status", "merged");
      else q = q.eq("status", f.status);
      if (f.gender !== "all") q = q.eq("gender", f.gender);
      if (f.from) q = q.gte("created_at", new Date(`${f.from}T00:00:00+05:30`).toISOString());
      if (f.to) q = q.lte("created_at", new Date(`${f.to}T23:59:59.999+05:30`).toISOString());
      switch (f.sort) {
        case "oldest":
          q = q.order("created_at", { ascending: true });
          break;
        case "name_asc":
          q = q.order("full_name", { ascending: true });
          break;
        case "name_desc":
          q = q.order("full_name", { ascending: false });
          break;
        case "patient_no":
          q = q.order("patient_no", { ascending: true });
          break;
        default:
          q = q.order("created_at", { ascending: false });
      }
      const r = await fetchPage<PatientListRow>((from, to) => q.range(from, to), f.page, f.pageSize);
      return { rows: r.rows, total: r.total };
    },
  });
}

async function headCount(q: PromiseLike<{ count: number | null; error: unknown }>) {
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

export interface PatientSummary {
  active: number;
  inactive: number;
  newThisMonth: number;
  /** same days of the previous month; null when there were none (no % shown) */
  newPrevPeriod: number | null;
  today: number;
  duplicateGroups: number | null;
}

export function usePatientSummary() {
  const { role } = useAuth();
  const isAdmin = role === "owner" || role === "admin";
  return useQuery({
    queryKey: ["patients", "summary", isAdmin],
    queryFn: async (): Promise<PatientSummary> => {
      const s = db();
      const today = clinicToday();
      const monthStart = `${today.slice(0, 8)}01`;
      const [y, m] = today.split("-").map(Number);
      const prevMonthStart = m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
      const dayOfMonth = Number(today.slice(8, 10));
      // same span of days in the previous month (clamped to that month's length)
      const prevMonthEnd = shiftDay(monthStart, -1);
      const prevSpanEnd = Math.min(dayOfMonth, Number(prevMonthEnd.slice(8, 10)));
      const prevTo = `${prevMonthStart.slice(0, 8)}${String(prevSpanEnd).padStart(2, "0")}`;
      const ts = (d: string, end = false) => new Date(`${d}T${end ? "23:59:59.999" : "00:00:00"}+05:30`).toISOString();
      const [active, inactive, newThisMonth, prev, todayCount, dups] = await Promise.all([
        headCount(s.from("patients").select("id", { count: "exact", head: true }).eq("status", "active")),
        headCount(s.from("patients").select("id", { count: "exact", head: true }).eq("status", "inactive")),
        headCount(s.from("patients").select("id", { count: "exact", head: true }).neq("status", "merged").gte("created_at", ts(monthStart))),
        headCount(
          s.from("patients").select("id", { count: "exact", head: true }).neq("status", "merged").gte("created_at", ts(prevMonthStart)).lte("created_at", ts(prevTo, true)),
        ),
        headCount(s.from("patients").select("id", { count: "exact", head: true }).neq("status", "merged").gte("created_at", ts(today))),
        isAdmin ? s.rpc("patient_duplicate_candidates").then((r) => (r.error ? null : (r.data ?? []).length)) : Promise.resolve(null),
      ]);
      return { active, inactive, newThisMonth, newPrevPeriod: prev > 0 ? prev : null, today: todayCount, duplicateGroups: dups };
    },
  });
}

/* ------------------------------------------------------------------ profile */

export function usePatient(id: string | null | undefined) {
  return useQuery({
    queryKey: ["patients", "detail", id],
    enabled: !!id,
    queryFn: async () => must(await db().from("patients").select("*").eq("id", id!).maybeSingle()) as PatientRow | null,
  });
}

/** Other patients with the same phone (soft duplicate check; families share numbers). */
export function usePhoneMatches(phone: string, excludeId?: string) {
  const digits = phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  const e164 = /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
  return useQuery({
    queryKey: ["patients", "phone-matches", e164, excludeId ?? null],
    enabled: !!e164,
    staleTime: 10_000,
    queryFn: async () => {
      let q = db().from("patients").select("id, patient_no, full_name, status, created_at").neq("status", "merged").or(`phone_e164.eq.${e164},alt_phone.eq.${e164}`).limit(5);
      if (excludeId) q = q.neq("id", excludeId);
      return must(await q) as Pick<PatientRow, "id" | "patient_no" | "full_name" | "status" | "created_at">[];
    },
  });
}

export interface PatientInput {
  full_name: string;
  phone: string;
  alt_phone: string;
  email: string;
  date_of_birth: string;
  age_years: number | null;
  gender: Gender | "";
  address_city: string;
  source: LeadSource;
  admin_notes: string;
}

function toRow(v: PatientInput): TablesInsert<"patients"> {
  return {
    full_name: v.full_name.trim(),
    phone_e164: toE164(v.phone),
    alt_phone: v.alt_phone.trim() ? toE164(v.alt_phone) : null,
    email: v.email.trim() || null,
    date_of_birth: v.date_of_birth || null,
    age_years: v.date_of_birth ? null : v.age_years,
    gender: v.gender || null,
    address_city: v.address_city.trim() || null,
    source: v.source,
    admin_notes: v.admin_notes.trim() || null,
  };
}

export function useSavePatient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: PatientInput }) => {
      const row = toRow(values);
      if (id) return must(await db().from("patients").update(row).eq("id", id).select("*").single()) as PatientRow;
      return must(await db().from("patients").insert(row).select("*").single()) as PatientRow;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PATIENTS_KEY });
      void qc.invalidateQueries({ queryKey: ["shell"] });
    },
  });
}

export function useSetPatientStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "active" | "inactive" }) =>
      must(await db().from("patients").update({ status }).eq("id", id).select("*").single()) as PatientRow,
    onSuccess: () => void qc.invalidateQueries({ queryKey: PATIENTS_KEY }),
  });
}

/* --------------------------------------------------------- duplicates/merge */

export interface DuplicateGroup {
  phone_e164: string;
  patients: Pick<PatientRow, "id" | "patient_no" | "full_name" | "email" | "date_of_birth" | "age_years" | "gender" | "address_city" | "created_at">[];
}

export function useDuplicateGroups(enabled: boolean) {
  return useQuery({
    queryKey: ["patients", "duplicates"],
    enabled,
    queryFn: async (): Promise<DuplicateGroup[]> => {
      const groups = must(await db().rpc("patient_duplicate_candidates")) ?? [];
      const ids = [...new Set(groups.flatMap((g) => g.patient_ids))];
      if (!ids.length) return [];
      const rows = must(
        await db().from("patients").select("id, patient_no, full_name, email, date_of_birth, age_years, gender, address_city, created_at").in("id", ids),
      ) as DuplicateGroup["patients"];
      const byId = new Map(rows.map((r) => [r.id, r]));
      return groups.map((g) => ({
        phone_e164: g.phone_e164,
        patients: g.patient_ids.map((id) => byId.get(id)).filter((p): p is DuplicateGroup["patients"][number] => !!p),
      }));
    },
  });
}

export function useMergePatients() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ keepId, mergeId }: { keepId: string; mergeId: string }) => {
      const { error } = await db().rpc("merge_patients", { p_keep_id: keepId, p_merge_id: mergeId });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PATIENTS_KEY });
      void qc.invalidateQueries({ queryKey: ["appointments"] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      void qc.invalidateQueries({ queryKey: ["shell"] });
    },
  });
}

/* ------------------------------------------------------------ profile tabs */

export interface PatientAppointment {
  id: string;
  appt_no: string;
  type: AppointmentType;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  dermatologist_id: string | null;
  service: { name: string } | null;
}

export function usePatientAppointments(patientId: string | null | undefined) {
  return useQuery({
    queryKey: ["patients", "appointments", patientId],
    enabled: !!patientId,
    queryFn: async () => {
      const res = await db()
        .from("appointments")
        .select("id, appt_no, type, starts_at, ends_at, status, dermatologist_id, service:services(name)")
        .eq("patient_id", patientId!)
        .order("starts_at", { ascending: false })
        .limit(200);
      return must(res) as unknown as PatientAppointment[];
    },
  });
}

export interface PatientConsultation {
  id: string;
  status: ConsultationStatus;
  consulted_at: string;
  chief_complaint: string | null;
  diagnosis: string | null;
  follow_up_date: string | null;
  dermatologist_id: string;
  finalised_at: string | null;
}

/** Owner/admin have no direct reads on clinical tables: their tabs use the metadata-only indexes. */
function useClinicalIndexReader() {
  const { role } = useAuth();
  return role === "owner" || role === "admin";
}

export function usePatientConsultations(patientId: string | null | undefined, enabled = true) {
  const viaIndex = useClinicalIndexReader();
  return useQuery({
    queryKey: ["patients", "consultations", patientId, viaIndex],
    enabled: !!patientId && enabled,
    queryFn: async () =>
      viaIndex
        ? (await listConsultationIndex({ p_patient_id: patientId!, p_limit: 100, p_offset: 0 })).rows.map(
            (r): PatientConsultation => ({
              id: r.id,
              status: r.status,
              consulted_at: r.consulted_at,
              chief_complaint: null,
              diagnosis: null,
              follow_up_date: null,
              dermatologist_id: r.dermatologist_id,
              finalised_at: r.finalised_at,
            }),
          )
        : must(
        await db()
          .from("consultations")
          .select("id, status, consulted_at, chief_complaint, diagnosis, follow_up_date, dermatologist_id, finalised_at")
          .eq("patient_id", patientId!)
          .order("consulted_at", { ascending: false })
          .limit(100),
      ) as PatientConsultation[],
  });
}

export interface PatientPrescription {
  id: string;
  rx_no: string | null;
  status: PrescriptionStatus;
  diagnosis: string | null;
  follow_up_date: string | null;
  dermatologist_id: string;
  finalised_at: string | null;
  created_at: string;
}

export function usePatientPrescriptions(patientId: string | null | undefined, enabled = true) {
  const viaIndex = useClinicalIndexReader();
  return useQuery({
    queryKey: ["patients", "prescriptions", patientId, viaIndex],
    enabled: !!patientId && enabled,
    queryFn: async () =>
      viaIndex
        ? (await listPrescriptionIndex({ p_patient_id: patientId!, p_limit: 100, p_offset: 0 })).rows.map(
            (r): PatientPrescription => ({
              id: r.id,
              rx_no: r.rx_no,
              status: r.status,
              diagnosis: null,
              follow_up_date: null,
              dermatologist_id: r.dermatologist_id,
              finalised_at: r.finalised_at,
              created_at: r.created_at,
            }),
          )
        : must(
        await db()
          .from("prescriptions")
          .select("id, rx_no, status, diagnosis, follow_up_date, dermatologist_id, finalised_at, created_at")
          .eq("patient_id", patientId!)
          .order("created_at", { ascending: false })
          .limit(100),
      ) as PatientPrescription[],
  });
}

export interface PatientInvoice {
  id: string;
  invoice_no: string | null;
  status: InvoiceStatus;
  issue_date: string | null;
  total: number;
  amount_paid: number;
  amount_refunded: number;
  created_at: string;
  payments: { id: string; amount: number; method: PaymentMethod; reference: string | null; received_at: string }[];
}

export function invoiceBalance(i: Pick<PatientInvoice, "status" | "total" | "amount_paid" | "amount_refunded">) {
  if (i.status !== "issued" && i.status !== "partially_paid") return 0;
  return Math.max(0, Number(i.total) - (Number(i.amount_paid) - Number(i.amount_refunded)));
}

export function usePatientBilling(patientId: string | null | undefined) {
  return useQuery({
    queryKey: ["patients", "billing", patientId],
    enabled: !!patientId,
    queryFn: async () => {
      const res = await db()
        .from("invoices")
        .select("id, invoice_no, status, issue_date, total, amount_paid, amount_refunded, created_at, payments(id, amount, method, reference, received_at)")
        .eq("patient_id", patientId!)
        .order("created_at", { ascending: false })
        .limit(200);
      const invoices = must(res) as unknown as PatientInvoice[];
      const billed = invoices.filter((i) => i.status !== "draft" && i.status !== "void").reduce((s, i) => s + Number(i.total), 0);
      const paid = invoices.reduce((s, i) => s + Number(i.amount_paid) - Number(i.amount_refunded), 0);
      const outstanding = invoices.reduce((s, i) => s + invoiceBalance(i), 0);
      return { invoices, billed, paid, outstanding };
    },
  });
}

export interface PatientPackage {
  id: string;
  package_id: string;
  sessions_total: number;
  sessions_used: number;
  purchased_on: string;
  expires_on: string | null;
  status: PatientPackageStatus;
  package: { name: string } | null;
}

export function usePatientPackages(patientId: string | null | undefined) {
  return useQuery({
    queryKey: ["patients", "packages", patientId],
    enabled: !!patientId,
    queryFn: async () =>
      must(
        await db()
          .from("patient_packages")
          .select("id, package_id, sessions_total, sessions_used, purchased_on, expires_on, status, package:packages(name)")
          .eq("patient_id", patientId!)
          .order("purchased_on", { ascending: false }),
      ) as unknown as PatientPackage[],
  });
}

/* ---------------------------------------------------------------- documents */

export type PatientDocument = Tables<"patient_documents">;

/**
 * Documents of a patient. Soft-deleted documents are hidden by RLS from everyone but owner/admin;
 * for them they are left out unless `includeDeleted` (the "Deleted" filter) is on.
 */
export function usePatientDocuments(patientId: string | null | undefined, includeDeleted = false) {
  return useQuery({
    queryKey: ["patients", "documents", patientId, includeDeleted],
    enabled: !!patientId,
    queryFn: async () => {
      let q = db().from("patient_documents").select("*").eq("patient_id", patientId!);
      if (!includeDeleted) q = q.is("deleted_at", null);
      return (must(await q.order("uploaded_at", { ascending: false })) ?? []) as PatientDocument[];
    },
  });
}

const EXT_MIME: Record<string, (typeof PATIENT_DOCUMENT_MIME_TYPES)[number]> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
};

/** Resolve and validate a file's type and size; returns an error message or the mime. */
export function checkDocumentFile(file: File): { mime: string } | { error: string } {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const mime = (PATIENT_DOCUMENT_MIME_TYPES as readonly string[]).includes(file.type) ? file.type : EXT_MIME[ext];
  if (!mime) return { error: "Only PDF, JPG, PNG, WebP or HEIC files can be uploaded." };
  if (file.size <= 0) return { error: "This file is empty." };
  if (file.size > PATIENT_DOCUMENT_MAX_BYTES) return { error: "Files must be 10 MB or smaller." };
  return { mime };
}

/** Upload straight to Storage with progress (supabase-js has no progress callback). */
function uploadWithProgress(path: string, file: File, mime: string, token: string, onProgress: (pct: number) => void) {
  const base = ((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "").trim().replace(/\/$/, "");
  const anon = ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? "").trim();
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${base}/storage/v1/object/${PATIENT_DOCUMENTS_BUCKET}/${encodedPath}`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", anon);
    xhr.setRequestHeader("x-upsert", "false");
    // Stored with the object and sent back on download: browsers/CDN must not keep patient files.
    xhr.setRequestHeader("cache-control", "private, no-store");
    xhr.setRequestHeader("Content-Type", mime);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = `Upload failed (${xhr.status}).`;
      try {
        const body = JSON.parse(xhr.responseText) as { message?: string; error?: string };
        if (xhr.status === 403 || /row-level security|unauthori/i.test(body.message ?? "")) msg = "You don't have permission to upload this kind of document.";
        else if (xhr.status === 413) msg = "Files must be 10 MB or smaller.";
        else if (body.message) msg = body.message;
      } catch {
        /* non-JSON response */
      }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error("Can't reach the server. Check your internet connection."));
    xhr.send(file);
  });
}

export function useUploadDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      patientId,
      category,
      file,
      notes,
      onProgress,
    }: {
      patientId: string;
      category: DocumentCategory;
      file: File;
      notes?: string;
      onProgress: (pct: number) => void;
    }) => {
      const check = checkDocumentFile(file);
      if ("error" in check) throw new Error(check.error);
      const { data } = await db().auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Your session has expired. Please sign in again.");
      const path = patientDocumentPath(patientId, category, crypto.randomUUID(), file.name);
      await uploadWithProgress(path, file, check.mime, token, onProgress);
      const res = await db()
        .from("patient_documents")
        .insert({ patient_id: patientId, category, storage_path: path, file_name: path.split("/").pop()!.slice(37), mime: check.mime, size_bytes: file.size, notes: notes?.trim() || null })
        .select("*")
        .single();
      if (res.error) {
        // don't leave an unlisted file behind (succeeds for admins; otherwise the object is unreachable without its row)
        await db().storage.from(PATIENT_DOCUMENTS_BUCKET).remove([path]);
        throw res.error;
      }
      return res.data as PatientDocument;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ["patients", "documents", v.patientId] }),
  });
}

/**
 * Short-lived (60 s) link for viewing/downloading a document, from the `document-url` Edge Function.
 * The function checks access under RLS and writes the access log server-side.
 */
export function documentSignedUrl(doc: PatientDocument, download: boolean) {
  return documentUrl(doc.id, download ? "download" : "view");
}

/** Soft delete (delete_patient_document): hidden from everyone except owner/admin; the file is kept. */
export function useDeleteDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (doc: PatientDocument) => deletePatientDocument(doc.id),
    onSuccess: (_d, doc) => void qc.invalidateQueries({ queryKey: ["patients", "documents", doc.patient_id] }),
  });
}

/* ------------------------------------------------------------------- audit */

export function logPatientAccess(table: "patients" | "consultations" | "prescriptions" | "patient_documents" | "consultation_addenda", id: string, purpose = "view") {
  void db().rpc("log_access", { p_table: table, p_row_id: id, p_purpose: purpose });
}
