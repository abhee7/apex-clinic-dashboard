import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Wallet } from "lucide-react";
import { useData } from "@/data/store";
import { outstandingOf } from "@/data/selectors";
import { Button, Field, Input, Modal, useToast } from "@/components/ui";
import { formatINR } from "@/lib/utils";
import { PAYMENT_METHODS, type Payment } from "@/types";
import { MethodPicker } from "./MethodPicker";

const schema = z.object({
  amount: z.string().trim().regex(/^\d+$/, "Enter a whole rupee amount"),
  method: z.enum(PAYMENT_METHODS),
});
type Values = z.infer<typeof schema>;

/** Collect part or all of an invoice's balance (recordCollection). */
export function CollectModal({ payment, onClose }: { payment: Payment | null; onClose: () => void }) {
  const { recordCollection } = useData();
  const toast = useToast();
  const balance = payment ? outstandingOf(payment) : 0;
  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { amount: "", method: "UPI" } });

  useEffect(() => {
    if (payment) reset({ amount: String(outstandingOf(payment)), method: payment.method ?? "UPI" });
  }, [payment, reset]);

  const method = watch("method");
  const amountNum = Number(watch("amount")) || 0;

  const submit = (v: Values) => {
    if (!payment) return;
    const amt = Number(v.amount);
    if (amt <= 0) return setError("amount", { message: "Enter an amount above ₹0" });
    if (amt > balance) return setError("amount", { message: `Can't exceed the balance of ${formatINR(balance)}` });
    const res = recordCollection(payment.id, amt, v.method);
    if (!res.ok) return toast({ tone: "error", title: res.error });
    toast({
      title: `${formatINR(amt)} collected · ${res.value.invoiceNo}`,
      description:
        outstandingOf(res.value) > 0 ? `${formatINR(outstandingOf(res.value))} still due from ${payment.patientName}.` : `${payment.patientName}'s invoice is now fully paid.`,
    });
    onClose();
  };

  return (
    <Modal
      open={Boolean(payment)}
      onClose={onClose}
      size="sm"
      title="Collect balance"
      description={payment ? `${payment.invoiceNo} · ${payment.patientName}` : undefined}
      icon={
        <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100">
          <Wallet size={16} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="collect-form" loading={isSubmitting}>
            Record collection
          </Button>
        </>
      }
    >
      <form id="collect-form" onSubmit={handleSubmit(submit)} className="space-y-4" noValidate>
        <div className="flex items-center justify-between rounded-xl bg-muted px-4 py-3 text-[13px]">
          <span className="text-ink-500">Balance due</span>
          <span className="font-semibold text-ink-900 tabular">{formatINR(balance)}</span>
        </div>
        <Field
          label="Amount (₹)"
          required
          error={errors.amount?.message}
          hint={amountNum > 0 && amountNum < balance ? `${formatINR(balance - amountNum)} will remain due` : "Defaults to the full balance"}
        >
          {(id) => <Input id={id} inputMode="numeric" type="number" min={1} step={1} invalid={Boolean(errors.amount)} {...register("amount")} />}
        </Field>
        <div className="flex flex-col gap-1.5">
          <span id="collect-method" className="text-[12.5px] font-medium text-ink-700">
            Method <span className="text-rose-500">*</span>
          </span>
          <MethodPicker labelledBy="collect-method" value={method} onChange={(m) => setValue("method", m, { shouldDirty: true })} />
        </div>
      </form>
    </Modal>
  );
}
