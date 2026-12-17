import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CalendarCheck, CalendarClock, CalendarPlus, IndianRupee, Search, Sparkles } from "lucide-react";
import {
  APPOINTMENT_DURATION,
  APPOINTMENT_STATUSES,
  APPOINTMENT_TYPES,
  SERVICES,
  type Appointment,
  type AppointmentStatus,
  type AppointmentType,
  type DB,
  type NewAppointment,
  type Service,
} from "@/types";
import { useData } from "@/data/store";
import {
  clinicHoursError,
  clinicHoursFor,
  findConflictIn,
  isActiveAppointment,
  isValidPhone,
  leadById,
  normalizePhone,
  patientById,
} from "@/data/selectors";
import { Button, Field, Input, Modal, Select, Textarea, useToast } from "@/components/ui";
import { TONE_CLASSES } from "@/lib/status";
import { cn, formatINR, formatTime12, formatWeekday } from "@/lib/utils";
import { PatientCombobox, SelectedPatientChip, type PersonPick } from "./PatientPicker";
import {
  DURATION_OPTIONS,
  daySlots,
  formatTimeRange,
  isPastSlot,
  nextOpenDate,
  suggestedFee,
  type SlotInfo,
} from "./schedule";
import { addDaysISO, isValidISODate, todayISO, MONTHS_SHORT, WEEKDAYS_SHORT } from "@/lib/dates";

/* =====================================================================
   SHARED COMPONENT CONTRACT (owned by the Appointments developer).
   Used by: Appointments calendar, Leads detail panel, Patients profile,
   Overview quick actions. Keep this props interface stable.
   ===================================================================== */
export interface AppointmentFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Edit/reschedule mode when provided */
  appointment?: Appointment;
  /** Prefill for create mode, e.g. { leadId, patientName, phone, treatment } or { patientId } or { date, time, dermatologistId } */
  initial?: Partial<NewAppointment>;
  onSaved?: (a: Appointment) => void;
}

/* ------------------------------------------------------------- schema */

const schema = z.object({
  patientId: z.string().optional(),
  leadId: z.string().optional(),
  patientName: z.string().trim().min(2, "Select a patient or add a walk-in"),
  phone: z
    .string()
    .trim()
    .refine((v) => isValidPhone(normalizePhone(v)), "Enter a valid 10-digit mobile number"),
  type: z.enum(APPOINTMENT_TYPES),
  treatment: z.enum(SERVICES),
  dermatologistId: z.string().min(1, "Choose a dermatologist"),
  date: z.string().refine(isValidISODate, "Choose a date"),
  time: z.string().min(1, "Pick a time slot"),
  duration: z.number({ invalid_type_error: "Choose a duration" }).int().min(15).max(240),
  fee: z
    .number({ invalid_type_error: "Enter the fee in rupees" })
    .int("Whole rupees only")
    .min(0, "Fee can't be negative")
    .max(500000, "That looks too high"),
  status: z.enum(APPOINTMENT_STATUSES),
  notes: z.string().max(500, "Keep notes under 500 characters").optional(),
});
type FormValues = z.infer<typeof schema>;
type PatientMode = "search" | "selected" | "new";
type Touched = { type: boolean; treatment: boolean; duration: boolean; fee: boolean };

const EMPTY: FormValues = {
  patientId: undefined,
  leadId: undefined,
  patientName: "",
  phone: "",
  type: "First Consultation",
  treatment: "General Skin Consultation",
  dermatologistId: "",
  date: todayISO(),
  time: "",
  duration: 30,
  fee: 500,
  status: "Scheduled",
  notes: "",
};

function hasCompletedVisit(db: DB, patientId: string | undefined): boolean {
  return Boolean(patientId) && db.appointments.some((a) => a.patientId === patientId && a.status === "Completed");
}

