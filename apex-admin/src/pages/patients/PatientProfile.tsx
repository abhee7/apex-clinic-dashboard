import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  CalendarClock,
  CalendarPlus,
  ChevronRight,
  CreditCard,
  Eye,
  LayoutGrid,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Receipt,
  Sparkles,
  StickyNote,
  Trash2,
  UserRound,
  Wallet,
} from "lucide-react";
import { useData } from "@/data/store";
import { dermatologistById, getPatientStats, outstandingOf } from "@/data/selectors";
import { AppointmentFormModal } from "@/features/appointments/AppointmentFormModal";
import {
  AppointmentStatusBadge,
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  DetailList,
  EmptyState,
  PaymentStatusBadge,
  SlideOver,
  SourceBadge,
  Tabs,
  Textarea,
  useToast,
} from "@/components/ui";
import { telHref, whatsappHref } from "@/lib/contact";
import { CATEGORY_TONE, TONE_CLASSES } from "@/lib/status";
import { cn, formatDate, formatINR, formatPhone, formatTime12, formatWeekday, pluralize, timeAgo } from "@/lib/utils";
import { SERVICE_CATEGORY, SERVICE_PRICE, type Appointment, type DB, type Patient, type Payment } from "@/types";
import { CollectModal } from "@/features/payments/CollectModal";
import { InvoiceModal } from "@/features/payments/InvoiceModal";
import { RecordPaymentModal } from "@/features/payments/RecordPaymentModal";
import { ageGender } from "./patientData";
import { toDateTime } from "@/lib/dates";

type Tab = "overview" | "appointments" | "payments";

