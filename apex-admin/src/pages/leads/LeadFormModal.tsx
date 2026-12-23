import { useEffect, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, Pencil, UserPlus } from "lucide-react";
import { PREFERRED_TIME_WINDOWS, type Gender, type LeadRow, type LeadSource, type LeadStatus, type PreferredTimeWindow, type TablesUpdate } from "@/data/db";
import { LEAD_SOURCES, useCreateLead, useUpdateLead } from "@/data/api/leads";
import { dbHint, type ServiceRow, type StaffDirRow } from "@/data/api/appointments";
import { Button, Field, Input, Modal, Segmented, Select, Textarea } from "@/components/ui";
import { errorMessage } from "@/lib/supabase";
import { isValidISODate } from "@/lib/dates";
import { istToday } from "@/features/appointments/schedule";
import { LEAD_STATUS_LABEL, LOST_REASONS, SOURCE_LABEL, isQuestion, statusAllowedFor } from "./leadUtils";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Statuses staff may set from the form; converted / appointment_scheduled have their own flows. */
const FORM_STATUSES: LeadStatus[] = ["new", "contacted", "interested", "appointment_requested", "lost"];
const GENDERS: { value: Gender; label: string }[] = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "other", label: "Other" },
];

interface FormValues {
  full_name: string;
  phone: string;
  email: string;
  date_of_birth: string;
  age: string;
  gender: string;
  service_id: string;
  concern: string;
  preferred_date: string;
  preferred_time_window: string;
  source: LeadSource;
  status: LeadStatus;
  lost_reason: string;
  assigned_to: string;
  follow_up_date: string;
  message: string;
}

function makeSchema(today: string, original?: LeadRow | null) {
  return z
    .object({
      full_name: z.string().trim().min(2, "Enter the person's full name").max(120, "Keep the name under 120 characters"),
      phone: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),
      email: z
        .string()
        .trim()
        .max(120, "Email is too long")
        .refine((v) => v === "" || EMAIL_RE.test(v), "Enter a valid email address"),
      date_of_birth: z
        .string()
        .refine((v) => v === "" || isValidISODate(v), "Enter a valid date")
        .refine((v) => v === "" || (v <= today && v >= "1900-01-01"), "Date of birth can't be in the future"),
      age: z.string().trim().refine((v) => v === "" || (/^\d{1,3}$/.test(v) && Number(v) >= 1 && Number(v) <= 110), "Age must be between 1 and 110"),
      gender: z.string(),
      service_id: z.string(),
      concern: z.string().max(200, "Keep the concern under 200 characters"),
      preferred_date: z
        .string()
        .refine((v) => v === "" || isValidISODate(v), "Enter a valid date")
        .refine((v) => v === "" || v >= today || v === original?.preferred_date, "Choose today or a later date"),
      preferred_time_window: z.string(),
      source: z.enum(LEAD_SOURCES as [LeadSource, ...LeadSource[]]),
      status: z.string(),
      lost_reason: z.string().max(300, "Keep the reason under 300 characters"),
      assigned_to: z.string(),
      follow_up_date: z.string().refine((v) => v === "" || isValidISODate(v), "Enter a valid date"),
      message: z.string().max(500, "Keep the message under 500 characters"),
    })
    .superRefine((v, ctx) => {
      if (v.status === "lost" && !v.lost_reason.trim()) ctx.addIssue({ code: "custom", path: ["lost_reason"], message: "Say why this lead was lost" });
    }) as unknown as z.ZodType<FormValues>;
}

