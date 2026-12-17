import { useEffect, useMemo, useRef, type ChangeEvent } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CreditCard } from "lucide-react";
import { useData } from "@/data/store";
import { PatientSelect } from "@/features/appointments/PatientPicker";
import { appointmentById } from "@/data/selectors";
import { Button, Field, Input, Modal, PaymentStatusBadge, Select, useToast } from "@/components/ui";
import { cn, formatDate, formatINR } from "@/lib/utils";
import { PAYMENT_METHODS, SERVICE_PRICE, SERVICES, type ID, type Payment, type Service } from "@/types";
import { MethodPicker } from "./MethodPicker";
import { derivedStatus } from "./paymentStats";
import { byDateTime, isValidISODate, todayISO } from "@/lib/dates";

const wholeRupees = /^\d+$/;

const schema = z
  .object({
    patientId: z.string().min(1, "Choose a patient"),
    appointmentId: z.string(),
    description: z.string().trim().min(2, "Describe the service billed"),
    amount: z.string().trim().refine((v) => wholeRupees.test(v) && Number(v) > 0, "Enter the billed amount in rupees"),
    paid: z.string().trim().refine((v) => v === "" || wholeRupees.test(v), "Enter a whole rupee amount"),
    method: z.union([z.enum(PAYMENT_METHODS), z.literal("")]),
    date: z.string().refine(isValidISODate, "Pick a valid date"),
  })
  .superRefine((v, ctx) => {
    const amount = Number(v.amount) || 0;
    const paid = Number(v.paid) || 0;
    if (paid > amount) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["paid"], message: "Can't be more than the billed amount" });
    if (paid > 0 && !v.method) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["method"], message: "Choose how it was paid" });
  });
type Values = z.infer<typeof schema>;

export interface RecordPaymentInitial {
  patientId?: ID;
  appointmentId?: ID;
}

const isService = (s: string): s is Service => (SERVICES as readonly string[]).includes(s);

