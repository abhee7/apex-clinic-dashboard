import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CalendarClock, FilePlus2, Info, Plus, Save, Send, Trash2 } from "lucide-react";
import { Badge, Button, Field, Input, Modal, Select, SlideOver, Textarea, useToast } from "@/components/ui";
import {
  useAppointmentBrief,
  useAppointmentInvoices,
  useDeleteDraft,
  useIssueInvoice,
  usePatientAppointments,
  usePatientBrief,
  useSaveDraft,
  useServicesCatalogue,
  type AppointmentBrief,
  type DraftLine,
  type InvoiceFull,
  type IssueError,
  type PatientBrief,
} from "@/data/api/billing";
import { usePackageCatalogue } from "@/data/api/packages";
import { useSellableItems, useUsableStock } from "@/data/api/inventory";
import type { InvoiceItemKind } from "@/data/db";
import { useAuth } from "@/auth";
import { cn } from "@/lib/utils";
import { PatientPicker } from "./PatientPicker";
import { GST_RATES, KIND_LABEL, dbError, formatDateTime, invoiceMaths, lineMaths, money, qty as fmtQty, round2 } from "./format";

let seq = 0;
const newKey = () => `l${++seq}-${Date.now()}`;

function blankLine(kind: InvoiceItemKind = "service"): DraftLine {
  return { key: newKey(), kind, service_id: null, package_id: null, inventory_item_id: null, description: "", qty: 1, unit_price: 0, discount: 0, gst_rate: 0 };
}

function apptLabel(a: AppointmentBrief) {
  return `${a.appt_no} · ${formatDateTime(a.starts_at)}${a.service ? ` · ${a.service.name}` : ""}`;
}

/** A service line for an appointment (its service and fee), or null for package sessions. */
function lineFromAppointment(a: AppointmentBrief): DraftLine | null {
  if (a.patient_package_id) return null;
  const price = Number(a.fee ?? a.service?.default_price ?? 0);
  if (a.service) return { ...blankLine("service"), service_id: a.service.id, description: a.service.name, unit_price: price };
  return { ...blankLine("other"), description: `Consultation (${a.type.replace(/_/g, " ")})`, unit_price: price };
}

/**
 * Create / edit a DRAFT invoice. Issuing calls issue_invoice() (number + lock); package lines are sold
 * with sell_package() at issue; the database deducts product stock (FEFO) atomically inside issue_invoice
 * and rejects the issue with hint 'insufficient_stock' when short (the invoice stays a draft).
 */
