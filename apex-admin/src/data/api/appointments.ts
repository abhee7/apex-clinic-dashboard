import { useMemo } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { istDayRange, must } from "./common";
import type {
  AppointmentRow,
  AppointmentStatus,
  AppointmentType,
  Gender,
  LeadRow,
  LeadSource,
  PatientRow,
  ServiceCategory,
  Tables,
  TablesInsert,
  TablesUpdate,
  Views,
  WeeklyHours,
} from "@/data/db";
import { DB_ERROR_CODES } from "@/data/db";
import { parseDateRange, SLOT_HOLDING, type ScheduleContext } from "@/features/appointments/schedule";
import { timeToMinutes } from "@/lib/dates";

/*
 * Appointments data layer: calendar ranges, details, status changes (rpc set_appointment_status),
 * reschedule (rpc reschedule_appointment), the pending-request workflow (rpc confirm_appointment_request,
 * propose_appointment_time, reject_appointment_request) and the reference data scheduling needs.
 * Query keys start with "appointments".
 */

/* ------------------------------------------------------------------ errors */

/** Machine code from a PostgrestError raised by our triggers/RPCs. */
export function dbHint(err: unknown): string | undefined {
  if (err && typeof err === "object" && "hint" in err) {
    const h = (err as { hint?: unknown }).hint;
    return typeof h === "string" && h ? h : undefined;
  }
  return undefined;
}
export function dbCode(err: unknown): string | undefined {
  if (err && typeof err === "object" && "code" in err) {
    const c = (err as { code?: unknown }).code;
    return typeof c === "string" ? c : undefined;
  }
  return undefined;
}
export function isDuplicatePhone(err: unknown) {
  return dbHint(err) === "duplicate_phone" || dbCode(err) === DB_ERROR_CODES.duplicatePhone;
}
export function isOverlap(err: unknown) {
  return dbCode(err) === DB_ERROR_CODES.doubleBooking;
}

/** Which booking-form field a scheduling error belongs to. */
export function scheduleErrorField(err: unknown): "time" | "date" | "dermatologistId" | null {
  if (isOverlap(err)) return "time";
  switch (dbHint(err)) {
    case "outside_clinic_hours":
    case "dermatologist_unavailable":
    case "in_past":
    case "invalid_time_range":
      return "time";
    case "clinic_holiday":
      return "date";
    case "dermatologist_on_leave":
    case "invalid_dermatologist":
      return "dermatologistId";
    default:
      return null;
  }
}

/* --------------------------------------------------------------- reference */

export type StaffDirRow = Views<"staff_directory">;
export type ServiceRow = Tables<"services">;

const REF_STALE = 5 * 60_000;

export function useStaffDirectory() {
  return useQuery({
    queryKey: ["appointments", "ref", "staff"],
    staleTime: REF_STALE,
    queryFn: async () => must(await db().from("staff_directory").select("id, full_name, role, calendar_tone, is_active, registration_no").order("full_name")) as StaffDirRow[],
  });
}

/** Active dermatologists (calendar columns, booking picker). */
export function useDermatologists() {
  const q = useStaffDirectory();
  const data = useMemo(() => (q.data ?? []).filter((s) => s.role === "dermatologist" && s.is_active), [q.data]);
  return { data, isLoading: q.isLoading, error: q.error };
}

export function useServices() {
  return useQuery({
    queryKey: ["appointments", "ref", "services"],
    staleTime: REF_STALE,
    queryFn: async () => must(await db().from("services").select("*").order("name")) as ServiceRow[],
  });
}

export interface ClinicScheduleSettings {
  name: string;
  phone: string | null;
  weekly_hours: WeeklyHours;
  slot_minutes: number;
  default_consultation_fee: number;
}

export function useClinicSettings() {
  return useQuery({
    queryKey: ["appointments", "ref", "settings"],
    staleTime: REF_STALE,
    queryFn: async () =>
      must(
        await db().from("clinic_settings").select("name, phone, weekly_hours, slot_minutes, default_consultation_fee").eq("id", true).maybeSingle(),
      ) as ClinicScheduleSettings | null,
  });
}

