import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { istDayRange, must } from "./common";
import { safeTerm, type AppointmentFull } from "./appointments";
import type { LeadActivityKind, LeadRow, LeadSource, LeadStatus, Tables, TablesInsert, TablesUpdate } from "@/data/db";
import { addDaysISO } from "@/lib/dates";
import { istToday } from "@/features/appointments/schedule";

/*
 * Leads & enquiries data layer. Lists are filtered, sorted and paginated on the server.
 * Conversion uses rpc convert_lead (duplicate phone → hint duplicate_phone).
 * Query keys start with "leads".
 */

export const LEAD_STATUSES: readonly LeadStatus[] = [
  "new",
  "contacted",
  "interested",
  "appointment_requested",
  "appointment_scheduled",
  "converted",
  "lost",
];
export const LEAD_SOURCES: readonly LeadSource[] = ["website", "walk_in", "phone", "whatsapp", "instagram", "referral", "manual"];
export const OPEN_LEAD_STATUSES: readonly LeadStatus[] = ["new", "contacted", "interested", "appointment_requested"];

export type DatePreset = "any" | "today" | "7d" | "30d" | "month" | "custom";
export type FollowUpFilter = "" | "due" | "overdue" | "today" | "upcoming";
export type LeadSort = "newest" | "oldest" | "name" | "preferred" | "follow_up";

export interface LeadFilters {
  statuses: LeadStatus[];
  sources: LeadSource[];
  /** "" any · "me" · "none" · staff uuid */
  assignee: string;
  serviceId: string;
  date: DatePreset;
  from: string;
  to: string;
  followUp: FollowUpFilter;
  archived: boolean;
}

export const EMPTY_LEAD_FILTERS: LeadFilters = {
  statuses: [],
  sources: [],
  assignee: "",
  serviceId: "",
  date: "any",
  from: "",
  to: "",
  followUp: "",
  archived: false,
};

export function createdBounds(f: LeadFilters, today = istToday()): { from?: string; to?: string } {
  switch (f.date) {
    case "today":
      return { from: today, to: today };
    case "7d":
      return { from: addDaysISO(today, -6), to: today };
    case "30d":
      return { from: addDaysISO(today, -29), to: today };
    case "month":
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case "custom": {
      const a = f.from || undefined;
      const b = f.to || undefined;
      return a && b && a > b ? { from: b, to: a } : { from: a, to: b };
    }
    default:
      return {};
  }
}

/** Filtered leads query (select + filters; caller adds order/range). */
function filteredLeads(f: LeadFilters, search: string, me: string | undefined, select: string, head = false) {
  const today = istToday();
  let q = db().from("leads").select(select, { count: "exact", head });
  q = f.archived ? q.not("archived_at", "is", null) : q.is("archived_at", null);
  if (f.statuses.length) q = q.in("status", f.statuses);
  if (f.sources.length) q = q.in("source", f.sources);
  if (f.assignee === "none") q = q.is("assigned_to", null);
  else if (f.assignee === "me" && me) q = q.eq("assigned_to", me);
  else if (f.assignee && f.assignee !== "me") q = q.eq("assigned_to", f.assignee);
  if (f.serviceId) q = q.eq("service_id", f.serviceId);
  const { from, to } = createdBounds(f, today);
  if (from) q = q.gte("created_at", istDayRange(from).from);
  if (to) q = q.lte("created_at", istDayRange(to).to);
  if (f.followUp) {
    q = q.in("status", f.statuses.length ? f.statuses.filter((s) => OPEN_LEAD_STATUSES.includes(s)) : [...OPEN_LEAD_STATUSES]);
    if (f.followUp === "due") q = q.lte("follow_up_date", today);
    else if (f.followUp === "overdue") q = q.lt("follow_up_date", today);
    else if (f.followUp === "today") q = q.eq("follow_up_date", today);
    else q = q.gt("follow_up_date", today);
  }
  const term = safeTerm(search);
  if (term) {
    const digits = term.replace(/\D/g, "");
    const phone = digits.length >= 4 ? `,phone_e164.ilike.%${digits.slice(-10)}%` : "";
    q = q.or(
      `full_name.ilike.%${term}%,lead_no.ilike.%${term}%,enquiry_ref.ilike.%${term}%,email.ilike.%${term}%,concern.ilike.%${term}%${phone}`,
    );
  }
  return q;
}