function buildDefaults(
  db: DB,
  appointment: Appointment | undefined,
  initial: Partial<NewAppointment> | undefined,
): { values: FormValues; mode: PatientMode; touched: Touched } {
  if (appointment) {
    return {
      values: {
        patientId: appointment.patientId,
        leadId: appointment.leadId,
        patientName: appointment.patientName,
        phone: appointment.phone,
        type: appointment.type,
        treatment: appointment.treatment,
        dermatologistId: appointment.dermatologistId,
        date: appointment.date,
        time: appointment.time,
        duration: appointment.duration,
        fee: appointment.fee,
        status: appointment.status,
        notes: appointment.notes ?? "",
      },
      mode: "selected",
      touched: { type: true, treatment: true, duration: true, fee: true },
    };
  }
  const init = initial ?? {};
  const lead = leadById(db, init.leadId);
  const patient = patientById(db, init.patientId) ?? patientById(db, lead?.patientId);
  const patientName = init.patientName ?? patient?.name ?? lead?.name ?? "";
  const phone = init.phone ?? patient?.phone ?? lead?.phone ?? "";
  const treatment: Service = init.treatment ?? lead?.concern ?? patient?.concern ?? "General Skin Consultation";
  const type: AppointmentType =
    init.type ?? (patient && !lead && hasCompletedVisit(db, patient.id) ? "Follow-up Consultation" : "First Consultation");
  const preferred = lead?.preferredDate;
  const preferredOk = preferred && isValidISODate(preferred) && preferred >= todayISO() && clinicHoursFor(preferred);
  const date = init.date ?? (preferredOk ? preferred : nextOpenDate());
  const status: AppointmentStatus = init.status === "Confirmed" ? "Confirmed" : "Scheduled";
  const selected = Boolean(init.patientId || init.leadId || patient || lead || (patientName && phone));
  return {
    values: {
      patientId: patient?.id ?? init.patientId,
      leadId: lead?.id ?? init.leadId ?? patient?.leadId,
      patientName,
      phone,
      type,
      treatment,
      dermatologistId: init.dermatologistId ?? db.dermatologists[0]?.id ?? "",
      date,
      time: init.time ?? "",
      duration: init.duration ?? APPOINTMENT_DURATION[type],
      fee: init.fee ?? suggestedFee(type, treatment, db.settings.consultationFee),
      status,
      notes: init.notes ?? "",
    },
    mode: selected ? "selected" : "search",
    touched: { type: Boolean(init.type), treatment: Boolean(init.treatment), duration: init.duration != null, fee: init.fee != null },
  };
}

/* ------------------------------------------------------- availability */

type Availability = { tone: "ok" | "idle" | "error"; label: string; field?: "date" | "time" | "dermatologistId" };

function availabilityOf(v: FormValues, db: DB, original: Appointment | undefined): Availability {
  if (!v.date || !isValidISODate(v.date)) return { tone: "idle", label: "Choose a date", field: "date" };
  if (!clinicHoursFor(v.date)) return { tone: "error", label: "The clinic is closed on Sundays", field: "date" };
  if (!v.dermatologistId) return { tone: "idle", label: "Choose a dermatologist", field: "dermatologistId" };
  if (!v.time) return { tone: "idle", label: "Pick a time slot to check availability", field: "time" };
  const duration = Number.isFinite(v.duration) ? v.duration : 30;
  const unchanged = original && original.date === v.date && original.time === v.time;
  // a cancelled / no-show visit doesn't hold its slot (same rule as the store), so editing its notes or fee
  // must not be blocked by a booking that has since taken the slot
  if (original && unchanged && !isActiveAppointment(v.status)) return { tone: "ok", label: `Slot not held (${v.status.toLowerCase()})` };
  if (!unchanged && isPastSlot(v.date, v.time)) return { tone: "error", label: "This time has already passed", field: "time" };
  const hoursErr = clinicHoursError(v.date, v.time, duration);
  if (hoursErr) return { tone: "error", label: hoursErr, field: "time" };
  const c = findConflictIn(db.appointments, v.date, v.time, duration, v.dermatologistId, original?.id);
  if (c) return { tone: "error", label: `Overlaps ${c.patientName} at ${formatTime12(c.time)}`, field: "time" };
  return { tone: "ok", label: "Slot available" };
}

