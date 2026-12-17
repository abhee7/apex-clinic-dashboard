import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { must } from "@/data/api/common";
import type { InvoiceItemKind, InvoiceStatus, PaymentMethod, ReportCollections, ReportOutstandingRow, Tables } from "@/data/db";
import { istToday, monthStart, safeTerm } from "@/features/billing/format";

/** Rows per page (matches the UI kit's Pagination default). */
export const PAGE_SIZE = 20;

/*
 * Billing & payments data layer. Business rules live in Postgres:
 *  - totals/status/amount_paid are derived by triggers (client values ignored);
 *  - issue_invoice() numbers the invoice (APX/2026-27/0001) and locks it;
 *  - record_payment() / refund_payment() / void_invoice() enforce balance + role rules;
 *  - sell_package() creates the patient package and its invoice line;
 *  - product stock is deducted by the database inside issue_invoice (FEFO 'sale' movements,
 *    all-or-nothing, hint 'insufficient_stock') and returned on void; the client never moves stock.
 */

export type InvoiceStatusFilter = "all" | "outstanding" | InvoiceStatus;

export interface PatientBrief {
  id: string;
  full_name: string;
  patient_no: string;
  phone_e164: string;
}

export interface InvoiceListRow {
  id: string;
  invoice_no: string | null;
  patient_id: string;
  appointment_id: string | null;
  status: InvoiceStatus;
  issue_date: string | null;
  subtotal: number;
  discount: number;
  tax_total: number;
  total: number;
  amount_paid: number;
  amount_refunded: number;
  created_at: string;
  patient: PatientBrief | null;
}

export interface InvoiceFilters {
  status: InvoiceStatusFilter;
  q: string;
  from: string;
  to: string;
  method: PaymentMethod | "all";
  page: number;
}

const LIST_COLS =
  "id, invoice_no, patient_id, appointment_id, status, issue_date, subtotal, discount, tax_total, total, amount_paid, amount_refunded, created_at, patient:patients(id, full_name, patient_no, phone_e164)";

export function balanceOf(i: { total: number; amount_paid: number; amount_refunded: number; status: InvoiceStatus }) {
  if (i.status === "draft" || i.status === "void" || i.status === "refunded") return 0;
  return Math.max(0, Number(i.total) - (Number(i.amount_paid) - Number(i.amount_refunded)));
}

async function patientIdsMatching(term: string) {
  const digits = term.replace(/\D/g, "");
  const phone = digits.length >= 4 ? `,phone_e164.ilike.%${digits.slice(-10)}%` : "";
  const res = await db()
    .from("patients")
    .select("id")
    .or(`full_name.ilike.%${term}%,patient_no.ilike.%${term}%${phone}`)
    .limit(60);
  return must(res).map((p) => p.id);
}

/** Builds the filtered invoices query (shared by the page list and CSV export). */
async function invoiceQuery(f: Omit<InvoiceFilters, "page">, cols: string) {
  const term = safeTerm(f.q);
  const ids = term.length >= 2 ? await patientIdsMatching(term) : null;
  const select = f.method !== "all" ? `${cols}, pm:payments!inner(method)` : cols;
  let q = db()
    .from("invoices")
    .select(select as "*", { count: "exact" });
  if (f.status === "outstanding") q = q.in("status", ["issued", "partially_paid"]);
  else if (f.status !== "all") q = q.eq("status", f.status);
  if (ids) q = ids.length ? q.or(`invoice_no.ilike.%${term}%,patient_id.in.(${ids.join(",")})`) : q.ilike("invoice_no", `%${term}%`);
  if (f.from) q = q.gte("issue_date", f.from);
  if (f.to) q = q.lte("issue_date", f.to);
  if (f.method !== "all") q = q.eq("pm.method" as "id", f.method);
  return { q: q.order("created_at", { ascending: false }) };
}

export function useInvoices(f: InvoiceFilters) {
  return useQuery({
    queryKey: ["billing", "list", f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { q } = await invoiceQuery(f, LIST_COLS);
      const from = (f.page - 1) * PAGE_SIZE;
      const { data, error, count } = await q.range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as InvoiceListRow[], total: count ?? 0 };
    },
  });
}

/** All rows matching the filters (CSV export), capped at 5,000. */
export async function fetchInvoicesForExport(f: Omit<InvoiceFilters, "page">) {
  const { q } = await invoiceQuery(f, LIST_COLS);
  const { data, error } = await q.range(0, 4999);
  if (error) throw error;
  return (data ?? []) as unknown as InvoiceListRow[];
}