export function PatientProfile({
  patient,
  onClose,
  onEdit,
}: {
  patient: Patient | undefined;
  onClose: () => void;
  onEdit: (p: Patient) => void;
}) {
  const { db, deletePatient } = useData();
  const toast = useToast();
  // keep the last patient so the panel's exit animation has content
  const last = useRef<Patient | undefined>(patient);
  if (patient) last.current = patient;
  const shown = patient ?? last.current;

  const [booking, setBooking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [collecting, setCollecting] = useState<Payment | null>(null);
  const [viewing, setViewing] = useState<Payment | null>(null);
  const navigate = useNavigate();

  const stats = useMemo(() => (shown ? getPatientStats(db, shown.id) : undefined), [db, shown]);

  return (
    <>
      <SlideOver
        open={Boolean(patient)}
        onClose={onClose}
        width={680}
        label="Patient profile"
        header={shown && <ProfileHeader patient={shown} />}
      >
        {shown && stats && (
          <ProfileBody
            key={shown.id}
            db={db}
            patient={shown}
            stats={stats}
            onBook={() => setBooking(true)}
            onRecord={() => setRecording(true)}
            onEdit={() => onEdit(shown)}
            onDelete={() => setConfirmDelete(true)}
            onCollect={setCollecting}
            onViewInvoice={setViewing}
            onOpenAppointment={(a) => navigate(`/appointments?id=${a.id}&date=${a.date}`)}
          />
        )}
      </SlideOver>

      {shown && (
        <>
          <AppointmentFormModal
            open={booking}
            onClose={() => setBooking(false)}
            initial={{ patientId: shown.id, patientName: shown.name, phone: shown.phone, treatment: shown.concern, type: "Follow-up Consultation" }}
          />
          <RecordPaymentModal
            open={recording}
            onClose={() => setRecording(false)}
            initial={{ patientId: shown.id }}
            onViewInvoice={(p) => setViewing(p)}
          />
          <ConfirmDialog
            open={confirmDelete}
            onClose={() => setConfirmDelete(false)}
            danger
            title={`Delete ${shown.name}?`}
            description="The patient record is removed from the directory. Their appointments and invoices stay in the history, unlinked. This can't be undone."
            confirmLabel="Delete patient"
            onConfirm={() => {
              const { name, id } = shown;
              onClose();
              deletePatient(id);
              toast({ title: "Patient deleted", description: `${name} · ${id}` });
            }}
          />
        </>
      )}
      <CollectModal payment={collecting} onClose={() => setCollecting(null)} />
      <InvoiceModal
        payment={viewing ? db.payments.find((p) => p.id === viewing.id) ?? null : null}
        onClose={() => setViewing(null)}
        onCollect={(p) => setCollecting(p)}
      />
    </>
  );
}

/* ------------------------------------------------------------------ header */

function ProfileHeader({ patient }: { patient: Patient }) {
  return (
    <div className="flex items-center gap-4">
      <Avatar name={patient.name} size="xl" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="truncate font-display text-[21px] font-[500] leading-tight tracking-[-0.02em] text-ink-950">{patient.name}</h2>
          {patient.source && <SourceBadge source={patient.source} />}
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-ink-500">
          <span className="font-mono text-ink-600">{patient.id}</span>
          <span className="text-ink-300">·</span>
          <span>{ageGender(patient)}</span>
          <span className="text-ink-300">·</span>
          <span>Registered {formatDate(patient.registeredAt)}</span>
        </p>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------- body */

type Stats = ReturnType<typeof getPatientStats>;

function ProfileBody({
  db,
  patient,
  stats,
  onBook,
  onRecord,
  onEdit,
  onDelete,
  onCollect,
  onViewInvoice,
  onOpenAppointment,
}: {
  db: DB;
  patient: Patient;
  stats: Stats;
  onBook: () => void;
  onRecord: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onCollect: (p: Payment) => void;
  onViewInvoice: (p: Payment) => void;
  onOpenAppointment: (a: Appointment) => void;
}) {
  const [tab, setTab] = useState<Tab>("overview");

  const kpis = [
    { label: "Total visits", value: String(stats.visits) },
    { label: "Last consultation", value: stats.lastConsultation ? formatDate(stats.lastConsultation) : "—" },
    { label: "Total billed", value: formatINR(stats.totalBilled) },
    { label: "Outstanding", value: formatINR(stats.outstanding), danger: stats.outstanding > 0 },
  ];

  return (
    <div className="px-6 pb-8 pt-5">
      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" icon={CalendarPlus} onClick={onBook}>
          Book appointment
        </Button>
        <Button variant="secondary" size="sm" icon={CreditCard} onClick={onRecord}>
          Record payment
        </Button>
        <div className="flex items-center gap-1 sm:ml-auto">
          <Button variant="ghost" size="icon-sm" icon={Phone} aria-label={`Call ${patient.name}`} title="Call" onClick={() => (window.location.href = telHref(patient.phone))} />
          <Button
            variant="ghost"
            size="icon-sm"
            icon={MessageCircle}
            aria-label={`WhatsApp ${patient.name}`}
            title="WhatsApp"
            onClick={() => window.open(whatsappHref(patient.phone), "_blank", "noopener,noreferrer")}
          />
          <Button variant="ghost" size="icon-sm" icon={Pencil} aria-label="Edit patient" title="Edit" onClick={onEdit} />
          <Button variant="ghost" size="icon-sm" icon={Trash2} aria-label="Delete patient" title="Delete" onClick={onDelete} className="hover:bg-rose-50 hover:text-rose-600" />
        </div>
      </div>

      {/* Mini KPIs */}
      <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-line ring-1 ring-line sm:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="bg-white px-4 py-3.5">
            <p className="text-[11.5px] font-medium text-ink-400">{k.label}</p>
            <p className={cn("mt-1 truncate text-[16px] font-semibold tracking-[-0.02em] tabular", k.danger ? "text-rose-600" : "text-ink-900")}>{k.value}</p>
          </div>
        ))}
      </div>

      <Tabs<Tab>
        className="mt-6"
        value={tab}
        onChange={setTab}
        options={[
          { value: "overview", label: "Overview", icon: LayoutGrid },
          { value: "appointments", label: "Appointments", icon: CalendarClock, count: stats.appointments.length },
          { value: "payments", label: "Payments", icon: Receipt, count: stats.payments.length },
        ]}
      />

      <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="pt-5">
        {tab === "overview" && <OverviewTab patient={patient} />}
        {tab === "appointments" && <AppointmentsTab db={db} appointments={stats.appointments} onOpen={onOpenAppointment} onBook={onBook} />}
        {tab === "payments" && <PaymentsTab stats={stats} onCollect={onCollect} onView={onViewInvoice} onRecord={onRecord} />}
      </motion.div>
    </div>
  );
}

/* ---------------------------------------------------------------- overview */

