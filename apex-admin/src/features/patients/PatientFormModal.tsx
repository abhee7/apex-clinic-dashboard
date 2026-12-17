import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertTriangle, ExternalLink, UserPlus, UserRoundPen } from "lucide-react";
import { Button, Field, Input, Modal, Select, Textarea, useToast } from "@/components/ui";
import { errorMessage } from "@/lib/supabase";
import { useDebounced } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import type { Gender, LeadSource, PatientRow } from "@/data/db";
import { usePhoneMatches, useSavePatient, type PatientInput } from "@/data/api/patients";
import { clinicDate, clinicToday, GENDER_LABEL, GENDERS, SOURCE_LABEL, STAFF_SOURCES } from "./format";

const NOTES_MAX = 2000;
const MOBILE = /^[6-9]\d{9}$/;
const tenDigits = (v: string) => v.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");

const schema = z
  .object({
    full_name: z.string().trim().min(2, "Enter the patient's full name").max(120, "Keep the name under 120 characters"),
    phone: z.string().trim().refine((v) => MOBILE.test(tenDigits(v)), "Enter a valid 10-digit Indian mobile number"),
    alt_phone: z
      .string()
      .trim()
      .refine((v) => v === "" || MOBILE.test(tenDigits(v)), "Enter a valid 10-digit mobile number or leave it empty"),
    email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address").max(200)]),
    date_of_birth: z
      .string()
      .refine((v) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "1900-01-01" && v <= clinicToday()), "Enter a date of birth in the past"),
    age: z.string().trim().refine((v) => v === "" || (/^\d{1,3}$/.test(v) && Number(v) <= 120), "Enter an age between 0 and 120"),
    gender: z.union([z.enum(GENDERS as [Gender, ...Gender[]]), z.literal("")]),
    address_city: z.string().trim().max(80, "Keep the city under 80 characters"),
    source: z.string().min(1),
    admin_notes: z.string().max(NOTES_MAX, `Keep notes under ${NOTES_MAX} characters`),
  });
type Values = z.infer<typeof schema>;

const EMPTY: Values = {
  full_name: "",
  phone: "",
  alt_phone: "",
  email: "",
  date_of_birth: "",
  age: "",
  gender: "",
  address_city: "",
  source: "walk_in",
  admin_notes: "",
};

const local10 = (e164: string | null) => (e164 ? e164.replace(/\D/g, "").slice(-10) : "");

function toValues(p: PatientRow): Values {
  return {
    full_name: p.full_name,
    phone: local10(p.phone_e164),
    alt_phone: local10(p.alt_phone),
    email: p.email ?? "",
    date_of_birth: p.date_of_birth ?? "",
    age: p.age_years != null ? String(p.age_years) : "",
    gender: p.gender ?? "",
    address_city: p.address_city ?? "",
    source: p.source,
    admin_notes: p.admin_notes ?? "",
  };
}