function sortColumn(sort: LeadSort): { column: string; ascending: boolean; nullsFirst?: boolean } {
  switch (sort) {
    case "oldest":
      return { column: "created_at", ascending: true };
    case "name":
      return { column: "full_name", ascending: true };
    case "preferred":
      return { column: "preferred_date", ascending: true, nullsFirst: false };
    case "follow_up":
      return { column: "follow_up_date", ascending: true, nullsFirst: false };
    default:
      return { column: "created_at", ascending: false };
  }
}

export interface LeadListArgs {
  filters: LeadFilters;
  search: string;
  sort: LeadSort;
  page: number;
  pageSize: number;
  me?: string;
}

export function useLeadList(a: LeadListArgs) {
  return useQuery({
    queryKey: ["leads", "list", a.filters, safeTerm(a.search), a.sort, a.page, a.pageSize, a.me],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const s = sortColumn(a.sort);
      const from = (a.page - 1) * a.pageSize;
      const res = await filteredLeads(a.filters, a.search, a.me, "*")
        .order(s.column, { ascending: s.ascending, nullsFirst: s.nullsFirst })
        .order("created_at", { ascending: false })
        .range(from, from + a.pageSize - 1);
      if (res.error) throw res.error;
      return { rows: (res.data ?? []) as unknown as LeadRow[], count: res.count ?? 0 };
    },
  });
}

/** Every lead matching the filters (CSV export), fetched in pages of 1000 (max 20 000). */
export async function fetchLeadsForExport(a: Omit<LeadListArgs, "page" | "pageSize">): Promise<LeadRow[]> {
  const s = sortColumn(a.sort);
  const out: LeadRow[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const res = await filteredLeads(a.filters, a.search, a.me, "*")
      .order(s.column, { ascending: s.ascending, nullsFirst: s.nullsFirst })
      .order("id")
      .range(from, from + 999);
    if (res.error) throw res.error;
    const rows = (res.data ?? []) as unknown as LeadRow[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

export interface LeadStats {
  total: number;
  byStatus: Record<LeadStatus, number>;
  website: number;
  thisWeek: number;
  lastWeek: number;
  followUpsDue: number;
  overdue: number;
}

async function headCount(q: PromiseLike<{ count: number | null; error: unknown }>) {
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

/** Pipeline numbers (non-archived leads), counted on the server. */
export function useLeadStats() {
  return useQuery({
    queryKey: ["leads", "stats"],
    queryFn: async (): Promise<LeadStats> => {
      const base = () => db().from("leads").select("id", { count: "exact", head: true }).is("archived_at", null);
      const today = istToday();
      const now = Date.now();
      const week = 7 * 86_400_000;
      const [statusCounts, website, thisWeek, lastWeek, followUpsDue, overdue] = await Promise.all([
        Promise.all(LEAD_STATUSES.map((s) => headCount(base().eq("status", s)))),
        headCount(base().eq("source", "website")),
        headCount(base().gt("created_at", new Date(now - week).toISOString())),
        headCount(base().gt("created_at", new Date(now - 2 * week).toISOString()).lte("created_at", new Date(now - week).toISOString())),
        headCount(base().in("status", [...OPEN_LEAD_STATUSES]).lte("follow_up_date", today)),
        headCount(base().in("status", [...OPEN_LEAD_STATUSES]).lt("follow_up_date", today)),
      ]);
      const byStatus = Object.fromEntries(LEAD_STATUSES.map((s, i) => [s, statusCounts[i]])) as Record<LeadStatus, number>;
      return { total: statusCounts.reduce((a, b) => a + b, 0), byStatus, website, thisWeek, lastWeek, followUpsDue, overdue };
    },
  });
}

export function useLead(id: string | null | undefined) {
  return useQuery({
    queryKey: ["leads", "detail", id],
    enabled: !!id,
    queryFn: async () => must(await db().from("leads").select("*").eq("id", id as string).maybeSingle()) as LeadRow | null,
  });
}

export type LeadActivityRow = Tables<"lead_activities">;

export function useLeadActivities(leadId: string | null | undefined) {
  return useQuery({
    queryKey: ["leads", "activities", leadId],
    enabled: !!leadId,
    queryFn: async () =>
      must(await db().from("lead_activities").select("*").eq("lead_id", leadId as string).order("created_at", { ascending: false }).limit(200)) as LeadActivityRow[],
  });
}

/** Appointments linked to the lead, or to the patient it became. */
export function useLeadAppointments(leadId: string | null | undefined, patientId: string | null | undefined) {
  return useQuery({
    queryKey: ["leads", "appointments", leadId, patientId],
    enabled: !!leadId,
    queryFn: async () => {
      const filter = patientId ? `lead_id.eq.${leadId},patient_id.eq.${patientId}` : `lead_id.eq.${leadId}`;
      return must(
        await db()
          .from("appointments")
          .select("*, patient:patients(id, patient_no, full_name, phone_e164, status), service:services(id, name, category), lead:leads(id, lead_no, full_name, phone_e164)")
          .or(filter)
          .order("starts_at", { ascending: false })
          .limit(20),
      ) as unknown as AppointmentFull[];
    },
  });
}

function invalidateLeads(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["leads"] });
  void qc.invalidateQueries({ queryKey: ["shell"] });
  void qc.invalidateQueries({ queryKey: ["appointments", "requests"] });
}

export function useAddLeadActivity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { leadId: string; kind: Extract<LeadActivityKind, "note" | "call" | "whatsapp" | "email">; body: string }) => {
      must(await db().from("lead_activities").insert({ lead_id: v.leadId, kind: v.kind, body: v.body }).select("id").single());
    },
    onSettled: (_d, _e, v) => void qc.invalidateQueries({ queryKey: ["leads", "activities", v.leadId] }),
  });
}

