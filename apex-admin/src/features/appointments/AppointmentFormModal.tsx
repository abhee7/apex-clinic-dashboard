import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, CalendarCheck, CalendarClock, CalendarPlus, IndianRupee, Package, Search, Sparkles } from "lucide-react";
import type { AppointmentType, Gender, LeadRow } from "@/data/db";
import {
  isDuplicatePhone,
  PENDING_LEAD_STATUSES,
  scheduleErrorField,
  useActivePatientPackages,
  useClinicSettings,
  useConfirmRequest,
  useCreateAppointment,
  useCreatePatient,
  useDermatologists,
  usePatientHasVisits,
  usePatientLite,
  usePatientsByPhone,
  useRescheduleAppointment,
  useServices,
  useUpdateAppointment,
  type AppointmentFull,
  type PatientLite,
} from "@/data/api/appointments";
import { useConvertLead, useLead } from "@/data/api/leads";
import { toE164 } from "@/data/api/common";
import { Button, Field, Input, Modal, Segmented, Select, Textarea, useToast } from "@/components/ui";
import { errorMessage } from "@/lib/supabase";
import { isValidISODate } from "@/lib/dates";
import { cn, formatINR, formatTime12, formatWeekday } from "@/lib/utils";
import { PatientCombobox, SelectedPatientChip } from "./PatientPicker";
import { SlotPicker } from "./SlotPicker";
import { DuplicatePatientDialog } from "./DuplicatePatientDialog";
import { useNotifyPatient } from "./bits";
import {
  addMinutesISO,
  APPOINTMENT_TYPE_LABEL,
  APPOINTMENT_TYPES,
  doctorName,
  formatDuration,
  formatTimeRange,
  istDate,
  istISO,
  istParts,
  istTime,
  istToday,
  minutesBetween,
  toneFor,
} from "./schedule";
import { timeToMinutes } from "@/lib/dates";

/* =====================================================================
   Booking / reschedule modal (owned by Appointments). Other modules
   should open it through the deep link /appointments?new=1[&patientId=
   &leadId=&date=] rather than importing it.
   Staff-created bookings are saved as `confirmed`. A lead's pending
   request is confirmed through rpc confirm_appointment_request.
   ===================================================================== */

export interface BookingInitial {
  patientId?: string | null;
  leadId?: string | null;
  date?: string | null;
  time?: string | null;
  dermatologistId?: string | null;
  serviceId?: string | null;
  type?: AppointmentType | null;
}

export interface AppointmentFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Reschedule / edit mode when provided */
  appointment?: AppointmentFull | null;
  initial?: BookingInitial;
  onSaved?: (r: { id: string; startsAt: string }) => void;
}

const DURATIONS = [10, 15, 20, 30, 45, 60, 90, 120];
const GENDERS: { value: Gender; label: string }[] = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "other", label: "Other" },
];

const schema = z.object({
  type: z.enum(APPOINTMENT_TYPES as [AppointmentType, ...AppointmentType[]]),
  serviceId: z.string(),
  dermatologistId: z.string().min(1, "Choose a dermatologist"),
  date: z.string().refine(isValidISODate, "Choose a date"),
  time: z.string().min(1, "Pick a time slot"),
  duration: z.number({ invalid_type_error: "Choose a duration" }).int().min(5).max(480),
  fee: z.number({ invalid_type_error: "Enter the fee in rupees" }).min(0, "Fee can't be negative").max(500000, "That looks too high"),
  notes: z.string().max(2000, "Keep notes under 2000 characters"),
  packageId: z.string(),
  newName: z.string(),
  newPhone: z.string(),
  newGender: z.string(),
  newAge: z.string(),
});
type FormValues = z.infer<typeof schema>;

type Who = { kind: "search" } | { kind: "patient"; patient: PatientLite } | { kind: "lead"; lead: LeadRow } | { kind: "new" };

