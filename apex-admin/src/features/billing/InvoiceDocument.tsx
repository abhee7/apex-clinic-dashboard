import { createPortal } from "react-dom";
import type { ClinicLetterhead, InvoiceFull } from "@/data/api/billing";
import { balanceOf } from "@/data/api/billing";
import { cn, formatDate, formatPhone } from "@/lib/utils";
import { INVOICE_STATUS_LABEL, KIND_LABEL, METHOD_LABEL, formatDateTime, lineMaths, money, qty, round2 } from "./format";

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function twoDigits(n: number) {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}
function threeDigits(n: number) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? twoDigits(r) : ""].filter(Boolean).join(" ");
}
/** Indian-system amount in words: "Rupees One Lakh Twenty Thousand and Fifty Paise Only". */
export function amountInWords(v: number) {
  const rupees = Math.floor(v);
  const paise = Math.round((v - rupees) * 100);
  const parts: string[] = [];
  const crore = Math.floor(rupees / 1_00_00_000);
  const lakh = Math.floor((rupees % 1_00_00_000) / 1_00_000);
  const thousand = Math.floor((rupees % 1_00_000) / 1000);
  const rest = rupees % 1000;
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest) parts.push(threeDigits(rest));
  const r = parts.length ? parts.join(" ") : "Zero";
  return `Rupees ${r}${paise ? ` and ${twoDigits(paise)} Paise` : ""} Only`;
}

const STAMP: Partial<Record<InvoiceFull["status"], { label: string; cls: string }>> = {
  paid: { label: "Paid", cls: "text-brand-700 border-brand-600/70" },
  partially_paid: { label: "Part paid", cls: "text-champagne-600 border-champagne-500/70" },
  issued: { label: "Due", cls: "text-amber-700 border-amber-600/60" },
  refunded: { label: "Refunded", cls: "text-violet-700 border-violet-500/60" },
  void: { label: "Void", cls: "text-rose-600 border-rose-500/70" },
  draft: { label: "Draft", cls: "text-ink-500 border-ink-400/70" },
};

