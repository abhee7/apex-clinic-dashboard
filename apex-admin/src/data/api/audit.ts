import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { istDayRange } from "./common";
import type { Tables } from "@/data/db";

/*
 * Audit log (read-only; RLS: owner/admin). Rows are written by the audit_row() trigger on patient,
 * clinical, money and staff tables, by log_access() for record views, and by merge/purge jobs.
 */

export type AuditRow = Tables<"audit_log">;

export const AUDIT_PAGE_SIZE = 25;

/** Tables that have an audit trigger (see supabase/migrations). */
export const AUDITED_TABLES = [
  "patients",
  "patient_documents",
  "leads",
  "appointments",
  "consultations",
  "consultation_addenda",
  "prescriptions",
  "prescription_items",
  "invoices",
  "invoice_items",
  "payments",
  "refunds",
  "patient_packages",
  "package_sessions",
  "stock_movements",
  "staff",
  "staff_leave",
  "clinic_settings",
] as const;

export const AUDIT_ACTIONS = ["INSERT", "UPDATE", "DELETE", "ACCESS", "MERGE", "PURGE"] as const;

export interface AuditFilters {
  table: string | "all";
  actor: string | "all" | "system";
  action: string | "all";
  from: string;
  to: string;
  rowId: string;
  page: number;
}

export function useAuditLog(f: AuditFilters, enabled = true) {
  return useQuery({
    queryKey: ["audit", "list", f],
    enabled,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = db().from("audit_log").select("*", { count: "exact" });
      if (f.table !== "all") q = q.eq("table_name", f.table);
      if (f.actor === "system") q = q.is("actor_id", null);
      else if (f.actor !== "all") q = q.eq("actor_id", f.actor);
      if (f.action !== "all") q = q.eq("action", f.action);
      if (f.from) q = q.gte("at", istDayRange(f.from).from);
      if (f.to) q = q.lte("at", istDayRange(f.to).to);
      const rowId = f.rowId.trim();
      if (rowId) q = q.eq("row_id", rowId);
      const from = (f.page - 1) * AUDIT_PAGE_SIZE;
      const { data, count, error } = await q.order("at", { ascending: false }).order("id", { ascending: false }).range(from, from + AUDIT_PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as AuditRow[], total: count ?? 0 };
    },
  });
}
