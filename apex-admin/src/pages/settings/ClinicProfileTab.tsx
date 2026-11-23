import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AnimatePresence, motion } from "framer-motion";
import { Building2, Clock, IndianRupee, Mail, MapPin, Phone, UserRound } from "lucide-react";
import { useData } from "@/data/store";
import { normalizePhone } from "@/data/selectors";
import { Avatar, Button, Card, CardBody, CardHeader, Field, Input, useToast } from "@/components/ui";
import { formatINR } from "@/lib/utils";
import type { ClinicSettings } from "@/types";

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const schema = z.object({
  clinicName: z.string().trim().min(2, "Enter the clinic name").max(80),
  tagline: z.string().trim().max(80, "Keep the tagline under 80 characters"),
  phone: z.string().trim().refine((v) => normalizePhone(v).length === 10, "Enter a 10-digit phone number"),
  email: z.string().trim().email("Enter a valid email address"),
  address: z.string().trim().min(5, "Enter the street address").max(160),
  city: z.string().trim().min(2, "Enter the city and PIN code").max(60),
  hours: z.string().trim().min(3, "Describe the opening hours").max(120),
  consultationFee: z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v) && Number(v) <= 100000, "Enter a fee in whole rupees (max ₹1,00,000)"),
  gstin: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v === "" || GSTIN_RE.test(v), "GSTIN should look like 27ABCDE1234F1Z5"),
  adminName: z.string().trim().min(2, "Enter your name").max(80),
  adminRole: z.string().trim().min(2, "Enter your role").max(60),
  adminEmail: z.string().trim().email("Enter a valid email address"),
});
type Values = z.infer<typeof schema>;

function toValues(s: ClinicSettings): Values {
  return {
    clinicName: s.clinicName,
    tagline: s.tagline,
    phone: s.phone,
    email: s.email,
    address: s.address,
    city: s.city,
    hours: s.hours,
    consultationFee: String(s.consultationFee),
    gstin: s.gstin ?? "",
    adminName: s.adminName,
    adminRole: s.adminRole,
    adminEmail: s.adminEmail,
  };
}