export interface BillingStats {
  today: ReportCollections;
  outstanding: { total: number; count: number };
  month: { count: number; value: number };
}

export function useBillingStats() {
  return useQuery({
    queryKey: ["billing", "stats"],
    refetchInterval: 60_000,
    queryFn: async (): Promise<BillingStats> => {
      const s = db();
      const today = istToday();
      const [col, out, month] = await Promise.all([
        s.rpc("report_collections", { p_date: today }),
        s.rpc("report_outstanding", {}),
        s.from("invoices").select("total", { count: "exact" }).gte("issue_date", monthStart(today)).lte("issue_date", today).not("status", "in", "(draft,void)"),
      ]);
      const c = must(col) as ReportCollections;
      const rows = (must(out) ?? []) as ReportOutstandingRow[];
      if (month.error) throw month.error;
      return {
        today: c,
        outstanding: { total: rows.reduce((t, r) => t + Number(r.balance), 0), count: rows.length },
        month: { count: month.count ?? 0, value: (month.data ?? []).reduce((t, r) => t + Number(r.total), 0) },
      };
    },
  });
}

export function useCollections(date: string) {
  return useQuery({
    queryKey: ["billing", "collections", date],
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(date),
    queryFn: async () => must(await db().rpc("report_collections", { p_date: date })) as ReportCollections,
  });
}

/* ---------------- single invoice ---------------- */

export type InvoiceItem = Tables<"invoice_items">;
export type Payment = Tables<"payments">;
export type Refund = Tables<"refunds">;

export interface InvoiceFull extends Tables<"invoices"> {
  patient: (PatientBrief & { email: string | null; address_city: string | null }) | null;
  appointment: { id: string; appt_no: string; starts_at: string } | null;
  items: InvoiceItem[];
  payments: Payment[];
  refunds: Refund[];
  packages: { id: string; package_id: string; status: string; sessions_used: number }[];
}

export function useInvoice(id: string | null) {
  return useQuery({
    queryKey: ["billing", "invoice", id],
    enabled: !!id,
    queryFn: async (): Promise<InvoiceFull | null> => {
      const s = db();
      const inv = await s
        .from("invoices")
        .select(
          "*, patient:patients(id, full_name, patient_no, phone_e164, email, address_city), appointment:appointments(id, appt_no, starts_at)" as "*",
        )
        .eq("id", id!)
        .maybeSingle();
      if (inv.error) throw inv.error;
      if (!inv.data) return null;
      const [items, pays, refs, pps] = await Promise.all([
        s.from("invoice_items").select("*").eq("invoice_id", id!).order("created_at"),
        s.from("payments").select("*").eq("invoice_id", id!).order("received_at"),
        s.from("refunds").select("*").eq("invoice_id", id!).order("created_at"),
        s.from("patient_packages").select("id, package_id, status, sessions_used").eq("invoice_id", id!),
      ]);
      return {
        ...(inv.data as unknown as InvoiceFull),
        items: must(items) ?? [],
        payments: must(pays) ?? [],
        refunds: must(refs) ?? [],
        packages: must(pps) ?? [],
      };
    },
  });
}

export interface ClinicLetterhead {
  name: string;
  legal_name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  invoice_footer: string | null;
}
export function useClinicLetterhead() {
  return useQuery({
    queryKey: ["billing", "clinic"],
    staleTime: 5 * 60_000,
    queryFn: async () =>
      must(await db().from("clinic_settings").select("name, legal_name, address, phone, email, gstin, invoice_footer").maybeSingle()) as ClinicLetterhead | null,
  });
}

/** id -> full name for staff stamps (received by, moved by). */
export function useStaffNames() {
  return useQuery({
    queryKey: ["billing", "staff-names"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const rows = must(await db().from("staff_directory").select("id, full_name")) ?? [];
      return Object.fromEntries(rows.map((r) => [r.id, r.full_name])) as Record<string, string>;
    },
  });
}

/* ---------------- lookups for the composer ---------------- */

export function usePatientSearch(query: string) {
  const term = safeTerm(query);
  return useQuery({
    queryKey: ["billing", "patient-search", term],
    enabled: term.length >= 2,
    staleTime: 10_000,
    queryFn: async () => {
      const digits = term.replace(/\D/g, "");
      const phone = digits.length >= 4 ? `,phone_e164.ilike.%${digits.slice(-10)}%` : "";
      const res = await db()
        .from("patients")
        .select("id, full_name, patient_no, phone_e164")
        .eq("status", "active")
        .or(`full_name.ilike.%${term}%,patient_no.ilike.%${term}%${phone}`)
        .order("full_name")
        .limit(8);
      return (must(res) ?? []) as PatientBrief[];
    },
  });
}

