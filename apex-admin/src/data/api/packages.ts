import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { must } from "@/data/api/common";
import { PAGE_SIZE, type PatientBrief } from "@/data/api/billing";
import type { PatientPackageStatus, Tables, TablesInsert, TablesUpdate } from "@/data/db";
import { addDays, istToday, safeTerm } from "@/features/billing/format";

/*
 * Treatment packages. sell_package() creates the patient package + a package line on a
 * (new or given) draft invoice; sessions_used and status are derived by triggers; a session
 * is consumed automatically when a linked appointment completes. Extending, resizing and
 * cancelling are owner/admin only (enforced by the patient_packages trigger).
 */

export type PackageRow = Tables<"packages"> & { service: { id: string; name: string } | null };

export function usePackageCatalogue(includeInactive = false) {
  return useQuery({
    queryKey: ["packages", "catalogue", includeInactive],
    queryFn: async () => {
      let q = db()
        .from("packages")
        .select("*, service:services(id, name)" as "*")
        .order("name");
      if (!includeInactive) q = q.eq("is_active", true);
      return (must(await q) ?? []) as unknown as PackageRow[];
    },
  });
}

export function useSavePackage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id: string | null; values: TablesInsert<"packages"> }) => {
      if (id) return must(await db().from("packages").update(values).eq("id", id).select("id").single());
      return must(await db().from("packages").insert(values).select("id").single());
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["packages"] }),
  });
}

export type SoldFilter = "all" | "active" | "expiring" | "expired" | "unused" | "completed" | "cancelled";

export interface PatientPackageRow extends Tables<"patient_packages"> {
  patient: PatientBrief | null;
  package: { id: string; name: string; sessions_count: number; service_id: string | null } | null;
}

const PP_COLS = "*, patient:patients(id, full_name, patient_no, phone_e164), package:packages(id, name, sessions_count, service_id)";

/** Applies a sold-package filter to a patient_packages query. */
interface FilterBuilder {
  eq(c: string, v: string | number | PatientPackageStatus): FilterBuilder;
  or(f: string): FilterBuilder;
  gte(c: string, v: string): FilterBuilder;
  lte(c: string, v: string): FilterBuilder;
}
function applySoldFilter<Q>(query: Q, f: SoldFilter): Q {
  const q = query as unknown as FilterBuilder;
  const today = istToday();
  const notPast = `expires_on.is.null,expires_on.gte.${today}`;
  let out: FilterBuilder;
  switch (f) {
    case "active":
      out = q.eq("status", "active").or(notPast);
      break;
    case "expiring":
      out = q.eq("status", "active").gte("expires_on", today).lte("expires_on", addDays(today, 30));
      break;
    case "expired":
      out = q.or(`status.eq.expired,and(status.eq.active,expires_on.lt.${today})`);
      break;
    case "unused":
      out = q.eq("status", "active").or(notPast).lte("purchased_on", addDays(today, -60)).eq("sessions_used", 0);
      break;
    case "completed":
    case "cancelled":
      out = q.eq("status", f);
      break;
    default:
      out = q;
  }
  return out as unknown as Q;
}

export function usePatientPackages(f: { filter: SoldFilter; q: string; page: number; patientId?: string | null }) {
  return useQuery({
    queryKey: ["packages", "sold", f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const term = safeTerm(f.q);
      let ids: string[] | null = null;
      if (term.length >= 2) {
        const digits = term.replace(/\D/g, "");
        const phone = digits.length >= 4 ? `,phone_e164.ilike.%${digits.slice(-10)}%` : "";
        ids = (must(await db().from("patients").select("id").or(`full_name.ilike.%${term}%,patient_no.ilike.%${term}%${phone}`).limit(60)) ?? []).map((p) => p.id);
        if (!ids.length) return { rows: [] as PatientPackageRow[], total: 0 };
      }
      let q = db()
        .from("patient_packages")
        .select(PP_COLS as "*", { count: "exact" });
      q = applySoldFilter(q, f.filter);
      if (ids) q = q.in("patient_id", ids);
      if (f.patientId) q = q.eq("patient_id", f.patientId);
      const order = f.filter === "expiring" ? q.order("expires_on", { ascending: true }) : q.order("purchased_on", { ascending: false }).order("created_at", { ascending: false });
      const from = (f.page - 1) * PAGE_SIZE;
      const { data, error, count } = await order.range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as PatientPackageRow[], total: count ?? 0 };
    },
  });
}