/** Clinic hours, holidays, leave and availability for [from, to] (clinic dates). */
export function useScheduleContext(from: string, to: string) {
  const settings = useClinicSettings();
  const holidays = useQuery({
    queryKey: ["appointments", "ref", "holidays", from, to],
    staleTime: REF_STALE,
    placeholderData: keepPreviousData,
    queryFn: async () =>
      must(await db().from("clinic_holidays").select("holiday_date, reason").gte("holiday_date", from).lte("holiday_date", to)) as {
        holiday_date: string;
        reason: string;
      }[],
  });
  const leave = useQuery({
    queryKey: ["appointments", "ref", "leave", from, to],
    staleTime: REF_STALE,
    placeholderData: keepPreviousData,
    queryFn: async () =>
      must(await db().from("staff_leave").select("staff_id, period, reason").overlaps("period", `[${from},${to}]`)) as {
        staff_id: string;
        period: string;
        reason: string | null;
      }[],
  });
  const availability = useQuery({
    queryKey: ["appointments", "ref", "availability"],
    staleTime: REF_STALE,
    queryFn: async () =>
      must(await db().from("staff_availability").select("staff_id, weekday, start_time, end_time")) as {
        staff_id: string;
        weekday: number;
        start_time: string;
        end_time: string;
      }[],
  });

  const ctx = useMemo<ScheduleContext>(
    () => ({
      weekly: settings.data?.weekly_hours ?? null,
      slotMinutes: settings.data?.slot_minutes ?? 15,
      defaultFee: Number(settings.data?.default_consultation_fee ?? 0),
      holidays: new Map((holidays.data ?? []).map((h) => [h.holiday_date, h.reason])),
      leave: (leave.data ?? []).flatMap((l) => {
        const r = parseDateRange(l.period);
        return r ? [{ staffId: l.staff_id, from: r.from, to: r.to, reason: l.reason }] : [];
      }),
      availability: (availability.data ?? []).map((a) => ({
        staffId: a.staff_id,
        weekday: a.weekday,
        start: timeToMinutes(a.start_time.slice(0, 5)),
        end: timeToMinutes(a.end_time.slice(0, 5)),
      })),
    }),
    [settings.data, holidays.data, leave.data, availability.data],
  );
  return {
    ctx,
    settings: settings.data ?? null,
    isLoading: settings.isLoading || holidays.isLoading || leave.isLoading || availability.isLoading,
    error: settings.error ?? holidays.error ?? leave.error ?? availability.error,
  };
}

/* ------------------------------------------------------------ appointments */

export interface PatientRef {
  id: string;
  patient_no: string;
  full_name: string;
  phone_e164: string;
  status: PatientRow["status"];
}
export interface AppointmentFull extends AppointmentRow {
  patient: PatientRef | null;
  service: { id: string; name: string; category: ServiceCategory } | null;
  lead: { id: string; lead_no: string; full_name: string; phone_e164: string } | null;
}

const APPT_SELECT =
  "*, patient:patients(id, patient_no, full_name, phone_e164, status), service:services(id, name, category), lead:leads(id, lead_no, full_name, phone_e164)";

export function apptPersonName(a: Pick<AppointmentFull, "patient" | "lead">): string {
  return a.patient?.full_name ?? a.lead?.full_name ?? "Unknown patient";
}
export function apptPhone(a: Pick<AppointmentFull, "patient" | "lead">): string | null {
  return a.patient?.phone_e164 ?? a.lead?.phone_e164 ?? null;
}

/** Appointments whose start falls on clinic dates [from, to]. Only the visible range is fetched. */
export function useAppointmentsRange(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: ["appointments", "range", from, to],
    enabled,
    placeholderData: keepPreviousData,
    queryFn: async () =>
      must(
        await db()
          .from("appointments")
          .select(APPT_SELECT)
          .gte("starts_at", istDayRange(from).from)
          .lte("starts_at", istDayRange(to).to)
          .order("starts_at")
          .limit(3000),
      ) as unknown as AppointmentFull[],
  });
}

export function useAppointment(id: string | null | undefined) {
  return useQuery({
    queryKey: ["appointments", "detail", id],
    enabled: !!id,
    queryFn: async () => must(await db().from("appointments").select(APPT_SELECT).eq("id", id as string).maybeSingle()) as unknown as AppointmentFull | null,
  });
}

