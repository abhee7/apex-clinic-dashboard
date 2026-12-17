import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { addDaysISO } from "@/lib/dates";
import { istDayRange } from "./common";
import { EDGE_FUNCTIONS, type AppointmentStatus, type StaffAdminRequest, type StaffAdminResponse, type StaffRole, type Tables, type TablesUpdate } from "@/data/db";

/*
 * Staff management data layer.
 *  - Reads come straight from `staff` (RLS: own row, or every row for owner/admin).
 *  - Invites, role changes and (de)activation go through the `staff-admin` Edge Function,
 *    which uses the service role server-side (creates the auth user / bans sign-in).
 *  - Profile fields (name, phone, registration no., calendar tone), availability and leave are
 *    plain table writes protected by RLS (admin only) and the guard_staff_change trigger.
 */

export type StaffRow = Tables<"staff">;
export type AvailabilityRow = Tables<"staff_availability">;
export type LeaveRow = Tables<"staff_leave">;
export type StaffDirectoryRow = { id: string; full_name: string; role: StaffRole; calendar_tone: string | null; is_active: boolean; registration_no: string | null };

export const STAFF_PAGE_SIZE = 20;

/** Escape characters that have meaning inside a PostgREST or()/ilike filter. */
export function safeTerm(q: string) {
  return q.replace(/[%_,().*\\]/g, " ").trim().slice(0, 60);
}

/** Invalidate every cached query whose key mentions staff (this module and other modules' directories). */
function invalidateStaff(qc: QueryClient) {
  return qc.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).toLowerCase().includes("staff") });
}

/* ------------------------------------------------------------------ errors */

const HINT_MESSAGES: Record<string, string> = {
  self_change: "You can't change your own role or deactivate your own account. Ask another owner or administrator.",
  owner_only: "Only the clinic owner can change an owner account or grant the owner role.",
  last_owner: "At least one active owner must remain. Make someone else an owner first.",
  admin_only: "Only owners and administrators can manage staff.",
  forbidden: "Only owners and administrators can manage staff.",
  user_not_found: "That staff account no longer exists.",
  not_found: "That staff member could not be found.",
};

/** Friendly message for staff-admin / staff table errors (hint codes from the DB or the Edge Function). */
export function staffErrorMessage(err: unknown): string {
  if (!err) return "Something went wrong. Please try again.";
  if (typeof err === "string") return HINT_MESSAGES[err] ?? err;
  const e = err as { message?: string; hint?: string; code?: string; name?: string };
  if (e.hint && HINT_MESSAGES[e.hint]) return HINT_MESSAGES[e.hint];
  if (e.message && HINT_MESSAGES[e.message]) return HINT_MESSAGES[e.message];
  const msg = e.message ?? "";
  if (/already (been )?registered|already exists|duplicate key/i.test(msg)) return "Someone with this email already has an account.";
  if (e.name === "FunctionsFetchError" || /Failed to send a request to the Edge Function/i.test(msg))
    return "The staff service (staff-admin Edge Function) isn't reachable. Check that it is deployed in Supabase.";
  if (e.name === "FunctionsRelayError") return "The staff service is temporarily unavailable. Please try again.";
  if (e.code === "42501" || /row-level security|permission denied/i.test(msg)) return "You don't have permission to do that.";
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return "Can't reach the server. Check your internet connection.";
  return msg || "Something went wrong. Please try again.";
}

class StaffAdminError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StaffAdminError";
  }
}

async function invokeStaffAdmin(body: StaffAdminRequest): Promise<string> {
  const { data, error } = await db().functions.invoke<StaffAdminResponse>(EDGE_FUNCTIONS.staffAdmin, { body });
  if (error) {
    // Non-2xx: the function answers { ok: false, error } — surface its message/hint.
    const ctx = (error as { context?: unknown }).context;
    if (typeof Response !== "undefined" && ctx instanceof Response) {
      try {
        const j = (await ctx.clone().json()) as { error?: string; message?: string; hint?: string };
        const raw = j.hint ?? j.error ?? j.message;
        if (raw) throw new StaffAdminError(staffErrorMessage(raw));
      } catch (e) {
        if (e instanceof StaffAdminError) throw e;
      }
    }
    throw new StaffAdminError(staffErrorMessage(error));
  }
  if (!data) throw new StaffAdminError("The staff service returned no response.");
  if (!data.ok) throw new StaffAdminError(staffErrorMessage(data.error));
  return data.staff_id;
}

/* ------------------------------------------------------------------ reads */

export interface StaffFilters {
  search: string;
  role: StaffRole | "all";
  status: "active" | "inactive" | "all";
  page: number;
}

