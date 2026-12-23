import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { useAuth } from "@/auth";
import { canOpen } from "@/lib/permissions";
import { istDayRange, must } from "./common";
import type {
  AppointmentStatus,
  AppointmentType,
  EnquiryKind,
  LeadSource,
  LeadStatus,
  ReportAppointments,
  ReportCollections,
  ReportInventory,
  ReportLeads,
  ReportOutstandingRow,
  ReportOverview,
  ReportPackages,
  ReportRevenueRow,
  ReportStaffActivityRow,
  RevenueGroupBy,
  ServiceCategory,
  StaffRole,
  WeeklyHours,
} from "@/data/db";

/*
 * Reports, analytics and the overview dashboard.
 * Every figure comes from the report_* SQL functions (SECURITY INVOKER, so RLS applies) or from
 * small RLS-filtered reads. Nothing is computed from sample data; empty databases return zeros.
 * Query keys: ["reports", …] for report RPCs, ["overview", …] for the dashboard's live lists.
 */

/* ------------------------------------------------------------ clinic time */

export const CLINIC_TZ = "Asia/Kolkata";
const ymdFmt = new Intl.DateTimeFormat("en-CA", { timeZone: CLINIC_TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const hmFmt = new Intl.DateTimeFormat("en-GB", { timeZone: CLINIC_TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Clinic calendar date (Asia/Kolkata) as "YYYY-MM-DD". */
export function clinicToday(d: Date = new Date()): string {
  return ymdFmt.format(d);
}

/** Clinic clock "HH:mm" of an instant (ISO timestamp or Date). */
export function clinicTime(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  if (isNaN(d.getTime())) return "00:00";
  return hmFmt.format(d).replace(/^24:/, "00:");
}

/** Minutes since clinic midnight for an instant. */
export function clinicMinutes(value: string | Date = new Date()): number {
  const [h, m] = clinicTime(value).split(":").map(Number);
  return h * 60 + m;
}

export interface Period {
  from: string;
  to: string;
}

const STALE = 60_000;

const num = (v: unknown): number => {
  const n = Number(v);
  return isFinite(n) ? n : 0;
};
const numOrNull = (v: unknown): number | null => (v == null ? null : num(v));

/* ------------------------------------------------------------ report RPCs */

export function useReportOverview(p: Period, enabled = true) {
  return useQuery({
    queryKey: ["reports", "overview", p.from, p.to],
    enabled,
    staleTime: STALE,
    placeholderData: keepPreviousData,
    queryFn: async () => must(await db().rpc("report_overview", { p_from: p.from, p_to: p.to })) as ReportOverview,
  });
}

export function useReportRevenue(p: Period, groupBy: RevenueGroupBy, enabled = true) {
  return useQuery({
    queryKey: ["reports", "revenue", groupBy, p.from, p.to],
    enabled,
    staleTime: STALE,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<ReportRevenueRow[]> => {
      const rows = must(await db().rpc("report_revenue", { p_from: p.from, p_to: p.to, p_group_by: groupBy })) ?? [];
      return (rows as ReportRevenueRow[]).map((r) => ({
        bucket: String(r.bucket),
        label: String(r.label ?? r.bucket),
        invoiced: numOrNull(r.invoiced),
        collected: numOrNull(r.collected),
        refunded: numOrNull(r.refunded),
        net: numOrNull(r.net),
        txn_count: num(r.txn_count),
      }));
    },
  });
}

export function useReportCollections(date: string, enabled = true) {
  return useQuery({
    queryKey: ["reports", "collections", date],
    enabled: enabled && !!date,
    staleTime: STALE,
    queryFn: async () => must(await db().rpc("report_collections", { p_date: date })) as ReportCollections,
  });
}

export function useReportAppointments(p: Period, enabled = true) {
  return useQuery({
    queryKey: ["reports", "appointments", p.from, p.to],
    enabled,
    staleTime: STALE,
    placeholderData: keepPreviousData,
    queryFn: async () => must(await db().rpc("report_appointments", { p_from: p.from, p_to: p.to })) as ReportAppointments,
  });
}

export function useReportLeads(p: Period, enabled = true) {
  return useQuery({
    queryKey: ["reports", "leads", p.from, p.to],
    enabled,
    staleTime: STALE,
    placeholderData: keepPreviousData,
    queryFn: async () => must(await db().rpc("report_leads", { p_from: p.from, p_to: p.to })) as ReportLeads,
  });
}

export function useReportPackages(p: Period, enabled = true) {
  return useQuery({
    queryKey: ["reports", "packages", p.from, p.to],
    enabled,
    staleTime: STALE,
    placeholderData: keepPreviousData,
    queryFn: async () => must(await db().rpc("report_packages", { p_from: p.from, p_to: p.to })) as ReportPackages,
  });
}

export function useReportInventory(p: Period, enabled = true) {
  return useQuery({
    queryKey: ["reports", "inventory", p.from, p.to],
    enabled,
    staleTime: STALE,
    placeholderData: keepPreviousData,
    queryFn: async () => must(await db().rpc("report_inventory", { p_from: p.from, p_to: p.to })) as ReportInventory,
  });
}

export function useReportOutstanding(asOf: string, enabled = true) {
  return useQuery({
    queryKey: ["reports", "outstanding", asOf],
    enabled,
    staleTime: STALE,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<ReportOutstandingRow[]> => {
      const rows = must(await db().rpc("report_outstanding", { p_as_of: asOf || null })) ?? [];
      return (rows as ReportOutstandingRow[]).map((r) => ({
        ...r,
        total: num(r.total),
        paid: num(r.paid),
        balance: num(r.balance),
        age_days: num(r.age_days),
      }));
    },
  });
}

export function useReportStaffActivity(p: Period, enabled = true) {
  return useQuery({
    queryKey: ["reports", "staff-activity", p.from, p.to],
    enabled,
    staleTime: STALE,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<ReportStaffActivityRow[]> => {
      const rows = must(await db().rpc("report_staff_activity", { p_from: p.from, p_to: p.to })) ?? [];
      return (rows as ReportStaffActivityRow[]).map((r) => ({ ...r, action_count: num(r.action_count), records_viewed: num(r.records_viewed) }));
    },
  });
}

/* ------------------------------------------------------------ shared lookups */

export interface DirectoryEntry {
  id: string;
  full_name: string;
  role: StaffRole;
  calendar_tone: string | null;
  is_active: boolean;
}

/** Names, roles and calendar tones of all staff (view readable by every active staff member). */
export function useStaffDirectory() {
  const { role } = useAuth();
  return useQuery({
    queryKey: ["reports", "staff-directory"],
    enabled: !!role,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<DirectoryEntry[]> =>
      must(await db().from("staff_directory").select("id, full_name, role, calendar_tone, is_active").order("full_name")) ?? [],
  });
}

/* ------------------------------------------------------------ overview: live lists */

export interface ScheduleItem {
  id: string;
  appt_no: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  type: AppointmentType;
  dermatologist_id: string | null;
  patient_id: string | null;
  patient_name: string;
  service_name: string | null;
  service_category: ServiceCategory | null;
}

/** Appointments on one clinic date (all statuses except rejected), earliest first. */
export function useDaySchedule(date: string) {
  const { role } = useAuth();
  return useQuery({
    queryKey: ["overview", "schedule", date],
    enabled: canOpen(role, "appointments"),
    staleTime: 30_000,
    refetchInterval: 120_000,
    queryFn: async (): Promise<ScheduleItem[]> => {
      const r = istDayRange(date);
      const rows = must(
        await db()
          .from("appointments")
          .select(
            "id, appt_no, starts_at, ends_at, status, type, dermatologist_id, patient_id, patient:patients(full_name), lead:leads(full_name), service:services(name, category)",
          )
          .gte("starts_at", r.from)
          .lte("starts_at", r.to)
          .neq("status", "rejected")
          .order("starts_at")
          .limit(200),
      ) as unknown as Array<{
        id: string;
        appt_no: string;
        starts_at: string;
        ends_at: string;
        status: AppointmentStatus;
        type: AppointmentType;
        dermatologist_id: string | null;
        patient_id: string | null;
        patient: { full_name: string } | null;
        lead: { full_name: string } | null;
        service: { name: string; category: ServiceCategory } | null;
      }> | null;
      return (rows ?? []).map((a) => ({
        id: a.id,
        appt_no: a.appt_no,
        starts_at: a.starts_at,
        ends_at: a.ends_at,
        status: a.status,
        type: a.type,
        dermatologist_id: a.dermatologist_id,
        patient_id: a.patient_id,
        patient_name: a.patient?.full_name ?? a.lead?.full_name ?? "Unnamed patient",
        service_name: a.service?.name ?? null,
        service_category: a.service?.category ?? null,
      }));
    },
  });
}

export const OPEN_ENQUIRY_STATUSES: LeadStatus[] = ["new", "contacted", "interested", "appointment_requested"];

export interface EnquiryItem {
  id: string;
  lead_no: string;
  full_name: string;
  phone_e164: string;
  concern: string | null;
  service_name: string | null;
  source: LeadSource;
  status: LeadStatus;
  enquiry_kind: EnquiryKind;
  follow_up_date: string | null;
  created_at: string;
}

export interface PendingEnquiries {
  items: EnquiryItem[];
  total: number;
  newCount: number;
  requestCount: number;
  overdueCount: number;
}

async function headCount(q: PromiseLike<{ count: number | null; error: unknown }>) {
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

/** Open enquiries (new → appointment requested), newest first, with counts for the header summary. */
export function usePendingEnquiries(today: string, limit = 6) {
  const { role } = useAuth();
  return useQuery({
    queryKey: ["overview", "enquiries", today, limit],
    enabled: canOpen(role, "leads"),
    staleTime: 30_000,
    refetchInterval: 120_000,
    queryFn: async (): Promise<PendingEnquiries> => {
      const s = db();
      const open = () => s.from("leads").select("id", { count: "exact", head: true }).is("archived_at", null);
      const [list, newCount, requestCount, overdueCount] = await Promise.all([
        s
          .from("leads")
          .select("id, lead_no, full_name, phone_e164, concern, source, status, enquiry_kind, follow_up_date, created_at, service:services(name)", { count: "exact" })
          .in("status", OPEN_ENQUIRY_STATUSES)
          .is("archived_at", null)
          .order("created_at", { ascending: false })
          .limit(limit),
        headCount(open().eq("status", "new")),
        headCount(open().eq("status", "appointment_requested").eq("enquiry_kind", "appointment")),
        headCount(open().in("status", OPEN_ENQUIRY_STATUSES).lt("follow_up_date", today)),
      ]);
      if (list.error) throw list.error;
      const rows = (list.data ?? []) as unknown as Array<Omit<EnquiryItem, "service_name"> & { service: { name: string } | null }>;
      return {
        items: rows.map(({ service, ...l }) => ({ ...l, service_name: service?.name ?? null })),
        total: list.count ?? rows.length,
        newCount,
        requestCount,
        overdueCount,
      };
    },
  });
}

/* ------------------------------------------------------------ clinic status + setup */

export interface ClinicStatusData {
  name: string;
  weekly_hours: WeeklyHours;
  holiday: { reason: string } | null;
}

export function useClinicStatus(today: string) {
  const { role } = useAuth();
  return useQuery({
    queryKey: ["overview", "clinic-status", today],
    enabled: !!role,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ClinicStatusData | null> => {
      const s = db();
      const [settings, holiday] = await Promise.all([
        s.from("clinic_settings").select("name, weekly_hours").maybeSingle(),
        s.from("clinic_holidays").select("reason").eq("holiday_date", today).maybeSingle(),
      ]);
      if (settings.error) throw settings.error;
      if (holiday.error) throw holiday.error;
      if (!settings.data) return null;
      return { name: settings.data.name, weekly_hours: settings.data.weekly_hours, holiday: holiday.data ? { reason: holiday.data.reason } : null };
    },
  });
}

export interface SetupState {
  hasSettingsRow: boolean;
  contactDone: boolean;
  hoursDone: boolean;
  activeServices: number;
  unpricedServices: number;
  activeStaff: number;
  activeDermatologists: number;
}

/** Real configuration state for the owner/admin "Getting started" checklist. */
export function useSetupState(enabled: boolean) {
  return useQuery({
    queryKey: ["overview", "setup"],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<SetupState> => {
      const s = db();
      const [settings, services, unpriced, staff, derms] = await Promise.all([
        s.from("clinic_settings").select("phone, address, weekly_hours").maybeSingle(),
        headCount(s.from("services").select("id", { count: "exact", head: true }).eq("is_active", true)),
        headCount(s.from("services").select("id", { count: "exact", head: true }).eq("is_active", true).is("default_price", null)),
        headCount(s.from("staff_directory").select("id", { count: "exact", head: true }).eq("is_active", true)),
        headCount(s.from("staff_directory").select("id", { count: "exact", head: true }).eq("is_active", true).eq("role", "dermatologist")),
      ]);
      if (settings.error) throw settings.error;
      const row = settings.data;
      const hours = row?.weekly_hours ? Object.values(row.weekly_hours) : [];
      return {
        hasSettingsRow: !!row,
        contactDone: !!row?.phone?.trim() && !!row?.address?.trim(),
        hoursDone: hours.some((d) => Array.isArray(d) && d.length > 0),
        activeServices: services,
        unpricedServices: unpriced,
        activeStaff: staff,
        activeDermatologists: derms,
      };
    },
  });
}

/* ------------------------------------------------------------ small pure helpers */

/** Same rule as the SQL pct_change(): null when there is no prior value (or it is 0). */
export function pctChange(current: number | null | undefined, previous: number | null | undefined): number | null {
  if (current == null || previous == null || previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}