export function InvoiceComposer({
  open,
  draft,
  loadingDraft,
  prefill,
  onClose,
  onOpenInvoice,
}: {
  open: boolean;
  /** existing draft (edit) or null (new) */
  draft: InvoiceFull | null;
  /** true while the draft being edited is being fetched (after a save) */
  loadingDraft?: boolean;
  prefill?: { patientId?: string | null; appointmentId?: string | null };
  onClose: () => void;
  onOpenInvoice: (id: string) => void;
}) {
  const toast = useToast();
  const { role } = useAuth();
  const isAdmin = role === "owner" || role === "admin";

  const [patient, setPatient] = useState<PatientBrief | null>(null);
  const [appointmentId, setAppointmentId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [invDiscount, setInvDiscount] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [confirmIssue, setConfirmIssue] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** inline error from issuing (e.g. not enough stock); the invoice stays a draft */
  const [issueError, setIssueError] = useState<string | null>(null);
  const initFor = useRef<string | null>(null);

  const prePatient = usePatientBrief(open && !draft ? prefill?.patientId : null);
  const preAppt = useAppointmentBrief(open && !draft ? prefill?.appointmentId : null);
  const services = useServicesCatalogue();
  const packages = usePackageCatalogue();
  const products = useSellableItems();
  const appts = usePatientAppointments(open ? patient?.id : null);
  const apptInvoices = useAppointmentInvoices(open ? appointmentId : null, draft?.id);
  const stock = useUsableStock(lines.filter((l) => l.kind === "product" && l.inventory_item_id).map((l) => l.inventory_item_id!));

  const save = useSaveDraft();
  const issue = useIssueInvoice();
  const del = useDeleteDraft();
  const busy = save.isPending || issue.isPending || del.isPending;

  /* ---------- initialise once per opening ---------- */
  useEffect(() => {
    if (!open) {
      initFor.current = null;
      setIssueError(null);
      return;
    }
    // While a just-saved draft is (re)loading keep the current form; re-sync once it arrives.
    if (loadingDraft) return;
    const token = draft ? `${draft.id}:${draft.updated_at}` : `new:${prefill?.patientId ?? ""}:${prefill?.appointmentId ?? ""}`;
    if (initFor.current === token) return;
    if (draft) {
      initFor.current = token;
      setPatient(draft.patient ? { id: draft.patient.id, full_name: draft.patient.full_name, patient_no: draft.patient.patient_no, phone_e164: draft.patient.phone_e164 } : null);
      setAppointmentId(draft.appointment_id);
      setNotes(draft.notes ?? "");
      setLines(
        draft.items.map((i) => ({
          id: i.id,
          key: i.id,
          kind: i.kind,
          service_id: i.service_id,
          package_id: i.package_id,
          inventory_item_id: i.inventory_item_id,
          description: i.description,
          qty: Number(i.qty),
          unit_price: Number(i.unit_price),
          discount: Number(i.discount),
          gst_rate: Number(i.gst_rate),
        })),
      );
      setInvDiscount("");
      setShowErrors(false);
      return;
    }
    // new invoice: wait for prefill lookups
    if (prefill?.appointmentId && preAppt.isLoading) return;
    if (prefill?.patientId && prePatient.isLoading) return;
    initFor.current = token;
    const appt = preAppt.data ?? null;
    setPatient(appt?.patient ?? prePatient.data ?? null);
    setAppointmentId(appt?.id ?? null);
    setNotes("");
    const first = appt ? lineFromAppointment(appt) : null;
    setLines(first ? [first] : [blankLine()]);
    setInvDiscount("");
    setShowErrors(false);
  }, [open, draft, loadingDraft, prefill?.patientId, prefill?.appointmentId, preAppt.isLoading, preAppt.data, prePatient.isLoading, prePatient.data]);

  const totals = useMemo(() => invoiceMaths(lines), [lines]);

  const update = (key: string, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const setKind = (key: string, kind: InvoiceItemKind) =>
    update(key, { kind, service_id: null, package_id: null, inventory_item_id: null, description: "", unit_price: 0, discount: 0, gst_rate: 0, qty: 1 });

  const pickCatalogue = (l: DraftLine, id: string) => {
    if (l.kind === "service") {
      const s = services.data?.find((x) => x.id === id);
      update(l.key, { service_id: id || null, description: s?.name ?? "", unit_price: Number(s?.default_price ?? 0) });
    } else if (l.kind === "package") {
      const p = packages.data?.find((x) => x.id === id);
      update(l.key, {
        package_id: id || null,
        description: p ? `${p.name} (${p.sessions_count} sessions)` : "",
        unit_price: Number(p?.price ?? 0),
        gst_rate: Number(p?.gst_rate ?? 0),
        qty: 1,
      });
    } else if (l.kind === "product") {
      const it = products.data?.find((x) => x.id === id);
      update(l.key, { inventory_item_id: id || null, description: it?.name ?? "", unit_price: Number(it?.sale_price ?? 0), gst_rate: Number(it?.gst_rate ?? 0) });
    }
  };

  const chooseAppointment = (id: string) => {
    setAppointmentId(id || null);
    const a = appts.data?.find((x) => x.id === id);
    if (!a) return;
    const hasLine = a.service_id ? lines.some((l) => l.kind === "service" && l.service_id === a.service_id) : false;
    const line = lineFromAppointment(a);
    if (line && !hasLine) setLines((ls) => [...ls.filter((l) => l.description.trim() || l.service_id || l.package_id || l.inventory_item_id), line]);
  };

  /* ---------- validation ---------- */
  const lineError = (l: DraftLine): string | null => {
    if (l.kind === "service" && !l.service_id) return "Choose a service";
    if (l.kind === "package" && !l.package_id) return "Choose a package";
    if (l.kind === "product" && !l.inventory_item_id) return "Choose a product";
    if (!l.description.trim()) return "Add a description";
    if (!(l.qty > 0)) return "Quantity must be above 0";
    if (!(l.unit_price >= 0)) return "Price can't be negative";
    if (l.kind === "service" && l.service_id && !(l.unit_price > 0) && services.data?.find((s) => s.id === l.service_id)?.default_price == null)
      return "This service has no set price: enter the price";
    if (l.discount < 0 || l.discount > round2(l.qty * l.unit_price)) return "Discount can't exceed the line amount";
    return null;
  };
  const errors = lines.map(lineError);
  const stockShort = lines
    .filter((l) => l.kind === "product" && l.inventory_item_id && stock.data)
    .reduce<Record<string, number>>((acc, l) => ({ ...acc, [l.inventory_item_id!]: (acc[l.inventory_item_id!] ?? 0) + l.qty }), {});
  const shortItems = Object.entries(stockShort).filter(([id, need]) => (stock.data?.[id] ?? 0) < need);
  const valid = !!patient && lines.length > 0 && errors.every((e) => !e);

  const input = () => ({ invoiceId: draft?.id ?? null, patientId: patient!.id, appointmentId, notes: notes.trim() || null, lines, isAdmin });

  const onSave = () => {
    setShowErrors(true);
    if (!patient) return toast({ tone: "error", title: "Choose a patient first" });
    if (!valid) return toast({ tone: "error", title: "Fix the highlighted lines" });
    save.mutate(input(), {
      onSuccess: (id) => {
        toast({ title: "Draft saved", description: "You can issue it when the bill is final." });
        onOpenInvoice(id);
      },
      onError: (e) => toast({ tone: "error", title: dbError(e) }),
    });
  };

  const onIssueClick = () => {
    setShowErrors(true);
    if (!patient) return toast({ tone: "error", title: "Choose a patient first" });
    if (!valid) return toast({ tone: "error", title: "Fix the highlighted lines" });
    setConfirmIssue(true);
  };

  const doIssue = () => {
    setIssueError(null);
    issue.mutate(input(), {
      onSuccess: (inv) => {
        setConfirmIssue(false);
        toast({ title: `Invoice ${inv.invoice_no} issued`, description: "Record a payment when the patient pays." });
        onOpenInvoice(inv.id);
      },
      onError: (e) => {
        setConfirmIssue(false);
        const err = e as IssueError;
        if (err.hint === "insufficient_stock") setIssueError(dbError(err));
        else toast({ tone: "error", title: dbError(err) });
        // the draft was saved before the failure: keep editing it (not a new duplicate)
        if (err.invoiceId && err.invoiceId !== draft?.id) onOpenInvoice(err.invoiceId);
      },
    });
  };

  const applyInvoiceDiscount = () => {
    const amt = round2(Number(invDiscount));
    if (!(amt > 0)) return;
    const nets = lines.map((l) => Math.max(0, round2(l.qty * l.unit_price - l.discount)));
    const totalNet = nets.reduce((a, b) => a + b, 0);
    if (amt > totalNet) return toast({ tone: "error", title: `Discount can't exceed ${money(totalNet)}` });
    let left = amt;
    const shares = nets.map((n, i) => {
      if (i === nets.length - 1) return 0;
      const s = round2((amt * n) / totalNet);
      left = round2(left - s);
      return s;
    });
    // remainder goes to the last line with room, so the shares add up exactly
    const lastIdx = nets.length - 1;
    shares[lastIdx] = left;
    if (shares[lastIdx] > nets[lastIdx]) {
      const big = nets.indexOf(Math.max(...nets));
      shares[big] = round2(shares[big] + shares[lastIdx]);
      shares[lastIdx] = 0;
    }
    setLines((ls) => ls.map((l, i) => ({ ...l, discount: round2(l.discount + shares[i]) })));
    setInvDiscount("");
    toast({ title: `${money(amt)} discount spread across the lines`, description: "Discounts reduce the taxable value before GST." });
  };

  const title = draft ? "Edit draft invoice" : "New invoice";

  return (
    <>
      <SlideOver
        open={open}
        onClose={() => !busy && onClose()}
        width={920}
        label={title}
        header={
          <div>
            <p className="text-[11.5px] font-medium text-ink-400">Billing</p>
            <h2 className="mt-0.5 flex items-center gap-2 text-[16px] font-semibold tracking-[-0.015em] text-ink-900">
              <FilePlus2 size={16} className="text-brand-700" /> {title}
            </h2>
          </div>
        }
        footer={
          <>
            {draft && (
              <Button variant="ghost" icon={Trash2} className="text-rose-600 hover:bg-rose-50 hover:text-rose-700" disabled={busy} onClick={() => setConfirmDelete(true)}>
                Delete draft
              </Button>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <span className="mr-1 text-[12.5px] text-ink-500">
                Total <span className="text-[15px] font-semibold text-ink-900 tabular">{money(totals.total)}</span>
              </span>
              <Button variant="secondary" icon={Save} loading={save.isPending} disabled={busy} onClick={onSave}>
                Save draft
              </Button>
              <Button variant="primary" icon={Send} loading={issue.isPending} disabled={busy} onClick={onIssueClick}>
                Issue invoice
              </Button>
            </div>
          </>
        }
      >
        <div className="space-y-6 px-6 py-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Patient" required error={showErrors && !patient ? "Choose the patient to bill" : undefined}>
              <PatientPicker
                value={patient}
                onChange={(p) => {
                  setPatient(p);
                  setAppointmentId(null);
                }}
                invalid={showErrors && !patient}
              />
            </Field>
            <Field label="Appointment" optional hint={appointmentId ? undefined : "Link the visit this bill is for (adds its service and fee)."}>
              {(id) => (
                <Select id={id} value={appointmentId ?? ""} disabled={!patient} onChange={(e) => chooseAppointment(e.target.value)}>
                  <option value="">{patient ? "No appointment" : "Choose a patient first"}</option>
                  {appointmentId && !appts.data?.some((a) => a.id === appointmentId) && <option value={appointmentId}>{preAppt.data ? apptLabel(preAppt.data) : draft?.appointment?.appt_no ?? "Linked appointment"}</option>}
                  {(appts.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {apptLabel(a)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>

          {(apptInvoices.data?.length ?? 0) > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 px-3.5 py-2.5 text-[12.5px] text-amber-800 ring-1 ring-amber-200">
              <AlertTriangle size={15} className="mt-px shrink-0" />
              <span>
                This appointment already has {apptInvoices.data!.length === 1 ? "an invoice" : "invoices"}:{" "}
                {apptInvoices.data!.map((i, n) => (
                  <span key={i.id}>
                    {n > 0 && ", "}
                    <button type="button" className="font-medium underline underline-offset-2" onClick={() => onOpenInvoice(i.id)}>
                      {i.invoice_no ?? "draft"}
                    </button>
                  </span>
                ))}
                . Make sure you're not billing twice.
              </span>
            </div>
          )}
          {appointmentId && appts.data?.find((a) => a.id === appointmentId)?.patient_package_id && (
            <div className="flex items-start gap-2.5 rounded-xl bg-sky-50 px-3.5 py-2.5 text-[12.5px] text-sky-800 ring-1 ring-sky-200">
              <CalendarClock size={15} className="mt-px shrink-0" /> This visit is a session of a prepaid package, so no service line was added.
            </div>
          )}

          {/* Lines */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[13.5px] font-semibold text-ink-900">Line items</h3>
              <Button size="sm" variant="subtle" icon={Plus} onClick={() => setLines((ls) => [...ls, blankLine()])}>
                Add line
              </Button>
            </div>
            <div className="space-y-2.5">
              {lines.map((l, idx) => {
                const err = showErrors ? errors[idx] : null;
                const m = lineMaths(l);
                const avail = l.kind === "product" && l.inventory_item_id ? stock.data?.[l.inventory_item_id] : undefined;
                return (
                  <div key={l.key} className={cn("rounded-xl bg-canvas/70 p-3 ring-1 ring-inset", err ? "ring-rose-300" : "ring-line")}>
                    <div className="grid gap-2 sm:grid-cols-[130px_minmax(0,1fr)]">
                      <Select aria-label="Line type" value={l.kind} onChange={(e) => setKind(l.key, e.target.value as InvoiceItemKind)} className="h-8 text-[13px]">
                        {(["service", "package", "product", "other"] as InvoiceItemKind[]).map((k) => (
                          <option key={k} value={k}>
                            {KIND_LABEL[k]}
                          </option>
                        ))}
                      </Select>
                      {l.kind === "other" ? (
                        <Input aria-label="Description" value={l.description} maxLength={300} placeholder="Description (e.g. Dressing material)" onChange={(e) => update(l.key, { description: e.target.value })} className="h-8 text-[13px]" />
                      ) : (
                        <Select
                          aria-label={`Choose ${KIND_LABEL[l.kind].toLowerCase()}`}
                          value={(l.kind === "service" ? l.service_id : l.kind === "package" ? l.package_id : l.inventory_item_id) ?? ""}
                          onChange={(e) => pickCatalogue(l, e.target.value)}
                          className="h-8 text-[13px]"
                        >
                          <option value="">Choose {KIND_LABEL[l.kind].toLowerCase()}…</option>
                          {l.kind === "service" &&
                            (services.data ?? []).map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                                {s.default_price != null ? ` · ${money(s.default_price)}` : " · no price set"}
                              </option>
                            ))}
                          {l.kind === "package" &&
                            (packages.data ?? []).map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} · {p.sessions_count} sessions · {money(p.price)}
                              </option>
                            ))}
                          {l.kind === "product" &&
                            (products.data ?? []).map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.sku}) · {money(p.sale_price)}
                              </option>
                            ))}
                        </Select>
                      )}
                    </div>
                    {l.kind !== "other" && (l.service_id || l.package_id || l.inventory_item_id) && (
                      <Input aria-label="Description on invoice" value={l.description} maxLength={300} onChange={(e) => update(l.key, { description: e.target.value })} className="mt-2 h-8 text-[13px]" />
                    )}
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[90px_120px_110px_100px_minmax(0,1fr)_32px] sm:items-end">
                      <NumField label="Qty" value={l.qty} step="1" min={0.01} disabled={l.kind === "package"} onChange={(v) => update(l.key, { qty: v })} />
                      <NumField label="Unit price ₹" value={l.unit_price} step="0.01" min={0} onChange={(v) => update(l.key, { unit_price: v })} />
                      <NumField label="Discount ₹" value={l.discount} step="0.01" min={0} onChange={(v) => update(l.key, { discount: v })} />
                      <label className="flex flex-col gap-1 text-[11.5px] font-medium text-ink-500">
                        GST
                        <Select value={String(l.gst_rate)} onChange={(e) => update(l.key, { gst_rate: Number(e.target.value) })} className="h-8 text-[13px]">
                          {GST_RATES.map((r) => (
                            <option key={r} value={r}>
                              {r}%
                            </option>
                          ))}
                        </Select>
                      </label>
                      <div className="col-span-2 text-right sm:col-span-1">
                        <p className="text-[11.5px] text-ink-400">
                          Taxable {money(m.net)}
                          {m.tax > 0 ? ` + GST ${money(m.tax)}` : ""}
                        </p>
                        <p className="text-[14px] font-semibold text-ink-900 tabular">{money(m.total)}</p>
                      </div>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        icon={Trash2}
                        aria-label="Remove line"
                        className="hidden sm:inline-flex"
                        disabled={lines.length === 1}
                        onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                      />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                        {err && <span className="font-medium text-rose-600">{err}</span>}
                        {l.kind === "package" && <span className="text-ink-500">Assigned to the patient (sessions tracked) when the invoice is issued.</span>}
                        {avail !== undefined && (
                          <Badge size="sm" tone={avail >= l.qty ? "sage" : "rose"}>
                            {fmtQty(avail)} in stock
                          </Badge>
                        )}
                      </div>
                      <Button size="xs" variant="ghost" icon={Trash2} className="sm:hidden" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                        Remove
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_300px]">
            <div className="space-y-4">
              <Field label="Invoice discount" optional hint="Spread across the lines in proportion to their value, before GST.">
                <div className="flex gap-2">
                  <Input type="number" min={0} step="0.01" inputMode="decimal" placeholder="Amount in ₹" value={invDiscount} onChange={(e) => setInvDiscount(e.target.value)} />
                  <Button variant="secondary" onClick={applyInvoiceDiscount} disabled={!(Number(invDiscount) > 0)}>
                    Apply
                  </Button>
                </div>
              </Field>
              <Field label="Notes on invoice" optional>
                {(id) => <Textarea id={id} rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Shown on the printed invoice" />}
              </Field>
            </div>
            <dl className="h-fit space-y-1.5 rounded-xl bg-canvas p-4 text-[13px] ring-1 ring-line">
              <TotalRow label="Subtotal" value={money(totals.subtotal)} />
              <TotalRow label="Discount" value={totals.discount ? `− ${money(totals.discount)}` : money(0)} />
              <TotalRow label="Taxable value" value={money(round2(totals.subtotal - totals.discount))} />
              <TotalRow label="GST" value={money(totals.tax)} />
              <div className="flex items-baseline justify-between border-t border-line pt-2">
                <dt className="font-semibold text-ink-900">Total</dt>
                <dd className="text-[17px] font-semibold tracking-[-0.02em] text-ink-950 tabular">{money(totals.total)}</dd>
              </div>
            </dl>
          </div>

          {issueError && (
            <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-rose-50 px-3.5 py-2.5 text-[12.5px] font-medium text-rose-700 ring-1 ring-rose-200">
              <AlertTriangle size={15} className="mt-px shrink-0" />
              <span>
                {issueError} The invoice was not issued and is still a draft. Receive stock in Inventory or change the quantity, then issue again.
              </span>
            </div>
          )}
          {shortItems.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl bg-rose-50 px-3.5 py-2.5 text-[12.5px] text-rose-700 ring-1 ring-rose-200">
              <AlertTriangle size={15} className="mt-px shrink-0" /> Not enough unexpired stock for{" "}
              {shortItems.map(([id]) => products.data?.find((p) => p.id === id)?.name ?? "a product").join(", ")}. Receive stock in Inventory before issuing.
            </div>
          )}
          <p className="flex items-start gap-2 text-[12px] text-ink-500">
            <Info size={13} className="mt-0.5 shrink-0" /> Prices are GST-exclusive. Totals are recalculated by the server exactly as shown here.
          </p>
        </div>
      </SlideOver>

      <Modal
        open={confirmIssue}
        onClose={() => !issue.isPending && setConfirmIssue(false)}
        size="sm"
        title="Issue this invoice?"
        description="Issuing assigns the invoice number and locks it. Issued invoices can't be edited; corrections need a refund or void by an admin."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmIssue(false)} disabled={issue.isPending} data-autofocus>
              Keep editing
            </Button>
            <Button variant="primary" icon={Send} loading={issue.isPending} onClick={doIssue}>
              Issue {money(totals.total)}
            </Button>
          </>
        }
      >
        <ul className="space-y-1 text-[12.5px] text-ink-600">
          <li>
            Patient: <span className="font-medium text-ink-900">{patient?.full_name}</span>
          </li>
          <li>{lines.length === 1 ? "1 line" : `${lines.length} lines`}</li>
          {lines.some((l) => l.kind === "package") && <li>Packages will be assigned to the patient with their sessions.</li>}
          {lines.some((l) => l.kind === "product") && <li>Product stock will be deducted (earliest expiry first).</li>}
        </ul>
      </Modal>

      <Modal
        open={confirmDelete}
        onClose={() => !del.isPending && setConfirmDelete(false)}
        size="sm"
        title="Delete this draft?"
        description="The draft and its lines will be removed. Drafts have no invoice number, so nothing is lost from the books."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)} data-autofocus>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={del.isPending}
              onClick={() =>
                draft &&
                del.mutate(draft.id, {
                  onSuccess: () => {
                    setConfirmDelete(false);
                    toast({ title: "Draft deleted" });
                    onClose();
                  },
                  onError: (e) => {
                    setConfirmDelete(false);
                    toast({ tone: "error", title: dbError(e) });
                  },
                })
              }
            >
              Delete draft
            </Button>
          </>
        }
      >
        {null}
      </Modal>
    </>
  );
}

function NumField({ label, value, onChange, step, min, disabled }: { label: string; value: number; onChange: (v: number) => void; step: string; min: number; disabled?: boolean }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    if (Number(text) !== value) setText(String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <label className="flex flex-col gap-1 text-[11.5px] font-medium text-ink-500">
      {label}
      <Input
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        disabled={disabled}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          onChange(e.target.value === "" || !isFinite(n) ? 0 : round2(n));
        }}
        className="h-8 text-right text-[13px] tabular"
      />
    </label>
  );
}

function TotalRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-ink-500">{label}</dt>
      <dd className="text-ink-800 tabular">{value}</dd>
    </div>
  );
}
