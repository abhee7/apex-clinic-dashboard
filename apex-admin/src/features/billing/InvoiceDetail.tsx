import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Ban, CalendarClock, MessageCircle, Package, Pencil, Printer, Receipt, RotateCcw, UserRound, Wallet } from "lucide-react";
import { Badge, Button, EmptyState, FloatingMenu, SlideOver, Skeleton, useToast, type FloatingMenuEntry } from "@/components/ui";
import { balanceOf, useClinicLetterhead, useStaffNames, type InvoiceFull, type Payment } from "@/data/api/billing";
import { useSendMessage, type SendMessageResult } from "@/features/notifications/useSendMessage";
import { ManualSendDialog } from "@/features/notifications/ManualSendDialog";
import { useAuth } from "@/auth";
import { can } from "@/lib/permissions";
import { InvoiceDocument, InvoicePrintRoot } from "./InvoiceDocument";
import { RecordPaymentModal, RefundModal, VoidInvoiceModal } from "./PaymentModals";
import { INVOICE_STATUS_LABEL, INVOICE_STATUS_TONE, METHOD_ICON, METHOD_LABEL, amountText, dbError, formatDateTime, money } from "./format";

/** Issued (or read-only draft) invoice: printable sheet, payments, refunds, void, receipts. */
export function InvoiceDetail({
  open,
  invoice,
  loading,
  onClose,
  onEdit,
}: {
  open: boolean;
  invoice: InvoiceFull | null | undefined;
  loading: boolean;
  onClose: () => void;
  onEdit?: () => void;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const { role } = useAuth();
  const canWrite = can(role, "invoice.write");
  const isAdmin = can(role, "invoice.voidRefund");
  const clinic = useClinicLetterhead();
  const staff = useStaffNames();
  const send = useSendMessage();

  const [paying, setPaying] = useState<InvoiceFull | null>(null);
  const [refunding, setRefunding] = useState<Payment | null>(null);
  const [voiding, setVoiding] = useState<InvoiceFull | null>(null);
  const [manual, setManual] = useState<SendMessageResult | null>(null);

  const inv = invoice ?? null;
  const balance = inv ? balanceOf(inv) : 0;
  const net = inv ? Number(inv.amount_paid) - Number(inv.amount_refunded) : 0;

  const sendReceipt = (p: Payment) => {
    if (!inv) return;
    send.mutate(
      { templateKey: "payment_receipt", patientId: inv.patient_id, variables: { amount: amountText(Number(p.amount)), invoice_no: inv.invoice_no ?? "" } },
      {
        onSuccess: (r) => {
          if (r.manual) setManual(r);
          else toast({ title: "Receipt sent on WhatsApp", description: `${money(p.amount)} · ${inv.invoice_no}` });
        },
        onError: (e) => toast({ tone: "error", title: dbError(e) }),
      },
    );
  };
  const lastPayment = inv?.payments.length ? inv.payments[inv.payments.length - 1] : null;

  const paymentMenu = (p: Payment): FloatingMenuEntry[] => {
    const refunded = inv!.refunds.filter((r) => r.payment_id === p.id).reduce((t, r) => t + Number(r.amount), 0);
    const items: FloatingMenuEntry[] = [{ label: "Send receipt", icon: MessageCircle, onClick: () => sendReceipt(p) }];
    if (isAdmin && Number(p.amount) - refunded > 0.001 && inv!.status !== "void") items.push({ label: "Refund…", icon: RotateCcw, onClick: () => setRefunding(p), danger: true, divider: true });
    return items;
  };

  return (
    <>
      <SlideOver
        open={open}
        onClose={onClose}
        width={880}
        label="Invoice"
        header={
          inv ? (
            <div className="min-w-0">
              <p className="text-[11.5px] font-medium text-ink-400">Invoice</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <h2 className="font-mono text-[16px] font-semibold text-ink-900">{inv.invoice_no ?? "Draft"}</h2>
                <Badge tone={INVOICE_STATUS_TONE[inv.status]} dot>
                  {INVOICE_STATUS_LABEL[inv.status]}
                </Badge>
              </div>
              <p className="mt-0.5 truncate text-[12.5px] text-ink-500">
                {inv.patient?.full_name} · {money(inv.total)}
                {balance > 0 ? ` · ${money(balance)} due` : ""}
              </p>
            </div>
          ) : (
            <Skeleton className="h-10 w-48" />
          )
        }
        footer={
          inv && (
            <>
              <Button variant="secondary" icon={Printer} onClick={() => window.print()}>
                Print
              </Button>
              {lastPayment && (
                <Button variant="secondary" icon={MessageCircle} loading={send.isPending} onClick={() => sendReceipt(lastPayment)}>
                  Send receipt
                </Button>
              )}
              <div className="ml-auto flex flex-wrap gap-2">
                {inv.status === "draft" && canWrite && onEdit && (
                  <Button variant="primary" icon={Pencil} onClick={onEdit}>
                    Edit draft
                  </Button>
                )}
                {isAdmin && inv.status !== "void" && (inv.status === "draft" || net <= 0) && (
                  <Button variant="ghost" icon={Ban} className="text-rose-600 hover:bg-rose-50" onClick={() => setVoiding(inv)}>
                    Void
                  </Button>
                )}
                {canWrite && balance > 0 && (
                  <Button variant="primary" icon={Wallet} onClick={() => setPaying(inv)}>
                    Record payment
                  </Button>
                )}
              </div>
            </>
          )
        }
      >
        {loading && !inv ? (
          <div className="space-y-3 p-6">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : !inv ? (
          <EmptyState icon={Receipt} title="Invoice not found" description="It may have been deleted, or you may not have access." />
        ) : (
          <div className="space-y-5 px-4 py-5 sm:px-6">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" icon={UserRound} onClick={() => navigate(`/patients?id=${inv.patient_id}&tab=billing`)}>
                Patient profile
              </Button>
              {inv.appointment && (
                <Button size="sm" variant="ghost" icon={CalendarClock} onClick={() => navigate(`/appointments?id=${inv.appointment!.id}`)}>
                  {inv.appointment.appt_no}
                </Button>
              )}
              {inv.packages.map((p) => (
                <Button key={p.id} size="sm" variant="ghost" icon={Package} onClick={() => navigate(`/packages?id=${p.id}`)}>
                  Package ({p.status})
                </Button>
              ))}
            </div>

            <div className="rounded-[18px] bg-muted p-2 sm:p-4">
              <InvoiceDocument inv={inv} clinic={clinic.data ?? null} staffNames={staff.data} />
            </div>

            {inv.status !== "draft" && (
              <section>
                <h3 className="mb-2 text-[13.5px] font-semibold text-ink-900">Payments</h3>
                {inv.payments.length === 0 ? (
                  <p className="rounded-xl bg-canvas px-4 py-3 text-[12.5px] text-ink-500 ring-1 ring-line">No payments yet.</p>
                ) : (
                  <ul className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
                    {inv.payments.map((p) => {
                      const Icon = METHOD_ICON[p.method];
                      const refunded = inv.refunds.filter((r) => r.payment_id === p.id).reduce((t, r) => t + Number(r.amount), 0);
                      return (
                        <li key={p.id} className="flex items-center gap-3 bg-white px-4 py-3">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted text-ink-600">
                            <Icon size={15} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-medium text-ink-900">
                              {money(p.amount)} · {METHOD_LABEL[p.method]}
                              {refunded > 0 && <span className="ml-2 text-[12px] font-normal text-violet-700">{money(refunded)} refunded</span>}
                            </p>
                            <p className="truncate text-[12px] text-ink-500">
                              {formatDateTime(p.received_at)}
                              {p.reference ? ` · Ref ${p.reference}` : ""}
                              {p.received_by && staff.data?.[p.received_by] ? ` · by ${staff.data[p.received_by]}` : ""}
                            </p>
                          </div>
                          <FloatingMenu label="Payment actions" entries={paymentMenu(p)} overlay width={190} />
                        </li>
                      );
                    })}
                  </ul>
                )}
                {inv.refunds.length > 0 && (
                  <>
                    <h3 className="mb-2 mt-5 text-[13.5px] font-semibold text-ink-900">Refunds</h3>
                    <ul className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
                      {inv.refunds.map((r) => (
                        <li key={r.id} className="bg-white px-4 py-3">
                          <p className="text-[13px] font-medium text-ink-900">
                            {money(r.amount)} · {METHOD_LABEL[r.method]}
                          </p>
                          <p className="text-[12px] text-ink-500">
                            {formatDateTime(r.created_at)}
                            {r.approved_by && staff.data?.[r.approved_by] ? ` · by ${staff.data[r.approved_by]}` : ""} · {r.reason}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            )}
          </div>
        )}
      </SlideOver>

      {inv && <InvoicePrintRoot inv={inv} clinic={clinic.data ?? null} staffNames={staff.data} />}
      <RecordPaymentModal
        invoice={paying}
        onClose={() => setPaying(null)}
        onRecorded={(p) =>
          toast({
            title: "Send the patient a receipt?",
            action: { label: "Send receipt", onClick: () => sendReceipt(p) },
          })
        }
      />
      <RefundModal invoice={inv} payment={refunding} onClose={() => setRefunding(null)} />
      <VoidInvoiceModal invoice={voiding} onClose={() => setVoiding(null)} />
      <ManualSendDialog result={manual} onClose={() => setManual(null)} />
    </>
  );
}