function defaults(lead?: LeadRow | null): FormValues {
  return {
    full_name: lead?.full_name ?? "",
    phone: lead ? lead.phone_e164.replace(/\D/g, "").slice(-10) : "",
    email: lead?.email ?? "",
    date_of_birth: lead?.date_of_birth ?? "",
    age: lead?.age_years != null ? String(lead.age_years) : "",
    gender: lead?.gender ?? "",
    service_id: lead?.service_id ?? "",
    concern: lead?.concern ?? "",
    preferred_date: lead?.preferred_date ?? "",
    preferred_time_window: lead?.preferred_time_window ?? "",
    source: lead?.source ?? "walk_in",
    status: lead?.status ?? "new",
    lost_reason: lead?.lost_reason ?? "",
    assigned_to: lead?.assigned_to ?? "",
    follow_up_date: lead?.follow_up_date ?? "",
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
  services,
  staff,
}: {
  open: boolean;
  onClose: () => void;
  lead?: LeadRow | null;
  onSaved: (lead: LeadRow, created: boolean) => void;
  services: ServiceRow[];
  staff: StaffDirRow[];
}) {
  const today = istToday();
  const schema = useMemo(() => makeSchema(today, lead), [today, lead]);
  const create = useCreateLead();
  const update = useUpdateLead();
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaults(lead) });

  useEffect(() => {
    if (open) reset(defaults(lead));
  }, [open, lead, reset]);

  const status = watch("status");
  const flowStatus = lead && (lead.status === "converted" || lead.status === "appointment_scheduled");
  const sourceLocked = lead?.source === "website";
  // general questions have no preferred slot and never wait in the request queue
  const question = !!lead && isQuestion(lead);
  const formStatuses = lead ? FORM_STATUSES.filter((s) => s === lead.status || statusAllowedFor(lead, s)) : FORM_STATUSES;
  const activeServices = services.filter((s) => s.is_active || s.id === lead?.service_id);
  const activeStaff = staff.filter((s) => s.is_active || s.id === lead?.assigned_to);

  const submit = handleSubmit(async (v) => {
    const values: TablesUpdate<"leads"> = {
      full_name: v.full_name.trim().replace(/\s+/g, " "),
      phone_e164: `+91${v.phone}`,
      email: v.email.trim() ? v.email.trim().toLowerCase() : null,
      date_of_birth: v.date_of_birth || null,
      age_years: v.date_of_birth ? null : v.age.trim() ? Number(v.age) : null,
      gender: (v.gender || null) as Gender | null,
      service_id: v.service_id || null,
      concern: v.concern.trim() || null,
      preferred_date: v.preferred_date || null,
      preferred_time_window: (v.preferred_time_window || null) as PreferredTimeWindow | null,
      assigned_to: v.assigned_to || null,
      follow_up_date: v.follow_up_date || null,
      message: v.message.trim() || null,
    };
    if (!sourceLocked) values.source = v.source;
    if (!flowStatus) {
      values.status = v.status;
      values.lost_reason = v.status === "lost" ? v.lost_reason.trim() : null;
    }
    try {
      const saved = lead ? await update.mutateAsync({ id: lead.id, patch: values }) : await create.mutateAsync({ ...values, full_name: values.full_name as string, phone_e164: values.phone_e164 as string });
      onSaved(saved, !lead);
      onClose();
    } catch (err) {
      const msg = errorMessage(err);
      if (dbHint(err) === "invalid_phone") setError("phone", { message: msg });
      setError("root", { message: msg });
    }
  });

  const saving = create.isPending || update.isPending;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={lead ? "Edit lead" : "Add lead"}
      description={lead ? `${lead.lead_no} · ${lead.full_name}` : "Record a walk-in, phone or social enquiry. Website enquiries arrive automatically."}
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
          <Button variant="primary" type="submit" form="lead-form" loading={saving}>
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

        <SectionLabel>Person</SectionLabel>
        <Field label="Full name" required error={errors.full_name?.message}>
          {(id) => <Input id={id} placeholder="e.g. Sneha Patil" autoComplete="name" invalid={!!errors.full_name} {...register("full_name")} />}
        </Field>
        <Field label="Mobile number" required error={errors.phone?.message}>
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
                    onChange={(e) => field.onChange(e.target.value.replace(/\D/g, "").replace(/^(91|0)(?=\d{10})/, "").slice(0, 10))}
                    inputMode="numeric"
                    autoComplete="tel-national"
                    placeholder="98765 43210"
                    maxLength={14}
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
        <Field label="Gender" optional>
          <Controller
            control={control}
            name="gender"
            render={({ field }) => (
              <Segmented<string>
                ariaLabel="Gender"
                value={field.value}
                onChange={(g) => field.onChange(field.value === g ? "" : g)}
                className="w-full [&>button]:flex-1 [&>button]:justify-center"
                options={GENDERS}
              />
            )}
          />
        </Field>
        <Field label="Date of birth" optional error={errors.date_of_birth?.message} hint="Or enter an approximate age">
          {(id) => <Input id={id} type="date" max={today} invalid={!!errors.date_of_birth} {...register("date_of_birth")} />}
        </Field>
        <Field label="Age" optional error={errors.age?.message}>
          {(id) => <Input id={id} inputMode="numeric" placeholder="—" maxLength={3} invalid={!!errors.age} disabled={!!watch("date_of_birth")} {...register("age")} />}
        </Field>

        <SectionLabel>Enquiry</SectionLabel>
        <Field label="Service" optional error={errors.service_id?.message}>
          {(id) => (
            <Select id={id} {...register("service_id")}>
              <option value="">Not sure yet</option>
              {activeServices.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={question ? "Subject" : "Concern"} optional error={errors.concern?.message}>
          {(id) => <Input id={id} placeholder="e.g. Acne scars on cheeks" maxLength={200} invalid={!!errors.concern} {...register("concern")} />}
        </Field>
        {!question && (
          <>
            <Field label="Preferred date" optional error={errors.preferred_date?.message}>
              {(id) => <Input id={id} type="date" min={today} invalid={!!errors.preferred_date} {...register("preferred_date")} />}
            </Field>
            <Field label="Preferred time" optional>
              {(id) => (
                <Select id={id} {...register("preferred_time_window")}>
                  <option value="">No preference</option>
                  {PREFERRED_TIME_WINDOWS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </>
        )}
        <Field label="Source" required hint={sourceLocked ? "Website enquiries keep their source." : undefined}>
          {(id) => (
            <Select id={id} disabled={sourceLocked} {...register("source")}>
              {LEAD_SOURCES.filter((s) => s !== "website" || sourceLocked).map((s) => (
                <option key={s} value={s}>
                  {SOURCE_LABEL[s]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="Status"
          hint={flowStatus ? (lead?.status === "converted" ? "Converted leads stay converted." : "Set by the booking. Cancel the appointment to change it.") : undefined}
        >
          {(id) =>
            flowStatus ? (
              <Input id={id} value={LEAD_STATUS_LABEL[lead!.status]} disabled readOnly />
            ) : (
              <Select id={id} {...register("status")}>
                {formStatuses.map((s) => (
                  <option key={s} value={s}>
                    {LEAD_STATUS_LABEL[s]}
                  </option>
                ))}
              </Select>
            )
          }
        </Field>
        {status === "lost" && !flowStatus && (
          <Field label="Why was it lost?" required error={errors.lost_reason?.message} className="sm:col-span-2">
            {(id) => (
              <>
                <Input id={id} list="lead-lost-reasons" maxLength={300} placeholder="e.g. Not reachable" invalid={!!errors.lost_reason} {...register("lost_reason")} />
                <datalist id="lead-lost-reasons">
                  {LOST_REASONS.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
        )}

        <SectionLabel>Follow-up</SectionLabel>
        <Field label="Assigned to" optional>
          {(id) => (
            <Select id={id} {...register("assigned_to")}>
              <option value="">Unassigned</option>
              {activeStaff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Follow-up date" optional error={errors.follow_up_date?.message}>
          {(id) => <Input id={id} type="date" invalid={!!errors.follow_up_date} {...register("follow_up_date")} />}
        </Field>
        <Field label="Message / notes" optional error={errors.message?.message} className="sm:col-span-2">
          {(id) => (
            <Textarea id={id} rows={3} maxLength={500} placeholder="What they shared about their concern, timing or budget…" invalid={!!errors.message} {...register("message")} />
          )}
        </Field>
      </form>
    </Modal>
  );
}
