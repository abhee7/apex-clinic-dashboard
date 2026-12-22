import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Building2, Clock, FileText, Globe2, IndianRupee, Mail, MapPin, Phone, Receipt, ShieldCheck, Timer } from "lucide-react";
import { useUpdateClinicSettings, type ClinicSettingsRow } from "@/data/api/settings";
import type { TablesUpdate } from "@/data/db";
import { useAuth } from "@/auth";
import { errorMessage } from "@/lib/supabase";
import { formatINR } from "@/lib/utils";
import { formatDateTimeIST } from "@/pages/staff/staffUtils";
import { Card, CardBody, CardHeader, ConfirmDialog, Field, Input, Select, Switch, Textarea, useToast } from "@/components/ui";
import { SaveBar } from "./SaveBar";

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const SLOT_OPTIONS = [5, 10, 15, 20, 30, 45, 60, 90, 120];

const intIn = (min: number, max: number, msg: string) =>
  z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max, msg);

const schema = z.object({
  name: z.string().trim().min(2, "Enter the clinic name").max(120),
  legal_name: z.string().trim().max(160),
  address: z.string().trim().max(300),
  phone: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\+?[\d\s-]{8,16}$/.test(v), "Enter a phone number (digits, spaces or dashes)"),
  email: z.string().trim().refine((v) => v === "" || z.string().email().safeParse(v).success, "Enter a valid email address"),
  gstin: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v === "" || GSTIN_RE.test(v), "GSTIN should look like 27ABCDE1234F1Z5"),
  invoice_prefix: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z0-9]{1,10}$/.test(v), "1–10 capital letters or digits"),
  default_consultation_fee: z
    .string()
    .trim()
    .refine((v) => /^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= 1_000_000, "Enter a fee in rupees"),
  slot_minutes: intIn(5, 120, "Choose a slot length"),
  enquiry_retention_days: intIn(30, 3650, "Between 30 and 3650 days"),
  idle_timeout_minutes: intIn(5, 240, "Between 5 and 240 minutes"),
  invoice_footer: z.string().trim().max(500, "Keep it under 500 characters"),
  prescription_footer: z.string().trim().max(500, "Keep it under 500 characters"),
});
type Values = z.infer<typeof schema>;
type FormIn = z.input<typeof schema>;

function toValues(s: ClinicSettingsRow): FormIn {
  return {
    name: s.name,
    legal_name: s.legal_name ?? "",
    address: s.address ?? "",
    phone: s.phone ?? "",
    email: s.email ?? "",
    gstin: s.gstin ?? "",
    invoice_prefix: s.invoice_prefix,
    default_consultation_fee: String(s.default_consultation_fee),
    slot_minutes: String(s.slot_minutes),
    enquiry_retention_days: String(s.enquiry_retention_days),
    idle_timeout_minutes: String(s.idle_timeout_minutes),
    invoice_footer: s.invoice_footer ?? "",
    prescription_footer: s.prescription_footer ?? "",
  };
}