function OverviewTab({ patient }: { patient: Patient }) {
  const { updatePatient } = useData();
  const toast = useToast();
  const [editingNotes, setEditingNotes] = useState(false);
  const [draft, setDraft] = useState(patient.notes ?? "");
  const category = SERVICE_CATEGORY[patient.concern];

  const saveNotes = () => {
    const notes = draft.trim().slice(0, 280);
    const res = updatePatient(patient.id, { notes: notes || undefined });
    if (!res.ok) return toast({ tone: "error", title: res.error });
    toast({ title: "Notes saved", description: patient.name });
    setEditingNotes(false);
  };

  return (
    <div className="space-y-6">
      {/* Concern highlight */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-champagne-50 via-white to-brand-50/40 p-5 ring-1 ring-inset ring-champagne-200/80">
        <div className="absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent via-champagne-400 to-transparent" />
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-champagne-600">
              <Sparkles size={12} /> Skin / hair concern
            </p>
            <p className="mt-2 font-display text-[19px] font-[500] leading-snug tracking-[-0.015em] text-ink-950">{patient.concern}</p>
            <p className="mt-1 text-[12.5px] text-ink-500">Typical session from {formatINR(SERVICE_PRICE[patient.concern])}</p>
          </div>
          <Badge tone={CATEGORY_TONE[category]} dot>
            {category}
          </Badge>
        </div>
      </div>

      <DetailList
        items={[
          { label: "Mobile", icon: Phone, value: <span className="tabular">{formatPhone(patient.phone)}</span> },
          { label: "Email", icon: Mail, value: patient.email },
          { label: "Age · Gender", icon: UserRound, value: ageGender(patient) },
          { label: "Registered", icon: CalendarClock, value: `${formatDate(patient.registeredAt)} · ${timeAgo(patient.registeredAt)}` },
          { label: "Primary concern", icon: Sparkles, value: patient.concern },
          { label: "Source", value: patient.source ? <SourceBadge source={patient.source} /> : undefined },
        ]}
      />

      <section>
        <h4 className="text-[12.5px] font-semibold text-ink-900">Previous treatments</h4>
        {patient.treatments.length ? (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {patient.treatments.map((t) => (
              <span key={t} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-muted px-2.5 text-[12px] font-medium text-ink-700 ring-1 ring-inset ring-line">
                <span className={cn("h-1.5 w-1.5 rounded-full", categoryDot(SERVICE_CATEGORY[t]))} />
                {t}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-1.5 text-[12.5px] text-ink-500">No previous treatments recorded.</p>
        )}
      </section>

      <section>
        <div className="flex items-center justify-between gap-3">
          <h4 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-900">
            <StickyNote size={13} className="text-ink-400" /> Notes
          </h4>
          {!editingNotes && (
            <Button
              variant="ghost"
              size="xs"
              icon={Pencil}
              onClick={() => {
                setDraft(patient.notes ?? "");
                setEditingNotes(true);
              }}
            >
              {patient.notes ? "Edit" : "Add note"}
            </Button>
          )}
        </div>
        {editingNotes ? (
          <div className="mt-2 space-y-2">
            <Textarea
              aria-label="Patient notes"
              value={draft}
              maxLength={280}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) saveNotes();
              }}
              placeholder="Short, practical notes. Avoid sensitive medical details."
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11.5px] text-ink-400 tabular">{draft.length}/280 · Avoid sensitive medical details</span>
              <div className="flex gap-1.5">
                <Button size="xs" variant="ghost" onClick={() => setEditingNotes(false)}>
                  Cancel
                </Button>
                <Button size="xs" variant="primary" onClick={saveNotes}>
                  Save
                </Button>
              </div>
            </div>
          </div>
        ) : patient.notes ? (
          <p className="mt-2 rounded-xl bg-muted/70 px-4 py-3 text-[13px] leading-relaxed text-ink-700">{patient.notes}</p>
        ) : (
          <p className="mt-1.5 text-[12.5px] text-ink-500">No notes yet.</p>
        )}
      </section>
    </div>
  );
}

function categoryDot(c: keyof typeof CATEGORY_TONE): string {
  return { Skin: "bg-brand-500", Hair: "bg-champagne-400", Cosmetic: "bg-rose-400", Laser: "bg-violet-500" }[c];
}

/* ------------------------------------------------------------ appointments */

