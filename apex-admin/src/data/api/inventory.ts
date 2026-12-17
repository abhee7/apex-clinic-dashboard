import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { must } from "@/data/api/common";
import { PAGE_SIZE } from "@/data/api/billing";
import type { InventoryCategory, ReportInventory, StockReason, Tables, TablesInsert, Views } from "@/data/db";
import { addDays, istToday, safeTerm } from "@/features/billing/format";

/*
 * Inventory. Stock lives in batches; on-hand = sum of movements (view stock_on_hand).
 * Movements are append-only and go through receive_stock() (admin, purchases) or
 * record_stock_movement() (FEFO across unexpired batches when no batch is chosen).
 * A trigger rejects any movement that would make a batch negative (hint stock_negative).
 * RLS: admin everything; dermatologist/staff consumption; receptionist sale.
 */

export type ItemRow = Tables<"inventory_items">;
export type StockRow = Views<"stock_on_hand">;
export type SupplierRow = Tables<"suppliers">;

export interface ItemWithStock extends ItemRow {
  on_hand: number;
  batches: number;
  next_expiry: string | null;
}

export function useInventoryItems(f: { q: string; category: InventoryCategory | "all"; active: "active" | "inactive" | "all"; page: number }) {
  return useQuery({
    queryKey: ["inventory", "items", f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const s = db();
      let q = s.from("inventory_items").select("*", { count: "exact" });
      const term = safeTerm(f.q);
      if (term.length >= 1) q = q.or(`name.ilike.%${term}%,sku.ilike.%${term}%`);
      if (f.category !== "all") q = q.eq("category", f.category);
      if (f.active !== "all") q = q.eq("is_active", f.active === "active");
      const from = (f.page - 1) * PAGE_SIZE;
      const { data, error, count } = await q.order("name").range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      const items = data ?? [];
      const stock = items.length ? (must(await s.from("stock_on_hand").select("item_id, qty_on_hand, expiry_date").in("item_id", items.map((i) => i.id))) ?? []) : [];
      const rows: ItemWithStock[] = items.map((i) => {
        const mine = stock.filter((b) => b.item_id === i.id && Number(b.qty_on_hand) > 0);
        const expiries = mine.map((b) => b.expiry_date).filter((d): d is string => !!d).sort();
        return { ...i, on_hand: mine.reduce((t, b) => t + Number(b.qty_on_hand), 0), batches: mine.length, next_expiry: expiries[0] ?? null };
      });
      return { rows, total: count ?? 0 };
    },
  });
}

export function useLowStock(page: number) {
  return useQuery({
    queryKey: ["inventory", "low", page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const from = (page - 1) * PAGE_SIZE;
      const { data, error, count } = await db().from("inventory_low_stock").select("*", { count: "exact" }).order("name").range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: data ?? [], total: count ?? 0 };
    },
  });
}

/** Batches with stock that expire within 60 days (or already expired), soonest first. */
export function useNearExpiry(page: number) {
  return useQuery({
    queryKey: ["inventory", "near-expiry", page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const from = (page - 1) * PAGE_SIZE;
      const { data, error, count } = await db()
        .from("stock_on_hand")
        .select("*", { count: "exact" })
        .gt("qty_on_hand", 0)
        .lte("expiry_date", addDays(istToday(), 60))
        .order("expiry_date")
        .order("batch_no")
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: data ?? [], total: count ?? 0 };
    },
  });
}

export function useInventorySummary() {
  return useQuery({
    queryKey: ["inventory", "summary"],
    queryFn: async () => {
      const today = istToday();
      return must(await db().rpc("report_inventory", { p_from: today, p_to: today })) as ReportInventory;
    },
  });
}

export interface BatchRow extends StockRow {
  supplier_name: string | null;
  received_on: string | null;
}

export function useInventoryItem(id: string | null) {
  return useQuery({
    queryKey: ["inventory", "item", id],
    enabled: !!id,
    queryFn: async () => {
      const s = db();
      const item = must(await s.from("inventory_items").select("*").eq("id", id!).maybeSingle()) as ItemRow | null;
      if (!item) return null;
      const [stock, batches] = await Promise.all([
        s.from("stock_on_hand").select("*").eq("item_id", id!),
        s.from("stock_batches").select("id, received_on, supplier:suppliers(name)" as "*").eq("item_id", id!),
      ]);
      const meta = new Map(
        ((must(batches) ?? []) as unknown as { id: string; received_on: string; supplier: { name: string } | null }[]).map((b) => [b.id, b]),
      );
      const rows: BatchRow[] = (must(stock) ?? [])
        .map((b) => ({ ...b, supplier_name: meta.get(b.batch_id)?.supplier?.name ?? null, received_on: meta.get(b.batch_id)?.received_on ?? null }))
        // FEFO: first expiry first out, batches without expiry last
        .sort((a, b) => (a.expiry_date ?? "9999-12-31").localeCompare(b.expiry_date ?? "9999-12-31") || a.batch_no.localeCompare(b.batch_no));
      return { item, batches: rows };
    },
  });
}