export function usePatientBrief(id: string | null | undefined) {
  return useQuery({
    queryKey: ["billing", "patient", id],
    enabled: !!id,
    queryFn: async () => must(await db().from("patients").select("id, full_name, patient_no, phone_e164").eq("id", id!).maybeSingle()) as PatientBrief | null,
  });
}

export interface AppointmentBrief {
  id: string;
  appt_no: string;
  starts_at: string;
  status: string;
  type: string;
  fee: number | null;
  service_id: string | null;
  patient_id: string | null;
  patient_package_id: string | null;
  service: { id: string; name: string; default_price: number | null } | null;
  patient: PatientBrief | null;
}
const APPT_COLS =
  "id, appt_no, starts_at, status, type, fee, service_id, patient_id, patient_package_id, service:services(id, name, default_price), patient:patients(id, full_name, patient_no, phone_e164)";

export function useAppointmentBrief(id: string | null | undefined) {
  return useQuery({
    queryKey: ["billing", "appointment", id],
    enabled: !!id,
    queryFn: async () => (must(await db().from("appointments").select(APPT_COLS as "*").eq("id", id!).maybeSingle()) as unknown as AppointmentBrief | null),
  });
}

export function usePatientAppointments(patientId: string | null | undefined) {
  return useQuery({
    queryKey: ["billing", "patient-appointments", patientId],
    enabled: !!patientId,
    queryFn: async () =>
      (must(
        await db()
          .from("appointments")
          .select(APPT_COLS as "*")
          .eq("patient_id", patientId!)
          .in("status", ["confirmed", "checked_in", "in_consultation", "completed"])
          .order("starts_at", { ascending: false })
          .limit(25),
      ) ?? []) as unknown as AppointmentBrief[],
  });
}

export function useAppointmentInvoices(appointmentId: string | null | undefined, excludeId?: string | null) {
  return useQuery({
    queryKey: ["billing", "appointment-invoices", appointmentId, excludeId],
    enabled: !!appointmentId,
    queryFn: async () => {
      const rows = must(await db().from("invoices").select("id, invoice_no, status").eq("appointment_id", appointmentId!).neq("status", "void")) ?? [];
      return rows.filter((r) => r.id !== excludeId);
    },
  });
}

export function useServicesCatalogue() {
  return useQuery({
    queryKey: ["billing", "services"],
    staleTime: 5 * 60_000,
    queryFn: async () => must(await db().from("services").select("id, name, category, default_price").eq("is_active", true).order("name")) ?? [],
  });
}

/* ---------------- mutations ---------------- */

export interface DraftLine {
  /** persisted invoice_items.id, or undefined for a new line */
  id?: string;
  key: string;
  kind: InvoiceItemKind;
  service_id: string | null;
  package_id: string | null;
  inventory_item_id: string | null;
  description: string;
  qty: number;
  unit_price: number;
  discount: number;
  gst_rate: number;
}

export interface SaveDraftInput {
  invoiceId: string | null;
  patientId: string;
  appointmentId: string | null;
  notes: string | null;
  lines: DraftLine[];
  isAdmin: boolean;
}

function invalidateAll(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ["billing"] });
  void qc.invalidateQueries({ queryKey: ["shell"] });
  void qc.invalidateQueries({ queryKey: ["packages"] });
  void qc.invalidateQueries({ queryKey: ["inventory"] });
  void qc.invalidateQueries({ queryKey: ["patients"] });
}

function linePayload(l: DraftLine) {
  return {
    kind: l.kind,
    service_id: l.kind === "service" ? l.service_id : null,
    package_id: l.kind === "package" ? l.package_id : null,
    inventory_item_id: l.kind === "product" ? l.inventory_item_id : null,
    description: l.description.trim().slice(0, 300),
    qty: l.kind === "package" ? 1 : l.qty,
    unit_price: l.unit_price,
    discount: l.discount,
    gst_rate: l.gst_rate,
  };
}