export type StatusHistoryRow = Tables<"appointment_status_history">;

export function useAppointmentHistory(id: string | null | undefined) {
  return useQuery({
    queryKey: ["appointments", "history", id],
    enabled: !!id,
    queryFn: async () =>
      must(await db().from("appointment_status_history").select("*").eq("appointment_id", id as string).order("changed_at")) as StatusHistoryRow[],
  });
}

/** Next upcoming confirmed/checked-in appointment (calendar rail). */
export function useNextAppointment() {
  return useQuery({
    queryKey: ["appointments", "next"],
    refetchInterval: 60_000,
    queryFn: async () =>
      (must(
        await db()
          .from("appointments")
          .select(APPT_SELECT)
          .gte("starts_at", new Date(Date.now() - 15 * 60_000).toISOString())
          .in("status", ["confirmed", "checked_in"])
          .order("starts_at")
          .limit(1),
      ) as unknown as AppointmentFull[])[0] ?? null,
  });
}

export interface DermBooking {
  id: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  dermatologist_id: string | null;
  patient: { full_name: string } | null;
  lead: { full_name: string } | null;
}

/** Slot-holding bookings of one dermatologist between clinic dates [from, to] (slot pickers). */
export function useDermBookings(dermatologistId: string | null | undefined, from: string, to: string) {
  return useQuery({
    queryKey: ["appointments", "derm", dermatologistId, from, to],
    enabled: !!dermatologistId && !!from && !!to,
    placeholderData: keepPreviousData,
    queryFn: async () =>
      must(
        await db()
          .from("appointments")
          .select("id, starts_at, ends_at, status, dermatologist_id, patient:patients(full_name), lead:leads(full_name)")
          .eq("dermatologist_id", dermatologistId as string)
          .in("status", [...SLOT_HOLDING])
          .gte("starts_at", istDayRange(from).from)
          .lte("starts_at", istDayRange(to).to)
          .order("starts_at"),
      ) as unknown as DermBooking[],
  });
}

/** rpc available_slots: the server's own list of free start times (clinic hours, holidays, leave, availability, bookings). */
export function useAvailableSlots(date: string | null | undefined, dermatologistId: string | null | undefined, durationMin: number) {
  return useQuery({
    queryKey: ["appointments", "available", date, dermatologistId, durationMin],
    enabled: !!date && !!dermatologistId && durationMin > 0,
    staleTime: 15_000,
    queryFn: async () =>
      must(
        await db().rpc("available_slots", { p_date: date as string, p_dermatologist_id: dermatologistId as string, p_duration_min: durationMin }),
      ) as { starts_at: string; ends_at: string }[],
  });
}

function invalidateAppointments(qc: QueryClient, opts: { leads?: boolean; patients?: boolean } = {}) {
  void qc.invalidateQueries({ queryKey: ["appointments"] });
  void qc.invalidateQueries({ queryKey: ["shell"] });
  if (opts.leads) void qc.invalidateQueries({ queryKey: ["leads"] });
  if (opts.patients) void qc.invalidateQueries({ queryKey: ["patients"] });
}

export function useCreateAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: TablesInsert<"appointments">) =>
      must(await db().from("appointments").insert({ ...input, status: "confirmed" }).select("id, starts_at, patient_id").single()) as {
        id: string;
        starts_at: string;
        patient_id: string | null;
      },
    onSettled: (_d, _e, v) => invalidateAppointments(qc, { leads: !!v.lead_id, patients: true }),
  });
}

export function useUpdateAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: TablesUpdate<"appointments"> }) => {
      must(await db().from("appointments").update(patch).eq("id", id).select("id").single());
    },
    onSettled: () => invalidateAppointments(qc),
  });
}

type RangeData = AppointmentFull[] | undefined;