/** Head counts for the filter chips. */
export function usePackageCounts() {
  return useQuery({
    queryKey: ["packages", "counts"],
    queryFn: async () => {
      const filters: SoldFilter[] = ["active", "expiring", "expired", "unused"];
      const res = await Promise.all(
        filters.map(async (fl) => {
          const { count, error } = await applySoldFilter(db().from("patient_packages").select("id", { count: "exact", head: true }), fl);
          if (error) throw error;
          return [fl, count ?? 0] as const;
        }),
      );
      return Object.fromEntries(res) as Record<"active" | "expiring" | "expired" | "unused", number>;
    },
  });
}

export interface PackageSessionRow extends Tables<"package_sessions"> {
  appointment: { id: string; appt_no: string; starts_at: string; status: string } | null;
}
export interface PatientPackageFull extends PatientPackageRow {
  invoice: { id: string; invoice_no: string | null; status: string; total: number } | null;
  sessions: PackageSessionRow[];
}

export function usePatientPackage(id: string | null) {
  return useQuery({
    queryKey: ["packages", "detail", id],
    enabled: !!id,
    queryFn: async (): Promise<PatientPackageFull | null> => {
      const s = db();
      const pp = must(
        await s
          .from("patient_packages")
          .select(`${PP_COLS}, invoice:invoices(id, invoice_no, status, total)` as "*")
          .eq("id", id!)
          .maybeSingle(),
      );
      if (!pp) return null;
      const sessions = must(
        await s
          .from("package_sessions")
          .select("*, appointment:appointments(id, appt_no, starts_at, status)" as "*")
          .eq("patient_package_id", id!)
          .order("used_on", { ascending: false }),
      );
      return { ...(pp as unknown as PatientPackageFull), sessions: (sessions ?? []) as unknown as PackageSessionRow[] };
    },
  });
}

export function usePatientDraftInvoices(patientId: string | null | undefined) {
  return useQuery({
    queryKey: ["packages", "drafts", patientId],
    enabled: !!patientId,
    queryFn: async () =>
      must(await db().from("invoices").select("id, created_at, total").eq("patient_id", patientId!).eq("status", "draft").order("created_at", { ascending: false }).limit(10)) ?? [],
  });
}

function invalidate(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ["packages"] });
  void qc.invalidateQueries({ queryKey: ["billing"] });
  void qc.invalidateQueries({ queryKey: ["patients"] });
  void qc.invalidateQueries({ queryKey: ["shell"] });
}

export function useSellPackage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { patientId: string; packageId: string; invoiceId: string | null }) => {
      const rows = must(await db().rpc("sell_package", { p_patient_id: a.patientId, p_package_id: a.packageId, p_invoice_id: a.invoiceId }));
      const r = rows?.[0];
      if (!r) throw new Error("The package could not be sold. Please try again.");
      return r;
    },
    onSettled: () => invalidate(qc),
  });
}

export function useUpdatePatientPackage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id: string; values: TablesUpdate<"patient_packages"> }) =>
      must(await db().from("patient_packages").update(values).eq("id", id).select("id").single()),
    onSettled: () => invalidate(qc),
  });
}

export function useRecordSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: TablesInsert<"package_sessions">) => must(await db().from("package_sessions").insert(v).select("id").single()),
    onSettled: () => invalidate(qc),
  });
}

export function useDeleteSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => must(await db().from("package_sessions").delete().eq("id", id).select("id")),
    onSettled: () => invalidate(qc),
  });
}

/** The patient's appointments that are not yet linked to a package session (for manual session records). */
export function useSessionAppointments(patientId: string | null | undefined) {
  return useQuery({
    queryKey: ["packages", "session-appointments", patientId],
    enabled: !!patientId,
    queryFn: async () =>
      must(
        await db()
          .from("appointments")
          .select("id, appt_no, starts_at, status")
          .eq("patient_id", patientId!)
          .in("status", ["checked_in", "in_consultation", "completed"])
          .order("starts_at", { ascending: false })
          .limit(20),
      ) ?? [],
  });
}
