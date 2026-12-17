import { Banknote, CreditCard, Landmark, Smartphone, type LucideIcon } from "lucide-react";
import { errorMessage } from "@/lib/supabase";
import type { InventoryCategory, InvoiceItemKind, InvoiceStatus, PatientPackageStatus, PaymentMethod, StockReason } from "@/data/db";

/* Shared formatting + money helpers for Billing, Packages and Inventory (production data). */

export type Tone = "neutral" | "teal" | "sage" | "champagne" | "navy" | "rose" | "amber" | "sky" | "violet";

export const CLINIC_TZ = "Asia/Kolkata";

const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: CLINIC_TZ, year: "numeric", month: "2-digit", day: "2-digit" });
/** Today's clinic date (Asia/Kolkata) as YYYY-MM-DD, whatever the browser's time zone. */
export function istToday(): string {
  return ymd.format(new Date());
}
/** Clinic date (YYYY-MM-DD) of an ISO timestamp. */
export function istDateOf(iso: string): string {
  return ymd.format(new Date(iso));
}
/** First day of the clinic month containing `iso`. */
export function monthStart(iso: string) {
  return `${iso.slice(0, 7)}-01`;
}

const dtFmt = new Intl.DateTimeFormat("en-IN", { timeZone: CLINIC_TZ, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: CLINIC_TZ, hour: "numeric", minute: "2-digit" });
/** "17 Dec 2026, 4:30 pm" in clinic time. */
export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : dtFmt.format(d);
}
export function formatClock(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : timeFmt.format(d);
}
/** Value for <input type="datetime-local"> in clinic time. */
export function toLocalInput(d = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: CLINIC_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}
/** <input type="datetime-local"> value (clinic time) → ISO timestamp. */
export function fromLocalInput(v: string) {
  return new Date(`${v}:00+05:30`).toISOString();
}

const money2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** ₹1,234.50 (invoices need paise). */
export function money(v: number | null | undefined) {
  return money2.format(Number(v ?? 0));
}
const plain2 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** 1,234.50 (no currency symbol; for message templates "Rs {{amount}}"). */
export function amountText(v: number) {
  return plain2.format(v);
}
const qtyFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
export function qty(v: number | null | undefined) {
  return qtyFmt.format(Number(v ?? 0));
}

/** Postgres-style round(x, 2) for non-negative amounts. */
export function round2(n: number) {
  const sign = n < 0 ? -1 : 1;
  return (sign * Math.round((Math.abs(n) + Number.EPSILON) * 100)) / 100;
}

export const GST_RATES = [0, 5, 12, 18, 28] as const;

/** Line maths exactly as invoice_items_before_write / invoices_before_write. */
export function lineMaths(l: { qty: number; unit_price: number; discount: number; gst_rate: number }) {
  const gross = round2(l.qty * l.unit_price);
  const net = round2(l.qty * l.unit_price - l.discount);
  const tax = round2((net * l.gst_rate) / 100);
  return { gross, net, tax, total: round2(net + tax) };
}
export function invoiceMaths(lines: { qty: number; unit_price: number; discount: number; gst_rate: number }[]) {
  let subtotal = 0,
    discount = 0,
    tax = 0;
  for (const l of lines) {
    subtotal += l.qty * l.unit_price;
    discount += l.discount;
    tax += lineMaths(l).tax;
  }
  subtotal = round2(subtotal);
  discount = round2(discount);
  tax = round2(tax);
  return { subtotal, discount, tax, total: round2(subtotal - discount + tax) };
}