export function useSetAppointmentStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status, reason }: { id: string; status: AppointmentStatus; reason?: string | null }) =>
      must(await db().rpc("set_appointment_status", { p_appointment_id: id, p_status: status, p_reason: reason ?? null })),
    // Optimistic: status changes are safe to show immediately; rolled back on error.
    onMutate: async ({ id, status }) => {
      await qc.cancelQueries({ queryKey: ["appointments", "range"] });
      const prevRanges = qc.getQueriesData<RangeData>({ queryKey: ["appointments", "range"] });
      const prevDetail = qc.getQueryData<AppointmentFull | null>(["appointments", "detail", id]);
      qc.setQueriesData<RangeData>({ queryKey: ["appointments", "range"] }, (old) => old?.map((a) => (a.id === id ? { ...a, status } : a)));
      if (prevDetail) qc.setQueryData(["appointments", "detail", id], { ...prevDetail, status });
      return { prevRanges, prevDetail };
    },
    onError: (_e, { id }, ctx) => {
      ctx?.prevRanges.forEach(([key, data]) => qc.setQueryData(key, data));
      if (ctx?.prevDetail) qc.setQueryData(["appointments", "detail", id], ctx.prevDetail);
    },
    onSettled: () => invalidateAppointments(qc, { leads: true }),
  });
}

export function useRescheduleAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; startsAt: string; endsAt?: string | null; dermatologistId?: string | null; reason?: string | null }) =>
      must(
        await db().rpc("reschedule_appointment", {
          p_appointment_id: v.id,
          p_starts_at: v.startsAt,
          p_ends_at: v.endsAt ?? null,
          p_dermatologist_id: v.dermatologistId ?? null,
          p_reason: v.reason ?? null,
        }),
      ),
    onSettled: () => invalidateAppointments(qc),
  });
}

/* -------------------------------------------------------------- patients */

export type PatientLite = Pick<PatientRow, "id" | "patient_no" | "full_name" | "phone_e164" | "status" | "gender" | "age_years" | "date_of_birth" | "created_at">;
const PATIENT_LITE = "id, patient_no, full_name, phone_e164, status, gender, age_years, date_of_birth, created_at";

/** Strip characters that have meaning in PostgREST or()/ilike filters. */
export function safeTerm(q: string) {
  return q.replace(/[%_,().*\\:"']/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

export function usePatientSearch(query: string) {
  const term = safeTerm(query);
  return useQuery({
    queryKey: ["appointments", "patient-search", term],
    staleTime: 15_000,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = db().from("patients").select(PATIENT_LITE).eq("status", "active");
      if (term) {
        const digits = term.replace(/\D/g, "");
        const phone = digits.length >= 4 ? `,phone_e164.ilike.%${digits.slice(-10)}%` : "";
        q = q.or(`full_name.ilike.%${term}%,patient_no.ilike.%${term}%${phone}`).order("full_name");
      } else q = q.order("created_at", { ascending: false });
      return must(await q.limit(term ? 8 : 5)) as PatientLite[];
    },
  });
}

export function usePatientLite(id: string | null | undefined) {
  return useQuery({
    queryKey: ["appointments", "patient", id],
    enabled: !!id,
    queryFn: async () => must(await db().from("patients").select(PATIENT_LITE).eq("id", id as string).maybeSingle()) as PatientLite | null,
  });
}

/** Active patients sharing a phone number (duplicate review). */
export function usePatientsByPhone(phoneE164: string | null | undefined) {
  return useQuery({
    queryKey: ["appointments", "patients-by-phone", phoneE164],
    enabled: !!phoneE164,
    queryFn: async () =>
      must(await db().from("patients").select(PATIENT_LITE).eq("phone_e164", phoneE164 as string).eq("status", "active").order("created_at")) as PatientLite[],
  });
}

export function useCreatePatient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { full_name: string; phone: string; gender?: Gender | null; age_years?: number | null; source?: LeadSource }) =>
      must(
        await db()
          .from("patients")
          .insert({ full_name: v.full_name, phone_e164: v.phone, gender: v.gender ?? null, age_years: v.age_years ?? null, source: v.source ?? "walk_in" })
          .select(PATIENT_LITE)
          .single(),
      ) as PatientLite,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["patients"] });
      void qc.invalidateQueries({ queryKey: ["appointments", "patient-search"] });
    },
  });
}

export interface ActivePackage {
  id: string;
  sessions_total: number;
  sessions_used: number;
  expires_on: string | null;
  package: { id: string; name: string; service_id: string | null } | null;
}

