import { useMemo, useRef, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  CircleCheck,
  LogIn,
  MessageCircle,
  Phone,
  ReceiptText,
  RotateCcw,
  Trash2,
  UserRound,
  UserX,
  XCircle,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { Appointment, AppointmentStatus } from "@/types";
import { useData } from "@/data/store";
import { isActiveAppointment } from "@/data/selectors";
import { AppointmentStatusBadge, Avatar, Badge, Button, DetailList, PaymentStatusBadge, SlideOver, useToast } from "@/components/ui";
import { telHref, whatsappHref } from "@/lib/contact";
import { TONE_CLASSES } from "@/lib/status";
import { cn, formatDate, formatINR, formatPhone, formatTime12, formatWeekday, timeAgo } from "@/lib/utils";
import {
  formatDuration,
  formatLongDate,
  formatTimeRange,
  nextAvailableSlots,
  relativeDayLabel,
} from "@/features/appointments/schedule";
import type { MoveTarget } from "./TimeGrid";
import { todayISO } from "@/lib/dates";

interface StatusAction {
  label: string;
  icon: LucideIcon;
  status: AppointmentStatus;
  variant: "primary" | "subtle" | "secondary" | "ghost";
  danger?: boolean;
}

function actionsFor(status: AppointmentStatus): StatusAction[] {
  switch (status) {
    case "Scheduled":
      return [
        { label: "Confirm", icon: CircleCheck, status: "Confirmed", variant: "primary" },
        { label: "Check in", icon: LogIn, status: "Checked-in", variant: "secondary" },
        { label: "No-show", icon: UserX, status: "No-show", variant: "ghost" },
        { label: "Cancel", icon: XCircle, status: "Cancelled", variant: "ghost", danger: true },
      ];
    case "Confirmed":
      return [
        { label: "Check in", icon: LogIn, status: "Checked-in", variant: "primary" },
        { label: "Mark completed", icon: CheckCircle2, status: "Completed", variant: "secondary" },
        { label: "No-show", icon: UserX, status: "No-show", variant: "ghost" },
        { label: "Cancel", icon: XCircle, status: "Cancelled", variant: "ghost", danger: true },
      ];
    case "Checked-in":
      return [
        { label: "Mark completed", icon: CheckCircle2, status: "Completed", variant: "primary" },
        { label: "Undo check-in", icon: RotateCcw, status: "Confirmed", variant: "ghost" },
      ];
    case "Cancelled":
    case "No-show":
      return [{ label: "Restore booking", icon: RotateCcw, status: "Scheduled", variant: "secondary" }];
    case "Completed":
      return [];
  }
}

export function AppointmentDetails({
  appointment,
  onClose,
  onReschedule,
  onDelete,
  onMove,
}: {
  appointment: Appointment | undefined;
  onClose: () => void;
  onReschedule: (a: Appointment) => void;
  onDelete: (a: Appointment) => void;
  onMove: (a: Appointment, to: MoveTarget) => boolean;
}) {
  const api = useData();
  const apiRef = useRef(api);
  apiRef.current = api;
  const { db } = api;
  const toast = useToast();
  const navigate = useNavigate();
  // Keep the last record so the panel can animate out after close/delete.
  const lastRef = useRef<Appointment | undefined>(appointment);
  if (appointment) lastRef.current = appointment;
  const a = appointment ?? lastRef.current;
  const open = Boolean(appointment);

  const canQuickMove = Boolean(a && (a.status === "Scheduled" || a.status === "Confirmed"));
  const slots = useMemo(() => {
    if (!a || !canQuickMove) return [];
    return nextAvailableSlots({
      isTaken: (date, time) => Boolean(apiRef.current.findConflict(date, time, a.duration, a.dermatologistId, a.id)),
      duration: a.duration,
      exclude: { date: a.date, time: a.time },
      limit: 6,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.appointments, a?.id, a?.date, a?.time, a?.duration, a?.dermatologistId, canQuickMove]);

  if (!a) {
    return (
      <SlideOver open={false} onClose={onClose}>
        <span />
      </SlideOver>
    );
  }

  const derm = db.dermatologists.find((d) => d.id === a.dermatologistId);
  const tone = TONE_CLASSES[derm?.tone ?? "teal"];
  const invoice = db.payments.find((p) => p.appointmentId === a.id);
  const rel = relativeDayLabel(a.date, todayISO());
  const when = `${formatWeekday(a.date)} · ${formatTime12(a.time)}`;

  const setStatus = (status: AppointmentStatus) => {
    const prev = a.status;
    if (isActiveAppointment(status) && !isActiveAppointment(prev)) {
      const c = api.findConflict(a.date, a.time, a.duration, a.dermatologistId, a.id);
      if (c) {
        toast({
          tone: "error",
          title: "That slot has been taken",
          description: `${c.patientName} is booked at ${formatTime12(c.time)}. Reschedule instead.`,
        });
        return;
      }
    }
    const hadInvoice = db.payments.some((p) => p.appointmentId === a.id);
    api.setAppointmentStatus(a.id, status);
    const undo = {
      label: "Undo",
      onClick: () => {
        const cur = apiRef.current;
        const now = cur.db.appointments.find((x) => x.id === a.id);
        if (!now || now.status !== status) {
          toast({ tone: "info", title: "Nothing to undo", description: now ? `The appointment is now ${now.status}.` : "The appointment was deleted." });
          return;
        }
        if (isActiveAppointment(prev) && !isActiveAppointment(status)) {
          const c = cur.findConflict(now.date, now.time, now.duration, now.dermatologistId, now.id);
          if (c) {
            toast({ tone: "error", title: "Can't restore: the slot has been taken", description: `${c.patientName} is booked at ${formatTime12(c.time)}. Reschedule instead.` });
            return;
          }
        }
        cur.setAppointmentStatus(a.id, prev);
        toast({ tone: "info", title: `Restored to ${prev}` });
      },
    };
    switch (status) {
      case "Confirmed":
        toast({ title: prev === "Checked-in" ? "Check-in undone" : "Appointment confirmed", description: `${a.patientName} · ${when}`, action: undo });
        break;
      case "Checked-in":
        toast({ title: `${a.patientName} checked in`, description: `${a.type} with ${derm?.name ?? "the dermatologist"}`, action: undo });
        break;
      case "Completed":
        toast({
          title: "Consultation completed",
          description: hadInvoice
            ? "The linked invoice is ready in Payments."
            : `Invoice created for ${formatINR(a.fee)}, pending collection in Payments.`,
        });
        break;
      case "No-show":
        toast({ tone: "info", title: `${a.patientName} marked as no-show`, description: "The slot is free to rebook.", action: undo });
        break;
      case "Cancelled":
        toast({ tone: "info", title: "Appointment cancelled", description: `${a.patientName} · ${when}`, action: undo });
        break;
      case "Scheduled":
        toast({ title: "Booking restored", description: `${a.patientName} · ${when}` });
        break;
    }
  };

  const actions = actionsFor(a.status);

  return (
    <SlideOver
      open={open}
      onClose={onClose}
      width={500}
      label="Appointment details"
      header={
        <div className="flex items-center gap-3.5">
          <Avatar name={a.patientName} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-[17px] font-semibold tracking-[-0.015em] text-ink-950">{a.patientName}</h2>
              <AppointmentStatusBadge status={a.status} size="sm" />
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-ink-500 tabular">
              <span>{formatPhone(a.phone)}</span>
              <span className="text-ink-300">·</span>
              <span>{a.id}</span>
            </div>
          </div>
        </div>
      }
      footer={
        <>
          <Button variant="primary" icon={CalendarClock} onClick={() => onReschedule(a)}>
            {a.status === "Completed" ? "Edit details" : "Reschedule"}
          </Button>
          {a.patientId && (
            <Button variant="secondary" icon={UserRound} onClick={() => navigate(`/patients?id=${a.patientId}`)}>
              View patient
            </Button>
          )}
          <Button variant="ghost" icon={Trash2} className="ml-auto text-rose-600 hover:bg-rose-50 hover:text-rose-700" onClick={() => onDelete(a)}>
            Delete
          </Button>
        </>
      }
    >
      <div className="space-y-6 px-6 py-5">
        {/* When */}
        <div className={cn("rounded-2xl p-4 ring-1 ring-inset ring-ink-900/[0.04]", a.status === "Cancelled" ? "bg-muted" : tone.bg)}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className={cn("text-[15px] font-semibold tracking-[-0.01em] text-ink-900", a.status === "Cancelled" && "line-through")}>
                  {formatLongDate(a.date)}
                </span>
                {rel && <Badge size="sm" tone={rel === "Today" ? "teal" : "neutral"}>{rel}</Badge>}
              </div>
              <div className="mt-1 text-[13.5px] text-ink-700 tabular">
                {formatTimeRange(a.time, a.duration)} <span className="text-ink-400">· {formatDuration(a.duration)}</span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11.5px] text-ink-500">Fee</div>
              <div className="text-[17px] font-semibold tracking-[-0.02em] text-ink-950 tabular">{formatINR(a.fee)}</div>
            </div>
          </div>
          {derm && (
            <div className="mt-3.5 flex items-center gap-2.5 border-t border-ink-900/[0.06] pt-3">
              <span className={cn("grid h-7 w-7 place-items-center rounded-full text-[10.5px] font-semibold ring-2 ring-white", tone.soft, tone.text)}>
                {derm.initials}
              </span>
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium text-ink-900">{derm.name}</div>
                <div className="truncate text-[11.5px] text-ink-500">{derm.title}</div>
              </div>
            </div>
          )}
        </div>

        {/* Contact */}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={Phone} onClick={() => (window.location.href = telHref(a.phone))}>
            Call
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={MessageCircle}
            onClick={() => window.open(whatsappHref(a.phone), "_blank", "noopener,noreferrer")}
          >
            WhatsApp
          </Button>
          {a.patientId && (
            <Button size="sm" variant="ghost" iconRight={ArrowUpRight} onClick={() => navigate(`/patients?id=${a.patientId}`)}>
              Patient profile
            </Button>
          )}
        </div>

        {/* Status */}
        {actions.length > 0 && (
          <Section title="Status">
            <div className="flex flex-wrap gap-2">
              {actions.map((act) => (
                <Button
                  key={act.label}
                  size="sm"
                  variant={act.variant}
                  icon={act.icon}
                  onClick={() => setStatus(act.status)}
                  className={cn(act.danger && "text-rose-600 hover:bg-rose-50 hover:text-rose-700")}
                >
                  {act.label}
                </Button>
              ))}
            </div>
          </Section>
        )}

        {/* Invoice (completed) */}
        {invoice && (
          <button
            type="button"
            onClick={() => navigate(`/payments?id=${invoice.id}`)}
            className="flex w-full items-center gap-3 rounded-xl bg-canvas px-4 py-3 text-left ring-1 ring-line transition-colors hover:bg-muted"
          >
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-white text-ink-600 ring-1 ring-line">
              <ReceiptText size={15} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-ink-900">{invoice.invoiceNo}</div>
              <div className="text-[12px] text-ink-500 tabular">
                {formatINR(invoice.amount)} billed · {formatINR(invoice.paid)} collected
              </div>
            </div>
            <PaymentStatusBadge status={invoice.status} size="sm" />
          </button>
        )}

        {/* Quick reschedule */}
        {canQuickMove && (
          <Section
            title="Quick reschedule"
            hint={`Next free ${formatDuration(a.duration)} slots with ${derm?.name ?? "this dermatologist"}`}
            icon={Zap}
          >
            {slots.length ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {slots.map((s) => {
                  const label = relativeDayLabel(s.date, todayISO()) ?? formatWeekday(s.date);
                  return (
                    <button
                      key={`${s.date}-${s.time}`}
                      type="button"
                      onClick={() => onMove(a, { date: s.date, time: s.time, dermatologistId: a.dermatologistId })}
                      className="group rounded-xl bg-white px-3 py-2 text-left ring-1 ring-line-strong transition-[box-shadow,background] duration-150 hover:bg-brand-50/50 hover:ring-brand-400"
                    >
                      <div className="text-[11.5px] text-ink-500 group-hover:text-brand-700">{label}</div>
                      <div className="text-[13.5px] font-semibold text-ink-900 tabular">{formatTime12(s.time)}</div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-[12.5px] text-ink-500">No free slots in the next few weeks. Try another dermatologist.</p>
            )}
          </Section>
        )}

        {/* Details */}
        <Section title="Details">
          <DetailList
            items={[
              { label: "Consultation type", value: a.type },
              { label: "Treatment", value: a.treatment },
              { label: "Duration", value: formatDuration(a.duration) },
              { label: "Fee", value: formatINR(a.fee) },
              {
                label: "Booked",
                value: (
                  <span title={formatDate(a.createdAt)}>
                    {formatDate(a.createdAt)} <span className="font-normal text-ink-400">· {timeAgo(a.createdAt)}</span>
                  </span>
                ),
              },
              {
                label: "Linked record",
                value: a.patientId ? (
                  <LinkText onClick={() => navigate(`/patients?id=${a.patientId}`)}>{a.patientId}</LinkText>
                ) : a.leadId ? (
                  <LinkText onClick={() => navigate(`/leads?id=${a.leadId}`)}>Lead {a.leadId}</LinkText>
                ) : (
                  "Walk-in"
                ),
              },
            ]}
          />
        </Section>

        {a.notes && (
          <Section title="Notes">
            <p className="whitespace-pre-line rounded-xl bg-canvas px-4 py-3 text-[13px] leading-relaxed text-ink-700">{a.notes}</p>
          </Section>
        )}
      </div>
    </SlideOver>
  );
}

function Section({ title, hint, icon: Icon, children }: { title: string; hint?: string; icon?: LucideIcon; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2.5">
        <h3 className="flex items-center gap-1.5 text-[12px] font-medium uppercase tracking-[0.06em] text-ink-400">
          {Icon && <Icon size={12.5} className="text-champagne-500" />}
          {title}
        </h3>
        {hint && <p className="mt-0.5 text-[12.5px] text-ink-500">{hint}</p>}
      </div>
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