/** Strip characters that have meaning in PostgREST or()/ilike filters. */
export function safeTerm(q: string) {
  return q.replace(/[%_,().*\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

const RAISED_HINTS = new Set([
  "invoice_issued",
  "invoice_void",
  "invoice_empty",
  "invoice_has_payments",
  "invoice_not_payable",
  "overpayment",
  "refund_exceeds_payment",
  "admin_only",
  "forbidden",
  "reason_required",
  "invalid_status_transition",
  "package_inactive",
  "package_not_active",
  "package_expired",
  "package_exhausted",
  "package_patient_mismatch",
  "package_in_use",
  "price_required",
  "stock_negative",
  "batch_required",
  "not_found",
  "no_phone",
  "template_not_found",
]);

/** Friendly error text; business-rule RAISE messages from the database are shown as written. */
export function dbError(err: unknown): string {
  const e = err as { message?: string; hint?: string; code?: string } | null;
  if (e && e.hint === "insufficient_stock") return `Not enough stock: ${e.message ?? "receive stock in Inventory first"}`;
  if (e && e.hint === "stock_negative") return `Not enough stock. ${e.message ?? ""}`.trim();
  if (e && e.hint && RAISED_HINTS.has(e.hint) && e.message) return e.message;
  if (e && e.code === "23514" && e.message && !/violates check constraint/i.test(e.message)) return e.message;
  if (e && e.code === "23503") return "This record is still referenced elsewhere and can't be removed.";
  return errorMessage(err);
}

/* ---------------- status + labels ---------------- */

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  draft: "Draft",
  issued: "Unpaid",
  partially_paid: "Part paid",
  paid: "Paid",
  void: "Void",
  refunded: "Refunded",
};
export const INVOICE_STATUS_TONE: Record<InvoiceStatus, Tone> = {
  draft: "neutral",
  issued: "amber",
  partially_paid: "champagne",
  paid: "sage",
  void: "neutral",
  refunded: "violet",
};

export const METHODS: PaymentMethod[] = ["upi", "cash", "card", "net_banking"];
export const METHOD_LABEL: Record<PaymentMethod, string> = { upi: "UPI", cash: "Cash", card: "Card", net_banking: "Net banking" };
export const METHOD_ICON: Record<PaymentMethod, LucideIcon> = { upi: Smartphone, cash: Banknote, card: CreditCard, net_banking: Landmark };
export const METHOD_COLOR: Record<PaymentMethod, string> = { upi: "#0f9f8f", cash: "#cfac72", card: "#1e2f66", net_banking: "#5aa9d6" };

export const KIND_LABEL: Record<InvoiceItemKind, string> = { service: "Service", package: "Package", product: "Product", other: "Other" };

export const PACKAGE_STATUS_LABEL: Record<PatientPackageStatus, string> = { active: "Active", completed: "Completed", expired: "Expired", cancelled: "Cancelled" };
export const PACKAGE_STATUS_TONE: Record<PatientPackageStatus, Tone> = { active: "teal", completed: "sage", expired: "rose", cancelled: "neutral" };

export const CATEGORY_LABEL: Record<InventoryCategory, string> = {
  medicine: "Medicine",
  consumable: "Consumable",
  retail_product: "Retail product",
  equipment_supply: "Equipment supply",
};
export const CATEGORIES: InventoryCategory[] = ["medicine", "consumable", "retail_product", "equipment_supply"];

export const REASON_LABEL: Record<StockReason, string> = {
  purchase: "Received",
  sale: "Sale",
  consumption: "Consumption",
  adjustment: "Adjustment",
  expired: "Expired write-off",
  return: "Return",
};
export const REASON_TONE: Record<StockReason, Tone> = {
  purchase: "teal",
  sale: "navy",
  consumption: "violet",
  adjustment: "amber",
  expired: "rose",
  return: "sky",
};

/** Expiry badge for a batch, relative to today (clinic date). */
export function expiryInfo(expiry: string | null, today: string): { label: string; tone: Tone; days: number | null } {
  if (!expiry) return { label: "No expiry", tone: "neutral", days: null };
  const days = Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (days < 0) return { label: "Expired", tone: "rose", days };
  if (days <= 30) return { label: days === 0 ? "Expires today" : `${days}d left`, tone: "rose", days };
  if (days <= 60) return { label: `${days}d left`, tone: "amber", days };
  return { label: "OK", tone: "sage", days };
}

export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetweenISO(a: string, b: string) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
