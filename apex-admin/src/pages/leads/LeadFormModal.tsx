import { useEffect, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, Pencil, UserPlus } from "lucide-react";
import {
  GENDERS,
  LEAD_SOURCES,
  LEAD_STATUSES,
  PREFERRED_TIMES,
  SERVICES,
  type Gender,
  type Lead,
  type LeadSource,
  type LeadStatus,
  type NewLead,
  type PreferredTime,
  type Service,
} from "@/types";
import { useData } from "@/data/store";
import { clinicHoursFor, isValidISODate, normalizePhone } from "@/data/selectors";
import { Button, Field, Input, Modal, Segmented, Select, Textarea } from "@/components/ui";
import { toISODate } from "@/lib/utils";

const SOURCE_ORDER: LeadSource[] = ["Manual", "Walk-in", "Phone", "WhatsApp", "Instagram", "Referral", "Website"];
const EMAIL_RE = /^[^\s@?&=#<>"(),;:\\/]+@[^\s@?&=#<>"(),;:\\/]+\.[^\s@?&=#<>"(),;:\\/]{2,}$/; // same rule as the store

interface FormValues {
  name: string;
  phone: string;
  email: string;
  age: string;
  gender: string; // "" | Gender
  concern: string; // "" | Service
  preferredDate: string;
  preferredTime: string; // "" | PreferredTime
  source: LeadSource;
  status: LeadStatus;
  message: string;
}

function makeSchema(originalDate: string | undefined, today: string) {
  return z.object({
    name: z.string().trim().min(2, "Enter the patient's full name").max(60, "Keep the name under 60 characters"),
    phone: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),
    email: z
      .string()
      .trim()
      .max(120, "Email is too long")
      .refine((v) => v === "" || EMAIL_RE.test(v), "Enter a valid email address"),
    age: z
      .string()
      .trim()
      .refine((v) => v === "" || (/^\d{1,3}$/.test(v) && Number(v) >= 1 && Number(v) <= 110), "Age must be between 1 and 110"),
    gender: z.string().refine((v) => v === "" || (GENDERS as readonly string[]).includes(v), "Choose a gender"),
    concern: z.string().refine((v) => (SERVICES as readonly string[]).includes(v), "Choose the concern or treatment required"),
    preferredDate: z
      .string()
      .refine((v) => v === "" || isValidISODate(v), "Enter a valid date")
      .refine((v) => v === "" || v === originalDate || v >= today, "Choose today or a later date")
      .refine((v) => v === "" || v === originalDate || !isValidISODate(v) || clinicHoursFor(v) !== null, "The clinic is closed on Sundays"),
    preferredTime: z.string().refine((v) => v === "" || (PREFERRED_TIMES as readonly string[]).includes(v), "Choose a time window"),
    source: z.enum(LEAD_SOURCES),
    status: z.enum(LEAD_STATUSES),
    message: z.string().max(500, "Keep the message under 500 characters"),
  });
}

function defaults(lead?: Lead): FormValues {
  return {
    name: lead?.name ?? "",
    phone: lead?.phone ?? "",
    email: lead?.email ?? "",
    age: lead?.age != null ? String(lead.age) : "",
    gender: lead?.gender ?? "",
    concern: lead?.concern ?? "",
    preferredDate: lead?.preferredDate ?? "",
    preferredTime: lead?.preferredTime ?? "",
    source: lead?.source ?? "Manual",
    status: lead?.status ?? "New",
    message: lead?.message ?? "",
  };
}

