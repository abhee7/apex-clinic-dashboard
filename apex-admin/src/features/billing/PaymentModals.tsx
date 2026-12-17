import { useEffect, useId, useState } from "react";
import { Ban, RotateCcw, Wallet } from "lucide-react";
import { Button, Field, Input, Modal, Select, Textarea, useToast } from "@/components/ui";
import { balanceOf, useRecordPayment, useRefundPayment, useVoidInvoice, type InvoiceFull, type Payment } from "@/data/api/billing";
import type { PaymentMethod } from "@/data/db";
import { MethodPicker } from "./MethodPicker";
import { METHODS, METHOD_LABEL, dbError, formatDateTime, fromLocalInput, money, round2, toLocalInput } from "./format";

export function RecordPaymentModal({
  invoice,
  onClose,
  onRecorded,
}: {
  invoice: InvoiceFull | null;
  onClose: () => void;
  onRecorded?: (p: Payment) => void;
}) {
  const toast = useToast();
  const record = useRecordPayment();
  const labelId = useId();
  const balance = invoice ? balanceOf(invoice) : 0;
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("upi");
  const [reference, setReference] = useState("");
  const [when, setWhen] = useState(toLocalInput());
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (invoice) {
      setAmount(balance.toFixed(2));
      setMethod("upi");
      setReference("");
      setWhen(toLocalInput());
      setTouched(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice?.id]);

  const amt = round2(Number(amount));
  const amountError = !(amt > 0) ? "Enter the amount received" : amt > balance + 0.001 ? `Can't exceed the balance of ${money(balance)}` : undefined;
  const whenISO = when ? fromLocalInput(when) : null;
  const whenError = !when ? "Choose when it was received" : whenISO && Date.parse(whenISO) > Date.now() + 5 * 60_000 ? "Can't be in the future" : undefined;

  const submit = () => {
    setTouched(true);
    if (!invoice || amountError || whenError) return;
    record.mutate(
      { invoiceId: invoice.id, amount: amt, method, reference: reference.trim() || null, receivedAt: whenISO },
      {
        onSuccess: (p) => {
          toast({ title: `${money(amt)} received`, description: `${METHOD_LABEL[method]} · ${invoice.invoice_no}` });
          onRecorded?.(p);
          onClose();
        },
        onError: (e) => toast({ tone: "error", title: dbError(e) }),
      },
    );
  };

  return (
    <Modal
      open={!!invoice}
      onClose={() => !record.isPending && onClose()}
      title="Record payment"
      description={invoice ? `${invoice.invoice_no} · ${invoice.patient?.full_name ?? ""} · balance ${money(balance)}` : undefined}
      icon={
        <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100">
          <Wallet size={16} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={record.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon={Wallet} loading={record.isPending} onClick={submit}>
            Record {amt > 0 ? money(amt) : "payment"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Amount received (₹)" required error={touched ? amountError : undefined} hint={`Balance due ${money(balance)}. Part payments are fine.`}>
          {(id) => <Input id={id} type="number" inputMode="decimal" min={0.01} step="0.01" value={amount} invalid={touched && !!amountError} onChange={(e) => setAmount(e.target.value)} data-autofocus />}
        </Field>
        <div className="flex flex-col gap-1.5">
          <span id={labelId} className="text-[12.5px] font-medium text-ink-700">
            Method <span className="text-rose-500">*</span>
          </span>
          <MethodPicker value={method} onChange={setMethod} labelledBy={labelId} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Reference" optional hint={method === "cash" ? "Receipt book no., if any" : "UPI / card / bank transaction ID"}>
            {(id) => <Input id={id} maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} />}
          </Field>
          <Field label="Received at" required error={touched ? whenError : undefined}>
            {(id) => <Input id={id} type="datetime-local" value={when} max={toLocalInput()} onChange={(e) => setWhen(e.target.value)} />}
          </Field>
        </div>
      </div>
    </Modal>
  );
}

export function RefundModal({ invoice, payment, onClose }: { invoice: InvoiceFull | null; payment: Payment | null; onClose: () => void }) {
  const toast = useToast();
  const refund = useRefundPayment();
  const already = invoice && payment ? invoice.refunds.filter((r) => r.payment_id === payment.id).reduce((t, r) => t + Number(r.amount), 0) : 0;
  const refundable = payment ? round2(Number(payment.amount) - already) : 0;
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("upi");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (payment) {
      setAmount(refundable.toFixed(2));
      setMethod(payment.method);
      setReason("");
      setTouched(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment?.id]);

  const amt = round2(Number(amount));
  const amountError = !(amt > 0) ? "Enter the refund amount" : amt > refundable + 0.001 ? `Can't exceed ${money(refundable)}` : undefined;
  const reasonError = !reason.trim() ? "A reason is required for the audit trail" : undefined;

  const submit = () => {
    setTouched(true);
    if (!payment || amountError || reasonError) return;
    refund.mutate(
      { paymentId: payment.id, amount: amt, method, reason: reason.trim() },
      {
        onSuccess: () => {
          toast({ title: `${money(amt)} refunded`, description: `${METHOD_LABEL[method]} · ${invoice?.invoice_no ?? ""}` });
          onClose();
        },
        onError: (e) => toast({ tone: "error", title: dbError(e) }),
      },
    );
  };

  return (
    <Modal
      open={!!payment}
      onClose={() => !refund.isPending && onClose()}
      size="sm"
      title="Refund payment"
      description={payment ? `${money(payment.amount)} by ${METHOD_LABEL[payment.method]} on ${formatDateTime(payment.received_at)}. Refunds are permanent and recorded in the audit log.` : undefined}
      icon={
        <span className="grid h-9 w-9 place-items-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-100">
          <RotateCcw size={16} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={refund.isPending} data-autofocus>
            Cancel
          </Button>
          <Button variant="danger" icon={RotateCcw} loading={refund.isPending} onClick={submit}>
            Refund {amt > 0 ? money(amt) : ""}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Amount (₹)" required error={touched ? amountError : undefined} hint={`Refundable on this payment: ${money(refundable)}`}>
          {(id) => <Input id={id} type="number" inputMode="decimal" min={0.01} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />}
        </Field>
        <Field label="Refund method" required>
          {(id) => (
            <Select id={id} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABEL[m]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Reason" required error={touched ? reasonError : undefined}>
          {(id) => <Textarea id={id} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Procedure cancelled by patient" />}
        </Field>
      </div>
    </Modal>
  );
}

export function VoidInvoiceModal({ invoice, onClose }: { invoice: InvoiceFull | null; onClose: () => void }) {
  const toast = useToast();
  const voidInv = useVoidInvoice();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    setReason("");
    setTouched(false);
  }, [invoice?.id]);
  const net = invoice ? round2(Number(invoice.amount_paid) - Number(invoice.amount_refunded)) : 0;
  const submit = () => {
    setTouched(true);
    if (!invoice || !reason.trim() || net > 0) return;
    voidInv.mutate(
      { invoiceId: invoice.id, reason: reason.trim() },
      {
        onSuccess: () => {
          toast({ title: `${invoice.invoice_no ?? "Draft"} voided` });
          onClose();
        },
        onError: (e) => toast({ tone: "error", title: dbError(e) }),
      },
    );
  };
  return (
    <Modal
      open={!!invoice}
      onClose={() => !voidInv.isPending && onClose()}
      size="sm"
      title="Void this invoice?"
      description="A void invoice keeps its number for the books but no longer counts as billed. Products sold on it are returned to stock, and packages sold on it are cancelled (no further sessions can be used). This can't be undone."
      icon={
        <span className="grid h-9 w-9 place-items-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-100">
          <Ban size={16} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={voidInv.isPending} data-autofocus>
            Cancel
          </Button>
          <Button variant="danger" icon={Ban} loading={voidInv.isPending} disabled={net > 0} onClick={submit}>
            Void invoice
          </Button>
        </>
      }
    >
      {net > 0 ? (
        <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[12.5px] text-amber-800 ring-1 ring-amber-200">
          {money(net)} has been collected on this invoice. Refund the payments first, then void it.
        </p>
      ) : (
        <Field label="Reason" required error={touched && !reason.trim() ? "A reason is required" : undefined}>
          {(id) => <Textarea id={id} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Raised against the wrong patient" />}
        </Field>
      )}
    </Modal>
  );
}