export function useCreateLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (values: TablesInsert<"leads">) => must(await db().from("leads").insert(values).select("*").single()) as LeadRow,
    onSettled: () => invalidateLeads(qc),
  });
}

type ListData = { rows: LeadRow[]; count: number } | undefined;

/** Update a lead (edit, status, assignment, follow-up, archive). Optimistic for list rows, rolled back on error. */
export function useUpdateLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: TablesUpdate<"leads"> }) =>
      must(await db().from("leads").update(patch).eq("id", id).select("*").single()) as LeadRow,
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: ["leads", "list"] });
      const prevLists = qc.getQueriesData<ListData>({ queryKey: ["leads", "list"] });
      const prevDetail = qc.getQueryData<LeadRow | null>(["leads", "detail", id]);
      qc.setQueriesData<ListData>({ queryKey: ["leads", "list"] }, (old) =>
        old ? { ...old, rows: old.rows.map((r) => (r.id === id ? ({ ...r, ...patch } as LeadRow) : r)) } : old,
      );
      if (prevDetail) qc.setQueryData(["leads", "detail", id], { ...prevDetail, ...patch });
      return { prevLists, prevDetail };
    },
    onError: (_e, { id }, ctx) => {
      ctx?.prevLists.forEach(([key, data]) => qc.setQueryData(key, data));
      if (ctx?.prevDetail) qc.setQueryData(["leads", "detail", id], ctx.prevDetail);
    },
    onSettled: () => invalidateLeads(qc),
  });
}

export function useDeleteLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db().from("leads").delete().eq("id", id);
      if (error) throw error;
    },
    onSettled: () => invalidateLeads(qc),
  });
}

/** rpc convert_lead: links an existing patient or creates one. Returns the patient id. */
export function useConvertLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { leadId: string; patientId?: string | null; createNew?: boolean }) =>
      must(await db().rpc("convert_lead", { p_lead_id: v.leadId, p_patient_id: v.patientId ?? null, p_create_new: v.createNew ?? false })) as string,
    onSettled: () => {
      invalidateLeads(qc);
      void qc.invalidateQueries({ queryKey: ["patients"] });
    },
  });
}