/** GST-ready invoice sheet on the clinic letterhead. Rendered in the detail panel and the print root. */
export function InvoiceDocument({ inv, clinic, staffNames }: { inv: InvoiceFull; clinic: ClinicLetterhead | null; staffNames?: Record<string, string> }) {
  const stamp = STAMP[inv.status];
  const balance = balanceOf(inv);
  const taxable = round2(Number(inv.subtotal) - Number(inv.discount));
  // GST summary by rate; intra-state supply split equally into CGST + SGST.
  const byRate = new Map<number, { taxable: number; tax: number }>();
  for (const it of inv.items) {
    const r = Number(it.gst_rate);
    const cur = byRate.get(r) ?? { taxable: 0, tax: 0 };
    cur.taxable = round2(cur.taxable + Number(it.line_total));
    cur.tax = round2(cur.tax + Number(it.tax_amount));
    byRate.set(r, cur);
  }
  const gstRows = [...byRate.entries()].filter(([r]) => r > 0).sort((a, b) => a[0] - b[0]);
  const title = clinic?.gstin ? "Tax invoice" : "Invoice";

  return (
    <article className="invoice-sheet relative overflow-hidden rounded-2xl bg-white text-ink-800 ring-1 ring-line">
      <div className="h-[3px] bg-gradient-to-r from-champagne-200 via-champagne-400 to-champagne-200" />
      <div className="px-6 pb-7 pt-6 sm:px-9 sm:pt-8">
        <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="font-display text-[24px] font-[500] leading-tight tracking-[-0.02em] text-ink-950">{clinic?.name || "Clinic"}</h2>
            {clinic?.legal_name && clinic.legal_name !== clinic.name && <p className="mt-0.5 text-[12px] text-ink-500">{clinic.legal_name}</p>}
            <p className="mt-2 max-w-[340px] whitespace-pre-line text-[12px] leading-relaxed text-ink-500">
              {[clinic?.address, [clinic?.phone, clinic?.email].filter(Boolean).join(" · ")].filter(Boolean).join("\n")}
            </p>
            {clinic?.gstin && (
              <p className="mt-1.5 text-[11.5px] text-ink-500">
                GSTIN <span className="font-mono text-ink-700">{clinic.gstin}</span>
              </p>
            )}
          </div>
          <div className="sm:text-right">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-ink-400">{title}</p>
            <p className="mt-1.5 font-mono text-[15px] font-semibold text-ink-900">{inv.invoice_no ?? "Draft (not numbered)"}</p>
            <p className="mt-1 text-[12px] text-ink-500">{inv.issue_date ? `Dated ${formatDate(inv.issue_date)}` : `Created ${formatDate(inv.created_at)}`}</p>
          </div>
        </header>

        <div className="my-6 h-px bg-gradient-to-r from-transparent via-champagne-300 to-transparent" />

        <section className="grid gap-5 sm:grid-cols-2">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-ink-400">Billed to</p>
            <p className="mt-1.5 text-[14px] font-semibold text-ink-900">{inv.patient?.full_name ?? "—"}</p>
            {inv.patient && (
              <p className="mt-0.5 text-[12px] leading-relaxed text-ink-500">
                {formatPhone(inv.patient.phone_e164)}
                {inv.patient.email ? ` · ${inv.patient.email}` : ""}
                {inv.patient.address_city ? ` · ${inv.patient.address_city}` : ""}
                <br />
                Patient no. <span className="font-mono">{inv.patient.patient_no}</span>
              </p>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px] sm:justify-self-end sm:text-right">
            <dt className="text-ink-400">Status</dt>
            <dd className="font-medium text-ink-800">{INVOICE_STATUS_LABEL[inv.status]}</dd>
            {inv.appointment && (
              <>
                <dt className="text-ink-400">Appointment</dt>
                <dd className="font-mono font-medium text-ink-800">{inv.appointment.appt_no}</dd>
              </>
            )}
            {clinic?.gstin && (
              <>
                <dt className="text-ink-400">Place of supply</dt>
                <dd className="font-medium text-ink-800">Intra-state</dd>
              </>
            )}
          </dl>
        </section>

        <section className="mt-7 overflow-x-auto">
          <table className="w-full min-w-[560px] text-[12.5px]">
            <thead>
              <tr className="border-b border-champagne-200 text-left text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-400">
                <th className="pb-2 pr-2">#</th>
                <th className="pb-2 pr-3">Description</th>
                <th className="pb-2 pr-3 text-right">Qty</th>
                <th className="pb-2 pr-3 text-right">Rate</th>
                <th className="pb-2 pr-3 text-right">Disc.</th>
                <th className="pb-2 pr-3 text-right">Taxable</th>
                <th className="pb-2 pr-3 text-right">GST</th>
                <th className="pb-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {inv.items.map((it, i) => {
                const m = lineMaths({ qty: Number(it.qty), unit_price: Number(it.unit_price), discount: Number(it.discount), gst_rate: Number(it.gst_rate) });
                return (
                  <tr key={it.id} className="border-b border-line align-top">
                    <td className="py-2.5 pr-2 text-ink-400 tabular">{i + 1}</td>
                    <td className="py-2.5 pr-3">
                      <span className="block font-medium text-ink-900">{it.description}</span>
                      <span className="text-[11px] text-ink-400">{KIND_LABEL[it.kind]}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular">{qty(it.qty)}</td>
                    <td className="py-2.5 pr-3 text-right tabular">{money(it.unit_price)}</td>
                    <td className="py-2.5 pr-3 text-right tabular">{Number(it.discount) ? money(it.discount) : "—"}</td>
                    <td className="py-2.5 pr-3 text-right tabular">{money(it.line_total)}</td>
                    <td className="py-2.5 pr-3 text-right tabular">
                      {Number(it.gst_rate) ? (
                        <>
                          {money(it.tax_amount)}
                          <span className="block text-[10.5px] text-ink-400">{Number(it.gst_rate)}%</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-2.5 text-right font-medium text-ink-900 tabular">{money(m.total)}</td>
                  </tr>
                );
              })}
              {inv.items.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-ink-400">
                    No lines yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        <section className="mt-5 flex flex-col-reverse items-stretch gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-4 sm:max-w-[300px]">
            {gstRows.length > 0 && (
              <table className="w-full text-[11.5px]">
                <thead>
                  <tr className="text-left text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-400">
                    <th className="pb-1">GST</th>
                    <th className="pb-1 text-right">Taxable</th>
                    <th className="pb-1 text-right">CGST</th>
                    <th className="pb-1 text-right">SGST</th>
                  </tr>
                </thead>
                <tbody>
                  {gstRows.map(([rate, v]) => {
                    const cgst = round2(v.tax / 2);
                    return (
                      <tr key={rate} className="border-t border-line">
                        <td className="py-1">{rate}%</td>
                        <td className="py-1 text-right tabular">{money(v.taxable)}</td>
                        <td className="py-1 text-right tabular">{money(cgst)}</td>
                        <td className="py-1 text-right tabular">{money(round2(v.tax - cgst))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {stamp && (
              <span
                className={cn("inline-block -rotate-[8deg] rounded-lg border-[2.5px] border-double px-4 py-1.5 font-display text-[20px] font-[600] uppercase tracking-[0.14em] opacity-80", stamp.cls)}
                aria-label={`Status: ${INVOICE_STATUS_LABEL[inv.status]}`}
              >
                {stamp.label}
              </span>
            )}
          </div>
          <dl className="w-full space-y-1.5 text-[13px] sm:w-72">
            <Row label="Subtotal" value={money(inv.subtotal)} />
            {Number(inv.discount) > 0 && <Row label="Discount" value={`− ${money(inv.discount)}`} />}
            <Row label="Taxable value" value={money(taxable)} />
            {Number(inv.tax_total) > 0 && <Row label="GST" value={money(inv.tax_total)} />}
            <div className="flex items-baseline justify-between border-t border-champagne-200 pt-2">
              <dt className="font-semibold text-ink-900">Total</dt>
              <dd className="text-[16px] font-semibold tracking-[-0.02em] text-ink-950 tabular">{money(inv.total)}</dd>
            </div>
            {Number(inv.amount_paid) > 0 && <Row label="Paid" value={`− ${money(inv.amount_paid)}`} />}
            {Number(inv.amount_refunded) > 0 && <Row label="Refunded" value={money(inv.amount_refunded)} />}
            {inv.status !== "draft" && inv.status !== "void" && (
              <div className="flex items-baseline justify-between border-t border-line pt-2">
                <dt className="font-semibold text-ink-900">Balance due</dt>
                <dd className="text-[15px] font-semibold text-ink-950 tabular">{money(balance)}</dd>
              </div>
            )}
            <p className="pt-1 text-right text-[11px] italic text-ink-400">{amountInWords(Number(inv.total))}</p>
          </dl>
        </section>

        {inv.payments.length > 0 && (
          <section className="mt-6">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-ink-400">Payments received</p>
            <ul className="mt-1.5 space-y-1 text-[12px] text-ink-600">
              {inv.payments.map((p) => (
                <li key={p.id} className="flex justify-between gap-3">
                  <span>
                    {formatDateTime(p.received_at)} · {METHOD_LABEL[p.method]}
                    {p.reference ? ` · Ref ${p.reference}` : ""}
                    {p.received_by && staffNames?.[p.received_by] ? ` · ${staffNames[p.received_by]}` : ""}
                  </span>
                  <span className="tabular">{money(p.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {inv.status === "void" && inv.void_reason && <p className="mt-5 rounded-lg bg-rose-50 px-3 py-2 text-[12px] text-rose-700">Voided: {inv.void_reason}</p>}
        {inv.notes && <p className="mt-5 whitespace-pre-line text-[12px] text-ink-600">{inv.notes}</p>}

        <footer className="mt-8 border-t border-line pt-5 text-center">
          {clinic?.invoice_footer ? (
            <p className="whitespace-pre-line text-[12px] text-ink-600">{clinic.invoice_footer}</p>
          ) : (
            <p className="font-display text-[15px] italic text-ink-800">Thank you for choosing {clinic?.name || "us"}.</p>
          )}
          <p className="mt-1 text-[11px] text-ink-400">This is a computer-generated invoice and does not require a signature.</p>
        </footer>
      </div>
    </article>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-ink-500">{label}</dt>
      <dd className="tabular">{value}</dd>
    </div>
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

/** Body-level copy of the sheet that is the only thing visible when printing. */
export function InvoicePrintRoot(props: { inv: InvoiceFull; clinic: ClinicLetterhead | null; staffNames?: Record<string, string> }) {
  return createPortal(
    <div className="apex-invoice-print" aria-hidden>
      <style>{PRINT_CSS}</style>
      <InvoiceDocument {...props} />
    </div>,
    document.body,
  );
}