export function useStaffList(f: StaffFilters) {
  return useQuery({
    queryKey: ["staff", "list", f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = db().from("staff").select("*", { count: "exact" });
      const term = safeTerm(f.search);
      if (term) q = q.or(`full_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%,registration_no.ilike.%${term}%`);
      if (f.role !== "all") q = q.eq("role", f.role);
      if (f.status !== "all") q = q.eq("is_active", f.status === "active");
      const from = (f.page - 1) * STAFF_PAGE_SIZE;
      const { data, count, error } = await q
        .order("is_active", { ascending: false })
        .order("full_name")
        .range(from, from + STAFF_PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as StaffRow[], total: count ?? 0 };
    },
  });
}

export function useStaffSummary() {
  return useQuery({
    queryKey: ["staff", "summary"],
    queryFn: async () => {
      const s = db();
      const head = { count: "exact" as const, head: true };
      const [active, derms, inactive] = await Promise.all([
        s.from("staff").select("id", head).eq("is_active", true),
        s.from("staff").select("id", head).eq("is_active", true).eq("role", "dermatologist"),
        s.from("staff").select("id", head).eq("is_active", false),
      ]);
      for (const r of [active, derms, inactive]) if (r.error) throw r.error;
      return { active: active.count ?? 0, dermatologists: derms.count ?? 0, inactive: inactive.count ?? 0 };
    },
  });
}

export function useStaffMember(id: string | null) {
  return useQuery({
    queryKey: ["staff", "member", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await db().from("staff").select("*").eq("id", id!).maybeSingle();
      if (error) throw error;
      return (data as StaffRow | null) ?? null;
    },
  });
}

/** Names, roles and tones of every staff member (view readable by all staff; no contact details). */
export function useStaffDirectory() {
  return useQuery({
    queryKey: ["staff", "directory"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db().from("staff_directory").select("*").order("full_name");
      if (error) throw error;
      return (data ?? []) as StaffDirectoryRow[];
    },
  });
}

/* ------------------------------------------------------------------ sign-in status */

export interface StaffAuthStatus {
  invited_at: string | null;
  email_confirmed_at: string | null;
  last_sign_in_at: string | null;
}

/** Invite / sign-in timestamps from auth.users (owner/admin RPC). Pending invite = invited_at set, never signed in. */
export function useStaffAuthStatus(enabled = true) {
  return useQuery({
    queryKey: ["staff", "auth-status"],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<Map<string, StaffAuthStatus>> => {
      const { data, error } = await db().rpc("staff_auth_status");
      if (error) throw error;
      return new Map(
        (data ?? []).map((r) => [r.staff_id, { invited_at: r.invited_at, email_confirmed_at: r.email_confirmed_at, last_sign_in_at: r.last_sign_in_at }]),
      );
    },
  });
}

/* ------------------------------------------------------------------ staff-admin */

export type InviteInput = Omit<Extract<StaffAdminRequest, { action: "invite" }>, "action">;

export function useInviteStaff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: InviteInput) => invokeStaffAdmin({ action: "invite", ...input }),
    onSuccess: () => void invalidateStaff(qc),
  });
}

export function useSetStaffRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ staffId, role }: { staffId: string; role: StaffRole }) => invokeStaffAdmin({ action: "set_role", staff_id: staffId, role }),
    onSuccess: () => void invalidateStaff(qc),
  });
}

export function useSetStaffActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ staffId, active }: { staffId: string; active: boolean }) =>
      invokeStaffAdmin({ action: active ? "reactivate" : "deactivate", staff_id: staffId }),
    onSuccess: () => void invalidateStaff(qc),
  });
}

/* ------------------------------------------------------------------ profile fields */

export type StaffProfilePatch = Pick<TablesUpdate<"staff">, "full_name" | "phone" | "registration_no" | "calendar_tone">;

export function useUpdateStaff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: StaffProfilePatch }) => {
      const { data, error } = await db().from("staff").update(patch).eq("id", id).select("*").maybeSingle();
      if (error) throw error;
      // RLS hides rows you may not update: PostgREST then updates nothing without an error.
      if (!data) throw new Error("You don't have permission to change this profile. Ask an owner or administrator.");
      return data as StaffRow;
    },
    onSuccess: () => void invalidateStaff(qc),
  });
}

/* ------------------------------------------------------------------ availability */

export interface RangeInput {
  weekday: number; // ISO 1..7
  start: string; // HH:MM
  end: string; // HH:MM
}