function SectionLabel({ children }: { children: string }) {
  return (
    <div className="col-span-full flex items-center gap-3 pt-1">
      <span className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-ink-400">{children}</span>
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

export function LeadFormModal({
  open,
  onClose,
  lead,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  /** Edit mode when provided */
  lead?: Lead;
  onSaved: (lead: Lead, created: boolean) => void;
}) {
  const { addLead, updateLead, setLeadStatus } = useData();
  const today = toISODate(new Date());
  const schema = useMemo(() => makeSchema(lead?.preferredDate, today), [lead?.preferredDate, today]);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaults(lead) });

  useEffect(() => {
    if (open) reset(defaults(lead));
  }, [open, lead, reset]);

  const statusOptions = LEAD_STATUSES.filter((s) => s !== "Converted" || lead?.status === "Converted");

  const submit = handleSubmit((v) => {
    const fields = {
      name: v.name.trim().replace(/\s+/g, " "),
      phone: v.phone,
      email: v.email.trim() ? v.email.trim().toLowerCase() : undefined,
      age: v.age.trim() ? Number(v.age) : undefined,
      gender: v.gender ? (v.gender as Gender) : undefined,
      concern: v.concern as Service,
      preferredDate: v.preferredDate || undefined,
      preferredTime: v.preferredTime ? (v.preferredTime as PreferredTime) : undefined,
      source: v.source,
      message: v.message.trim() || undefined,
    };
    const res = lead ? updateLead(lead.id, fields) : addLead({ ...fields, status: v.status } satisfies NewLead);
    if (!res.ok) {
      if (/phone|mobile|number/i.test(res.error)) setError("phone", { message: res.error });
      setError("root", { message: res.error });
      return;
    }
    if (lead && v.status !== lead.status) setLeadStatus(lead.id, v.status);
    onSaved(res.value, !lead);
    onClose();
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={lead ? "Edit lead" : "Add lead"}
      description={lead ? `${lead.id} · ${lead.name}` : "Record a walk-in, phone or social enquiry. Website enquiries arrive automatically."}
      icon={
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-600/10">
          {lead ? <Pencil size={16} /> : <UserPlus size={16} />}
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="lead-form" loading={isSubmitting}>
            {lead ? "Save changes" : "Add lead"}
          </Button>
        </>
      }
    >
      <form id="lead-form" onSubmit={submit} noValidate className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
        {errors.root?.message && (
          <div role="alert" className="col-span-full flex items-start gap-2.5 rounded-xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-700 ring-1 ring-inset ring-rose-600/10">
            <AlertCircle size={15} className="mt-0.5 shrink-0" />
            {errors.root.message}
          </div>
        )}

        <SectionLabel>Patient</SectionLabel>
        <Field label="Patient name" required error={errors.name?.message}>
          {(id) => <Input id={id} placeholder="e.g. Sneha Patil" autoComplete="name" invalid={!!errors.name} {...register("name")} />}
        </Field>
        <Field label="Phone" required error={errors.phone?.message}>
          {(id) => (
            <Controller
              control={control}
              name="phone"
              render={({ field }) => (
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-0 z-[1] flex items-center gap-2.5 pl-3 text-[13.5px] font-medium text-ink-500">
                    +91
                    <span className="h-4 w-px bg-line-strong" />
                  </span>
                  <Input
                    id={id}
                    ref={field.ref}
                    name={field.name}
                    value={field.value}
                    onBlur={field.onBlur}
                    onChange={(e) => field.onChange(normalizePhone(e.target.value).slice(0, 10))}
                    inputMode="numeric"
                    autoComplete="tel-national"
                    placeholder="98765 43210"
                    maxLength={20}
                    invalid={!!errors.phone}
                    className="pl-[58px] tabular"
                  />
                </div>
              )}
            />
          )}
        </Field>
        <Field label="Email" optional error={errors.email?.message}>
          {(id) => <Input id={id} type="email" placeholder="name@example.com" autoComplete="email" invalid={!!errors.email} {...register("email")} />}
        </Field>
        <div className="grid grid-cols-[88px_1fr] gap-3">
          <Field label="Age" error={errors.age?.message}>
            {(id) => <Input id={id} inputMode="numeric" placeholder="—" maxLength={3} invalid={!!errors.age} {...register("age")} />}
          </Field>
          <Field label="Gender" error={errors.gender?.message}>
            <Controller
              control={control}
              name="gender"
              render={({ field }) => (
                <Segmented<string>
                  ariaLabel="Gender"
                  value={field.value}
                  onChange={(v) => field.onChange(field.value === v ? "" : v)}
                  className="w-full [&>button]:flex-1 [&>button]:justify-center"
                  options={GENDERS.map((g) => ({ value: g, label: g }))}
                />
              )}
            />
          </Field>
        </div>

        <SectionLabel>Enquiry</SectionLabel>
        <Field label="Concern / treatment required" required error={errors.concern?.message} className="sm:col-span-2">
          {(id) => (
            <Select id={id} invalid={!!errors.concern} {...register("concern")}>
              <option value="" disabled>
                Select a concern or treatment…
              </option>
              {SERVICES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Preferred consultation date" optional error={errors.preferredDate?.message} hint="Mon–Sat. The clinic is closed on Sundays.">
          {(id) => <Input id={id} type="date" min={today} invalid={!!errors.preferredDate} {...register("preferredDate")} />}
        </Field>
        <Field label="Preferred time" optional error={errors.preferredTime?.message}>
          {(id) => (
            <Select id={id} invalid={!!errors.preferredTime} {...register("preferredTime")}>
              <option value="">No preference</option>
              {PREFERRED_TIMES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Lead source" required error={errors.source?.message}>
          {(id) => (
            <Select id={id} invalid={!!errors.source} {...register("source")}>
              {SOURCE_ORDER.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="Status"
          error={errors.status?.message}
          hint={lead?.status === "Converted" ? "Already a patient. Changing this keeps the patient record." : undefined}
        >
          {(id) => (
            <Select id={id} invalid={!!errors.status} {...register("status")}>
              {statusOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Message / notes" optional error={errors.message?.message} className="sm:col-span-2">
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              placeholder="What the patient shared about their concern, timing or budget…"
              invalid={!!errors.message}
              {...register("message")}
            />
          )}
        </Field>
      </form>
    </Modal>
  );
}
