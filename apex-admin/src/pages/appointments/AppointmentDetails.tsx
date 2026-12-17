import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  CircleCheck,
  ClipboardList,
  History,
  LogIn,
  MessageCircle,
  Phone,
  ReceiptText,
  Send,
  Stethoscope,
  UserCog,
  UserRound,
  UserX,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { AppointmentStatus, StaffRole } from "@/data/db";
import {
  apptPersonName,
  apptPhone,
  useAppointment,
  useAppointmentHistory,
  useRescheduleAppointment,
  useSetAppointmentStatus,
  useUpdateAppointment,
  type AppointmentFull,
  type StaffDirRow,
} from "@/data/api/appointments";
import { Avatar, Badge, Button, ConfirmDialog, DetailList, FloatingMenu, SlideOver, Skeleton, Textarea, useToast } from "@/components/ui";
import { can, canOpen } from "@/lib/permissions";
import { errorMessage } from "@/lib/supabase";
import { telHref, whatsappHref } from "@/lib/contact";
import { cn, formatDate, formatINR, formatPhone, timeAgo } from "@/lib/utils";
import { AppointmentStatusBadge, ReasonDialog, useNotifyPatient } from "@/features/appointments/bits";
import {
  APPOINTMENT_STATUS_LABEL,
  APPOINTMENT_TYPE_LABEL,
  doctorName,
  formatApptRange,
  formatApptTime,
  formatDuration,
  formatLongDate,
  istDate,
  istToday,
  minutesBetween,
  NEXT_STATUSES,
  relativeDayLabel,
  toneFor,
} from "@/features/appointments/schedule";

interface StatusAction {
  status: AppointmentStatus;
  label: string;
  icon: LucideIcon;
  variant: "primary" | "secondary" | "ghost";
  danger?: boolean;
  frontDeskOnly?: boolean;
}

const ACTIONS: Record<AppointmentStatus, StatusAction> = {
  confirmed: { status: "confirmed", label: "Confirm", icon: CircleCheck, variant: "primary", frontDeskOnly: true },
  checked_in: { status: "checked_in", label: "Check in", icon: LogIn, variant: "primary" },
  in_consultation: { status: "in_consultation", label: "In consultation", icon: Stethoscope, variant: "secondary" },
  completed: { status: "completed", label: "Mark completed", icon: CheckCircle2, variant: "secondary" },
  no_show: { status: "no_show", label: "No-show", icon: UserX, variant: "ghost" },
  cancelled: { status: "cancelled", label: "Cancel", icon: XCircle, variant: "ghost", danger: true, frontDeskOnly: true },
  rejected: { status: "rejected", label: "Reject", icon: XCircle, variant: "ghost", danger: true, frontDeskOnly: true },
  requested: { status: "requested", label: "Requested", icon: CircleCheck, variant: "ghost", frontDeskOnly: true },
};

export function AppointmentDetails({
  id,
  onClose,
  onReschedule,
  staff,
  dermatologists,
  role,
  staffId,
}: {
  id: string | null;
  onClose: () => void;
  onReschedule: (a: AppointmentFull) => void;
  staff: StaffDirRow[];
  dermatologists: StaffDirRow[];
  role: StaffRole | undefined;
  staffId: string | undefined;
}) {
  const q = useAppointment(id);
  const last = useRef<AppointmentFull | null>(null);
  if (q.data) last.current = q.data;
  const a = id ? q.data ?? null : last.current;
  const toast = useToast();
  const missing = useRef<string | null>(null);
  useEffect(() => {
    if (id && !q.isLoading && q.data === null && missing.current !== id) {
      missing.current = id;
      toast({ tone: "error", title: "Appointment not found", description: "It may have been removed, or you don't have access." });
      onClose();
    }
  }, [id, q.isLoading, q.data, toast, onClose]);

  return (
    <SlideOver
      open={!!id}
      onClose={onClose}
      width={520}
      label="Appointment details"
      header={
        a ? (
          <div className="flex items-center gap-3.5">
            <Avatar name={apptPersonName(a)} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-[17px] font-semibold tracking-[-0.015em] text-ink-950">{apptPersonName(a)}</h2>
                <AppointmentStatusBadge status={a.status} size="sm" />
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-ink-500 tabular">
                {apptPhone(a) && <span>{formatPhone(apptPhone(a) as string)}</span>}
                <span className="text-ink-300">·</span>
                <span className="font-mono text-[11.5px]">{a.appt_no}</span>
                {a.patient && (
                  <>
                    <span className="text-ink-300">·</span>
                    <span className="font-mono text-[11.5px]">{a.patient.patient_no}</span>
                  </>
                )}
              </div>
            </div>
          </div>
        ) : (
          <Skeleton className="h-12 w-60" />
        )
      }
    >
      {a ? (
        <Body key={a.id} a={a} onReschedule={onReschedule} staff={staff} dermatologists={dermatologists} role={role} staffId={staffId} />
      ) : (
        <div className="space-y-4 px-6 py-5">
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      )}
    </SlideOver>
  );
}

