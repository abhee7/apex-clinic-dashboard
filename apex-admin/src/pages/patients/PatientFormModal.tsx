import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Check, UserPlus, UserRoundPen } from "lucide-react";
import { useData } from "@/data/store";
import { isValidPhone, normalizePhone } from "@/data/selectors";
import { Button, Field, Input, Modal, Select, Textarea, useToast } from "@/components/ui";
import { cn } from "@/lib/utils";
import { GENDERS, LEAD_SOURCES, SERVICE_CATEGORY, SERVICES, type Gender, type LeadSource, type Patient, type Service } from "@/types";

const NOTES_MAX = 280;

const schema = z.object({
  name: z.string().trim().min(2, "Enter the patient's full name").max(80, "Keep the name under 80 characters"),
  phone: z.string().trim().refine((v) => isValidPhone(normalizePhone(v)), "Enter a valid 10-digit Indian mobile number"),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address")]),
  age: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d{1,3}$/.test(v) && Number(v) >= 1 && Number(v) <= 110), "Enter an age between 1 and 110"),
  gender: z.union([z.enum(GENDERS), z.literal("")]),
  concern: z.union([z.enum(SERVICES), z.literal("")]).refine((v) => v.length > 0, "Choose the primary concern"),
  treatments: z.array(z.enum(SERVICES)),
  notes: z.string().max(NOTES_MAX, `Keep notes under ${NOTES_MAX} characters`),
  source: z.union([z.enum(LEAD_SOURCES), z.literal("")]),
});
type Values = z.infer<typeof schema>;

const EMPTY: Values = { name: "", phone: "", email: "", age: "", gender: "", concern: "", treatments: [], notes: "", source: "Walk-in" };

function toValues(p: Patient): Values {
  return {
    name: p.name,
    phone: p.phone,
    email: p.email ?? "",
    age: p.age ? String(p.age) : "",
    gender: p.gender ?? "",
    concern: p.concern,
    treatments: [...p.treatments],
    notes: p.notes ?? "",
    source: p.source ?? "",
  };
}

/** Add / edit patient. `patient` switches to edit mode. */
export function PatientFormModal({
  open,
  onClose,
  patient,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  patient?: Patient;
  onSaved?: (p: Patient) => void;
}) {
  const { addPatient, updatePatient } = useData();
  const toast = useToast();
  const editing = Boolean(patient);
  const {
    register,
    handleSubmit,
    reset,
    control,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    if (open) reset(patient ? toValues(patient) : EMPTY);
  }, [open, patient, reset]);

  const notesLen = watch("notes").length;

  const submit = (v: Values) => {
    const input = {
      name: v.name.trim(),
      phone: normalizePhone(v.phone),
      email: v.email.trim() || undefined,
      age: v.age ? Number(v.age) : undefined,
      gender: (v.gender || undefined) as Gender | undefined,
      concern: v.concern as Service,
      treatments: v.treatments,
      notes: v.notes.trim() || undefined,
      source: (v.source || undefined) as LeadSource | undefined,
    };
    const res = patient ? updatePatient(patient.id, input) : addPatient(input);
    if (!res.ok) {
      if (/phone|mobile|number/i.test(res.error)) setError("phone", { message: res.error });
      else toast({ tone: "error", title: res.error });
      return;
    }
    toast({
      title: editing ? "Patient updated" : "Patient added",
      description: `${res.value.name} · ${res.value.id}`,
    });
    onSaved?.(res.value);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? "Edit patient" : "Add patient"}
      description={editing ? `${patient?.name} · ${patient?.id}` : "Register a new patient in the clinic directory."}
      icon={
        <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100">
          {editing ? <UserRoundPen size={16} /> : <UserPlus size={16} />}
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="patient-form" loading={isSubmitting}>
            {editing ? "Save changes" : "Add patient"}
          </Button>
        </>
      }
    >
      <form id="patient-form" onSubmit={handleSubmit(submit)} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required error={errors.name?.message} className="sm:col-span-2">
            {(id) => <Input id={id} autoComplete="off" placeholder="e.g. Sneha Patil" invalid={Boolean(errors.name)} {...register("name")} />}
          </Field>
          <Field label="Mobile" required error={errors.phone?.message}>
            {(id) => (
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13.5px] text-ink-400">+91</span>
                <Input id={id} type="tel" inputMode="numeric" autoComplete="off" placeholder="98765 43210" className="pl-11 tabular" invalid={Boolean(errors.phone)} {...register("phone")} />
              </div>
            )}
          </Field>
          <Field label="Email" optional error={errors.email?.message}>
            {(id) => <Input id={id} type="email" autoComplete="off" placeholder="name@example.com" invalid={Boolean(errors.email)} {...register("email")} />}
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Age" optional error={errors.age?.message}>
              {(id) => <Input id={id} type="number" inputMode="numeric" min={1} max={110} placeholder="—" invalid={Boolean(errors.age)} {...register("age")} />}
            </Field>
            <Field label="Gender" optional>
              {(id) => (
                <Select id={id} {...register("gender")}>
                  <option value="">Not specified</option>
                  {GENDERS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Field label="Source" optional>
            {(id) => (
              <Select id={id} {...register("source")}>
                <option value="">Not specified</option>
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Primary skin / hair concern" required error={errors.concern?.message} className="sm:col-span-2">
            {(id) => (
              <Select id={id} invalid={Boolean(errors.concern)} {...register("concern")}>
                <option value="">Choose a concern…</option>
                {(["Skin", "Hair", "Cosmetic", "Laser"] as const).map((cat) => (
                  <optgroup key={cat} label={cat}>
                    {SERVICES.filter((s) => SERVICE_CATEGORY[s] === cat).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            )}
          </Field>
        </div>

        <div className="flex flex-col gap-1.5">
          <span id="treatments-label" className="flex items-center gap-1 text-[12.5px] font-medium text-ink-700">
            Previous treatments <span className="font-normal text-ink-400">(optional)</span>
          </span>
          <Controller
            control={control}
            name="treatments"
            render={({ field }) => (
              <div role="group" aria-labelledby="treatments-label" className="flex flex-wrap gap-1.5">
                {SERVICES.map((s) => {
                  const on = field.value.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={on}
                      onClick={() => field.onChange(on ? field.value.filter((x) => x !== s) : [...field.value, s])}
                      className={cn(
                        "inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium ring-1 ring-inset transition-colors duration-150",
                        on ? "bg-brand-50 text-brand-800 ring-brand-400" : "bg-white text-ink-600 ring-line-strong hover:text-ink-900 hover:ring-ink-300",
                      )}
                    >
                      {on && <Check size={12} strokeWidth={2.5} />}
                      {s}
                    </button>
                  );
                })}
              </div>
            )}
          />
        </div>

        <Field
          label="Notes"
          optional
          error={errors.notes?.message}
          hint={
            <span className="flex justify-between gap-3">
              <span>Avoid sensitive medical details. Keep it short and practical.</span>
              <span className={cn("tabular", notesLen > NOTES_MAX && "text-rose-600")}>
                {notesLen}/{NOTES_MAX}
              </span>
            </span>
          }
        >
          {(id) => <Textarea id={id} rows={3} placeholder="e.g. Prefers evening slots; responds well to gentle peels." invalid={Boolean(errors.notes)} {...register("notes")} />}
        </Field>
      </form>
    </Modal>
  );
}