/** Register / edit a patient. Passing `patient` switches to edit mode. */
export function PatientFormModal({
  open,
  onClose,
  patient,
  onSaved,
  onOpenPatient,
}: {
  open: boolean;
  onClose: () => void;
  patient?: PatientRow | null;
  onSaved?: (p: PatientRow, created: boolean) => void;
  onOpenPatient?: (id: string) => void;
}) {
  const toast = useToast();
  const save = useSavePatient();
  const editing = Boolean(patient);
  const [ackDuplicate, setAckDuplicate] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    watch,
    setError,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    if (open) {
      reset(patient ? toValues(patient) : EMPTY);
      setAckDuplicate(false);
    }
  }, [open, patient, reset]);

  const phone = useDebounced(watch("phone"), 350);
  const dob = watch("date_of_birth");
  const notesLen = watch("admin_notes").length;
  const matches = usePhoneMatches(open ? phone : "", patient?.id);
  const dupes = matches.data ?? [];
  const phoneChanged = !patient || tenDigits(phone) !== local10(patient.phone_e164);
  const showDupes = dupes.length > 0 && phoneChanged;

  useEffect(() => setAckDuplicate(false), [phone]);

  const submit = (v: Values) => {
    if (showDupes && !ackDuplicate) {
      setAckDuplicate(true);
      return;
    }
    const input: PatientInput = {
      full_name: v.full_name,
      phone: tenDigits(v.phone),
      alt_phone: v.alt_phone ? tenDigits(v.alt_phone) : "",
      email: v.email,
      date_of_birth: v.date_of_birth,
      age_years: v.date_of_birth || v.age === "" ? null : Number(v.age),
      gender: v.gender,
      address_city: v.address_city,
      source: v.source as LeadSource,
      admin_notes: v.admin_notes,
    };
    save.mutate(
      { id: patient?.id, values: input },
      {
        onSuccess: (row) => {
          toast({ title: editing ? "Patient updated" : "Patient registered", description: `${row.full_name} · ${row.patient_no}` });
          onSaved?.(row, !editing);
          onClose();
        },
        onError: (err) => {
          const msg = errorMessage(err);
          if (/phone/i.test(msg)) setError("phone", { message: "Enter a valid 10-digit Indian mobile number" });
          else if (/email/i.test(msg)) setError("email", { message: "Enter a valid email address" });
          else toast({ tone: "error", title: editing ? "Couldn't save changes" : "Couldn't register patient", description: msg });
        },
      },
    );
  };

  const sourceOptions: LeadSource[] = patient && !STAFF_SOURCES.includes(patient.source) ? [patient.source, ...STAFF_SOURCES] : STAFF_SOURCES;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? "Edit patient" : "Register patient"}
      description={editing ? `${patient?.full_name} · ${patient?.patient_no}` : "Add a new patient to the clinic directory. A patient number is assigned automatically."}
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
          <Button variant="primary" type="submit" form="patient-form" loading={save.isPending}>
            {showDupes && ackDuplicate ? "Save anyway" : editing ? "Save changes" : "Register patient"}
          </Button>
        </>
      }
    >
      <form id="patient-form" onSubmit={handleSubmit(submit)} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required error={errors.full_name?.message} className="sm:col-span-2">
            {(id) => <Input id={id} autoComplete="off" placeholder="e.g. Sneha Patil" invalid={Boolean(errors.full_name)} {...register("full_name")} />}
          </Field>
          <Field label="Mobile" required error={errors.phone?.message}>
            {(id) => (
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13.5px] text-ink-400">+91</span>
                <Input id={id} type="tel" inputMode="numeric" autoComplete="off" placeholder="98765 43210" className="pl-11 tabular" invalid={Boolean(errors.phone)} {...register("phone")} />
              </div>
            )}
          </Field>
          <Field label="Alternate mobile" optional error={errors.alt_phone?.message}>
            {(id) => (
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13.5px] text-ink-400">+91</span>
                <Input id={id} type="tel" inputMode="numeric" autoComplete="off" placeholder="—" className="pl-11 tabular" invalid={Boolean(errors.alt_phone)} {...register("alt_phone")} />
              </div>
            )}
          </Field>

          {showDupes && (
            <div
              role="status"
              className={cn(
                "rounded-xl px-4 py-3 text-[12.5px] ring-1 ring-inset sm:col-span-2",
                ackDuplicate ? "bg-amber-50 text-amber-900 ring-amber-300" : "bg-amber-50/70 text-amber-900 ring-amber-200",
              )}
            >
              <p className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle size={14} /> Possible duplicate: this number is already registered
              </p>
              <ul className="mt-1.5 space-y-1">
                {dupes.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-x-2">
                    <span className="font-medium">{d.full_name}</span>
                    <span className="font-mono text-[11.5px] text-amber-800">{d.patient_no}</span>
                    <span className="text-amber-800">· registered {clinicDate(d.created_at)}</span>
                    {d.status === "inactive" && <span className="text-amber-800">· inactive</span>}
                    {onOpenPatient && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPatient(d.id);
                        }}
                        className="inline-flex items-center gap-1 font-medium text-amber-900 underline underline-offset-2 hover:text-amber-700"
                      >
                        Open <ExternalLink size={11} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-amber-800">
                Families often share a number. If this is a different person, continue{ackDuplicate ? " with “Save anyway”." : "."}
              </p>
            </div>
          )}

          <Field label="Email" optional error={errors.email?.message}>
            {(id) => <Input id={id} type="email" autoComplete="off" placeholder="name@example.com" invalid={Boolean(errors.email)} {...register("email")} />}
          </Field>
          <Field label="City" optional error={errors.address_city?.message}>
            {(id) => <Input id={id} autoComplete="off" placeholder="e.g. Pune" invalid={Boolean(errors.address_city)} {...register("address_city")} />}
          </Field>
          <Field label="Date of birth" optional error={errors.date_of_birth?.message} hint="Or enter an approximate age">
            {(id) => <Input id={id} type="date" max={clinicToday()} min="1900-01-01" invalid={Boolean(errors.date_of_birth)} {...register("date_of_birth")} />}
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Age" optional error={errors.age?.message}>
              {(id) => (
                <Input
                  id={id}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={120}
                  placeholder={dob ? "From DOB" : "—"}
                  disabled={Boolean(dob)}
                  invalid={Boolean(errors.age)}
                  {...register("age")}
                />
              )}
            </Field>
            <Field label="Gender" optional>
              {(id) => (
                <Select id={id} {...register("gender")}>
                  <option value="">Not specified</option>
                  {GENDERS.map((g) => (
                    <option key={g} value={g}>
                      {GENDER_LABEL[g]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Field label="How did they hear about us?" className="sm:col-span-2">
            {(id) => (
              <Select id={id} {...register("source")}>
                {sourceOptions.map((s) => (
                  <option key={s} value={s}>
                    {SOURCE_LABEL[s]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>

        <Field
          label="Admin notes"
          optional
          error={errors.admin_notes?.message}
          hint={
            <span className="flex justify-between gap-3">
              <span>Non-clinical only (preferences, billing contact). Clinical details belong in the consultation.</span>
              <span className={cn("tabular", notesLen > NOTES_MAX && "text-rose-600")}>
                {notesLen}/{NOTES_MAX}
              </span>
            </span>
          }
        >
          {(id) => <Textarea id={id} rows={3} placeholder="e.g. Prefers evening slots; husband handles payments." invalid={Boolean(errors.admin_notes)} {...register("admin_notes")} />}
        </Field>
      </form>
    </Modal>
  );
}