/** Creates or updates a draft invoice and syncs its lines. Returns the invoice id. */
async function saveDraft(input: SaveDraftInput): Promise<string> {
  const s = db();
  let invoiceId = input.invoiceId;
  if (!invoiceId) {
    const ins = await s.from("invoices").insert({ patient_id: input.patientId, appointment_id: input.appointmentId, notes: input.notes }).select("id").single();
    invoiceId = must(ins).id;
  } else {
    must(await s.from("invoices").update({ patient_id: input.patientId, appointment_id: input.appointmentId, notes: input.notes }).eq("id", invoiceId).select("id").single());
  }

  const existing = must(await s.from("invoice_items").select("id, kind, package_id").eq("invoice_id", invoiceId)) ?? [];
  const keep = new Set(input.lines.filter((l) => l.id).map((l) => l.id!));
  const removed = existing.filter((e) => !keep.has(e.id));

  // Package lines already assigned to the patient (sold through sell_package) can only be
  // dropped by cancelling that patient package, which is an admin-only action.
  const pps = must(await s.from("patient_packages").select("id, package_id, status, sessions_used").eq("invoice_id", invoiceId).neq("status", "cancelled")) ?? [];
  const toCancel: string[] = [];
  for (const pkgId of new Set(pps.map((p) => p.package_id))) {
    const linked = pps.filter((p) => p.package_id === pkgId);
    const lines = input.lines.filter((l) => l.kind === "package" && l.package_id === pkgId).length;
    if (linked.length > lines) {
      const extra = linked
        .filter((p) => p.sessions_used === 0)
        .slice(0, linked.length - lines)
        .map((p) => p.id);
      if (extra.length < linked.length - lines) throw new Error("A package on this invoice already has sessions recorded, so its line can't be removed.");
      if (!input.isAdmin) throw new Error("This package was already assigned to the patient. Ask an owner or admin to remove it (it cancels the patient's package).");
      toCancel.push(...extra);
    }
  }
  if (toCancel.length) must(await s.from("patient_packages").update({ status: "cancelled", notes: "Removed from draft invoice" }).in("id", toCancel).select("id"));
  if (removed.length) must(await s.from("invoice_items").delete().in("id", removed.map((r) => r.id)).select("id"));

  for (const l of input.lines.filter((x) => x.id)) {
    must(await s.from("invoice_items").update(linePayload(l)).eq("id", l.id!).select("id").single());
  }
  const fresh = input.lines.filter((l) => !l.id);
  if (fresh.length) must(await s.from("invoice_items").insert(fresh.map((l) => ({ invoice_id: invoiceId!, ...linePayload(l) }))).select("id"));
  return invoiceId;
}

export function useSaveDraft() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: saveDraft, onSettled: () => invalidateAll(qc) });
}

/** Sum of unexpired on-hand stock per item (what FEFO sale can draw from). */
async function sellableStock(itemIds: string[]) {
  const today = istToday();
  const rows =
    must(
      await db()
        .from("stock_on_hand")
        .select("item_id, item_name, qty_on_hand, expiry_date")
        .in("item_id", itemIds)
        .gt("qty_on_hand", 0)
        .or(`expiry_date.is.null,expiry_date.gte.${today}`),
    ) ?? [];
  const out: Record<string, number> = {};
  for (const r of rows) out[r.item_id] = (out[r.item_id] ?? 0) + Number(r.qty_on_hand);
  return out;
}

/** Error from useIssueInvoice; `invoiceId` is set when the draft was saved before the failure. */
export type IssueError = Error & { invoiceId?: string; hint?: string };

/**
 * Save the draft, assign packages (sell_package), then issue_invoice. Product stock is deducted
 * by the database in the same transaction as the issue (FEFO 'sale' movements); if stock is short
 * the whole issue rolls back with hint 'insufficient_stock' and the invoice stays a draft.
 */
export function useIssueInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SaveDraftInput): Promise<Tables<"invoices">> => {
      // 1. friendly early warning only (the database re-checks atomically on issue)
      const productTotals: Record<string, { qty: number; name: string }> = {};
      for (const l of input.lines)
        if (l.kind === "product" && l.inventory_item_id) {
          const t = (productTotals[l.inventory_item_id] ??= { qty: 0, name: l.description });
          t.qty += l.qty;
        }
      const ids = Object.keys(productTotals);
      if (ids.length) {
        const avail = await sellableStock(ids);
        for (const id of ids) {
          const have = avail[id] ?? 0;
          if (have < productTotals[id].qty)
            throw Object.assign(new Error(`${productTotals[id].name}: ${have} available (unexpired), ${productTotals[id].qty} on this invoice.`), {
              hint: "insufficient_stock",
              invoiceId: input.invoiceId ?? undefined,
            }) as IssueError;
        }
      }
      // 2. persist the draft
      const invoiceId = await saveDraft(input);
      try {
        return await assignPackagesAndIssue(input.patientId, invoiceId);
      } catch (e) {
        // PostgrestError is a plain object: keep its message/hint/code and add the saved draft id
        const base = e instanceof Error ? e : Object.assign(new Error((e as { message?: string })?.message ?? "Could not issue the invoice"), e);
        throw Object.assign(base, { invoiceId }) as IssueError;
      }
    },
    onSettled: () => invalidateAll(qc),
  });
}

