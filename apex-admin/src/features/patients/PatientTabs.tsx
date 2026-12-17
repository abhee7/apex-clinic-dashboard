import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  CalendarClock,
  CalendarPlus,
  ChevronRight,
  FileText,
  Mail,
  MapPin,
  Package,
  Phone,
  Pill,
  Printer,
  Receipt,
  StickyNote,
  Stethoscope,
  UserRound,
  UserRoundCheck,
} from "lucide-react";
import { Badge, Button, DetailList, EmptyState, Skeleton } from "@/components/ui";
import { useAuth } from "@/auth";
import { can } from "@/lib/permissions";
import { errorMessage } from "@/lib/supabase";
import { cn, formatINR } from "@/lib/utils";
import type { PatientRow } from "@/data/db";
import {
  invoiceBalance,
  usePatientAppointments,
  usePatientBilling,
  usePatientConsultations,
  usePatientPackages,
  usePatientPrescriptions,
  useStaffDirectory,
  type PatientAppointment,
} from "@/data/api/patients";
import {
  ageGender,
  APPOINTMENT_STATUS_LABEL,
  APPOINTMENT_STATUS_TONE,
  APPOINTMENT_TYPE_LABEL,
  clinicDate,
  clinicDateTime,
  clinicTime,
  clinicToday,
  clinicWeekday,
  formatE164,
  GENDER_LABEL,
  INVOICE_STATUS_LABEL,
  INVOICE_STATUS_TONE,
  PACKAGE_STATUS_LABEL,
  PACKAGE_STATUS_TONE,
  PATIENT_STATUS_LABEL,
  patientAge,
  shiftDay,
  SOURCE_LABEL,
} from "./format";

const UPCOMING = new Set(["requested", "confirmed", "checked_in", "in_consultation"]);
const isUpcoming = (a: PatientAppointment) => UPCOMING.has(a.status) && new Date(a.ends_at).getTime() >= Date.now() - 60 * 60_000;

const PAYMENT_METHOD_LABEL = { upi: "UPI", cash: "Cash", card: "Card", net_banking: "Net banking" } as const;

function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-3">
      <h4 className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-ink-400">{children}</h4>
      {action}
    </div>
  );
}

function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-14 w-full rounded-xl" />
      ))}
    </div>
  );
}

function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <EmptyState
      compact
      icon={FileText}
      title="Couldn't load this section"
      description={errorMessage(error)}
      action={
        <Button size="sm" onClick={retry}>
          Try again
        </Button>
      }
    />
  );
}

/* ---------------------------------------------------------------- overview */