export function useStaffAvailability(staffId: string | null) {
  return useQuery({
    queryKey: ["staff", "availability", staffId],
    enabled: !!staffId,
    queryFn: async () => {
      const { data, error } = await db()
        .from("staff_availability")
        .select("*")
        .eq("staff_id", staffId!)
        .order("weekday")
        .order("start_time");
      if (error) throw error;
      return (data ?? []) as AvailabilityRow[];
    },
  });
}

/** Replace a staff member's weekly availability with `ranges` (inserts new rows first, then removes old ones). */
export function useSaveAvailability() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ staffId, ranges }: { staffId: string; ranges: RangeInput[] }) => {
      const s = db();
      const { data: current, error } = await s.from("staff_availability").select("id, weekday, start_time, end_time").eq("staff_id", staffId);
      if (error) throw error;
      const keyOf = (w: number, a: string, b: string) => `${w}|${a.slice(0, 5)}|${b.slice(0, 5)}`;
      const wanted = new Set(ranges.map((r) => keyOf(r.weekday, r.start, r.end)));
      const existing = new Map((current ?? []).map((r) => [keyOf(r.weekday, r.start_time, r.end_time), r.id]));
      const toInsert = ranges.filter((r) => !existing.has(keyOf(r.weekday, r.start, r.end)));
      const toDelete = [...existing.entries()].filter(([k]) => !wanted.has(k)).map(([, id]) => id);
      if (toInsert.length) {
        const ins = await s
          .from("staff_availability")
          .insert(toInsert.map((r) => ({ staff_id: staffId, weekday: r.weekday, start_time: r.start, end_time: r.end })));
        if (ins.error) throw ins.error;
      }
      if (toDelete.length) {
        const del = await s.from("staff_availability").delete().in("id", toDelete);
        if (del.error) throw del.error;
      }
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ["staff", "availability", v.staffId] }),
  });
}

/* ------------------------------------------------------------------ leave */

export interface LeaveEntry extends LeaveRow {
  /** first day of leave (inclusive) */
  from: string;
  /** last day of leave (inclusive) */
  to: string;
}

/** Postgres daterange literal "[2026-12-24,2026-12-27)" → inclusive days. */
export function parsePeriod(period: string): { from: string; to: string } | null {
  const m = /^([[(])(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})([\])])$/.exec(period.trim());
  if (!m) return null;
  const from = m[1] === "[" ? m[2] : addDaysISO(m[2], 1);
  const to = m[4] === "]" ? m[3] : addDaysISO(m[3], -1);
  return { from, to };
}

export function useStaffLeave(staffId: string | null) {
  return useQuery({
    queryKey: ["staff", "leave", staffId],
    enabled: !!staffId,
    queryFn: async () => {
      const { data, error } = await db().from("staff_leave").select("*").eq("staff_id", staffId!).order("period", { ascending: false }).limit(200);
      if (error) throw error;
      return ((data ?? []) as LeaveRow[])
        .map((r) => {
          const p = parsePeriod(r.period);
          return p ? { ...r, ...p } : null;
        })
        .filter((r): r is LeaveEntry => r !== null);
    },
  });
}

export function useAddLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ staffId, from, to, reason }: { staffId: string; from: string; to: string; reason: string | null }) => {
      const { error } = await db()
        .from("staff_leave")
        .insert({ staff_id: staffId, period: `[${from},${addDaysISO(to, 1)})`, reason: reason?.trim() || null });
      if (error) throw error;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ["staff", "leave", v.staffId] }),
  });
}

export function useDeleteLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id }: { id: string; staffId: string }) => {
      const { error } = await db().from("staff_leave").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ["staff", "leave", v.staffId] }),
  });
}

/** Appointment statuses that still occupy the dermatologist's time. */
export const BOOKED_STATUSES: AppointmentStatus[] = ["requested", "confirmed", "checked_in", "in_consultation"];

export interface ConflictAppointment {
  id: string;
  appt_no: string;
  starts_at: string;
  status: AppointmentStatus;
  patient: { full_name: string } | null;
}

/** Booked appointments for a dermatologist between two clinic dates (inclusive). */
export function useLeaveConflicts(staffId: string | null, from: string, to: string) {
  const valid = !!staffId && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;
  return useQuery({
    queryKey: ["staff", "leave-conflicts", staffId, from, to],
    enabled: valid,
    queryFn: async () => {
      const { data, count, error } = await db()
        .from("appointments")
        .select("id, appt_no, starts_at, status, patient:patients(full_name)", { count: "exact" })
        .eq("dermatologist_id", staffId!)
        .in("status", BOOKED_STATUSES)
        .gte("starts_at", istDayRange(from).from)
        .lte("starts_at", istDayRange(to).to)
        .order("starts_at")
        .limit(20);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as ConflictAppointment[], total: count ?? 0 };
    },
  });
}