/* ============================================================== modal */

export function AppointmentFormModal({ open, onClose, appointment, initial, onSaved }: AppointmentFormModalProps) {
  const api = useData();
  const { db } = api;
  const toast = useToast();
  const formId = useId();
  const isEdit = Boolean(appointment);
  const [mode, setMode] = useState<PatientMode>("search");
  const [touched, setTouched] = useState<Touched>({ type: false, treatment: false, duration: false, fee: false });
  const dbRef = useRef(db);
  dbRef.current = db;

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  // Reset whenever the modal opens (or opens for a different record / prefill).
  const openKey = open ? `${appointment?.id ?? "new"}|${JSON.stringify(initial ?? {})}` : "";
  useEffect(() => {
    if (!openKey) return;
    const d = buildDefaults(dbRef.current, appointment, initial);
    reset(d.values);
    setMode(d.mode);
    setTouched(d.touched);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey]);

  const v = watch();
  const settingsFee = db.settings.consultationFee;
  const autoFee = suggestedFee(v.type, v.treatment, settingsFee);
  const availability = availabilityOf(v, db, appointment);
  const derm = db.dermatologists.find((d) => d.id === v.dermatologistId);

  const applyAuto = (type: AppointmentType, treatment: Service, t: Touched = touched) => {
    if (!t.duration) setValue("duration", APPOINTMENT_DURATION[type], { shouldDirty: true });
    if (!t.fee) setValue("fee", suggestedFee(type, treatment, settingsFee), { shouldDirty: true });
  };

  const pick = (p: PersonPick) => {
    setValue("patientId", p.patientId);
    setValue("leadId", p.leadId);
    setValue("patientName", p.name, { shouldValidate: true });
    setValue("phone", p.phone, { shouldValidate: true });
    let type = v.type;
    let treatment = v.treatment;
    if (!touched.treatment) {
      treatment = p.concern;
      setValue("treatment", treatment);
    }
    if (!touched.type && !isEdit) {
      type = p.kind === "patient" && hasCompletedVisit(db, p.patientId) ? "Follow-up Consultation" : "First Consultation";
      setValue("type", type);
    }
    applyAuto(type, treatment);
    setMode("selected");
  };

  const startWalkIn = (query: string) => {
    const q = query.trim();
    const digits = normalizePhone(q);
    setValue("patientId", undefined);
    setValue("leadId", undefined);
    setValue("patientName", /\d/.test(q) ? "" : q);
    setValue("phone", /\d/.test(q) ? digits : "");
    clearErrors(["patientName", "phone"]);
    setMode("new");
  };

  const changePatient = () => {
    setValue("patientId", undefined);
    setValue("leadId", undefined);
    setValue("patientName", "");
    setValue("phone", "");
    setMode("search");
  };

  const walkInMatch = useMemo(() => {
    if (mode !== "new") return undefined;
    const digits = normalizePhone(v.phone ?? "");
    if (!isValidPhone(digits)) return undefined;
    return db.patients.find((p) => p.phone === digits);
  }, [mode, v.phone, db.patients]);

  const submit = handleSubmit((values) => {
    const av = availabilityOf(values, db, appointment);
    if (av.tone !== "ok") {
      setError(av.field ?? "time", { message: av.label });
      toast({ tone: "error", title: av.label });
      return;
    }
    const payload: NewAppointment = {
      patientId: values.patientId || undefined,
      leadId: values.leadId || undefined,
      patientName: values.patientName.trim(),
      phone: normalizePhone(values.phone),
      type: values.type,
      treatment: values.treatment,
      date: values.date,
      time: values.time,
      duration: values.duration,
      dermatologistId: values.dermatologistId,
      fee: values.fee,
      status: values.status,
      notes: values.notes?.trim() || undefined,
    };
    const res = appointment ? api.updateAppointment(appointment.id, payload) : api.addAppointment(payload);
    if (!res.ok) {
      toast({ tone: "error", title: res.error });
      if (/slot|book|overlap|hour|clos|open|sunday|time/i.test(res.error)) setError("time", { message: res.error });
      return;
    }
    const d = db.dermatologists.find((x) => x.id === res.value.dermatologistId);
    const when = `${formatWeekday(res.value.date)} · ${formatTime12(res.value.time)}${d ? ` with ${d.name}` : ""}`;
    if (appointment) {
      const moved = appointment.date !== res.value.date || appointment.time !== res.value.time;
      toast({ title: moved ? `Rescheduled ${res.value.patientName}` : "Appointment updated", description: when });
    } else {
      toast({ title: `Appointment booked for ${res.value.patientName}`, description: when });
    }
    onSaved?.(res.value);
    onClose();
  });

  const statusOptions: AppointmentStatus[] =
    appointment && appointment.status !== "Scheduled" && appointment.status !== "Confirmed"
      ? ["Scheduled", "Confirmed", appointment.status]
      : ["Scheduled", "Confirmed"];
  const durationOptions = DURATION_OPTIONS.includes(v.duration as (typeof DURATION_OPTIONS)[number])
    ? [...DURATION_OPTIONS]
    : [...DURATION_OPTIONS, v.duration].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);

  const summary =
    v.date && isValidISODate(v.date)
      ? [
          formatWeekday(v.date),
          v.time ? formatTimeRange(v.time, Number.isFinite(v.duration) ? v.duration : 30) : "time not set",
        ].join(" · ") +
        (derm ? ` with ${derm.name}` : "") +
        (Number.isFinite(v.fee) ? ` · ${formatINR(v.fee)}` : "")
      : "Choose a date and time";

  const patientError = errors.patientName?.message ?? errors.phone?.message;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={isEdit ? "Reschedule appointment" : "Schedule appointment"}
      description={
        appointment
          ? `${appointment.patientName} · currently ${formatWeekday(appointment.date)} at ${formatTime12(appointment.time)}`
          : "Book a consultation or procedure. Booked slots are blocked automatically."
      }
      icon={
        <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-600/15">
          {isEdit ? <CalendarClock size={17} /> : <CalendarPlus size={17} />}
        </span>
      }
      footer={
        <>
          <div className="mr-auto flex min-w-0 basis-full items-center gap-3 pb-1 sm:basis-auto sm:max-w-[64%] sm:pb-0">
            <span
              aria-hidden
              className={cn(
                "h-2.5 w-2.5 shrink-0 rounded-full",
                availability.tone === "ok" && "bg-brand-500 shadow-[0_0_0_4px_rgb(20_184_166/0.15)]",
                availability.tone === "error" && "bg-rose-500 shadow-[0_0_0_4px_rgb(244_63_94/0.14)]",
                availability.tone === "idle" && "bg-ink-300",
              )}
            />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium text-ink-900 tabular">{summary}</p>
              <p
                className={cn(
                  "truncate text-[12px]",
                  availability.tone === "ok" ? "text-brand-700" : availability.tone === "error" ? "text-rose-600" : "text-ink-500",
                )}
              >
                {availability.label}
              </p>
            </div>
          </div>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={isSubmitting} icon={CalendarCheck}>
            {isEdit ? "Save changes" : "Book appointment"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="space-y-6">
        {/* ---------------- Patient ---------------- */}
        <section>
          <SectionLabel>Patient</SectionLabel>
          {mode === "selected" && (
            <SelectedPatientChip name={v.patientName} phone={v.phone} patientId={v.patientId} leadId={v.leadId} onChange={changePatient} />
          )}
          {mode === "search" && (
            <PatientCombobox db={db} onPick={pick} onWalkIn={startWalkIn} invalid={Boolean(patientError)} />
          )}
          {mode === "new" && (
            <div className="rounded-xl bg-canvas p-3.5 ring-1 ring-line">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Full name" required error={errors.patientName?.message === EMPTY_NAME_MSG ? "Enter the patient's name" : errors.patientName?.message}>
                  {(id) => <Input id={id} placeholder="e.g. Riya Shah" autoComplete="off" invalid={Boolean(errors.patientName)} {...register("patientName")} />}
                </Field>
                <Field label="Mobile number" required error={errors.phone?.message}>
                  {(id) => (
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-[13px] text-ink-400">+91</span>
                      <Input
                        id={id}
                        type="tel"
                        inputMode="numeric"
                        placeholder="98200 12345"
                        autoComplete="off"
                        className="pl-11 tabular"
                        invalid={Boolean(errors.phone)}
                        {...register("phone")}
                      />
                    </div>
                  )}
                </Field>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                {walkInMatch ? (
                  <span className="text-ink-600">
                    This number belongs to <span className="font-medium text-ink-900">{walkInMatch.name}</span> ({walkInMatch.id}).{" "}
                    <button
                      type="button"
                      className="font-medium text-brand-700 hover:underline"
                      onClick={() =>
                        pick({
                          kind: "patient",
                          id: walkInMatch.id,
                          patientId: walkInMatch.id,
                          leadId: walkInMatch.leadId,
                          name: walkInMatch.name,
                          phone: walkInMatch.phone,
                          concern: walkInMatch.concern,
                          meta: "",
                        })
                      }
                    >
                      Use existing patient
                    </button>
                  </span>
                ) : (
                  <span className="text-ink-500">A patient record can be created later from the Patients page.</span>
                )}
                <button type="button" onClick={changePatient} className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">
                  <Search size={12} /> Search existing instead
                </button>
              </div>
            </div>
          )}
          {mode !== "new" && patientError && (
            <p role="alert" className="mt-1.5 text-[12px] font-medium text-rose-600">
              {mode === "search" ? "Select a patient or add a walk-in" : patientError}
            </p>
          )}
        </section>

        {/* ---------------- Visit ---------------- */}
        <section className="grid gap-4 sm:grid-cols-2">
          <Field label="Consultation type" required error={errors.type?.message}>
            {(id) => (
              <Select
                id={id}
                {...register("type", {
                  onChange: (e: ChangeEvent<HTMLSelectElement>) => {
                    const t = e.target.value as AppointmentType;
                    const next = { ...touched, type: true };
                    setTouched(next);
                    applyAuto(t, v.treatment, next);
                  },
                })}
              >
                {APPOINTMENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Treatment required" required error={errors.treatment?.message}>
            {(id) => (
              <Select
                id={id}
                {...register("treatment", {
                  onChange: (e: ChangeEvent<HTMLSelectElement>) => {
                    const next = { ...touched, treatment: true };
                    setTouched(next);
                    applyAuto(v.type, e.target.value as Service, next);
                  },
                })}
              >
                {SERVICES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </section>

        {/* ---------------- Dermatologist ---------------- */}
        <section>
          <SectionLabel required>Dermatologist</SectionLabel>
          <div role="radiogroup" aria-label="Dermatologist" className="grid gap-2 sm:grid-cols-3">
            {db.dermatologists.map((d) => {
              const active = v.dermatologistId === d.id;
              const tone = TONE_CLASSES[d.tone];
              const booked = db.appointments.filter(
                (a) => a.dermatologistId === d.id && a.date === v.date && isActiveAppointment(a.status) && a.id !== appointment?.id,
              ).length;
              return (
                <button
                  key={d.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setValue("dermatologistId", d.id, { shouldValidate: true });
                    clearErrors("time");
                  }}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left ring-1 transition-[box-shadow,background] duration-150",
                    active ? "bg-brand-50/60 ring-[1.5px] ring-brand-500 shadow-glow" : "bg-white ring-line-strong hover:ring-ink-300",
                  )}
                >
                  <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold", tone.soft, tone.text)}>
                    {d.initials}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-ink-900">{d.name}</span>
                    <span className="block truncate text-[11.5px] text-ink-500">
                      {v.date && clinicHoursFor(v.date) ? `${booked} booked this day` : d.title}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {errors.dermatologistId?.message && <p className="mt-1.5 text-[12px] font-medium text-rose-600">{errors.dermatologistId.message}</p>}
        </section>

        {/* ---------------- Date ---------------- */}
        <section>
          <div className="mb-2 flex items-center justify-between gap-3">
            <SectionLabel required className="mb-0">
              Date
            </SectionLabel>
            <input
              type="date"
              aria-label="Pick another date"
              value={v.date}
              min={isEdit ? undefined : todayISO()}
              onChange={(e) => {
                setValue("date", e.target.value, { shouldValidate: true });
                clearErrors("time");
              }}
              className="h-8 rounded-lg bg-white px-2.5 text-[12.5px] text-ink-700 ring-1 ring-inset ring-line-strong tabular hover:ring-ink-300 focus:outline-none focus:ring-[1.5px] focus:ring-brand-500"
            />
          </div>
          <DayStrip
            db={db}
            selected={v.date}
            duration={Number.isFinite(v.duration) ? v.duration : 30}
            dermatologistId={v.dermatologistId}
            excludeId={appointment?.id}
            onSelect={(date) => {
              setValue("date", date, { shouldValidate: true });
              clearErrors("time");
            }}
          />
          {errors.date?.message && <p className="mt-1.5 text-[12px] font-medium text-rose-600">{errors.date.message}</p>}
        </section>

        {/* ---------------- Time ---------------- */}
        <section>
          <div className="mb-2 flex items-center justify-between gap-3">
            <SectionLabel required className="mb-0">
              Time
            </SectionLabel>
            <div className="flex items-center gap-3 text-[11.5px] text-ink-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-white ring-1 ring-line-strong" /> Free
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-ink-300" /> Booked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-brand-600" /> Selected
              </span>
            </div>
          </div>
          <SlotGrid
            db={db}
            date={v.date}
            duration={Number.isFinite(v.duration) ? v.duration : 30}
            dermatologistId={v.dermatologistId}
            original={appointment}
            selected={v.time}
            onSelect={(t) => {
              setValue("time", t, { shouldValidate: true });
              clearErrors("time");
            }}
            onJump={(date) => setValue("date", date, { shouldValidate: true })}
          />
          {errors.time?.message && <p className="mt-1.5 text-[12px] font-medium text-rose-600">{errors.time.message}</p>}
        </section>

        {/* ---------------- Duration / fee / status ---------------- */}
        <section className="grid gap-4 sm:grid-cols-3">
          <Field label="Duration" hint={touched.duration ? undefined : "Set from consultation type"} error={errors.duration?.message}>
            {(id) => (
              <Select
                id={id}
                {...register("duration", {
                  valueAsNumber: true,
                  onChange: () => setTouched((t) => ({ ...t, duration: true })),
                })}
              >
                {durationOptions.map((d) => (
                  <option key={d} value={d}>
                    {d < 60 ? `${d} min` : d % 60 ? `${Math.floor(d / 60)} hr ${d % 60} min` : `${d / 60} hr`}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Consultation fee"
            required
            error={errors.fee?.message}
            hint={
              Number.isFinite(v.fee) && v.fee !== autoFee ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
                  onClick={() => {
                    setValue("fee", autoFee, { shouldValidate: true });
                    setTouched((t) => ({ ...t, fee: false }));
                  }}
                >
                  <Sparkles size={11} /> Use suggested {formatINR(autoFee)}
                </button>
              ) : (
                "Suggested for this visit"
              )
            }
          >
            {(id) => (
              <Input
                id={id}
                type="number"
                inputMode="numeric"
                min={0}
                step={50}
                icon={IndianRupee}
                className="tabular"
                invalid={Boolean(errors.fee)}
                {...register("fee", {
                  valueAsNumber: true,
                  onChange: () => setTouched((t) => ({ ...t, fee: true })),
                })}
              />
            )}
          </Field>
          <Field label="Status">
            {(id) => (
              <Select id={id} {...register("status")}>
                {statusOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </section>

        <Field label="Notes" optional error={errors.notes?.message}>
          {(id) => (
            <Textarea
              id={id}
              rows={2}
              placeholder="Anything the dermatologist should know (keep it non-sensitive)"
              invalid={Boolean(errors.notes)}
              {...register("notes")}
            />
          )}
        </Field>
      </form>
    </Modal>
  );
}

const EMPTY_NAME_MSG = "Select a patient or add a walk-in";

function SectionLabel({ children, required, className }: { children: ReactNode; required?: boolean; className?: string }) {
  return (
    <div className={cn("mb-2 flex items-center gap-1 text-[12.5px] font-medium text-ink-700", className)}>
      {children}
      {required && <span className="text-rose-500">*</span>}
    </div>
  );
}

/* ---------------------------------------------------------- day strip */

function DayStrip({
  db,
  selected,
  duration,
  dermatologistId,
  excludeId,
  onSelect,
}: {
  db: DB;
  selected: string;
  duration: number;
  dermatologistId: string;
  excludeId?: string;
  onSelect: (date: string) => void;
}) {
  const days = useMemo(() => {
    const out: Array<{ date: string; free: number }> = [];
    const today = todayISO();
    for (let i = 0; out.length < 12 && i < 21; i++) {
      const date = addDaysISO(today, i);
      if (!clinicHoursFor(date)) continue;
      const free = daySlots(db.appointments, date, duration, dermatologistId || undefined, excludeId).filter(
        (s) => !s.past && !s.conflict,
      ).length;
      if (date === today && free === 0) continue;
      out.push({ date, free });
    }
    return out;
  }, [db.appointments, duration, dermatologistId, excludeId]);

  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>("[data-active=true]");
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected]);

  const today = todayISO();
  return (
    <div ref={ref} className="scroll-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1.5 pt-0.5">
      {days.map(({ date, free }) => {
        const d = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
        const active = date === selected;
        return (
          <button
            key={date}
            type="button"
            data-active={active}
            aria-pressed={active}
            aria-label={`${formatWeekday(date)}, ${free} free slots`}
            onClick={() => onSelect(date)}
            className={cn(
              "flex w-[62px] shrink-0 flex-col items-center rounded-xl px-1 py-2 ring-1 transition-[background,box-shadow,color] duration-150",
              active
                ? "bg-brand-600 text-white ring-brand-600 shadow-[0_6px_16px_-8px_rgb(13_148_136/0.7)]"
                : "bg-white text-ink-800 ring-line-strong hover:ring-ink-300",
            )}
          >
            <span className={cn("text-[10.5px] font-medium uppercase tracking-[0.06em]", active ? "text-white/80" : "text-ink-400")}>
              {date === today ? "Today" : WEEKDAYS_SHORT[d.getDay()]}
            </span>
            <span className="mt-0.5 text-[16px] font-semibold leading-tight tabular">{d.getDate()}</span>
            <span className={cn("text-[10.5px]", active ? "text-white/75" : "text-ink-400")}>{MONTHS_SHORT[d.getMonth()]}</span>
            <span
              className={cn(
                "mt-1 rounded-full px-1.5 text-[10px] font-medium tabular",
                active ? "bg-white/20 text-white" : free === 0 ? "bg-rose-50 text-rose-600" : free < 6 ? "bg-amber-50 text-amber-700" : "bg-brand-50 text-brand-700",
              )}
            >
              {free === 0 ? "Full" : `${free} free`}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ----------------------------------------------------------- slot grid */

function SlotGrid({
  db,
  date,
  duration,
  dermatologistId,
  original,
  selected,
  onSelect,
  onJump,
}: {
  db: DB;
  date: string;
  duration: number;
  dermatologistId: string;
  original?: Appointment;
  selected: string;
  onSelect: (time: string) => void;
  onJump: (date: string) => void;
}) {
  const slots = useMemo(
    () => (date && isValidISODate(date) ? daySlots(db.appointments, date, duration, dermatologistId || undefined, original?.id) : []),
    [db.appointments, date, duration, dermatologistId, original?.id],
  );

  if (!date || !isValidISODate(date)) {
    return <SlotMessage>Choose a date to see available times.</SlotMessage>;
  }
  if (!clinicHoursFor(date)) {
    const next = nextOpenDate(addDaysISO(date, 1));
    return (
      <SlotMessage>
        The clinic is closed on Sundays.{" "}
        <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => onJump(next)}>
          Try {formatWeekday(next)}
        </button>
      </SlotMessage>
    );
  }
  if (!dermatologistId) return <SlotMessage>Choose a dermatologist to see their availability.</SlotMessage>;

  const isOriginal = (t: string) => original && original.date === date && original.time === t;
  const usable = slots.filter((s) => (!s.past || isOriginal(s.time)) && !s.conflict);
  const groups: Array<{ label: string; items: SlotInfo[] }> = [
    { label: "Morning", items: slots.filter((s) => s.minutes < 12 * 60) },
    { label: "Afternoon", items: slots.filter((s) => s.minutes >= 12 * 60 && s.minutes < 17 * 60) },
    { label: "Evening", items: slots.filter((s) => s.minutes >= 17 * 60) },
  ].filter((g) => g.items.length);

  return (
    <div className="space-y-3 rounded-xl bg-canvas p-3 ring-1 ring-line">
      {usable.length === 0 && (
        <p className="text-[12.5px] text-ink-600">
          No free {duration}-minute slots on this day.{" "}
          <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => onJump(nextOpenDate(addDaysISO(date, 1)))}>
            Check the next clinic day
          </button>
        </p>
      )}
      {groups.map((g) => (
        <div key={g.label}>
          <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-400">{g.label}</div>
          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
            {g.items.map((s) => {
              const orig = isOriginal(s.time);
              const disabled = (!orig && s.past) || Boolean(s.conflict);
              const active = selected === s.time;
              const label = formatTime12(s.time);
              return (
                <button
                  key={s.time}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  title={s.conflict ? `Booked: ${s.conflict.patientName} at ${formatTime12(s.conflict.time)}` : s.past && !orig ? "In the past" : undefined}
                  onClick={() => onSelect(s.time)}
                  className={cn(
                    "relative h-8 rounded-lg text-[12.5px] font-medium tabular ring-1 transition-[background,box-shadow,color] duration-150",
                    active
                      ? "bg-brand-600 text-white ring-brand-600 shadow-[0_4px_12px_-6px_rgb(13_148_136/0.8)]"
                      : s.conflict
                        ? "bg-muted text-ink-300 line-through ring-transparent"
                        : disabled
                          ? "bg-transparent text-ink-300 ring-transparent"
                          : "bg-white text-ink-800 ring-line-strong hover:text-brand-800 hover:ring-brand-400",
                    disabled && "cursor-not-allowed",
                  )}
                >
                  {label.replace(/ (AM|PM)$/, "")}
                  <span className={cn("ml-0.5 text-[10px]", active ? "text-white/75" : "text-ink-400")}>{label.slice(-2)}</span>
                  {orig && !active && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-champagne-400" aria-label="Current slot" />}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {original && original.date === date && (
        <p className="flex items-center gap-1.5 text-[11.5px] text-ink-500">
          <span className="h-1.5 w-1.5 rounded-full bg-champagne-400" /> Current slot
        </p>
      )}
    </div>
  );
}

function SlotMessage({ children }: { children: ReactNode }) {
  return <div className="rounded-xl bg-canvas px-4 py-4 text-[12.5px] text-ink-600 ring-1 ring-line">{children}</div>;
}