export function ClinicProfileTab() {
  const { db, updateSettings } = useData();
  const toast = useToast();
  const settings = db.settings;
  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(settings) });

  // pick up external changes (e.g. demo reset) when the form is clean
  useEffect(() => {
    if (!isDirty) reset(toValues(settings));
    // isDirty deliberately omitted so typing never triggers a reset
  }, [settings, reset]);

  const live = watch();

  const save = (v: Values) => {
    const patch: Partial<ClinicSettings> = {
      ...v,
      consultationFee: Number(v.consultationFee),
      gstin: v.gstin || undefined,
    };
    updateSettings(patch);
    reset(toValues({ ...settings, ...patch }));
    toast({ title: "Settings saved", description: "Clinic profile updated across the dashboard and invoices." });
  };

  const err = (k: keyof Values) => errors[k]?.message;

  return (
    <form onSubmit={handleSubmit(save)} noValidate>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-6">
        <div className="space-y-5">
          <Card>
            <CardHeader title="Clinic profile" subtitle="Shown on invoices, receipts and patient communication." icon={Building2} />
            <CardBody>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Clinic name" required error={err("clinicName")}>
                  {(id) => <Input id={id} invalid={Boolean(errors.clinicName)} {...register("clinicName")} />}
                </Field>
                <Field label="Tagline" optional error={err("tagline")}>
                  {(id) => <Input id={id} placeholder="Dermatology · Hair · Aesthetics" invalid={Boolean(errors.tagline)} {...register("tagline")} />}
                </Field>
                <Field label="Phone" required error={err("phone")}>
                  {(id) => <Input id={id} type="tel" icon={Phone} className="tabular" invalid={Boolean(errors.phone)} {...register("phone")} />}
                </Field>
                <Field label="Email" required error={err("email")}>
                  {(id) => <Input id={id} type="email" icon={Mail} invalid={Boolean(errors.email)} {...register("email")} />}
                </Field>
                <Field label="Address" required error={err("address")} className="sm:col-span-2">
                  {(id) => <Input id={id} icon={MapPin} invalid={Boolean(errors.address)} {...register("address")} />}
                </Field>
                <Field label="City & PIN" required error={err("city")}>
                  {(id) => <Input id={id} placeholder="Pune 411037" invalid={Boolean(errors.city)} {...register("city")} />}
                </Field>
                <Field label="Opening hours" required error={err("hours")}>
                  {(id) => <Input id={id} icon={Clock} invalid={Boolean(errors.hours)} {...register("hours")} />}
                </Field>
                <Field label="Consultation fee (₹)" required error={err("consultationFee")} hint="Default fee for a first consultation.">
                  {(id) => <Input id={id} type="number" inputMode="numeric" min={0} step={50} icon={IndianRupee} className="tabular" invalid={Boolean(errors.consultationFee)} {...register("consultationFee")} />}
                </Field>
                <Field label="GSTIN" optional error={err("gstin")} hint="Printed on invoices when set.">
                  {(id) => <Input id={id} placeholder="27ABCDE1234F1Z5" className="font-mono uppercase" maxLength={15} invalid={Boolean(errors.gstin)} {...register("gstin")} />}
                </Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Admin profile" subtitle="The account shown in the top bar." icon={UserRound} />
            <CardBody>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Name" required error={err("adminName")}>
                  {(id) => <Input id={id} invalid={Boolean(errors.adminName)} {...register("adminName")} />}
                </Field>
                <Field label="Role" required error={err("adminRole")}>
                  {(id) => <Input id={id} invalid={Boolean(errors.adminRole)} {...register("adminRole")} />}
                </Field>
                <Field label="Email" required error={err("adminEmail")}>
                  {(id) => <Input id={id} type="email" invalid={Boolean(errors.adminEmail)} {...register("adminEmail")} />}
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
              <p className="mt-3 text-[10px] font-semibold uppercase tracking-[0.22em] text-champagne-600">{live.tagline || "Tagline"}</p>
              <p className="mt-1 font-display text-[20px] font-[500] leading-tight tracking-[-0.02em] text-ink-950">{live.clinicName || "Clinic name"}</p>
              <p className="mt-2 text-[12px] leading-relaxed text-ink-500">
                {live.address}
                {live.city ? `, ${live.city}` : ""}
                <br />
                {live.phone} · {live.email}
              </p>
              {live.gstin && (
                <p className="mt-1.5 text-[11.5px] text-ink-500">
                  GSTIN <span className="font-mono uppercase text-ink-700">{live.gstin}</span>
                </p>
              )}
              <div className="my-4 h-px bg-gradient-to-r from-transparent via-champagne-300 to-transparent" />
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-ink-500">First consultation</span>
                <span className="font-semibold text-ink-900 tabular">{formatINR(Number(live.consultationFee) || 0)}</span>
              </div>
              <p className="mt-2 text-[11.5px] text-ink-400">{live.hours}</p>
            </div>
          </Card>
          <Card className="flex items-center gap-3 p-4">
            <Avatar name={live.adminName || "Admin"} size="md" />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-ink-900">{live.adminName || "Your name"}</p>
              <p className="truncate text-[12px] text-ink-500">
                {live.adminRole} · {live.adminEmail}
              </p>
            </div>
          </Card>
        </aside>
      </div>

      {/* Sticky save bar */}
      <AnimatePresence>
        {isDirty && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            className="sticky bottom-4 z-30 mt-6"
          >
            <div className="mx-auto flex max-w-[720px] flex-wrap items-center justify-between gap-3 rounded-2xl bg-navy-900 px-4 py-3 text-white shadow-pop ring-1 ring-white/10 sm:px-5">
              <span className="flex items-center gap-2 text-[13px] font-medium">
                <span className="h-2 w-2 rounded-full bg-champagne-400" aria-hidden />
                You have unsaved changes
              </span>
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" className="text-white/75 hover:bg-white/10 hover:text-white" onClick={() => reset(toValues(settings))}>
                  Discard
                </Button>
                <Button variant="primary" size="sm" type="submit" loading={isSubmitting}>
                  Save changes
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </form>
  );
}