export function OverviewTab({ patient }: { patient: PatientRow }) {
  const { role } = useAuth();
  const navigate = useNavigate();
  const clinical = role === "owner" || role === "admin" || role === "dermatologist";
  const staff = useStaffDirectory();
  const appts = usePatientAppointments(patient.id);
  const consults = usePatientConsultations(patient.id, clinical);
  const rxs = usePatientPrescriptions(patient.id, role !== "staff");
  const today = clinicToday();

  const upcoming = (appts.data ?? []).filter(isUpcoming).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const lastConsultFollowUp = (consults.data ?? []).find((c) => c.follow_up_date);
  const lastRxFollowUp = (rxs.data ?? []).find((r) => r.follow_up_date && r.status !== "void");
  const age = patientAge(patient);
  const createdBy = patient.created_by ? staff.data?.byId.get(patient.created_by)?.full_name : null;

  const followUps: { key: string; label: string; date: string; source: string; to?: string }[] = [];
  if (lastConsultFollowUp?.follow_up_date)
    followUps.push({
      key: "c",
      label: "Follow-up advised in consultation",
      date: lastConsultFollowUp.follow_up_date,
      source: `Consultation of ${clinicDate(lastConsultFollowUp.consulted_at)}`,
      to: `/consultations?id=${lastConsultFollowUp.id}`,
    });
  if (lastRxFollowUp?.follow_up_date)
    followUps.push({
      key: "r",
      label: "Follow-up on prescription",
      date: lastRxFollowUp.follow_up_date,
      source: lastRxFollowUp.rx_no ? `Prescription ${lastRxFollowUp.rx_no}` : "Draft prescription",
      to: `/prescriptions?id=${lastRxFollowUp.id}`,
    });

  return (
    <div className="space-y-6">
      <DetailList
        items={[
          { label: "Mobile", icon: Phone, value: <a className="tabular hover:text-brand-700" href={`tel:${patient.phone_e164}`}>{formatE164(patient.phone_e164)}</a> },
          { label: "Alternate mobile", icon: Phone, value: patient.alt_phone ? <a className="tabular hover:text-brand-700" href={`tel:${patient.alt_phone}`}>{formatE164(patient.alt_phone)}</a> : null },
          { label: "Email", icon: Mail, value: patient.email ? <a className="hover:text-brand-700" href={`mailto:${patient.email}`}>{patient.email}</a> : null },
          { label: "City", icon: MapPin, value: patient.address_city },
          {
            label: "Date of birth · Age",
            icon: UserRound,
            value: patient.date_of_birth ? `${clinicDate(patient.date_of_birth)}${age != null ? ` · ${age} y` : ""}` : age != null ? `${age} y (approx.)` : null,
          },
          { label: "Gender", value: patient.gender ? GENDER_LABEL[patient.gender] : null },
          { label: "Registered", icon: CalendarClock, value: clinicDateTime(patient.created_at) },
          { label: "Registered by", icon: UserRoundCheck, value: patient.created_by ? (createdBy ?? "Staff member") : "Online enquiry / system" },
          { label: "Source", value: SOURCE_LABEL[patient.source] },
          { label: "Status", value: PATIENT_STATUS_LABEL[patient.status] },
        ]}
      />

      <section>
        <SectionTitle>Follow-up schedule</SectionTitle>
        {appts.isLoading ? (
          <ListSkeleton rows={2} />
        ) : upcoming.length === 0 && followUps.length === 0 ? (
          <p className="rounded-xl bg-muted/60 px-4 py-3 text-[12.5px] text-ink-500">No upcoming appointments or follow-up dates on record.</p>
        ) : (
          <div className="space-y-2">
            {upcoming.slice(0, 4).map((a) => (
              <AppointmentRowItem key={a.id} appt={a} highlight />
            ))}
            {followUps.map((f) => {
              const overdue = f.date < today;
              const booked = upcoming.some((a) => a.starts_at.slice(0, 10) >= f.date);
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => f.to && navigate(f.to)}
                  className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ring-1 ring-inset ring-line transition-colors hover:bg-muted/70"
                >
                  <div className="w-[86px] shrink-0">
                    <p className={cn("text-[12.5px] font-semibold", overdue && !booked ? "text-rose-600" : "text-ink-900")}>{clinicWeekday(f.date)}</p>
                    <p className="text-[11.5px] text-ink-500">{f.date.slice(0, 4)}</p>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink-900">{f.label}</p>
                    <p className="truncate text-[12px] text-ink-500">{f.source}</p>
                  </div>
                  {booked ? (
                    <Badge tone="sage" size="sm">
                      Booked
                    </Badge>
                  ) : overdue ? (
                    <Badge tone="rose" size="sm">
                      Overdue
                    </Badge>
                  ) : (
                    <Badge tone="amber" size="sm">
                      Not booked
                    </Badge>
                  )}
                  <ChevronRight size={14} className="shrink-0 text-ink-300" />
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <SectionTitle>
          <span className="inline-flex items-center gap-1.5">
            <StickyNote size={12} /> Admin notes
          </span>
        </SectionTitle>
        {patient.admin_notes ? (
          <p className="whitespace-pre-wrap rounded-xl bg-muted/70 px-4 py-3 text-[13px] leading-relaxed text-ink-700">{patient.admin_notes}</p>
        ) : (
          <p className="text-[12.5px] text-ink-500">No admin notes.</p>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------ appointments */

function AppointmentRowItem({ appt, highlight }: { appt: PatientAppointment; highlight?: boolean }) {
  const navigate = useNavigate();
  const staff = useStaffDirectory();
  const doc = appt.dermatologist_id ? staff.data?.byId.get(appt.dermatologist_id) : undefined;
  return (
    <button
      type="button"
      onClick={() => navigate(`/appointments?id=${appt.id}`)}
      className={cn(
        "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted/70",
        highlight && "bg-brand-50/50 ring-1 ring-inset ring-brand-100 hover:bg-brand-50",
      )}
    >
      <div className="w-[86px] shrink-0">
        <p className="text-[12.5px] font-semibold text-ink-900">{clinicWeekday(appt.starts_at)}</p>
        <p className="text-[11.5px] text-ink-500 tabular">{clinicTime(appt.starts_at)}</p>
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-ink-900">{appt.service?.name ?? APPOINTMENT_TYPE_LABEL[appt.type]}</p>
        <p className="mt-0.5 truncate text-[12px] text-ink-500">
          {APPOINTMENT_TYPE_LABEL[appt.type]} · {doc ? doc.full_name : "Dermatologist not assigned"} · <span className="font-mono">{appt.appt_no}</span>
        </p>
      </div>
      <Badge tone={APPOINTMENT_STATUS_TONE[appt.status]} dot size="sm">
        {APPOINTMENT_STATUS_LABEL[appt.status]}
      </Badge>
      <ChevronRight size={14} className="shrink-0 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-500" />
    </button>
  );
}

export function AppointmentsTab({ patient }: { patient: PatientRow }) {
  const { role } = useAuth();
  const navigate = useNavigate();
  const q = usePatientAppointments(patient.id);
  const canBook = can(role, "appointment.manage") && patient.status !== "merged";
  const book = () => navigate(`/appointments?new=1&patientId=${patient.id}`);

  if (q.isLoading) return <ListSkeleton />;
  if (q.isError) return <LoadError error={q.error} retry={() => void q.refetch()} />;
  const all = q.data ?? [];
  if (!all.length)
    return (
      <EmptyState
        compact
        icon={CalendarClock}
        title="No appointments yet"
        description="Appointments booked for this patient will appear here."
        action={
          canBook ? (
            <Button variant="primary" size="sm" icon={CalendarPlus} onClick={book}>
              Book appointment
            </Button>
          ) : undefined
        }
      />
    );
  const upcoming = all.filter(isUpcoming).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const history = all.filter((a) => !isUpcoming(a));
  return (
    <div className="space-y-6">
      <section>
        <SectionTitle
          action={
            canBook ? (
              <Button size="xs" variant="subtle" icon={CalendarPlus} onClick={book}>
                Book appointment
              </Button>
            ) : undefined
          }
        >
          Upcoming
        </SectionTitle>
        {upcoming.length ? (
          <div className="space-y-2">
            {upcoming.map((a) => (
              <AppointmentRowItem key={a.id} appt={a} highlight />
            ))}
          </div>
        ) : (
          <p className="text-[12.5px] text-ink-500">Nothing booked.</p>
        )}
      </section>
      {history.length > 0 && (
        <section>
          <SectionTitle>History</SectionTitle>
          <ol className="relative ml-[7px] border-l border-line">
            {history.map((a) => (
              <li key={a.id} className="relative pl-5">
                <span
                  className={cn(
                    "absolute -left-[5px] top-[22px] h-[9px] w-[9px] rounded-full ring-[3px] ring-white",
                    a.status === "completed" ? "bg-sage-500" : a.status === "no_show" ? "bg-rose-400" : "bg-ink-300",
                  )}
                />
                <AppointmentRowItem appt={a} />
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

/* ----------------------------------------------------------- consultations */

export function ConsultationsTab({ patient }: { patient: PatientRow }) {
  const navigate = useNavigate();
  const staff = useStaffDirectory();
  const q = usePatientConsultations(patient.id);
  if (q.isLoading) return <ListSkeleton />;
  if (q.isError) return <LoadError error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  if (!rows.length)
    return <EmptyState compact icon={Stethoscope} title="No consultations yet" description="Consultations are started by the dermatologist from a checked-in appointment." />;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl ring-1 ring-line">
      {rows.map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => navigate(`/consultations?id=${c.id}`)} className="group flex w-full items-center gap-3 bg-white px-4 py-3 text-left hover:bg-canvas">
            <div className="w-[92px] shrink-0">
              <p className="text-[12.5px] font-semibold text-ink-900">{clinicDate(c.consulted_at)}</p>
              <p className="text-[11.5px] text-ink-500">{staff.data?.byId.get(c.dermatologist_id)?.full_name ?? "—"}</p>
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-ink-900">{c.diagnosis || c.chief_complaint || "No diagnosis recorded yet"}</p>
              {c.diagnosis && c.chief_complaint && <p className="truncate text-[12px] text-ink-500">{c.chief_complaint}</p>}
            </div>
            <Badge tone={c.status === "final" ? "sage" : "amber"} dot size="sm">
              {c.status === "final" ? "Finalised" : "Draft"}
            </Badge>
            <ChevronRight size={14} className="shrink-0 text-ink-300 group-hover:text-ink-500" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/* ----------------------------------------------------------- prescriptions */

export function PrescriptionsTab({ patient }: { patient: PatientRow }) {
  const navigate = useNavigate();
  const staff = useStaffDirectory();
  const { role } = useAuth();
  const q = usePatientPrescriptions(patient.id);
  if (q.isLoading) return <ListSkeleton />;
  if (q.isError) return <LoadError error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  if (!rows.length)
    return (
      <EmptyState
        compact
        icon={Pill}
        title="No prescriptions"
        description={role === "receptionist" ? "Finalised prescriptions for this patient will appear here for printing." : "Prescriptions are written from a consultation."}
      />
    );
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl ring-1 ring-line">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center gap-3 bg-white px-4 py-3">
          <button type="button" onClick={() => navigate(`/prescriptions?id=${r.id}`)} className="group flex min-w-0 flex-1 items-center gap-3 text-left">
            <div className="w-[92px] shrink-0">
              <p className="font-mono text-[12px] font-semibold text-ink-800">{r.rx_no ?? "Draft"}</p>
              <p className="text-[11.5px] text-ink-500">{clinicDate(r.finalised_at ?? r.created_at)}</p>
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-ink-900">{r.diagnosis || "Prescription"}</p>
              <p className="truncate text-[12px] text-ink-500">{staff.data?.byId.get(r.dermatologist_id)?.full_name ?? "—"}</p>
            </div>
          </button>
          <Badge tone={r.status === "final" ? "sage" : r.status === "void" ? "neutral" : "amber"} dot size="sm">
            {r.status === "final" ? "Final" : r.status === "void" ? "Void" : "Draft"}
          </Badge>
          {r.status === "final" && (
            <Button size="icon-sm" variant="ghost" icon={Printer} aria-label={`Print ${r.rx_no}`} title="Open & print" onClick={() => navigate(`/prescriptions?id=${r.id}&print=1`)} />
          )}
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ billing */

export function BillingTab({ patient }: { patient: PatientRow }) {
  const { role } = useAuth();
  const navigate = useNavigate();
  const q = usePatientBilling(patient.id);
  const canInvoice = can(role, "invoice.write") && patient.status !== "merged";
  const newInvoice = () => navigate(`/billing?new=1&patientId=${patient.id}`);
  if (q.isLoading) return <ListSkeleton />;
  if (q.isError) return <LoadError error={q.error} retry={() => void q.refetch()} />;
  const { invoices, billed, paid, outstanding } = q.data!;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: "Billed", value: billed },
          { label: "Paid (net)", value: paid },
          { label: "Outstanding", value: outstanding, danger: outstanding > 0 },
        ].map((t) => (
          <div key={t.label} className="rounded-xl bg-muted/70 px-3 py-2.5">
            <p className="text-[11px] font-medium text-ink-400">{t.label}</p>
            <p className={cn("mt-0.5 text-[14px] font-semibold tabular", t.danger ? "text-rose-600" : "text-ink-900")}>{formatINR(t.value)}</p>
          </div>
        ))}
      </div>
      {canInvoice && (
        <div className="flex justify-end">
          <Button size="xs" variant="subtle" icon={FileText} onClick={newInvoice}>
            New invoice
          </Button>
        </div>
      )}
      {invoices.length === 0 ? (
        <EmptyState compact icon={Receipt} title="No invoices yet" description="Invoices and payments for this patient will appear here." />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl ring-1 ring-line">
          {invoices.map((inv) => {
            const due = invoiceBalance(inv);
            return (
              <li key={inv.id} className="bg-white">
                <button type="button" onClick={() => navigate(`/billing?id=${inv.id}`)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-canvas">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2">
                      <span className="font-mono text-[12px] text-ink-600">{inv.invoice_no ?? "Draft invoice"}</span>
                      <Badge tone={INVOICE_STATUS_TONE[inv.status]} dot size="sm">
                        {INVOICE_STATUS_LABEL[inv.status]}
                      </Badge>
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-ink-400">{inv.issue_date ? `Issued ${clinicDate(inv.issue_date)}` : `Created ${clinicDate(inv.created_at)}`}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[13.5px] font-semibold text-ink-900 tabular">{formatINR(Number(inv.total))}</p>
                    <p className={cn("text-[11.5px] tabular", due > 0 ? "font-medium text-rose-600" : "text-ink-400")}>
                      {due > 0 ? `${formatINR(due)} due` : inv.status === "paid" ? "Settled" : inv.status === "draft" ? "Not issued" : "—"}
                    </p>
                  </div>
                </button>
                {inv.payments.length > 0 && (
                  <ul className="border-t border-line/70 bg-canvas/50 px-4 py-2">
                    {inv.payments
                      .slice()
                      .sort((a, b) => b.received_at.localeCompare(a.received_at))
                      .map((p) => (
                        <li key={p.id} className="flex items-center justify-between gap-3 py-0.5 text-[12px] text-ink-600">
                          <span>
                            {clinicDate(p.received_at)} · {PAYMENT_METHOD_LABEL[p.method]}
                            {p.reference ? ` · ${p.reference}` : ""}
                          </span>
                          <span className="font-medium tabular text-ink-800">{formatINR(Number(p.amount))}</span>
                        </li>
                      ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- packages */

export function PackagesTab({ patient }: { patient: PatientRow }) {
  const { role } = useAuth();
  const navigate = useNavigate();
  const q = usePatientPackages(patient.id);
  const canSell = can(role, "package.sell") && patient.status === "active";
  const sell = () => navigate(`/packages?sell=1&patientId=${patient.id}`);
  if (q.isLoading) return <ListSkeleton />;
  if (q.isError) return <LoadError error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const today = clinicToday();
  return (
    <div className="space-y-4">
      {canSell && rows.length > 0 && (
        <div className="flex justify-end">
          <Button size="xs" variant="subtle" icon={Package} onClick={sell}>
            Sell package
          </Button>
        </div>
      )}
      {rows.length === 0 ? (
        <EmptyState
          compact
          icon={Package}
          title="No treatment packages"
          description="Packages sold to this patient, with sessions used and remaining, appear here."
          action={
            canSell ? (
              <Button variant="primary" size="sm" icon={Package} onClick={sell}>
                Sell package
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-2">
          {rows.map((pp) => {
            const remaining = Math.max(0, pp.sessions_total - pp.sessions_used);
            const pct = pp.sessions_total ? Math.min(100, (pp.sessions_used / pp.sessions_total) * 100) : 0;
            const expiringSoon = pp.status === "active" && pp.expires_on && pp.expires_on >= today && pp.expires_on <= shiftDay(today, 30);
            return (
              <li key={pp.id}>
                <button type="button" onClick={() => navigate(`/packages?id=${pp.id}`)} className="w-full rounded-2xl bg-white px-4 py-3.5 text-left ring-1 ring-line hover:bg-canvas">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-ink-900">{pp.package?.name ?? "Package"}</p>
                    {expiringSoon && (
                      <Badge tone="amber" size="sm">
                        Expires soon
                      </Badge>
                    )}
                    <Badge tone={PACKAGE_STATUS_TONE[pp.status]} dot size="sm">
                      {PACKAGE_STATUS_LABEL[pp.status]}
                    </Badge>
                  </div>
                  <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="mt-2 flex flex-wrap justify-between gap-2 text-[12px] text-ink-500">
                    <span className="tabular">
                      <span className="font-semibold text-ink-800">{pp.sessions_used}</span> of {pp.sessions_total} sessions used · {remaining} remaining
                    </span>
                    <span>
                      Bought {clinicDate(pp.purchased_on)} · {pp.expires_on ? `expires ${clinicDate(pp.expires_on)}` : "no expiry"}
                    </span>
                  </p>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Compact identity line used in clinical headers. */
export function patientLine(p: Pick<PatientRow, "patient_no" | "date_of_birth" | "age_years" | "gender">) {
  return `${p.patient_no} · ${ageGender(p)}`;
}