export interface MovementRow extends Tables<"stock_movements"> {
  item: { id: string; name: string; sku: string; unit: string } | null;
  batch: { id: string; batch_no: string; expiry_date: string | null } | null;
  appointment: { id: string; appt_no: string } | null;
}

export function useMovements(f: { itemId?: string | null; reason: StockReason | "all"; from: string; to: string; page: number; pageSize?: number }) {
  return useQuery({
    queryKey: ["inventory", "movements", f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const size = f.pageSize ?? PAGE_SIZE;
      let q = db()
        .from("stock_movements")
        .select(
          "*, item:inventory_items(id, name, sku, unit), batch:stock_batches(id, batch_no, expiry_date), appointment:appointments(id, appt_no)" as "*",
          { count: "exact" },
        );
      if (f.itemId) q = q.eq("item_id", f.itemId);
      if (f.reason !== "all") q = q.eq("reason", f.reason);
      if (f.from) q = q.gte("moved_at", new Date(`${f.from}T00:00:00+05:30`).toISOString());
      if (f.to) q = q.lte("moved_at", new Date(`${f.to}T23:59:59.999+05:30`).toISOString());
      const from = (f.page - 1) * size;
      const { data, error, count } = await q.order("moved_at", { ascending: false }).range(from, from + size - 1);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as MovementRow[], total: count ?? 0 };
    },
  });
}

/** Active items with a sale price (billing product lines). */
export function useSellableItems() {
  return useQuery({
    queryKey: ["inventory", "sellable"],
    staleTime: 60_000,
    queryFn: async () =>
      must(
        await db()
          .from("inventory_items")
          .select("id, sku, name, category, unit, sale_price, gst_rate")
          .eq("is_active", true)
          .not("sale_price", "is", null)
          .order("name")
          .limit(500),
      ) ?? [],
  });
}

/** Unexpired on-hand quantity per item (what a FEFO sale/consumption can draw from). */
export function useUsableStock(itemIds: string[]) {
  const ids = [...new Set(itemIds)].sort();
  return useQuery({
    queryKey: ["inventory", "usable", ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const rows =
        must(
          await db()
            .from("stock_on_hand")
            .select("item_id, qty_on_hand")
            .in("item_id", ids)
            .gt("qty_on_hand", 0)
            .or(`expiry_date.is.null,expiry_date.gte.${istToday()}`),
        ) ?? [];
      const out: Record<string, number> = {};
      for (const r of rows) out[r.item_id] = (out[r.item_id] ?? 0) + Number(r.qty_on_hand);
      return out;
    },
  });
}

/** Active items for movement pickers (search on server). */
export function useItemSearch(query: string) {
  const term = safeTerm(query);
  return useQuery({
    queryKey: ["inventory", "item-search", term],
    staleTime: 10_000,
    queryFn: async () => {
      let q = db().from("inventory_items").select("id, sku, name, unit, category").eq("is_active", true);
      if (term) q = q.or(`name.ilike.%${term}%,sku.ilike.%${term}%`);
      return must(await q.order("name").limit(12)) ?? [];
    },
  });
}

export function useSuppliers(includeInactive = true) {
  return useQuery({
    queryKey: ["inventory", "suppliers", includeInactive],
    queryFn: async () => {
      let q = db().from("suppliers").select("*").order("name");
      if (!includeInactive) q = q.eq("is_active", true);
      return must(await q.limit(500)) ?? [];
    },
  });
}

function invalidate(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ["inventory"] });
  void qc.invalidateQueries({ queryKey: ["shell"] });
}

export function useSaveItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id: string | null; values: TablesInsert<"inventory_items"> }) => {
      if (id) return must(await db().from("inventory_items").update(values).eq("id", id).select("id").single());
      return must(await db().from("inventory_items").insert(values).select("id").single());
    },
    onSettled: () => invalidate(qc),
  });
}

export function useSaveSupplier() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id: string | null; values: TablesInsert<"suppliers"> }) => {
      if (id) return must(await db().from("suppliers").update(values).eq("id", id).select("id").single());
      return must(await db().from("suppliers").insert(values).select("id").single());
    },
    onSettled: () => invalidate(qc),
  });
}

export function useReceiveStock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: {
      itemId: string;
      batchNo: string;
      qty: number;
      unitCost: number;
      expiry: string | null;
      supplierId: string | null;
      receivedOn: string | null;
      note: string | null;
    }) =>
      must(
        await db().rpc("receive_stock", {
          p_item_id: a.itemId,
          p_batch_no: a.batchNo,
          p_qty: a.qty,
          p_unit_cost: a.unitCost,
          p_expiry_date: a.expiry,
          p_supplier_id: a.supplierId,
          p_received_on: a.receivedOn,
          p_note: a.note,
        }),
      ),
    onSettled: () => invalidate(qc),
  });
}

export function useRecordMovement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { itemId: string; qty: number; reason: StockReason; batchId: string | null; note: string | null; appointmentId: string | null }) =>
      must(
        await db().rpc("record_stock_movement", {
          p_item_id: a.itemId,
          p_qty: a.qty,
          p_reason: a.reason,
          p_batch_id: a.batchId,
          p_note: a.note,
          p_appointment_id: a.appointmentId,
        }),
      ),
    onSettled: () => invalidate(qc),
  });
}