/** Financial-year label for today, e.g. "2026-27". */
function fyLabel(d = new Date()) {
  const y = d.getFullYear();
  const start = d.getMonth() >= 3 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/**
 * clinic_settings.require_mfa (security review M5): owner/admin/dermatologist accounts must use
 * two-step sign-in. Only the owner can change it; turning it off is confirmed first.
 */
function MfaPolicyCard({ settings }: { settings: ClinicSettingsRow }) {
  const { role } = useAuth();
  const toast = useToast();
  const update = useUpdateClinicSettings();
  const [confirmOff, setConfirmOff] = useState(false);
  const required = (settings as ClinicSettingsRow & { require_mfa?: boolean }).require_mfa !== false;
  if (role !== "owner") return null;
  const apply = (on: boolean) =>
    update.mutate({ require_mfa: on } as TablesUpdate<"clinic_settings">, {
      onSuccess: () =>
        toast({
          title: on ? "Two-step sign-in required" : "Two-step sign-in no longer required",
          description: on ? "Owner, admin and dermatologist accounts will be asked to set it up at their next sign-in." : "Staff can still keep their authenticators.",
        }),
      onError: (e) => toast({ tone: "error", title: "Couldn't change the setting", description: errorMessage(e) }),
    });
  return (
    <Card>
      <CardHeader title="Sign-in security" subtitle="Applies to accounts that can see clinical or administrative data." icon={ShieldCheck} />
      <CardBody>
        <Switch
          checked={required}
          onChange={(on) => (on ? apply(true) : setConfirmOff(true))}
          label="Require two-step sign-in for owner, admin and dermatologist accounts"
          description="A code from an authenticator app after the password. The database refuses patient data to these accounts without it."
        />
      </CardBody>
      <ConfirmDialog
        open={confirmOff}
        onClose={() => setConfirmOff(false)}
        danger
        title="Stop requiring two-step sign-in?"
        description="Anyone who learns an owner, admin or dermatologist password could then read patient and clinical records. Only turn this off temporarily, for example while a doctor replaces a lost phone."
        confirmLabel="Turn off"
        onConfirm={() => apply(false)}
      />
    </Card>
  );
}

export function ClinicTab({ settings }: { settings: ClinicSettingsRow }) {
  const toast = useToast();
  const update = useUpdateClinicSettings();
  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isDirty },
  } = useForm<FormIn, unknown, Values>({ resolver: zodResolver(schema), defaultValues: toValues(settings) });

  // Pick up changes saved elsewhere (another admin) while the form is clean.
  useEffect(() => {
    if (!isDirty) reset(toValues(settings));
    // isDirty deliberately omitted so typing never triggers a reset
  }, [settings, reset]);

  const live = watch();
  const nullIfEmpty = (v: string) => (v === "" ? null : v);

  const save = (v: Values) =>
    update.mutate(
      {
        name: v.name,
        legal_name: nullIfEmpty(v.legal_name),
        address: nullIfEmpty(v.address),
        phone: nullIfEmpty(v.phone),
        email: nullIfEmpty(v.email),
        gstin: nullIfEmpty(v.gstin),
        invoice_prefix: v.invoice_prefix,
        default_consultation_fee: Number(v.default_consultation_fee),
        slot_minutes: Number(v.slot_minutes),
        enquiry_retention_days: Number(v.enquiry_retention_days),
        idle_timeout_minutes: Number(v.idle_timeout_minutes),
        invoice_footer: nullIfEmpty(v.invoice_footer),
        prescription_footer: nullIfEmpty(v.prescription_footer),
      },
      {
        onSuccess: (row) => {
          reset(toValues(row));
          toast({ title: "Clinic settings saved", description: "Used from now on for invoices, prescriptions, messages and booking." });
        },
        onError: (e) =>
          toast({
            tone: "error",
            title: "Couldn't save",
            description:
              (e as { code?: string }).code === "23514"
                ? "The database rejected one of the values as out of range. Check the sign-out time, slot length and retention days."
                : errorMessage(e),
          }),
      },
    );

  const err = (k: keyof Values) => errors[k]?.message;
  const prefix = (live.invoice_prefix || "").toUpperCase();

  return (
    <form onSubmit={handleSubmit(save)} noValidate>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-6">
        <div className="space-y-5">
          <MfaPolicyCard settings={settings} />
          <Card>
            <CardHeader title="Clinic profile" subtitle="Printed on invoices, prescriptions and used in patient messages." icon={Building2} />
            <CardBody>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Clinic name" required error={err("name")}>
                  {(id) => <Input id={id} invalid={!!errors.name} {...register("name")} />}
                </Field>
                <Field label="Legal / registered name" optional error={err("legal_name")} hint="If different from the clinic name (for tax invoices).">
                  {(id) => <Input id={id} invalid={!!errors.legal_name} {...register("legal_name")} />}
                </Field>
                <Field label="Address" optional error={err("address")} className="sm:col-span-2">
                  {(id) => <Textarea id={id} rows={2} invalid={!!errors.address} placeholder="Street, area, city, PIN" {...register("address")} />}
                </Field>
                <Field label="Phone" optional error={err("phone")} hint="Shown to patients in messages as {{clinic_phone}}.">
                  {(id) => <Input id={id} type="tel" icon={Phone} className="tabular" invalid={!!errors.phone} {...register("phone")} />}
                </Field>
                <Field label="Email" optional error={err("email")}>
                  {(id) => <Input id={id} type="email" icon={Mail} invalid={!!errors.email} {...register("email")} />}
                </Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Billing" subtitle="Fees, tax registration and invoice numbering." icon={Receipt} />
            <CardBody>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Default consultation fee (₹)" required error={err("default_consultation_fee")} hint="Used when a service has no price of its own.">
                  {(id) => (
                    <Input id={id} type="number" inputMode="decimal" min={0} step={50} icon={IndianRupee} className="tabular" invalid={!!errors.default_consultation_fee} {...register("default_consultation_fee")} />
                  )}
                </Field>
                <Field label="GSTIN" optional error={err("gstin")} hint="Printed on invoices when set.">
                  {(id) => <Input id={id} placeholder="27ABCDE1234F1Z5" className="font-mono uppercase" maxLength={15} invalid={!!errors.gstin} {...register("gstin")} />}
                </Field>
                <Field
                  label="Invoice prefix"
                  required
                  error={err("invoice_prefix")}
                  hint={
                    <>
                      Next invoices look like <span className="font-mono text-ink-700">{prefix || "APX"}/{fyLabel()}/0001</span>. Issued numbers never change.
                    </>
                  }
                >
                  {(id) => <Input id={id} maxLength={10} className="font-mono uppercase" invalid={!!errors.invoice_prefix} {...register("invoice_prefix")} />}
                </Field>
                <Field label="Invoice footer" optional error={err("invoice_footer")} className="sm:col-span-2" hint="e.g. payment terms or a thank-you line.">
                  {(id) => <Textarea id={id} rows={2} invalid={!!errors.invoice_footer} {...register("invoice_footer")} />}
                </Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Appointments & records" subtitle="Booking grid, prescriptions, sign-out and data retention." icon={FileText} />
            <CardBody>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Appointment slot length" required error={err("slot_minutes")} hint="The step used by the booking slot picker.">
                  {(id) => (
                    <Select id={id} invalid={!!errors.slot_minutes} {...register("slot_minutes")}>
                      {[...new Set([...SLOT_OPTIONS, Number(settings.slot_minutes)])]
                        .sort((a, b) => a - b)
                        .map((m) => (
                          <option key={m} value={String(m)}>
                            {m} minutes
                          </option>
                        ))}
                    </Select>
                  )}
                </Field>
                <Field
                  label="Keep unconverted website enquiries for"
                  required
                  error={err("enquiry_retention_days")}
                  hint="Website enquiries that never became patients are deleted after this many days."
                >
                  {(id) => <Input id={id} type="number" inputMode="numeric" min={30} max={3650} icon={Timer} className="tabular" invalid={!!errors.enquiry_retention_days} {...register("enquiry_retention_days")} />}
                </Field>
                <Field
                  label="Automatic sign-out after inactivity (minutes)"
                  required
                  error={err("idle_timeout_minutes")}
                  hint="5–240 minutes. Staff are signed out after this long without activity; applies at their next sign-in or reload."
                >
                  {(id) => <Input id={id} type="number" inputMode="numeric" min={5} max={240} step={5} icon={Timer} className="tabular" invalid={!!errors.idle_timeout_minutes} {...register("idle_timeout_minutes")} />}
                </Field>
                <Field label="Prescription footer" optional error={err("prescription_footer")} className="sm:col-span-2" hint="Printed at the bottom of every prescription.">
                  {(id) => <Textarea id={id} rows={2} invalid={!!errors.prescription_footer} {...register("prescription_footer")} />}
                </Field>
                <Field label="Time zone" hint="All clinic times use India Standard Time. This is fixed.">
                  {(id) => <Input id={id} icon={Globe2} value={`${settings.timezone} (IST, UTC+05:30)`} disabled readOnly />}
                </Field>
              </div>
            </CardBody>
          </Card>
        </div>

        {/* Live preview */}
        <aside className="space-y-5 xl:sticky xl:top-24 xl:self-start">
          <Card className="overflow-hidden">
            <div className="h-[3px] bg-gradient-to-r from-champagne-200 via-champagne-400 to-champagne-200" />
            <div className="px-5 pb-5 pt-4">
              <p className="text-[11px] font-medium text-ink-400">Invoice header preview</p>
              <p className="mt-3 font-display text-[20px] font-[500] leading-tight tracking-[-0.02em] text-ink-950">{live.name || "Clinic name"}</p>
              {live.legal_name && <p className="mt-0.5 text-[12px] text-ink-500">{live.legal_name}</p>}
              <p className="mt-2 whitespace-pre-line text-[12px] leading-relaxed text-ink-500">
                {live.address ? (
                  <span className="inline-flex items-start gap-1">
                    <MapPin size={12} className="mt-0.5 shrink-0" />
                    {live.address}
                  </span>
                ) : (
                  <span className="text-ink-300">Address not set</span>
                )}
              </p>
              <p className="mt-1 text-[12px] text-ink-500">{[live.phone, live.email].filter(Boolean).join(" · ") || <span className="text-ink-300">Contact not set</span>}</p>
              {live.gstin && (
                <p className="mt-1.5 text-[11.5px] text-ink-500">
                  GSTIN <span className="font-mono uppercase text-ink-700">{live.gstin.toUpperCase()}</span>
                </p>
              )}
              <div className="my-4 h-px bg-gradient-to-r from-transparent via-champagne-300 to-transparent" />
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-ink-500">Invoice no.</span>
                <span className="font-mono text-ink-800">
                  {prefix || "APX"}/{fyLabel()}/0001
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[12px]">
                <span className="text-ink-500">Consultation</span>
                <span className="font-semibold text-ink-900 tabular">{formatINR(Number(live.default_consultation_fee) || 0)}</span>
              </div>
              {live.invoice_footer && <p className="mt-3 border-t border-line pt-2 text-[11px] text-ink-400">{live.invoice_footer}</p>}
            </div>
          </Card>
          <p className="flex items-center gap-1.5 px-1 text-[11.5px] text-ink-400">
            <Clock size={12} /> Last saved {formatDateTimeIST(settings.updated_at)}
          </p>
        </aside>
      </div>

      <SaveBar show={isDirty} saving={update.isPending} onDiscard={() => reset(toValues(settings))} submit />
    </form>
  );
}