const EMPTY: FormValues = {
  type: "first_consultation",
  serviceId: "",
  dermatologistId: "",
  date: istToday(),
  time: "",
  duration: 30,
  fee: 0,
  notes: "",
  packageId: "",
  newName: "",
  newPhone: "",
  newGender: "",
  newAge: "",
};

const isPending = (l: LeadRow | null | undefined) => !!l && (PENDING_LEAD_STATUSES as readonly string[]).includes(l.status);

export function AppointmentFormModal({ open, onClose, appointment, initial, onSaved }: AppointmentFormModalProps) {
  const toast = useToast();
  const formId = useId();
  const isEdit = !!appointment;
  const notifier = useNotifyPatient();

  const derms = useDermatologists();
  const services = useServices();
  const settings = useClinicSettings();
  const defaultFee = Number(settings.data?.default_consultation_fee ?? 0);

  const prePatient = usePatientLite(open && !isEdit ? initial?.patientId : null);
  const preLead = useLead(open && !isEdit ? initial?.leadId : null);

  const [who, setWho] = useState<Who>({ kind: "search" });
  const [lead, setLead] = useState<LeadRow | null>(null);
  const [touched, setTouched] = useState({ type: false, duration: false, fee: false });
  const [dup, setDup] = useState<{ phone: string; name: string; values: FormValues } | null>(null);
  const [saving, setSaving] = useState(false);

  const createAppt = useCreateAppointment();
  const updateAppt = useUpdateAppointment();
  const reschedule = useRescheduleAppointment();
  const confirmReq = useConfirmRequest();
  const convert = useConvertLead();
  const createPatient = useCreatePatient();

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  /* ---------------------------------------------------------- prefill */
  const openKey = open ? `${appointment?.id ?? "new"}|${JSON.stringify(initial ?? {})}` : "";
  const initFor = useRef("");
  useEffect(() => {
    if (!openKey) {
      initFor.current = "";
      return;
    }
    if (initFor.current === openKey) return;
    // wait for prefill records
    if (!isEdit && ((initial?.patientId && prePatient.isLoading) || (initial?.leadId && preLead.isLoading))) return;
    if (derms.isLoading || services.isLoading || settings.isLoading) return;
    initFor.current = openKey;
    setDup(null);
    if (appointment) {
      reset({
        ...EMPTY,
        type: appointment.type,
        serviceId: appointment.service_id ?? "",
        dermatologistId: appointment.dermatologist_id ?? "",
        date: istDate(appointment.starts_at),
        time: istTime(appointment.starts_at),
        duration: minutesBetween(appointment.starts_at, appointment.ends_at),
        fee: Number(appointment.fee ?? 0),
        notes: appointment.notes ?? "",
        packageId: appointment.patient_package_id ?? "",
      });
      setTouched({ type: true, duration: true, fee: true });
      setWho({ kind: "search" });
      setLead(null);
      return;
    }
    const l = preLead.data ?? null;
    const p = prePatient.data ?? null;
    const today = istToday();
    const serviceId = initial?.serviceId ?? l?.service_id ?? "";
    const svc = (services.data ?? []).find((s) => s.id === serviceId);
    const type: AppointmentType = initial?.type ?? "first_consultation";
    const date = initial?.date && isValidISODate(initial.date) ? initial.date : l?.preferred_date && l.preferred_date >= today ? l.preferred_date : today;
    reset({
      ...EMPTY,
      type,
      serviceId,
      dermatologistId: initial?.dermatologistId ?? derms.data[0]?.id ?? "",
      date,
      time: initial?.time ?? "",
      duration: svc?.default_duration_min ?? 30,
      fee: type === "first_consultation" ? defaultFee : Number(svc?.default_price ?? defaultFee),
      notes: l?.concern ? `Concern: ${l.concern}` : "",
    });
    setTouched({ type: !!initial?.type, duration: false, fee: false });
    setLead(l);
    if (p) setWho({ kind: "patient", patient: p });
    else if (l?.patient_id) setWho({ kind: "search" });
    else if (l) setWho({ kind: "lead", lead: l });
    else setWho({ kind: "search" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey, prePatient.isLoading, preLead.isLoading, derms.isLoading, services.isLoading, settings.isLoading]);

  // A lead already linked to a patient: load that patient.
  const linkedPatient = usePatientLite(open && !isEdit && lead?.patient_id && who.kind === "search" ? lead.patient_id : null);
  useEffect(() => {
    if (linkedPatient.data && who.kind === "search") setWho({ kind: "patient", patient: linkedPatient.data });
  }, [linkedPatient.data, who.kind]);

  const v = watch();
  const patientId = isEdit ? appointment?.patient_id ?? null : who.kind === "patient" ? who.patient.id : null;
  const hasVisits = usePatientHasVisits(!isEdit ? patientId : null);
  const packages = useActivePatientPackages(patientId);
  const service = (services.data ?? []).find((s) => s.id === v.serviceId);
  const activeServices = (services.data ?? []).filter((s) => s.is_active || s.id === v.serviceId);
  const suggestedFee = v.type === "first_consultation" ? defaultFee : Number(service?.default_price ?? defaultFee);
  const usablePackages = (packages.data ?? []).filter(
    (p) => p.sessions_used < p.sessions_total && (!p.expires_on || p.expires_on >= istToday()) && (!v.serviceId || !p.package?.service_id || p.package.service_id === v.serviceId),
  );
  const scheduleLocked = isEdit && appointment && appointment.status !== "requested" && appointment.status !== "confirmed";

  // first consultation vs follow-up once we know the patient's history
  useEffect(() => {
    if (isEdit || touched.type || hasVisits.data === undefined) return;
    const t: AppointmentType = hasVisits.data ? "follow_up" : "first_consultation";
    if (t !== v.type) {
      setValue("type", t);
      if (!touched.fee) setValue("fee", t === "first_consultation" ? defaultFee : Number(service?.default_price ?? defaultFee));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasVisits.data]);

  const newPhoneE164 = who.kind === "new" && /^[6-9]\d{9}$/.test(v.newPhone) ? `+91${v.newPhone}` : null;
  const phoneMatches = usePatientsByPhone(newPhoneE164);

  const applyService = (serviceId: string, type: AppointmentType) => {
    const s = (services.data ?? []).find((x) => x.id === serviceId);
    if (!touched.duration && s) setValue("duration", s.default_duration_min);
    if (!touched.fee) setValue("fee", type === "first_consultation" ? defaultFee : Number(s?.default_price ?? defaultFee));
  };

  /* ---------------------------------------------------------- saving */
  const failed = (err: unknown) => {
    const field = scheduleErrorField(err);
    const msg = errorMessage(err);
    if (field) setError(field, { message: msg });
    else setError("root", { message: msg });
    toast({ tone: "error", title: msg });
  };

  const succeeded = (id: string, startsAt: string, title: string, template: "appointment_confirmed" | "appointment_rescheduled" | null) => {
    const dName = derms.data.find((d) => d.id === v.dermatologistId)?.full_name;
    const p = istParts(startsAt);
    toast({
      title,
      description: `${formatWeekday(p.date)} · ${formatTime12(istTime(startsAt))}${dName ? ` with ${doctorName(dName)}` : ""}`,
      action: template ? { label: "Notify patient", onClick: () => notifier.send({ templateKey: template, appointmentId: id }) } : undefined,
    });
    onSaved?.({ id, startsAt });
    onClose();
  };

  const times = (values: FormValues) => {
    const startsAt = istISO(values.date, values.time);
    return { startsAt, endsAt: addMinutesISO(startsAt, values.duration) };
  };

  const confirmLead = async (values: FormValues, l: LeadRow, choice: { patientId?: string | null; createNew?: boolean }) => {
    const { startsAt, endsAt } = times(values);
    const id = await confirmReq.mutateAsync({
      leadId: l.id,
      dermatologistId: values.dermatologistId,
      startsAt,
      endsAt,
      type: values.type,
      serviceId: values.serviceId || null,
      fee: values.fee,
      patientId: choice.patientId ?? null,
      createNewPatient: choice.createNew ?? false,
      notes: values.notes.trim() || null,
    });
    if (values.packageId) await updateAppt.mutateAsync({ id, patch: { patient_package_id: values.packageId } });
    return { id, startsAt };
  };

  const insertFor = async (values: FormValues, pid: string, leadId: string | null) => {
    const { startsAt, endsAt } = times(values);
    const row = await createAppt.mutateAsync({
      patient_id: pid,
      lead_id: leadId,
      dermatologist_id: values.dermatologistId,
      type: values.type,
      service_id: values.serviceId || null,
      starts_at: startsAt,
      ends_at: endsAt,
      fee: values.fee,
      notes: values.notes.trim() || null,
      patient_package_id: values.packageId || null,
    });
    return { id: row.id, startsAt };
  };

  const run = async (values: FormValues, choice?: { patientId?: string | null; createNew?: boolean }) => {
    setSaving(true);
    clearErrors("root");
    try {
      if (isEdit && appointment) {
        const { startsAt, endsAt } = times(values);
        const moved =
          new Date(startsAt).getTime() !== new Date(appointment.starts_at).getTime() ||
          new Date(endsAt).getTime() !== new Date(appointment.ends_at).getTime() ||
          values.dermatologistId !== (appointment.dermatologist_id ?? "");
        if (moved && !scheduleLocked) await reschedule.mutateAsync({ id: appointment.id, startsAt, endsAt, dermatologistId: values.dermatologistId });
        const patch: Record<string, unknown> = {};
        if (values.type !== appointment.type) patch.type = values.type;
        if ((values.serviceId || null) !== appointment.service_id) patch.service_id = values.serviceId || null;
        if (values.fee !== Number(appointment.fee ?? 0)) patch.fee = values.fee;
        if ((values.notes.trim() || null) !== appointment.notes) patch.notes = values.notes.trim() || null;
        if ((values.packageId || null) !== appointment.patient_package_id) patch.patient_package_id = values.packageId || null;
        if (Object.keys(patch).length) await updateAppt.mutateAsync({ id: appointment.id, patch });
        succeeded(appointment.id, moved ? startsAt : appointment.starts_at, moved ? "Appointment rescheduled" : "Appointment updated", moved ? "appointment_rescheduled" : null);
        return;
      }

      if (who.kind === "patient") {
        const r = lead && isPending(lead) ? await confirmLead(values, lead, { patientId: who.patient.id }) : await insertFor(values, who.patient.id, lead?.id ?? null);
        succeeded(r.id, r.startsAt, `Appointment booked for ${who.patient.full_name}`, "appointment_confirmed");
        return;
      }

      if (who.kind === "lead") {
        const l = who.lead;
        if (isPending(l)) {
          const r = await confirmLead(values, l, choice ?? {});
          succeeded(r.id, r.startsAt, `Appointment booked for ${l.full_name}`, "appointment_confirmed");
        } else {
          const pid = await convert.mutateAsync({ leadId: l.id, patientId: choice?.patientId ?? null, createNew: choice?.createNew ?? false });
          const r = await insertFor(values, pid, l.id);
          succeeded(r.id, r.startsAt, `Appointment booked for ${l.full_name}`, "appointment_confirmed");
        }
        return;
      }

      if (who.kind === "new") {
        const name = values.newName.trim().replace(/\s+/g, " ");
        let bad = false;
        if (name.length < 2) {
          setError("newName", { message: "Enter the patient's full name" });
          bad = true;
        }
        if (!/^[6-9]\d{9}$/.test(values.newPhone)) {
          setError("newPhone", { message: "Enter a valid 10-digit Indian mobile number" });
          bad = true;
        }
        const age = values.newAge.trim() ? Number(values.newAge) : null;
        if (age !== null && (!Number.isInteger(age) || age < 0 || age > 120)) {
          setError("newAge", { message: "Age 0–120" });
          bad = true;
        }
        if (bad) return;
        const patient = await createPatient.mutateAsync({
          full_name: name,
          phone: toE164(values.newPhone),
          gender: (values.newGender || null) as Gender | null,
          age_years: age,
          source: "walk_in",
        });
        // Keep the new patient selected so a failed booking can be retried without creating a duplicate.
        setWho({ kind: "patient", patient });
        const r = await insertFor(values, patient.id, null);
        succeeded(r.id, r.startsAt, `${patient.full_name} registered and booked`, "appointment_confirmed");
        return;
      }

      setError("root", { message: "Choose a patient, or register a new one." });
    } catch (err) {
      if (who.kind === "lead" && isDuplicatePhone(err)) {
        setDup({ phone: who.lead.phone_e164, name: who.lead.full_name, values });
        return;
      }
      failed(err);
    } finally {
      setSaving(false);
    }
  };

  const submit = handleSubmit((values) => run(values));

  /* ---------------------------------------------------------- render */
  const derm = derms.data.find((d) => d.id === v.dermatologistId);
  const duration = Number.isFinite(v.duration) ? v.duration : 30;
  const summary =
    v.date && isValidISODate(v.date)
      ? `${formatWeekday(v.date)} · ${v.time ? formatTimeRange(timeToMinutes(v.time), duration) : "time not set"}${derm ? ` with ${doctorName(derm.full_name)}` : ""}${
          Number.isFinite(v.fee) ? ` · ${formatINR(v.fee)}` : ""
        }`
      : "Choose a date and time";
  const durationOptions = DURATIONS.includes(duration) ? DURATIONS : [...DURATIONS, duration].sort((a, b) => a - b);
  const loadingPrefill = open && !isEdit && ((!!initial?.patientId && prePatient.isLoading) || (!!initial?.leadId && preLead.isLoading));
  const current = appointment ? { date: istDate(appointment.starts_at), time: istTime(appointment.starts_at) } : undefined;
  const patientError = who.kind === "search" && errors.root?.message?.startsWith("Choose a patient");

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="lg"
        title={isEdit ? (scheduleLocked ? "Edit appointment" : "Reschedule appointment") : "Schedule appointment"}
        description={
          appointment
            ? `${appointment.patient?.full_name ?? appointment.lead?.full_name ?? "Patient"} · ${appointment.appt_no} · currently ${formatWeekday(istDate(appointment.starts_at))} at ${formatTime12(istTime(appointment.starts_at))}`
            : "Book a consultation or procedure. The database blocks double-bookings, closed hours, holidays and leave."
        }
        icon={
          <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-600/15">
            {isEdit ? <CalendarClock size={17} /> : <CalendarPlus size={17} />}
          </span>
        }
        footer={
          <>
            <div className="mr-auto flex min-w-0 basis-full items-center gap-3 pb-1 sm:max-w-[60%] sm:basis-auto sm:pb-0">
              <span aria-hidden className={cn("h-2.5 w-2.5 shrink-0 rounded-full", v.time ? "bg-brand-500 shadow-[0_0_0_4px_rgb(20_184_166/0.15)]" : "bg-ink-300")} />
              <p className="truncate text-[13px] font-medium text-ink-900 tabular">{summary}</p>
            </div>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form={formId} loading={saving} disabled={loadingPrefill} icon={CalendarCheck}>
              {isEdit ? "Save changes" : lead && isPending(lead) ? "Confirm booking" : "Book appointment"}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="space-y-6">
          {errors.root?.message && !patientError && (
            <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-700 ring-1 ring-inset ring-rose-600/10">
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
              {errors.root.message}
            </div>
          )}

          {/* ---------------- Patient ---------------- */}
          <section>
            <SectionLabel required>Patient</SectionLabel>
            {isEdit && appointment ? (
              <SelectedPatientChip
                name={appointment.patient?.full_name ?? appointment.lead?.full_name ?? "Patient"}
                phone={appointment.patient?.phone_e164 ?? appointment.lead?.phone_e164 ?? ""}
                badge={appointment.patient?.patient_no ?? "Enquiry"}
              />
            ) : loadingPrefill ? (
              <div className="h-[62px] animate-pulse rounded-xl bg-muted" />
            ) : who.kind === "patient" ? (
              <SelectedPatientChip
                name={who.patient.full_name}
                phone={who.patient.phone_e164}
                badge={who.patient.patient_no}
                onChange={lead ? undefined : () => setWho({ kind: "search" })}
              />
            ) : who.kind === "lead" ? (
              <div className="space-y-1.5">
                <SelectedPatientChip name={who.lead.full_name} phone={who.lead.phone_e164} badge={`Enquiry ${who.lead.lead_no}`} badgeTone="sky" />
                <p className="text-[12px] text-ink-500">A patient record is created (or the matching one linked) when you book.</p>
              </div>
            ) : who.kind === "search" ? (
              <>
                <PatientCombobox
                  defaultOpen
                  invalid={!!patientError}
                  onPick={(p) => {
                    setWho({ kind: "patient", patient: p });
                    clearErrors("root");
                  }}
                  onNew={(q) => {
                    const t = q.trim();
                    const digits = t.replace(/\D/g, "").slice(-10);
                    setValue("newName", /\d/.test(t) ? "" : t);
                    setValue("newPhone", /\d/.test(t) ? digits : "");
                    setValue("newGender", "");
                    setValue("newAge", "");
                    clearErrors();
                    setWho({ kind: "new" });
                  }}
                />
                {patientError && (
                  <p role="alert" className="mt-1.5 text-[12px] font-medium text-rose-600">
                    Choose a patient, or register a new one.
                  </p>
                )}
              </>
            ) : (
              <div className="rounded-xl bg-canvas p-3.5 ring-1 ring-line">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Full name" required error={errors.newName?.message}>
                    {(id) => <Input id={id} placeholder="e.g. Riya Shah" autoComplete="off" invalid={!!errors.newName} {...register("newName")} />}
                  </Field>
                  <Field label="Mobile number" required error={errors.newPhone?.message}>
                    {(id) => (
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-[13px] text-ink-400">+91</span>
                        <Input
                          id={id}
                          type="tel"
                          inputMode="numeric"
                          placeholder="98200 12345"
                          autoComplete="off"
                          maxLength={10}
                          className="pl-11 tabular"
                          invalid={!!errors.newPhone}
                          {...register("newPhone", { onChange: (e) => setValue("newPhone", String(e.target.value).replace(/\D/g, "").slice(0, 10)) })}
                        />
                      </div>
                    )}
                  </Field>
                  <Field label="Gender" optional>
                    <Segmented<string>
                      ariaLabel="Gender"
                      value={v.newGender}
                      onChange={(g) => setValue("newGender", v.newGender === g ? "" : g)}
                      className="w-full [&>button]:flex-1 [&>button]:justify-center"
                      options={GENDERS}
                    />
                  </Field>
                  <Field label="Age" optional error={errors.newAge?.message}>
                    {(id) => <Input id={id} inputMode="numeric" maxLength={3} placeholder="—" invalid={!!errors.newAge} {...register("newAge")} />}
                  </Field>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  {phoneMatches.data && phoneMatches.data.length > 0 ? (
                    <span className="text-ink-600">
                      This number is registered to{" "}
                      {phoneMatches.data.slice(0, 3).map((p, i) => (
                        <span key={p.id}>
                          {i > 0 && ", "}
                          <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => setWho({ kind: "patient", patient: p })}>
                            {p.full_name} ({p.patient_no})
                          </button>
                        </span>
                      ))}
                      . Pick one to use the existing record, or continue to register a family member.
                    </span>
                  ) : (
                    <span className="text-ink-500">A patient record is created with these details. You can complete it later in Patients.</span>
                  )}
                  <button type="button" onClick={() => setWho({ kind: "search" })} className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">
                    <Search size={12} /> Search existing instead
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* ---------------- Visit ---------------- */}
          <section className="grid gap-4 sm:grid-cols-2">
            <Field label="Service" optional error={errors.serviceId?.message}>
              {(id) => (
                <Select
                  id={id}
                  {...register("serviceId", {
                    onChange: (e) => applyService(String(e.target.value), v.type),
                  })}
                >
                  <option value="">General consultation (no specific service)</option>
                  {activeServices.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.is_active ? "" : " (inactive)"}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Appointment type" required error={errors.type?.message}>
              {(id) => (
                <Select
                  id={id}
                  {...register("type", {
                    onChange: (e) => {
                      setTouched((t) => ({ ...t, type: true }));
                      applyService(v.serviceId, e.target.value as AppointmentType);
                    },
                  })}
                >
                  {APPOINTMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {APPOINTMENT_TYPE_LABEL[t]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </section>

          {/* ---------------- Dermatologist ---------------- */}
          <section>
            <SectionLabel required>Dermatologist</SectionLabel>
            {derms.data.length === 0 && !derms.isLoading ? (
              <p className="rounded-xl bg-canvas px-4 py-3 text-[12.5px] text-ink-600 ring-1 ring-line">
                No active dermatologists yet. An administrator can invite one from Staff.
              </p>
            ) : (
              <div role="radiogroup" aria-label="Dermatologist" className="grid gap-2 sm:grid-cols-3">
                {derms.data.map((d) => {
                  const active = v.dermatologistId === d.id;
                  const tone = toneFor(d.calendar_tone, d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={!!scheduleLocked}
                      onClick={() => {
                        setValue("dermatologistId", d.id, { shouldValidate: true });
                        clearErrors(["time", "dermatologistId"]);
                      }}
                      className={cn(
                        "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left ring-1 transition-[box-shadow,background] duration-150 disabled:opacity-60",
                        active ? "bg-brand-50/60 shadow-glow ring-[1.5px] ring-brand-500" : "bg-white ring-line-strong hover:ring-ink-300",
                      )}
                    >
                      <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold", tone.soft, tone.text)}>
                        {d.full_name
                          .replace(/^dr\.?\s+/i, "")
                          .split(/\s+/)
                          .map((x) => x[0])
                          .slice(0, 2)
                          .join("")
                          .toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-ink-900">{doctorName(d.full_name)}</span>
                        <span className="block truncate text-[11.5px] text-ink-500">{d.registration_no ? `Reg. ${d.registration_no}` : "Dermatologist"}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {errors.dermatologistId?.message && <p className="mt-1.5 text-[12px] font-medium text-rose-600">{errors.dermatologistId.message}</p>}
          </section>

          {/* ---------------- Date & time ---------------- */}
          {scheduleLocked ? (
            <p className="rounded-xl bg-canvas px-4 py-3 text-[12.5px] text-ink-600 ring-1 ring-line">
              This appointment is {appointment?.status.replace(/_/g, " ")}, so its time can no longer change. You can still edit the details below.
            </p>
          ) : (
            <section>
              <div className="mb-2 flex items-center justify-between gap-3">
                <SectionLabel required className="mb-0">
                  Date & time
                </SectionLabel>
                <input
                  type="date"
                  aria-label="Pick another date"
                  value={v.date}
                  min={istToday()}
                  onChange={(e) => {
                    setValue("date", e.target.value, { shouldValidate: true });
                    setValue("time", "");
                    clearErrors(["time", "date"]);
                  }}
                  className="h-8 rounded-lg bg-white px-2.5 text-[12.5px] text-ink-700 ring-1 ring-inset ring-line-strong tabular hover:ring-ink-300 focus:outline-none focus:ring-[1.5px] focus:ring-brand-500"
                />
              </div>
              <SlotPicker
                dermatologistId={v.dermatologistId}
                date={v.date}
                onDate={(date) => {
                  setValue("date", date, { shouldValidate: true });
                  if (!current || current.date !== date) setValue("time", "");
                  clearErrors(["time", "date"]);
                }}
                time={v.time}
                onTime={(t) => {
                  setValue("time", t, { shouldValidate: true });
                  clearErrors("time");
                }}
                duration={duration}
                excludeId={appointment?.id}
                current={current}
              />
              {(errors.date?.message || errors.time?.message) && (
                <p role="alert" className="mt-1.5 text-[12px] font-medium text-rose-600">
                  {errors.date?.message ?? errors.time?.message}
                </p>
              )}
            </section>
          )}

          {/* ---------------- Duration / fee / package ---------------- */}
          <section className="grid gap-4 sm:grid-cols-2">
            <Field label="Duration" hint={touched.duration ? undefined : service ? "From the service's default" : undefined} error={errors.duration?.message}>
              {(id) => (
                <Select
                  id={id}
                  disabled={!!scheduleLocked}
                  {...register("duration", { valueAsNumber: true, onChange: () => setTouched((t) => ({ ...t, duration: true })) })}
                >
                  {durationOptions.map((d) => (
                    <option key={d} value={d}>
                      {formatDuration(d)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              label="Fee"
              required
              error={errors.fee?.message}
              hint={
                Number.isFinite(v.fee) && v.fee !== suggestedFee ? (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
                    onClick={() => {
                      setValue("fee", suggestedFee, { shouldValidate: true });
                      setTouched((t) => ({ ...t, fee: false }));
                    }}
                  >
                    <Sparkles size={11} /> Use {v.type === "first_consultation" ? "consultation fee" : "service price"} {formatINR(suggestedFee)}
                  </button>
                ) : v.type === "first_consultation" ? (
                  "Clinic consultation fee"
                ) : service?.default_price != null ? (
                  "Service price"
                ) : (
                  "Clinic consultation fee"
                )
              }
            >
              {(id) => (
                <Input
                  id={id}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={50}
                  icon={IndianRupee}
                  className="tabular"
                  invalid={!!errors.fee}
                  {...register("fee", { valueAsNumber: true, onChange: () => setTouched((t) => ({ ...t, fee: true })) })}
                />
              )}
            </Field>
            {patientId && usablePackages.length > 0 && (
              <Field label="Use a package session" optional hint="A session is deducted automatically when the visit is completed." className="sm:col-span-2">
                {(id) => (
                  <div className="relative">
                    <Package size={15} className="pointer-events-none absolute left-3 top-1/2 z-[1] -translate-y-1/2 text-ink-400" />
                    <Select id={id} className="pl-9" {...register("packageId")}>
                      <option value="">Don't use a package</option>
                      {usablePackages.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.package?.name ?? "Package"} · {p.sessions_total - p.sessions_used} of {p.sessions_total} left
                          {p.expires_on ? ` · expires ${p.expires_on}` : ""}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
              </Field>
            )}
          </section>

          <Field label="Notes" optional error={errors.notes?.message}>
            {(id) => (
              <Textarea id={id} rows={2} placeholder="Anything the dermatologist should know (non-clinical)" invalid={!!errors.notes} {...register("notes")} />
            )}
          </Field>
        </form>
      </Modal>

      <DuplicatePatientDialog
        open={!!dup}
        phone={dup?.phone ?? null}
        name={dup?.name ?? ""}
        pending={saving}
        onClose={() => setDup(null)}
        onChoose={(pid) => {
          const values = dup?.values;
          setDup(null);
          if (values) void run(values, pid ? { patientId: pid } : { createNew: true });
        }}
      />
      {notifier.element}
    </>
  );
}

function SectionLabel({ children, required, className }: { children: ReactNode; required?: boolean; className?: string }) {
  return (
    <div className={cn("mb-2 flex items-center gap-1 text-[12.5px] font-medium text-ink-700", className)}>
      {children}
      {required && <span className="text-rose-500">*</span>}
    </div>
  );
}
