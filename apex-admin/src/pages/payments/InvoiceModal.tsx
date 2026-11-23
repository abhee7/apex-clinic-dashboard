import { createPortal } from "react-dom";
import { Printer, Receipt, Wallet } from "lucide-react";
import { useData } from "@/data/store";
import { outstandingOf, patientById } from "@/data/selectors";
import { Button, Modal, PaymentStatusBadge } from "@/components/ui";
import { cn, formatDate, formatINR, formatPhone } from "@/lib/utils";
import type { ClinicSettings, Patient, Payment, PaymentStatus } from "@/types";

const STAMP: Record<PaymentStatus, { label: string; cls: string }> = {
  Paid: { label: "Paid", cls: "text-brand-700 border-brand-600/70" },
  Partial: { label: "Part paid", cls: "text-champagne-600 border-champagne-500/70" },
  Pending: { label: "Due", cls: "text-amber-700 border-amber-600/60" },
  Refunded: { label: "Refunded", cls: "text-ink-500 border-ink-400/70" },
};

/** The invoice sheet itself. Rendered in the modal and (for printing) in a body-level print root. */
export function InvoiceDocument({ payment, patient, settings }: { payment: Payment; patient?: Patient; settings: ClinicSettings }) {
  const balance = outstandingOf(payment);
  const stamp = STAMP[payment.status];
  return (
    <article className="invoice-sheet relative overflow-hidden rounded-2xl bg-white text-ink-800 ring-1 ring-line">
      <div className="h-[3px] bg-gradient-to-r from-champagne-200 via-champagne-400 to-champagne-200" />
      <div className="px-6 pb-7 pt-6 sm:px-9 sm:pt-8">
        {/* Masthead */}
        <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-champagne-600">{settings.tagline}</p>
            <h2 className="mt-1.5 font-display text-[24px] font-[500] leading-tight tracking-[-0.02em] text-ink-950">{settings.clinicName}</h2>
            <p className="mt-2 max-w-[300px] text-[12px] leading-relaxed text-ink-500">
              {settings.address}, {settings.city}
              <br />
              {settings.phone} · {settings.email}
            </p>
            {settings.gstin && (
              <p className="mt-1.5 text-[11.5px] text-ink-500">
                GSTIN <span className="font-mono text-ink-700">{settings.gstin}</span>
              </p>
            )}
          </div>
          <div className="sm:text-right">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-ink-400">Invoice</p>
            <p className="mt-1.5 font-mono text-[15px] font-semibold text-ink-900">{payment.invoiceNo}</p>
            <p className="mt-1 text-[12px] text-ink-500">Dated {formatDate(payment.date)}</p>
          </div>
        </header>

        <div className="my-6 h-px bg-gradient-to-r from-transparent via-champagne-300 to-transparent" />

        {/* Parties */}
        <section className="grid gap-5 sm:grid-cols-2">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-ink-400">Billed to</p>
            <p className="mt-1.5 text-[14px] font-semibold text-ink-900">{payment.patientName}</p>
            {patient && (
              <p className="mt-0.5 text-[12px] leading-relaxed text-ink-500">
                {formatPhone(patient.phone)}
                {patient.email ? ` · ${patient.email}` : ""}
                <br />
                Patient ID <span className="font-mono">{patient.id}</span>
              </p>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[12px] sm:justify-self-end sm:text-right">
            <dt className="text-ink-400">Status</dt>
            <dd className="font-medium text-ink-800">{payment.status}</dd>
            <dt className="text-ink-400">Method</dt>
            <dd className="font-medium text-ink-800">{payment.method ?? "—"}</dd>
            <dt className="text-ink-400">Last payment</dt>
            <dd className="font-medium text-ink-800">{payment.paidAt ? formatDate(payment.paidAt) : "—"}</dd>
          </dl>
        </section>

        {/* Line items */}
        <section className="mt-7">
          <div className="grid grid-cols-[1fr_auto_auto] gap-x-6 border-b border-champagne-200 pb-2 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink-400">
            <span>Description</span>
            <span className="text-right">Qty</span>
            <span className="w-24 text-right">Amount</span>
          </div>
          <div className="grid grid-cols-[1fr_auto_auto] gap-x-6 border-b border-line py-3.5 text-[13px]">
            <span className="min-w-0">
              <span className="block font-medium text-ink-900">{payment.description}</span>
              <span className="mt-0.5 block text-[11.5px] text-ink-400">Dermatology services{payment.appointmentId ? ` · Ref ${payment.appointmentId}` : ""}</span>
            </span>
            <span className="text-right tabular">1</span>
            <span className="w-24 text-right font-medium text-ink-900 tabular">{formatINR(payment.amount)}</span>
          </div>
        </section>

        {/* Totals + stamp */}
        <section className="mt-5 flex flex-col-reverse items-stretch gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex justify-center sm:block sm:pl-2">
            <span
              className={cn(
                "inline-block -rotate-[8deg] rounded-lg border-[2.5px] border-double px-4 py-1.5 font-display text-[20px] font-[600] uppercase tracking-[0.14em] opacity-80",
                stamp.cls,
              )}
              aria-label={`Status: ${payment.status}`}
            >
              {stamp.label}
            </span>
          </div>
          <dl className="w-full space-y-2 text-[13px] sm:w-64">
            <div className="flex justify-between">
              <dt className="text-ink-500">Subtotal</dt>
              <dd className="tabular">{formatINR(payment.amount)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-500">{payment.status === "Refunded" ? "Refunded" : "Paid"}</dt>
              <dd className="tabular">{payment.status === "Refunded" ? formatINR(payment.paid) : `− ${formatINR(payment.paid)}`}</dd>
            </div>
            <div className="flex items-baseline justify-between border-t border-champagne-200 pt-2.5">
              <dt className="font-semibold text-ink-900">Balance due</dt>
              <dd className="text-[17px] font-semibold tracking-[-0.02em] text-ink-950 tabular">{formatINR(balance)}</dd>
            </div>
          </dl>
        </section>

        <footer className="mt-9 border-t border-line pt-5 text-center">
          <p className="font-display text-[15px] italic text-ink-800">Thank you for choosing {settings.clinicName}.</p>
          <p className="mt-1 text-[11.5px] text-ink-400">{settings.hours}</p>
          <p className="mt-0.5 text-[11px] text-ink-400">This is a computer-generated invoice and does not require a signature.</p>
        </footer>
      </div>
    </article>
  );
}

const PRINT_CSS = `
.apex-invoice-print { display: none; }
@media print {
  @page { size: A4; margin: 12mm; }
  html, body { background: #fff !important; overflow: visible !important; }
  body > *:not(.apex-invoice-print) { display: none !important; }
  .apex-invoice-print { display: block !important; }
  .apex-invoice-print .invoice-sheet { box-shadow: none !important; border-radius: 0 !important; }
  .apex-invoice-print * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`;

export function InvoiceModal({
  payment,
  onClose,
  onCollect,
}: {
  payment: Payment | null;
  onClose: () => void;
  onCollect?: (p: Payment) => void;
}) {
  const { db } = useData();
  const patient = payment ? patientById(db, payment.patientId) : undefined;
  const balance = payment ? outstandingOf(payment) : 0;
  return (
    <>
      <Modal
        open={Boolean(payment)}
        onClose={onClose}
        size="lg"
        title={payment ? payment.invoiceNo : "Invoice"}
        description={payment ? `${payment.patientName} · ${formatDate(payment.date)}` : undefined}
        icon={
          <span className="grid h-9 w-9 place-items-center rounded-full bg-champagne-50 text-champagne-600 ring-1 ring-champagne-200">
            <Receipt size={16} />
          </span>
        }
        footer={
          payment && (
            <>
              <span className="mr-auto">
                <PaymentStatusBadge status={payment.status} />
              </span>
              {onCollect && balance > 0 && (
                <Button variant="secondary" icon={Wallet} onClick={() => onCollect(payment)}>
                  Collect {formatINR(balance)}
                </Button>
              )}
              <Button variant="primary" icon={Printer} onClick={() => window.print()}>
                Print
              </Button>
            </>
          )
        }
      >
        {payment && (
          <div className="rounded-[18px] bg-muted p-2 sm:p-4">
            <InvoiceDocument payment={payment} patient={patient} settings={db.settings} />
          </div>
        )}
      </Modal>
      {payment &&
        createPortal(
          <div className="apex-invoice-print" aria-hidden>
            <style>{PRINT_CSS}</style>
            <InvoiceDocument payment={payment} patient={patient} settings={db.settings} />
          </div>,
          document.body,
        )}
    </>
  );
}
