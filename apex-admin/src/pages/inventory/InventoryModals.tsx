import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownToLine, CalendarClock, ClipboardMinus, Loader2, PackageX, Pencil, Scale, ShoppingCart } from "lucide-react";
import { Badge, Button, DetailList, EmptyState, Field, Input, Modal, Pagination, SearchInput, Segmented, Select, SlideOver, Skeleton, Switch, Table, Td, Textarea, Th, Tr, useToast } from "@/components/ui";
import { useAppointmentBrief, useStaffNames } from "@/data/api/billing";
import {
  useInventoryItem,
  useItemSearch,
  useMovements,
  useReceiveStock,
  useRecordMovement,
  useSaveItem,
  useSaveSupplier,
  useSuppliers,
  type BatchRow,
  type ItemRow,
  type SupplierRow,
} from "@/data/api/inventory";
import type { InventoryCategory } from "@/data/db";
import { useAuth } from "@/auth";
import { can } from "@/lib/permissions";
import { useDebounced } from "@/lib/hooks";
import { cn, formatDate } from "@/lib/utils";
import {
  CATEGORIES,
  CATEGORY_LABEL,
  GST_RATES,
  REASON_LABEL,
  REASON_TONE,
  dbError,
  expiryInfo,
  formatDateTime,
  istToday,
  money,
  qty as fmtQty,
  round2,
} from "@/features/billing/format";

/* ------------------------------------------------------------------ item form */