function Body({
  a,
  onReschedule,
  staff,
  dermatologists,
  role,
  staffId,
}: {
  a: AppointmentFull;
  onReschedule: (a: AppointmentFull) => void;
  staff: StaffDirRow[];
  dermatologists: StaffDirRow[];
  role: StaffRole | undefined;
  staffId: string | undefined;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const notifier = useNotifyPatient();
  const setStatus = useSetAppointmentStatus();
  const reschedule = useRescheduleAppointment();
  const update = useUpdateAppointment();
  const history = useAppointmentHistory(a.id);
  const [reasonFor, setReasonFor] = useState<"cancelled" | "no_show" | null>(null);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [notes, setNotes] = useState(a.notes ?? "");
  useEffect(() => setNotes(a.notes ?? ""), [a.notes]);

  const manage = can(role, "appointment.manage");
  const own = role === "dermatologist" && !!staffId && a.dermatologist_id === staffId;
  const canChange = manage || own;
  const canNotify = role !== "staff" && !!role && !!a.patient_id;
  const nameOf = (sid: string | null) => (sid ? staff.find((s) => s.id === sid)?.full_name ?? null : null);
  const derm = dermatologists.find((d) => d.id === a.dermatologist_id) ?? staff.find((s) => s.id === a.dermatologist_id);
  const tone = toneFor(derm?.calendar_tone, a.dermatologist_id);
  const date = istDate(a.starts_at);
  const rel = relativeDayLabel(date, istToday());
  const duration = minutesBetween(a.starts_at, a.ends_at);
  const off = a.status === "cancelled" || a.status === "rejected" || a.status === "no_show";
  const reschedulable = manage && (a.status === "requested" || a.status === "confirmed");

  const statusActions = NEXT_STATUSES[a.status]
    .filter((s) => s !== "rejected")
    .map((s) => ACTIONS[s])
    .filter((act) => canChange && (!act.frontDeskOnly || manage))
    .filter((act) => act.status !== "confirmed" || (a.patient_id && a.dermatologist_id));

  const change = (status: AppointmentStatus, reason?: string | null) =>
    setStatus.mutate(
      { id: a.id, status, reason },
      {
        onSuccess: () => {
          const who = apptPersonName(a);
          toast({
            title:
              status === "checked_in"
                ? `${who} checked in`
                : status === "completed"
                  ? "Visit completed"
                  : status === "cancelled"
                    ? "Appointment cancelled"
                    : status === "no_show"
                      ? `${who} marked as no-show`
                      : `Status: ${APPOINTMENT_STATUS_LABEL[status]}`,
            description: status === "completed" && a.patient_package_id ? "A package session was used." : `${who} · ${formatApptTime(a.starts_at)}`,
            action:
              canNotify && status === "cancelled"
                ? { label: "Notify patient", onClick: () => notifier.send({ templateKey: "appointment_cancelled", appointmentId: a.id }) }
                : canNotify && status === "confirmed"
                  ? { label: "Notify patient", onClick: () => notifier.send({ templateKey: "appointment_confirmed", appointmentId: a.id }) }
                  : undefined,
          });
        },
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      },
    );

  const onAction = (s: AppointmentStatus) => {
    if (s === "cancelled" || s === "no_show") setReasonFor(s);
    else if (s === "completed") setConfirmComplete(true);
    else change(s);
  };

  const assign = (dermId: string) =>
    reschedule.mutate(
      { id: a.id, startsAt: a.starts_at, endsAt: a.ends_at, dermatologistId: dermId },
      {
        onSuccess: () => toast({ title: `Assigned to ${doctorName(nameOf(dermId))}`, description: apptPersonName(a) }),
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      },
    );

  const clinical = canOpen(role, "consultations") && (a.status === "checked_in" || a.status === "in_consultation" || a.status === "completed");
  const invoiceable = can(role, "invoice.write") && !!a.patient_id && !off && a.status !== "requested";

  return (
    <div className="space-y-6 px-6 py-5">
      {/* When */}
      <div className={cn("rounded-2xl p-4 ring-1 ring-inset ring-ink-900/[0.04]", off ? "bg-muted" : tone.bg)}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className={cn("text-[15px] font-semibold tracking-[-0.01em] text-ink-900", off && "line-through")}>{formatLongDate(date)}</span>
              {rel && (
                <Badge size="sm" tone={rel === "Today" ? "teal" : "neutral"}>
                  {rel}
                </Badge>
              )}
            </div>
            <div className="mt-1 text-[13.5px] text-ink-700 tabular">
              {formatApptRange(a.starts_at, a.ends_at)} <span className="text-ink-400">· {formatDuration(duration)}</span>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11.5px] text-ink-500">Fee</div>
            <div className="text-[17px] font-semibold tracking-[-0.02em] text-ink-950 tabular">{a.fee != null ? formatINR(Number(a.fee)) : "—"}</div>
          </div>
        </div>
        <div className="mt-3.5 flex items-center gap-2.5 border-t border-ink-900/[0.06] pt-3">
          <span className={cn("h-2.5 w-2.5 rounded-full", tone.dot)} />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-900">{derm ? doctorName(derm.full_name) : "No dermatologist assigned"}</span>
          {manage && reschedulable && dermatologists.length > 1 && (
            <FloatingMenu
              overlay
              width={230}
              label="Assign dermatologist"
              entries={[
                { kind: "heading", label: "Assign to" },
                ...dermatologists
                  .filter((d) => d.id !== a.dermatologist_id)
                  .map((d) => ({ label: doctorName(d.full_name), dot: toneFor(d.calendar_tone, d.id).dot, onClick: () => assign(d.id) })),
              ]}
              trigger={({ toggle, ref, open }) => (
                <Button ref={ref} size="xs" variant="ghost" icon={UserCog} onClick={toggle} aria-expanded={open} loading={reschedule.isPending}>
                  Reassign
                </Button>
              )}
            />
          )}
        </div>
      </div>

      {/* Contact + links */}
      <div className="flex flex-wrap gap-2">
        {apptPhone(a) && (
          <>
            <a href={telHref(apptPhone(a) as string)} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-medium text-ink-800 shadow-[0_1px_2px_rgb(15_23_42/0.05),0_0_0_1px_var(--color-line-strong)] hover:bg-canvas">
              <Phone size={14} /> Call
            </a>
            <a
              href={whatsappHref(apptPhone(a) as string)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-medium text-ink-800 shadow-[0_1px_2px_rgb(15_23_42/0.05),0_0_0_1px_var(--color-line-strong)] hover:bg-canvas"
            >
              <MessageCircle size={14} /> WhatsApp
            </a>
          </>
        )}
        {a.patient_id && (
          <Button size="sm" variant="ghost" icon={UserRound} iconRight={ArrowUpRight} onClick={() => navigate(`/patients?id=${a.patient_id}`)}>
            Patient profile
          </Button>
        )}
        {canNotify && !off && (
          <FloatingMenu
            overlay
            width={230}
            label="Notify patient"
            entries={[
              { kind: "heading", label: "Send on WhatsApp" },
              { label: "Appointment confirmation", icon: Send, onClick: () => notifier.send({ templateKey: "appointment_confirmed", appointmentId: a.id }) },
              { label: "Reminder", icon: BellRing, onClick: () => notifier.send({ templateKey: "appointment_reminder", appointmentId: a.id }) },
            ]}
            trigger={({ toggle, ref, open }) => (
              <Button ref={ref} size="sm" variant="ghost" icon={Send} onClick={toggle} aria-expanded={open} loading={notifier.pending}>
                Notify
              </Button>
            )}
          />
        )}
      </div>

      {/* Status actions */}
      {(statusActions.length > 0 || (a.status === "requested" && manage && a.lead_id)) && (
        <Section title="Status">
          <div className="flex flex-wrap gap-2">
            {a.status === "requested" && manage && a.lead_id && (
              <Button size="sm" variant="primary" icon={ClipboardList} onClick={() => navigate(`/appointments?request=${a.lead_id}`)}>
                Review request
              </Button>
            )}
            {statusActions.map((act) => (
              <Button
                key={act.status}
                size="sm"
                variant={act.variant}
                icon={act.icon}
                loading={setStatus.isPending && setStatus.variables?.status === act.status}
                onClick={() => onAction(act.status)}
                className={cn(act.danger && "text-rose-600 hover:bg-rose-50 hover:text-rose-700")}
              >
                {act.label}
              </Button>
            ))}
          </div>
        </Section>
      )}

      {(clinical || invoiceable || reschedulable || (manage && !off && a.status !== "completed")) && (
        <div className="flex flex-wrap gap-2">
          {clinical && (
            <Button size="sm" variant={role === "dermatologist" ? "primary" : "secondary"} icon={Stethoscope} onClick={() => navigate(`/consultations?appointmentId=${a.id}`)}>
              {role === "dermatologist" && a.status !== "completed" ? "Start consultation" : "Open consultation"}
            </Button>
          )}
          {invoiceable && (
            <Button size="sm" variant="secondary" icon={ReceiptText} onClick={() => navigate(`/billing?new=1&appointmentId=${a.id}&patientId=${a.patient_id}`)}>
              Create invoice
            </Button>
          )}
          {manage && !off && a.status !== "completed" && (
            <Button size="sm" variant="secondary" icon={CalendarClock} onClick={() => onReschedule(a)}>
              {reschedulable ? "Reschedule" : "Edit details"}
            </Button>
          )}
        </div>
      )}

      {/* Details */}
      <Section title="Details">
        <DetailList
          items={[
            { label: "Type", value: APPOINTMENT_TYPE_LABEL[a.type] },
            { label: "Service", value: a.service?.name },
            { label: "Duration", value: formatDuration(duration) },
            { label: "Fee", value: a.fee != null ? formatINR(Number(a.fee)) : undefined },
            { label: "Booked", value: <span title={formatDate(a.created_at)}>{timeAgo(a.created_at)}{a.created_by ? ` by ${nameOf(a.created_by) ?? "staff"}` : " (website)"}</span> },
            {
              label: "Linked record",
              value: a.patient_id ? (
                <LinkText onClick={() => navigate(`/patients?id=${a.patient_id}`)}>{a.patient?.patient_no ?? "Patient"}</LinkText>
              ) : a.lead_id ? (
                <LinkText onClick={() => navigate(`/leads?id=${a.lead_id}`)}>{a.lead?.lead_no ?? "Enquiry"}</LinkText>
              ) : undefined,
            },
            ...(a.patient_package_id
              ? [{ label: "Package", value: <LinkText onClick={() => navigate(`/packages?id=${a.patient_package_id}`)}>Uses a package session</LinkText> }]
              : []),
            ...(a.status_reason ? [{ label: "Reason", value: <span title={a.status_reason}>{a.status_reason}</span> }] : []),
          ]}
        />
      </Section>

      <Section title="Notes">
        {canChange ? (
          <div className="space-y-2">
            <Textarea value={notes} rows={3} maxLength={2000} placeholder="Non-clinical notes for the team" onChange={(e) => setNotes(e.target.value)} />
            {notes !== (a.notes ?? "") && (
              <div className="flex justify-end gap-2">
                <Button size="xs" variant="ghost" onClick={() => setNotes(a.notes ?? "")}>
                  Discard
                </Button>
                <Button
                  size="xs"
                  variant="primary"
                  loading={update.isPending}
                  onClick={() =>
                    update.mutate(
                      { id: a.id, patch: { notes: notes.trim() || null } },
                      { onSuccess: () => toast({ title: "Notes saved" }), onError: (e) => toast({ tone: "error", title: errorMessage(e) }) },
                    )
                  }
                >
                  Save notes
                </Button>
              </div>
            )}
          </div>
        ) : (
          <p className="whitespace-pre-line rounded-xl bg-canvas px-4 py-3 text-[13px] leading-relaxed text-ink-700">{a.notes || "No notes."}</p>
        )}
      </Section>

      <Section title="Status history" icon={History}>
        {history.isLoading ? (
          <Skeleton className="h-16 w-full rounded-xl" />
        ) : !history.data?.length ? (
          <p className="text-[12.5px] text-ink-500">No changes recorded yet.</p>
        ) : (
          <ol className="relative space-y-3 before:absolute before:bottom-1 before:left-[5px] before:top-1 before:w-px before:bg-line">
            {history.data.map((h) => (
              <li key={h.id} className="relative flex gap-3 pl-0">
                <span className="relative z-[1] mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full bg-white ring-2 ring-brand-400" />
                <div className="min-w-0 text-[12.5px]">
                  <p className="text-ink-800">
                    {h.from_status ? (
                      h.from_status === h.to_status ? (
                        <span className="font-medium">Rescheduled</span>
                      ) : (
                        <>
                          {APPOINTMENT_STATUS_LABEL[h.from_status]} → <span className="font-medium">{APPOINTMENT_STATUS_LABEL[h.to_status]}</span>
                        </>
                      )
                    ) : (
                      <>
                        Created as <span className="font-medium">{APPOINTMENT_STATUS_LABEL[h.to_status]}</span>
                      </>
                    )}
                  </p>
                  {h.reason && <p className="text-ink-500">{h.reason}</p>}
                  <p className="text-[11.5px] text-ink-400">
                    {nameOf(h.changed_by) ?? (h.changed_by ? "Staff" : "System")} · {formatDate(h.changed_at)}, {formatApptTime(h.changed_at)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <ReasonDialog
        open={!!reasonFor}
        onClose={() => setReasonFor(null)}
        title={reasonFor === "cancelled" ? "Cancel this appointment?" : "Mark as no-show?"}
        description={`${apptPersonName(a)} · ${formatLongDate(date)}, ${formatApptTime(a.starts_at)}. ${reasonFor === "cancelled" ? "The slot is freed for other bookings. This can't be undone." : "The slot is freed. This can't be undone."}`}
        label="Reason"
        required={reasonFor === "cancelled"}
        danger
        confirmLabel={reasonFor === "cancelled" ? "Cancel appointment" : "Mark no-show"}
        suggestions={reasonFor === "cancelled" ? ["Patient asked to cancel", "Patient unwell", "Doctor unavailable", "Booked by mistake"] : ["Did not arrive", "Not reachable"]}
        pending={setStatus.isPending}
        onSubmit={(reason) => {
          if (reasonFor) change(reasonFor, reason || null);
          setReasonFor(null);
        }}
      />
      <ConfirmDialog
        open={confirmComplete}
        onClose={() => setConfirmComplete(false)}
        onConfirm={() => change("completed")}
        title="Mark this visit as completed?"
        description={a.patient_package_id ? "One session of the linked package will be used. This can't be undone." : "Completed visits can't be reopened."}
        confirmLabel="Mark completed"
      />
      {notifier.element}
    </div>
  );
}

function Section({ title, icon: Icon, children }: { title: string; icon?: LucideIcon; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2.5 flex items-center gap-1.5 text-[12px] font-medium uppercase tracking-[0.06em] text-ink-400">
        {Icon && <Icon size={12.5} />}
        {title}
      </h3>
      {children}
    </section>
  );
}

function LinkText({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-0.5 font-medium text-brand-700 hover:underline">
      {children}
      <ArrowUpRight size={12} />
    </button>
  );
}