function AppointmentsTab({
  db,
  appointments,
  onOpen,
  onBook,
}: {
  db: DB;
  appointments: Appointment[];
  onOpen: (a: Appointment) => void;
  onBook: () => void;
}) {
  const now = Date.now();
  const isUpcoming = (a: Appointment) =>
    (a.status === "Scheduled" || a.status === "Confirmed" || a.status === "Checked-in") && toDateTime(a.date, a.time).getTime() >= now - 60 * 60_000;
  const upcoming = appointments.filter(isUpcoming).reverse(); // soonest first
  const history = appointments.filter((a) => !isUpcoming(a));

  if (!appointments.length) {
    return (
      <EmptyState
        compact
        icon={CalendarClock}
        title="No appointments yet"
        description="Book this patient's first consultation to start their visit history."
        action={
          <Button variant="primary" size="sm" icon={CalendarPlus} onClick={onBook}>
            Book appointment
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      {upcoming.length > 0 && (
        <section>
          <h4 className="mb-2 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-ink-400">Upcoming</h4>
          <div className="space-y-2">
            {upcoming.map((a) => (
              <AppointmentRow key={a.id} db={db} appt={a} onOpen={onOpen} highlight />
            ))}
          </div>
        </section>
      )}
      {history.length > 0 && (
        <section>
          <h4 className="mb-2 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-ink-400">History</h4>
          <ol className="relative ml-[7px] border-l border-line">
            {history.map((a) => (
              <li key={a.id} className="relative pl-5">
                <span
                  className={cn(
                    "absolute -left-[5px] top-[22px] h-[9px] w-[9px] rounded-full ring-[3px] ring-white",
                    a.status === "Completed" ? "bg-sage-500" : a.status === "No-show" ? "bg-rose-400" : "bg-ink-300",
                  )}
                />
                <AppointmentRow db={db} appt={a} onOpen={onOpen} />
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function AppointmentRow({ db, appt, onOpen, highlight }: { db: DB; appt: Appointment; onOpen: (a: Appointment) => void; highlight?: boolean }) {
  const doc = dermatologistById(db, appt.dermatologistId);
  return (
    <button
      type="button"
      onClick={() => onOpen(appt)}
      className={cn(
        "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted/70",
        highlight && "bg-brand-50/50 ring-1 ring-inset ring-brand-100 hover:bg-brand-50",
      )}
    >
      <div className="w-[74px] shrink-0">
        <p className="text-[12.5px] font-semibold text-ink-900">{formatWeekday(appt.date)}</p>
        <p className="text-[11.5px] text-ink-500 tabular">{formatTime12(appt.time)}</p>
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-ink-900">{appt.type}</p>
        <p className="mt-0.5 flex items-center gap-1.5 truncate text-[12px] text-ink-500">
          {doc && <span className={cn("h-2 w-2 shrink-0 rounded-full", TONE_CLASSES[doc.tone].dot)} aria-hidden />}
          <span className="truncate">
            {doc ? doc.name : "Unassigned"} · {appt.treatment}
          </span>
        </p>
      </div>
      <AppointmentStatusBadge status={appt.status} size="sm" />
      <ChevronRight size={14} className="shrink-0 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-500" />
    </button>
  );
}

/* ---------------------------------------------------------------- payments */

function PaymentsTab({
  stats,
  onCollect,
  onView,
  onRecord,
}: {
  stats: Stats;
  onCollect: (p: Payment) => void;
  onView: (p: Payment) => void;
  onRecord: () => void;
}) {
  if (!stats.payments.length) {
    return (
      <EmptyState
        compact
        icon={Receipt}
        title="No invoices yet"
        description="Payments recorded for this patient will appear here."
        action={
          <Button variant="primary" size="sm" icon={CreditCard} onClick={onRecord}>
            Record payment
          </Button>
        }
      />
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: "Billed", value: stats.totalBilled },
          { label: "Paid", value: stats.totalPaid },
          { label: "Outstanding", value: stats.outstanding, danger: stats.outstanding > 0 },
        ].map((t) => (
          <div key={t.label} className="rounded-xl bg-muted/70 px-3 py-2.5">
            <p className="text-[11px] font-medium text-ink-400">{t.label}</p>
            <p className={cn("mt-0.5 text-[14px] font-semibold tabular", t.danger ? "text-rose-600" : "text-ink-900")}>{formatINR(t.value)}</p>
          </div>
        ))}
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-2xl ring-1 ring-line">
        {stats.payments.map((p) => {
          const due = outstandingOf(p);
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-white px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2">
                  <span className="font-mono text-[12px] text-ink-500">{p.invoiceNo}</span>
                  <PaymentStatusBadge status={p.status} size="sm" />
                </p>
                <p className="mt-0.5 truncate text-[13px] font-medium text-ink-900">{p.description}</p>
                <p className="text-[11.5px] text-ink-400">
                  {formatDate(p.date)}
                  {p.method ? ` · ${p.method}` : ""}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[13.5px] font-semibold text-ink-900 tabular">{formatINR(p.amount)}</p>
                <p className={cn("text-[11.5px] tabular", due > 0 ? "font-medium text-rose-600" : "text-ink-400")}>{due > 0 ? `${formatINR(due)} due` : p.status === "Refunded" ? "Refunded" : "Settled"}</p>
              </div>
              <div className="flex items-center gap-1">
                {due > 0 && (
                  <Button size="xs" variant="subtle" icon={Wallet} onClick={() => onCollect(p)}>
                    Collect
                  </Button>
                )}
                <Button size="icon-sm" variant="ghost" icon={Eye} aria-label={`View ${p.invoiceNo}`} title="View invoice" onClick={() => onView(p)} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-center text-[11.5px] text-ink-400">{pluralize(stats.payments.length, "invoice")} on file</p>
    </div>
  );
}