export function RecordPaymentModal({
  open,
  onClose,
  initial,
  onSaved,
  onViewInvoice,
}: {
  open: boolean;
  onClose: () => void;
  initial?: RecordPaymentInitial;
  onSaved?: (p: Payment) => void;
  onViewInvoice?: (p: Payment) => void;
}) {
  const { db, addPayment } = useData();
  const toast = useToast();
  const paidTouched = useRef(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { patientId: "", appointmentId: "", description: "", amount: "", paid: "", method: "UPI", date: todayISO() },
  });

  // reset on open, applying deep-link / caller prefill
  useEffect(() => {
    if (!open) return;
    const appt = appointmentById(db, initial?.appointmentId);
    const fee = appt ? String(appt.fee) : "";
    paidTouched.current = false;
    reset({
      patientId: initial?.patientId ?? appt?.patientId ?? "",
      appointmentId: appt?.id ?? "",
      description: appt?.treatment ?? "",
      amount: fee,
      paid: fee,
      method: "UPI",
      date: todayISO(),
    });
    // db intentionally omitted: prefill only when the modal opens
  }, [open, initial?.patientId, initial?.appointmentId, reset]);

  const patientId = watch("patientId");
  const appointmentId = watch("appointmentId");
  const amountNum = Number(watch("amount")) || 0;
  const paidNum = Math.min(Number(watch("paid")) || 0, amountNum || Number.MAX_SAFE_INTEGER);
  const method = watch("method");
  const balance = Math.max(0, amountNum - paidNum);
  const status = derivedStatus(amountNum, paidNum);

  const billableAppts = useMemo(() => {
    if (!patientId) return [];
    const linked = new Set(db.payments.map((p) => p.appointmentId).filter(Boolean));
    return db.appointments
      .filter((a) => a.patientId === patientId && ((a.status === "Completed" && !linked.has(a.id)) || a.id === initial?.appointmentId))
      .sort((a, b) => byDateTime(b, a));
  }, [db.appointments, db.payments, patientId, initial?.appointmentId]);

  const setAmount = (v: string) => {
    setValue("amount", v, { shouldDirty: true });
    if (!paidTouched.current) setValue("paid", v, { shouldDirty: true });
  };

  const submit = (v: Values) => {
    const patient = db.patients.find((p) => p.id === v.patientId);
    if (!patient) return toast({ tone: "error", title: "That patient no longer exists" });
    const amount = Number(v.amount);
    const paid = Number(v.paid) || 0;
    const res = addPayment({
      patientId: patient.id,
      patientName: patient.name,
      appointmentId: v.appointmentId || undefined,
      description: v.description.trim(),
      amount,
      paid,
      method: v.method || undefined,
      date: v.date,
      paidAt: paid > 0 ? new Date().toISOString() : undefined,
    });
    if (!res.ok) return toast({ tone: "error", title: res.error });
    toast({
      title: `Payment recorded · ${res.value.invoiceNo}`,
      description: `${patient.name} · ${formatINR(amount)}${paid < amount ? ` · ${formatINR(amount - paid)} due` : " · paid in full"}`,
      action: onViewInvoice ? { label: "View", onClick: () => onViewInvoice(res.value) } : undefined,
    });
    onSaved?.(res.value);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title="Record payment"
      description="Raise an invoice and log what was collected today."
      icon={
        <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100">
          <CreditCard size={16} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="record-payment-form" loading={isSubmitting}>
            Record payment
          </Button>
        </>
      }
    >
      <form id="record-payment-form" onSubmit={handleSubmit(submit)} noValidate className="space-y-4">
        <Field label="Patient" required error={errors.patientId?.message}>
          {(id) => (
            <Controller
              control={control}
              name="patientId"
              render={({ field }) => (
                <PatientSelect
                  id={id}
                  db={db}
                  value={field.value}
                  invalid={Boolean(errors.patientId)}
                  onChange={(pid) => {
                    field.onChange(pid);
                    setValue("appointmentId", "");
                  }}
                />
              )}
            />
          )}
        </Field>

        <Field
          label="Link to appointment"
          optional
          hint={patientId && billableAppts.length === 0 ? "No completed, unbilled appointments for this patient." : "Completed visits that don't have an invoice yet."}
        >
          {(id) => (
            <Select
              id={id}
              disabled={!patientId || billableAppts.length === 0}
              {...register("appointmentId", {
                onChange: (e: ChangeEvent<HTMLSelectElement>) => {
                  const a = billableAppts.find((x) => x.id === e.target.value);
                  if (a) {
                    setValue("description", a.treatment, { shouldValidate: true });
                    setAmount(String(a.fee));
                  }
                },
              })}
            >
              <option value="">Not linked</option>
              {billableAppts.map((a) => (
                <option key={a.id} value={a.id}>
                  {formatDate(a.date)} · {a.treatment} · {formatINR(a.fee)}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="Description" required error={errors.description?.message} hint="Pick a service or type your own line item.">
          {(id) => (
            <>
              <Input
                id={id}
                list="apex-service-options"
                autoComplete="off"
                placeholder="e.g. Chemical Peels"
                invalid={Boolean(errors.description)}
                {...register("description", {
                  onChange: (e: ChangeEvent<HTMLInputElement>) => {
                    const v = e.target.value;
                    if (isService(v) && !appointmentId && !watch("amount")) setAmount(String(SERVICE_PRICE[v]));
                  },
                })}
              />
              <datalist id="apex-service-options">
                {SERVICES.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </>
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Amount (₹)" required error={errors.amount?.message}>
            {(id) => (
              <Input
                id={id}
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                placeholder="0"
                invalid={Boolean(errors.amount)}
                {...register("amount", {
                  onChange: (e: ChangeEvent<HTMLInputElement>) => {
                    if (!paidTouched.current) setValue("paid", e.target.value);
                  },
                })}
              />
            )}
          </Field>
          <Field label="Paid now (₹)" error={errors.paid?.message}>
            {(id) => (
              <Input
                id={id}
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                placeholder="0"
                invalid={Boolean(errors.paid)}
                {...register("paid", {
                  onChange: () => {
                    paidTouched.current = true;
                  },
                })}
              />
            )}
          </Field>
          <Field label="Invoice date" required error={errors.date?.message}>
            {(id) => <Input id={id} type="date" max={todayISO()} invalid={Boolean(errors.date)} {...register("date")} />}
          </Field>
        </div>

        <div className="flex flex-col gap-1.5">
          <span id="record-method" className="text-[12.5px] font-medium text-ink-700">
            Method {paidNum > 0 && <span className="text-rose-500">*</span>}
          </span>
          <MethodPicker
            labelledBy="record-method"
            value={method}
            invalid={Boolean(errors.method)}
            onChange={(m) => setValue("method", m, { shouldValidate: Boolean(errors.method) })}
          />
          {errors.method && (
            <p role="alert" className="text-[12px] font-medium text-rose-600">
              {errors.method.message}
            </p>
          )}
        </div>

        {/* Live summary */}
        <div
          aria-live="polite"
          className={cn(
            "flex items-center justify-between gap-3 rounded-xl px-4 py-3 ring-1 ring-inset",
            balance > 0 ? "bg-champagne-50/70 ring-champagne-200" : "bg-brand-50/60 ring-brand-100",
          )}
        >
          <div className="min-w-0 text-[13px]">
            <span className="text-ink-500">Balance </span>
            <span className="font-semibold text-ink-900 tabular">{formatINR(balance)}</span>
            <span className="text-ink-300"> · </span>
            <span className="text-ink-500 tabular">
              {formatINR(paidNum)} of {formatINR(amountNum)} collected
            </span>
          </div>
          <PaymentStatusBadge status={amountNum > 0 ? status : "Pending"} />
        </div>
      </form>
    </Modal>
  );
}