export function useActivePatientPackages(patientId: string | null | undefined) {
  return useQuery({
    queryKey: ["appointments", "patient-packages", patientId],
    enabled: !!patientId,
    queryFn: async () =>
      must(
        await db()
          .from("patient_packages")
          .select("id, sessions_total, sessions_used, expires_on, package:packages(id, name, service_id)")
          .eq("patient_id", patientId as string)
          .eq("status", "active")
          .order("purchased_on", { ascending: false }),
      ) as unknown as ActivePackage[],
  });
}

/** Whether the patient already has a completed visit (first consultation vs follow-up). */
export function usePatientHasVisits(patientId: string | null | undefined) {
  return useQuery({
    queryKey: ["appointments", "patient-visits", patientId],
    enabled: !!patientId,
    queryFn: async () => {
      const { count, error } = await db()
        .from("appointments")
        .select("id", { count: "exact", head: true })
        .eq("patient_id", patientId as string)
        .eq("status", "completed");
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  });
}

/* -------------------------------------------------------- pending requests */

export const PENDING_LEAD_STATUSES = ["new", "contacted", "interested", "appointment_requested"] as const;

export function useRequestQueue(opts: { search: string; page: number; pageSize: number }) {
  const term = safeTerm(opts.search);
  return useQuery({
    queryKey: ["appointments", "requests", term, opts.page, opts.pageSize],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = db()
        .from("leads")
        .select("*", { count: "exact" })
        .eq("status", "appointment_requested")
        .is("archived_at", null);
      if (term) {
        const digits = term.replace(/\D/g, "");
        const phone = digits.length >= 4 ? `,phone_e164.ilike.%${digits.slice(-10)}%` : "";
        q = q.or(`full_name.ilike.%${term}%,lead_no.ilike.%${term}%,enquiry_ref.ilike.%${term}%,concern.ilike.%${term}%${phone}`);
      }
      const from = (opts.page - 1) * opts.pageSize;
      const res = await q
        .order("preferred_date", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true })
        .range(from, from + opts.pageSize - 1);
      if (res.error) throw res.error;
      return { rows: (res.data ?? []) as LeadRow[], count: res.count ?? 0 };
    },
  });
}

export function useRequestCount() {
  return useQuery({
    queryKey: ["appointments", "requests", "count"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { count, error } = await db()
        .from("leads")
        .select("id", { count: "exact", head: true })
        .eq("status", "appointment_requested")
        .is("archived_at", null);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

function invalidateRequest(qc: QueryClient) {
  invalidateAppointments(qc, { leads: true, patients: true });
}

export interface ConfirmRequestInput {
  leadId: string;
  dermatologistId: string;
  startsAt: string;
  endsAt?: string | null;
  type?: AppointmentType;
  serviceId?: string | null;
  fee?: number | null;
  patientId?: string | null;
  createNewPatient?: boolean;
  notes?: string | null;
}

/** Confirms a lead's request into a slot (creates/links the patient). Returns the appointment id. */
export function useConfirmRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: ConfirmRequestInput) =>
      must(
        await db().rpc("confirm_appointment_request", {
          p_lead_id: v.leadId,
          p_dermatologist_id: v.dermatologistId,
          p_starts_at: v.startsAt,
          p_ends_at: v.endsAt ?? null,
          p_type: v.type ?? "first_consultation",
          p_service_id: v.serviceId ?? null,
          p_fee: v.fee ?? null,
          p_patient_id: v.patientId ?? null,
          p_create_new_patient: v.createNewPatient ?? false,
          p_notes: v.notes ?? null,
        }),
      ) as string,
    onSettled: () => invalidateRequest(qc),
  });
}

export function useProposeTime() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { leadId: string; startsAt: string; dermatologistId?: string | null; message?: string | null }) => {
      const { error } = await db().rpc("propose_appointment_time", {
        p_lead_id: v.leadId,
        p_starts_at: v.startsAt,
        p_dermatologist_id: v.dermatologistId ?? null,
        p_message: v.message ?? null,
      });
      if (error) throw error;
    },
    onSettled: () => invalidateRequest(qc),
  });
}

export function useRejectRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { leadId: string; reason: string }) => {
      const { error } = await db().rpc("reject_appointment_request", { p_lead_id: v.leadId, p_reason: v.reason });
      if (error) throw error;
    },
    onSettled: () => invalidateRequest(qc),
  });
}