async function assignPackagesAndIssue(patientId: string, invoiceId: string): Promise<Tables<"invoices">> {
  const s = db();
  // 3. package lines not yet assigned: sell_package (creates the patient package + line)
  const items = must(await s.from("invoice_items").select("*").eq("invoice_id", invoiceId)) ?? [];
  const pps = must(await s.from("patient_packages").select("package_id").eq("invoice_id", invoiceId).neq("status", "cancelled")) ?? [];
  const known = new Set(items.map((i) => i.id));
  for (const pkgId of new Set(items.filter((i) => i.kind === "package" && i.package_id).map((i) => i.package_id!))) {
    const lines = items.filter((i) => i.kind === "package" && i.package_id === pkgId);
    const linked = pps.filter((p) => p.package_id === pkgId).length;
    for (const line of lines.slice(linked)) {
      must(await s.from("invoice_items").delete().eq("id", line.id).select("id"));
      must(await s.rpc("sell_package", { p_patient_id: patientId, p_package_id: pkgId, p_invoice_id: invoiceId }));
      const fresh = must(await s.from("invoice_items").select("id").eq("invoice_id", invoiceId).eq("package_id", pkgId)) ?? [];
      const added = fresh.find((f) => !known.has(f.id));
      if (added) {
        known.add(added.id);
        must(
          await s
            .from("invoice_items")
            .update({ description: line.description, unit_price: line.unit_price, discount: line.discount, gst_rate: line.gst_rate })
            .eq("id", added.id)
            .select("id"),
        );
      }
    }
  }
  // 4. issue: assigns the number, locks the invoice and deducts product stock atomically
  return must(await s.rpc("issue_invoice", { p_invoice_id: invoiceId })) as Tables<"invoices">;
}

export function useDeleteDraft() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const s = db();
      const pps = must(await s.from("patient_packages").select("id").eq("invoice_id", id)) ?? [];
      if (pps.length) throw new Error("A package on this draft is already assigned to the patient. An owner or admin can void the draft instead.");
      must(await s.from("invoices").delete().eq("id", id).eq("status", "draft").select("id"));
    },
    onSettled: () => invalidateAll(qc),
  });
}

export function useRecordPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { invoiceId: string; amount: number; method: PaymentMethod; reference: string | null; receivedAt: string | null }) =>
      must(
        await db().rpc("record_payment", {
          p_invoice_id: a.invoiceId,
          p_amount: a.amount,
          p_method: a.method,
          p_reference: a.reference,
          p_received_at: a.receivedAt,
        }),
      ),
    onSettled: () => invalidateAll(qc),
  });
}

export function useRefundPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { paymentId: string; amount: number; reason: string; method: PaymentMethod }) =>
      must(await db().rpc("refund_payment", { p_payment_id: a.paymentId, p_amount: a.amount, p_reason: a.reason, p_method: a.method })),
    onSettled: () => invalidateAll(qc),
  });
}

/** Voids the invoice (admin) and cancels the patient packages sold on it that have no sessions used. */
export function useVoidInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { invoiceId: string; reason: string }) => {
      const s = db();
      const inv = must(await s.rpc("void_invoice", { p_invoice_id: a.invoiceId, p_reason: a.reason }));
      const pps = must(await s.from("patient_packages").select("id, sessions_used").eq("invoice_id", a.invoiceId).eq("status", "active")) ?? [];
      const ids = pps.filter((p) => p.sessions_used === 0).map((p) => p.id);
      if (ids.length) must(await s.from("patient_packages").update({ status: "cancelled", notes: `Invoice voided: ${a.reason}`.slice(0, 1000) }).in("id", ids).select("id"));
      return inv;
    },
    onSettled: () => invalidateAll(qc),
  });
}