export function ItemFormModal({ open, item, onClose }: { open: boolean; item: ItemRow | null; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveItem();
  const blank = { sku: "", name: "", category: "consumable" as InventoryCategory, unit: "unit", reorder_level: "0", sale_price: "", gst_rate: "0", is_active: true };
  const [v, setV] = useState(blank);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!open) return;
    setTouched(false);
    setV(
      item
        ? {
            sku: item.sku,
            name: item.name,
            category: item.category,
            unit: item.unit,
            reorder_level: String(item.reorder_level),
            sale_price: item.sale_price == null ? "" : String(item.sale_price),
            gst_rate: String(item.gst_rate),
            is_active: item.is_active,
          }
        : blank,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item]);
  const set = (k: keyof typeof v, val: string | boolean) => setV((s) => ({ ...s, [k]: val }));
  const errs = {
    sku: !/^[A-Za-z0-9._/-]{1,40}$/.test(v.sku.trim()) ? "Letters, numbers and . _ / - only (max 40)" : undefined,
    name: !v.name.trim() ? "Name is required" : undefined,
    unit: !v.unit.trim() || v.unit.trim().length > 20 ? "e.g. tube, ml, piece" : undefined,
    reorder: !(Number(v.reorder_level) >= 0) ? "Zero or more" : undefined,
    price: v.sale_price !== "" && !(Number(v.sale_price) >= 0) ? "Zero or more, or leave empty" : undefined,
  };
  const submit = () => {
    setTouched(true);
    if (Object.values(errs).some(Boolean)) return;
    save.mutate(
      {
        id: item?.id ?? null,
        values: {
          sku: v.sku.trim(),
          name: v.name.trim(),
          category: v.category,
          unit: v.unit.trim(),
          reorder_level: Number(v.reorder_level),
          sale_price: v.sale_price === "" ? null : round2(Number(v.sale_price)),
          gst_rate: Number(v.gst_rate),
          is_active: v.is_active,
        },
      },
      {
        onSuccess: () => {
          toast({ title: item ? "Item updated" : "Item added", description: v.name.trim() });
          onClose();
        },
        onError: (e) => toast({ tone: "error", title: (e as { code?: string }).code === "23505" ? "That SKU is already used by another item" : dbError(e) }),
      },
    );
  };
  return (
    <Modal
      open={open}
      onClose={() => !save.isPending && onClose()}
      title={item ? "Edit item" : "New item"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            {item ? "Save changes" : "Add item"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={touched ? errs.name : undefined} className="sm:col-span-2">
          {(id) => <Input id={id} maxLength={160} value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Sunscreen SPF 50, 50 ml" />}
        </Field>
        <Field label="SKU" required error={touched ? errs.sku : undefined}>
          {(id) => <Input id={id} maxLength={40} value={v.sku} onChange={(e) => set("sku", e.target.value)} className="font-mono" />}
        </Field>
        <Field label="Category" required>
          {(id) => (
            <Select id={id} value={v.category} onChange={(e) => set("category", e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Unit" required error={touched ? errs.unit : undefined}>
          {(id) => <Input id={id} maxLength={20} value={v.unit} onChange={(e) => set("unit", e.target.value)} />}
        </Field>
        <Field label="Reorder level" required error={touched ? errs.reorder : undefined} hint="Flag as low stock at or below this quantity.">
          {(id) => <Input id={id} type="number" min={0} step="0.01" value={v.reorder_level} onChange={(e) => set("reorder_level", e.target.value)} />}
        </Field>
        <Field label="Sale price (₹, before GST)" optional error={touched ? errs.price : undefined} hint="Set to sell it on invoices.">
          {(id) => <Input id={id} type="number" min={0} step="0.01" value={v.sale_price} onChange={(e) => set("sale_price", e.target.value)} />}
        </Field>
        <Field label="GST rate">
          {(id) => (
            <Select id={id} value={v.gst_rate} onChange={(e) => set("gst_rate", e.target.value)}>
              {GST_RATES.map((r) => (
                <option key={r} value={r}>
                  {r}%
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="sm:col-span-2">
          <Switch checked={v.is_active} onChange={(b) => set("is_active", b)} label="Active" description="Inactive items are hidden from pickers and low-stock alerts." />
        </div>
      </div>
    </Modal>
  );
}

/* --------------------------------------------------------------- suppliers */

export function SupplierFormModal({ open, supplier, onClose }: { open: boolean; supplier: SupplierRow | null; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveSupplier();
  const [v, setV] = useState({ name: "", phone: "", email: "", gstin: "", notes: "", is_active: true });
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!open) return;
    setTouched(false);
    setV({
      name: supplier?.name ?? "",
      phone: supplier?.phone ?? "",
      email: supplier?.email ?? "",
      gstin: supplier?.gstin ?? "",
      notes: supplier?.notes ?? "",
      is_active: supplier?.is_active ?? true,
    });
  }, [open, supplier]);
  const set = (k: keyof typeof v, val: string | boolean) => setV((s) => ({ ...s, [k]: val }));
  const gstin = v.gstin.trim().toUpperCase();
  const errs = {
    name: !v.name.trim() ? "Name is required" : undefined,
    email: v.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email.trim()) ? "Enter a valid email" : undefined,
    gstin: gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin) ? "15-character GSTIN, e.g. 27ABCDE1234F1Z5" : undefined,
    phone: v.phone.trim().length > 20 ? "Too long" : undefined,
  };
  const submit = () => {
    setTouched(true);
    if (Object.values(errs).some(Boolean)) return;
    save.mutate(
      {
        id: supplier?.id ?? null,
        values: { name: v.name.trim(), phone: v.phone.trim() || null, email: v.email.trim() || null, gstin: gstin || null, notes: v.notes.trim() || null, is_active: v.is_active },
      },
      {
        onSuccess: () => {
          toast({ title: supplier ? "Supplier updated" : "Supplier added", description: v.name.trim() });
          onClose();
        },
        onError: (e) => toast({ tone: "error", title: dbError(e) }),
      },
    );
  };
  return (
    <Modal
      open={open}
      onClose={() => !save.isPending && onClose()}
      title={supplier ? "Edit supplier" : "New supplier"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            {supplier ? "Save changes" : "Add supplier"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={touched ? errs.name : undefined} className="sm:col-span-2">
          {(id) => <Input id={id} maxLength={160} value={v.name} onChange={(e) => set("name", e.target.value)} />}
        </Field>
        <Field label="Phone" optional error={touched ? errs.phone : undefined}>
          {(id) => <Input id={id} type="tel" maxLength={20} value={v.phone} onChange={(e) => set("phone", e.target.value)} />}
        </Field>
        <Field label="Email" optional error={touched ? errs.email : undefined}>
          {(id) => <Input id={id} type="email" value={v.email} onChange={(e) => set("email", e.target.value)} />}
        </Field>
        <Field label="GSTIN" optional error={touched ? errs.gstin : undefined} className="sm:col-span-2">
          {(id) => <Input id={id} maxLength={15} value={v.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} className="font-mono" />}
        </Field>
        <Field label="Notes" optional className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={2} maxLength={1000} value={v.notes} onChange={(e) => set("notes", e.target.value)} />}
        </Field>
        <div className="sm:col-span-2">
          <Switch checked={v.is_active} onChange={(b) => set("is_active", b)} label="Active" description="Inactive suppliers are hidden when receiving stock." />
        </div>
      </div>
    </Modal>
  );
}

/* --------------------------------------------------------------- movements */

export type MovementMode = "receive" | "consume" | "sale" | "adjust" | "expired";

const MODE_META: Record<MovementMode, { title: string; description: string; cta: string; icon: typeof ArrowDownToLine }> = {
  receive: { title: "Receive stock", description: "Record a purchase into a batch (new or existing).", cta: "Receive stock", icon: ArrowDownToLine },
  consume: { title: "Record consumption", description: "Stock used in a procedure. Taken from the earliest-expiring unexpired batch unless you pick one.", cta: "Record consumption", icon: ClipboardMinus },
  sale: {
    title: "Record a sale",
    description: "Over-the-counter sale without an invoice. Products billed on an invoice are deducted automatically when it is issued.",
    cta: "Record sale",
    icon: ShoppingCart,
  },
  adjust: { title: "Stock adjustment", description: "Correct a batch after a stock count. A reason is required and the change is audited.", cta: "Save adjustment", icon: Scale },
  expired: { title: "Write off expired stock", description: "Remove expired or damaged units from a batch.", cta: "Write off", icon: PackageX },
};

export function canDoMode(role: Parameters<typeof can>[0], mode: MovementMode) {
  if (mode === "consume") return can(role, "inventory.recordConsumption");
  if (mode === "sale") return can(role, "inventory.recordSale");
  return can(role, "inventory.manageItems");
}

export function MovementModal({
  open,
  mode,
  itemId: presetItem,
  batchId: presetBatch,
  appointmentId,
  onClose,
}: {
  open: boolean;
  mode: MovementMode;
  itemId?: string | null;
  batchId?: string | null;
  appointmentId?: string | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const meta = MODE_META[mode];
  const [itemId, setItemId] = useState<string | null>(null);
  const [itemQ, setItemQ] = useState("");
  const dItemQ = useDebounced(itemQ, 250);
  const search = useItemSearch(open && !itemId ? dItemQ : "");
  const detail = useInventoryItem(open ? itemId : null);
  const suppliers = useSuppliers(false);
  const appt = useAppointmentBrief(open && mode === "consume" ? appointmentId : null);
  const receive = useReceiveStock();
  const move = useRecordMovement();
  const pending = receive.isPending || move.isPending;

  const [batchId, setBatchId] = useState("");
  const [qtyText, setQtyText] = useState("");
  const [direction, setDirection] = useState<"add" | "remove">("remove");
  const [note, setNote] = useState("");
  const [batchNo, setBatchNo] = useState("");
  const [expiry, setExpiry] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [receivedOn, setReceivedOn] = useState(istToday());
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setItemId(presetItem ?? null);
    setItemQ("");
    setBatchId(presetBatch ?? "");
    setQtyText("");
    setDirection("remove");
    setNote("");
    setBatchNo("");
    setExpiry("");
    setSupplierId("");
    setUnitCost("");
    setReceivedOn(istToday());
    setError(null);
    setTouched(false);
  }, [open, presetItem, presetBatch, mode]);

  const item = detail.data?.item ?? null;
  const batches = detail.data?.batches ?? [];
  const today = istToday();
  const batchChoices = mode === "adjust" ? batches : batches.filter((b) => Number(b.qty_on_hand) > 0);
  const chosen = batches.find((b) => b.batch_id === batchId) ?? null;
  const usable = batches.filter((b) => Number(b.qty_on_hand) > 0 && (!b.expiry_date || b.expiry_date >= today)).reduce((t, b) => t + Number(b.qty_on_hand), 0);

  // expired write-off: default to the batch's whole on-hand quantity
  useEffect(() => {
    if (mode === "expired" && chosen && !qtyText) setQtyText(String(Number(chosen.qty_on_hand)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, chosen?.batch_id]);

  const q = Number(qtyText);
  const needsBatch = mode === "adjust" || mode === "expired";
  const errs = {
    item: !itemId ? "Choose an item" : undefined,
    qty: !(q > 0) ? "Enter a quantity above 0" : undefined,
    batch: needsBatch && !batchId ? "Choose the batch" : undefined,
    batchNo: mode === "receive" && !batchNo.trim() ? "Batch / lot number from the pack" : undefined,
    note: (mode === "adjust" || mode === "expired") && !note.trim() ? "A reason is required" : undefined,
  };

  const done = (msg: string) => {
    toast({ title: msg, description: item?.name });
    onClose();
  };
  const fail = (e: unknown) => setError(dbError(e));

  const submit = () => {
    setTouched(true);
    setError(null);
    if (Object.values(errs).some(Boolean) || !itemId) return;
    if (mode === "receive") {
      receive.mutate(
        {
          itemId,
          batchNo: batchNo.trim(),
          qty: q,
          unitCost: round2(Number(unitCost) || 0),
          expiry: expiry || null,
          supplierId: supplierId || null,
          receivedOn: receivedOn || null,
          note: note.trim() || null,
        },
        { onSuccess: () => done(`${fmtQty(q)} ${item?.unit ?? ""} received`), onError: fail },
      );
      return;
    }
    const signed = mode === "adjust" && direction === "add" ? q : -q;
    const reason = mode === "consume" ? "consumption" : mode === "sale" ? "sale" : mode === "adjust" ? "adjustment" : "expired";
    move.mutate(
      { itemId, qty: signed, reason, batchId: batchId || null, note: note.trim() || null, appointmentId: mode === "consume" ? appointmentId ?? null : null },
      { onSuccess: () => done(`${REASON_LABEL[reason]} recorded`), onError: fail },
    );
  };

  const Icon = meta.icon;
  return (
    <Modal
      open={open}
      onClose={() => !pending && onClose()}
      title={meta.title}
      description={meta.description}
      icon={
        <span className={cn("grid h-9 w-9 place-items-center rounded-full ring-1", mode === "expired" ? "bg-rose-50 text-rose-600 ring-rose-100" : "bg-brand-50 text-brand-700 ring-brand-100")}>
          <Icon size={16} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant={mode === "expired" ? "danger" : "primary"} loading={pending} onClick={submit}>
            {meta.cta}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {mode === "consume" && appointmentId && (
          <div className="flex items-center gap-2.5 rounded-xl bg-sky-50 px-3.5 py-2.5 text-[12.5px] text-sky-800 ring-1 ring-sky-200">
            <CalendarClock size={15} className="shrink-0" />
            {appt.isLoading ? (
              "Loading appointment…"
            ) : appt.data ? (
              <span>
                For <span className="font-mono">{appt.data.appt_no}</span> · {appt.data.patient?.full_name ?? "patient"} · {formatDateTime(appt.data.starts_at)}
              </span>
            ) : (
              "Linked appointment not found; the usage will still be linked to it."
            )}
          </div>
        )}

        <Field label="Item" required error={touched ? errs.item : undefined}>
          {item ? (
            <div className="flex items-center justify-between gap-3 rounded-[10px] bg-white px-3 py-2 ring-1 ring-inset ring-line-strong">
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-medium text-ink-900">{item.name}</p>
                <p className="text-[12px] text-ink-500">
                  <span className="font-mono">{item.sku}</span> · {fmtQty(usable)} {item.unit} usable
                </p>
              </div>
              {!presetItem && (
                <Button size="xs" variant="ghost" onClick={() => (setItemId(null), setBatchId(""))}>
                  Change
                </Button>
              )}
            </div>
          ) : itemId ? (
            <Skeleton className="h-12 w-full" />
          ) : (
            <div className="space-y-1.5">
              <SearchInput value={itemQ} onChange={setItemQ} placeholder="Search item name or SKU" />
              <div className="max-h-48 overflow-y-auto rounded-xl ring-1 ring-line">
                {search.isLoading ? (
                  <p className="flex items-center gap-2 px-3 py-2.5 text-[12.5px] text-ink-500">
                    <Loader2 size={13} className="animate-spin" /> Searching…
                  </p>
                ) : (search.data ?? []).length === 0 ? (
                  <p className="px-3 py-2.5 text-[12.5px] text-ink-500">No active items found.</p>
                ) : (
                  (search.data ?? []).map((it) => (
                    <button key={it.id} type="button" onClick={() => setItemId(it.id)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-muted">
                      <span className="min-w-0 flex-1 truncate font-medium text-ink-900">{it.name}</span>
                      <span className="font-mono text-[11.5px] text-ink-400">{it.sku}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </Field>

        {mode === "receive" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Batch / lot no." required error={touched ? errs.batchNo : undefined} hint={batches.some((b) => b.batch_no === batchNo.trim()) ? "Existing batch: stock is added to it." : undefined}>
              {(id) => <Input id={id} maxLength={60} value={batchNo} onChange={(e) => setBatchNo(e.target.value)} list="apex-batches" />}
            </Field>
            <datalist id="apex-batches">
              {batches.map((b) => (
                <option key={b.batch_id} value={b.batch_no} />
              ))}
            </datalist>
            <Field label="Expiry date" optional>
              {(id) => <Input id={id} type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />}
            </Field>
            <Field label={`Quantity${item ? ` (${item.unit})` : ""}`} required error={touched ? errs.qty : undefined}>
              {(id) => <Input id={id} type="number" min={0.01} step="0.01" value={qtyText} onChange={(e) => setQtyText(e.target.value)} />}
            </Field>
            <Field label="Unit cost (₹)" optional hint="Used for stock valuation.">
              {(id) => <Input id={id} type="number" min={0} step="0.01" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} />}
            </Field>
            <Field label="Supplier" optional>
              {(id) => (
                <Select id={id} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">Not specified</option>
                  {(suppliers.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Received on">
              {(id) => <Input id={id} type="date" value={receivedOn} max={today} onChange={(e) => setReceivedOn(e.target.value)} />}
            </Field>
          </div>
        ) : (
          <>
            {itemId && (
              <Field label="Batch" required={needsBatch} optional={!needsBatch} error={touched ? errs.batch : undefined}>
                {(id) => (
                  <Select id={id} value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                    <option value="">{needsBatch ? "Choose a batch…" : "Automatic: earliest expiry first"}</option>
                    {batchChoices.map((b) => (
                      <option key={b.batch_id} value={b.batch_id}>
                        {b.batch_no} · {fmtQty(b.qty_on_hand)} on hand · {b.expiry_date ? `exp ${formatDate(b.expiry_date)}` : "no expiry"}
                        {b.expiry_date && b.expiry_date < today ? " (expired)" : ""}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            {mode === "adjust" && (
              <Segmented<"add" | "remove">
                size="sm"
                ariaLabel="Adjustment direction"
                value={direction}
                onChange={setDirection}
                options={[
                  { value: "remove", label: "Remove units" },
                  { value: "add", label: "Add units" },
                ]}
              />
            )}
            <Field label={`Quantity${item ? ` (${item.unit})` : ""}`} required error={touched ? errs.qty : undefined} hint={chosen ? `${fmtQty(chosen.qty_on_hand)} on hand in this batch` : undefined}>
              {(id) => <Input id={id} type="number" min={0.01} step="0.01" value={qtyText} onChange={(e) => setQtyText(e.target.value)} />}
            </Field>
          </>
        )}

        <Field label={mode === "adjust" || mode === "expired" ? "Reason" : "Note"} required={mode === "adjust" || mode === "expired"} optional={!(mode === "adjust" || mode === "expired")} error={touched ? errs.note : undefined}>
          {(id) => <Textarea id={id} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={mode === "adjust" ? "e.g. Stock count on 17 Dec" : mode === "expired" ? "e.g. Expired on shelf" : undefined} />}
        </Field>

        {error && (
          <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-rose-50 px-3.5 py-2.5 text-[12.5px] font-medium text-rose-700 ring-1 ring-rose-200">
            <AlertTriangle size={15} className="mt-px shrink-0" /> {error}
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------- item detail */

export function ItemDetail({ id, onClose, onEdit, onMove }: { id: string | null; onClose: () => void; onEdit: (item: ItemRow) => void; onMove: (mode: MovementMode, itemId: string, batchId?: string) => void }) {
  const { role } = useAuth();
  const q = useInventoryItem(id);
  const staff = useStaffNames();
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [id]);
  const mv = useMovements({ itemId: id, reason: "all", from: "", to: "", page, pageSize: 15 });
  const today = istToday();
  const data = q.data ?? null;
  const item = data?.item ?? null;
  const batches: BatchRow[] = data?.batches ?? [];
  const withStock = batches.filter((b) => Number(b.qty_on_hand) > 0);
  const onHand = withStock.reduce((t, b) => t + Number(b.qty_on_hand), 0);
  const value = withStock.reduce((t, b) => t + Number(b.qty_on_hand) * Number(b.unit_cost), 0);
  const low = item ? onHand <= Number(item.reorder_level) : false;
  const isAdmin = can(role, "inventory.manageItems");
  const modes = useMemo(() => (["receive", "consume", "sale", "adjust", "expired"] as MovementMode[]).filter((m) => canDoMode(role, m)), [role]);

  return (
    <SlideOver
      open={!!id}
      onClose={onClose}
      width={760}
      label="Inventory item"
      header={
        item ? (
          <div className="min-w-0">
            <p className="text-[11.5px] font-medium text-ink-400">{CATEGORY_LABEL[item.category]}</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <h2 className="truncate text-[16px] font-semibold text-ink-900">{item.name}</h2>
              {!item.is_active && <Badge>Inactive</Badge>}
              {item.is_active && low && (
                <Badge tone="rose" dot>
                  Low stock
                </Badge>
              )}
            </div>
            <p className="mt-0.5 font-mono text-[12px] text-ink-500">{item.sku}</p>
          </div>
        ) : (
          <Skeleton className="h-10 w-48" />
        )
      }
      footer={
        item && (
          <>
            {isAdmin && (
              <Button variant="ghost" icon={Pencil} onClick={() => onEdit(item)}>
                Edit item
              </Button>
            )}
            <div className="ml-auto flex flex-wrap gap-2">
              {modes.map((m) => {
                const MIcon = MODE_META[m].icon;
                return (
                  <Button key={m} size="sm" variant={m === "receive" || (m === "consume" && !isAdmin) ? "primary" : "secondary"} icon={MIcon} onClick={() => onMove(m, item.id)}>
                    {MODE_META[m].title.replace("Record a ", "").replace("Record ", "").replace("Write off expired stock", "Write off")}
                  </Button>
                );
              })}
            </div>
          </>
        )
      }
    >
      {q.isLoading ? (
        <div className="space-y-3 p-6">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : !item ? (
        <EmptyState icon={PackageX} title="Item not found" />
      ) : (
        <div className="space-y-6 px-6 py-5">
          <DetailList
            items={[
              { label: "On hand", value: `${fmtQty(onHand)} ${item.unit}` },
              { label: "Reorder level", value: `${fmtQty(item.reorder_level)} ${item.unit}` },
              { label: "Stock value (at cost)", value: money(value) },
              { label: "Sale price", value: item.sale_price == null ? "Not for sale" : `${money(item.sale_price)} + ${Number(item.gst_rate)}% GST` },
            ]}
          />

          <section>
            <h3 className="mb-1 text-[13.5px] font-semibold text-ink-900">Batches</h3>
            <p className="mb-2.5 text-[12px] text-ink-500">First-expiry, first-out: stock is used from the top down.</p>
            {batches.length === 0 ? (
              <p className="rounded-xl bg-canvas px-4 py-3 text-[12.5px] text-ink-500 ring-1 ring-line">No stock received yet.</p>
            ) : (
              <div className="overflow-hidden rounded-xl ring-1 ring-line">
                <Table>
                  <thead>
                    <tr>
                      <Th>Batch</Th>
                      <Th>Expiry</Th>
                      <Th className="text-right">On hand</Th>
                      <Th className="text-right">Unit cost</Th>
                      <Th>Supplier</Th>
                      {isAdmin && <Th className="w-[44px]"><span className="sr-only">Actions</span></Th>}
                    </tr>
                  </thead>
                  <tbody>
                    {batches.map((b) => {
                      const ex = expiryInfo(b.expiry_date, today);
                      const empty = Number(b.qty_on_hand) <= 0;
                      return (
                        <Tr key={b.batch_id} className={cn(empty && "opacity-55")}>
                          <Td className="font-mono text-[12.5px]">{b.batch_no}</Td>
                          <Td className="whitespace-nowrap">
                            {b.expiry_date ? formatDate(b.expiry_date) : "—"}
                            {!empty && b.expiry_date && ex.tone !== "sage" && (
                              <Badge size="sm" tone={ex.tone} className="ml-1.5">
                                {ex.label}
                              </Badge>
                            )}
                          </Td>
                          <Td className="text-right tabular">{fmtQty(b.qty_on_hand)}</Td>
                          <Td className="text-right tabular">{money(b.unit_cost)}</Td>
                          <Td className="max-w-[140px] truncate">{b.supplier_name ?? "—"}</Td>
                          {isAdmin && (
                            <Td className="text-right">
                              {!empty && (
                                <Button size="icon-sm" variant="ghost" icon={b.expiry_date && b.expiry_date < today ? PackageX : Scale} aria-label={b.expiry_date && b.expiry_date < today ? "Write off batch" : "Adjust batch"} title={b.expiry_date && b.expiry_date < today ? "Write off" : "Adjust"} onClick={() => onMove(b.expiry_date && b.expiry_date < today ? "expired" : "adjust", item.id, b.batch_id)} />
                              )}
                            </Td>
                          )}
                        </Tr>
                      );
                    })}
                  </tbody>
                </Table>
              </div>
            )}
          </section>

          <section>
            <h3 className="mb-2.5 text-[13.5px] font-semibold text-ink-900">Movement history</h3>
            {mv.isLoading ? (
              <Skeleton className="h-32 w-full" />
            ) : (mv.data?.rows.length ?? 0) === 0 ? (
              <p className="rounded-xl bg-canvas px-4 py-3 text-[12.5px] text-ink-500 ring-1 ring-line">No movements yet.</p>
            ) : (
              <div className="overflow-hidden rounded-xl ring-1 ring-line">
                <ul className="divide-y divide-line">
                  {mv.data!.rows.map((m) => (
                    <li key={m.id} className="flex items-start gap-3 bg-white px-4 py-2.5">
                      <Badge size="sm" tone={REASON_TONE[m.reason]} className="mt-0.5">
                        {REASON_LABEL[m.reason]}
                      </Badge>
                      <div className="min-w-0 flex-1 text-[12.5px]">
                        <p className="text-ink-700">
                          Batch <span className="font-mono">{m.batch?.batch_no}</span>
                          {m.appointment ? ` · ${m.appointment.appt_no}` : ""}
                          {m.note ? ` · ${m.note}` : ""}
                        </p>
                        <p className="text-[11.5px] text-ink-400">
                          {formatDateTime(m.moved_at)}
                          {m.moved_by && staff.data?.[m.moved_by] ? ` · ${staff.data[m.moved_by]}` : ""}
                        </p>
                      </div>
                      <span className={cn("shrink-0 font-medium tabular", Number(m.qty) > 0 ? "text-brand-700" : "text-ink-800")}>
                        {Number(m.qty) > 0 ? "+" : "−"}
                        {fmtQty(Math.abs(Number(m.qty)))}
                      </span>
                    </li>
                  ))}
                </ul>
                <Pagination page={page} total={mv.data!.total} pageSize={15} onChange={setPage} noun="movements" />
              </div>
            )}
          </section>
        </div>
      )}
    </SlideOver>
  );
}
