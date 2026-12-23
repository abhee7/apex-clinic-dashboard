import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarCheck, CalendarClock, CalendarDays, Clock, ExternalLink, Info, Mail, MessageCircle, Phone, Quote, Send, Stethoscope, UserRound, Users, XCircle } from "lucide-react";
import { useSendMessage, type SendMessageResult } from "@/features/notifications/useSendMessage";
import { ManualSendDialog } from "@/features/notifications/ManualSendDialog";
import type { AppointmentType, LeadRow } from "@/data/db";
import {
  isDuplicatePhone,
  useClinicSettings,
  useConfirmRequest,
  useDermatologists,
  usePatientsByPhone,
  useProposeTime,
  useRejectRequest,
  useServices,
} from "@/data/api/appointments";
import { useLead } from "@/data/api/leads";
import { Avatar, Badge, Button, DetailList, Field, Select, SlideOver, Skeleton, useToast } from "@/components/ui";
import { errorMessage } from "@/lib/supabase";
import { mailtoHref, telHref, whatsappHref } from "@/lib/contact";
import { cn, formatDate, formatINR, formatPhone, formatTime12, formatWeekday, timeAgo } from "@/lib/utils";
import { ENQUIRY_KIND_LABEL, ENQUIRY_KIND_TONE } from "@/lib/status";
import { isValidISODate, timeToMinutes } from "@/lib/dates";
import { SlotPicker } from "@/features/appointments/SlotPicker";
import { DuplicatePatientDialog } from "@/features/appointments/DuplicatePatientDialog";
import { ReasonDialog, type NotifyOffer } from "@/features/appointments/bits";
import {
  addMinutesISO,
  APPOINTMENT_TYPE_LABEL,
  APPOINTMENT_TYPES,
  doctorName,
  formatApptTime,
  formatDuration,
  formatTimeRange,
  istDate,
  istISO,
  istToday,
  preferredWindowRange,
  toneFor,
} from "@/features/appointments/schedule";

const GENDER: Record<string, string> = { female: "Female", male: "Male", other: "Other", prefer_not_to_say: "Prefer not to say" };
const DURATIONS = [10, 15, 20, 30, 45, 60, 90, 120];

function msgDate(date: string) {
  return `${formatWeekday(date)} ${date.slice(0, 4)}`;
}

/**
 * Review a pending appointment request (website or phone). Staff check availability, then
 * confirm into a slot, propose another time, or reject with a reason. Never automatic.
 */
export function RequestReview({ leadId, onClose, onDone }: { leadId: string | null; onClose: () => void; onDone: (offer: NotifyOffer | null) => void }) {
  const q = useLead(leadId);
  const lead = q.data ?? null;
  return (
    <SlideOver
      open={!!leadId}
      onClose={onClose}
      width={680}
      label="Review appointment request"
      header={
        lead ? (
          <div className="flex items-center gap-3.5">
            <Avatar name={lead.full_name} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-[17px] font-semibold tracking-[-0.015em] text-ink-950">{lead.full_name}</h2>
                {lead.enquiry_kind === "question" ? (
                  <Badge size="sm" tone={ENQUIRY_KIND_TONE.question}>
                    {ENQUIRY_KIND_LABEL.question}
                  </Badge>
                ) : (
                  <Badge size="sm" tone="amber" dot>
                    Request
                  </Badge>
                )}
              </div>
              <p className="mt-0.5 text-[12.5px] text-ink-500">
                <span className="font-mono text-[11.5px]">{lead.enquiry_ref}</span> · {lead.source === "website" ? "Website" : lead.source.replace("_", "-")} · received {timeAgo(lead.created_at)}
              </p>
            </div>
          </div>
        ) : (
          <Skeleton className="h-12 w-60" />
        )
      }
    >
      {q.isLoading ? (
        <div className="space-y-4 px-6 py-5">
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      ) : !lead ? (
        <p className="px-6 py-8 text-[13px] text-ink-500">This request couldn't be found. It may have been deleted.</p>
      ) : (
        <Review key={lead.id} lead={lead} onClose={onClose} onDone={onDone} />
      )}
    </SlideOver>
  );
}

function Review({ lead, onClose, onDone }: { lead: LeadRow; onClose: () => void; onDone: (offer: NotifyOffer | null) => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const derms = useDermatologists();
  const services = useServices();
  const settings = useClinicSettings();
  const sameNumber = usePatientsByPhone(lead.patient_id ? null : lead.phone_e164);
  const confirm = useConfirmRequest();
  const propose = useProposeTime();
  const reject = useRejectRequest();
  const today = istToday();
  // General questions have no requested slot: they're handled (and booked) from the lead record.
  const question = lead.enquiry_kind === "question";
  const pending =
    !question && (lead.status === "appointment_requested" || lead.status === "new" || lead.status === "contacted" || lead.status === "interested");

  const defaultDate = lead.proposed_starts_at ? istDate(lead.proposed_starts_at) : lead.preferred_date && lead.preferred_date >= today ? lead.preferred_date : today;
  const [dermId, setDermId] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState("");
  const [type, setType] = useState<AppointmentType>("first_consultation");
  const [serviceId, setServiceId] = useState(lead.service_id ?? "");
  const svc = (services.data ?? []).find((s) => s.id === serviceId);
  const [duration, setDuration] = useState(30);
  const [dupOpen, setDupOpen] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [proposing, setProposing] = useState(false);
  const [slotError, setSlotError] = useState<string>();

  useEffect(() => {
    if (!dermId && derms.data[0]) setDermId(derms.data[0].id);
  }, [derms.data, dermId]);
  useEffect(() => {
    if (svc) setDuration(svc.default_duration_min);
  }, [svc]);

  const defaultFee = Number(settings.data?.default_consultation_fee ?? 0);
  const fee = type === "first_consultation" ? defaultFee : Number(svc?.default_price ?? defaultFee);
  const prefWindow = preferredWindowRange(lead.preferred_time_window);
  const derm = derms.data.find((d) => d.id === dermId);
  const startsAt = time && isValidISODate(date) ? istISO(date, time) : null;
  const when = startsAt ? `${formatWeekday(date)}, ${formatTimeRange(timeToMinutes(time), duration)}` : null;

  const details = useMemo(
    () => [
      { label: "Phone", icon: Phone, value: <span className="tabular">{formatPhone(lead.phone_e164)}</span> },
      { label: "Email", icon: Mail, value: lead.email ?? undefined },
      ...(lead.enquiry_kind === "question"
        ? [{ label: "Subject", icon: Stethoscope, value: lead.concern ?? undefined }]
        : [
            { label: "Service", icon: Stethoscope, value: svc?.name ?? (lead.service_id ? "—" : "Not specified") },
            { label: "Concern", icon: Stethoscope, value: lead.concern ?? undefined },
            { label: "Preferred date", icon: CalendarDays, value: lead.preferred_date ? formatWeekday(lead.preferred_date) : "Any day" },
            { label: "Preferred time", icon: Clock, value: lead.preferred_time_window ?? "Any time" },
          ]),
      {
        label: "Age / gender",
        icon: UserRound,
        value:
          [lead.age_years != null ? `${lead.age_years} yrs` : lead.date_of_birth ? `born ${formatDate(lead.date_of_birth)}` : null, lead.gender ? GENDER[lead.gender] : null].filter(Boolean).join(" · ") ||
          undefined,
      },
      ...(lead.proposed_starts_at ? [{ label: "Time already proposed", icon: CalendarClock, value: `${formatWeekday(istDate(lead.proposed_starts_at))}, ${formatApptTime(lead.proposed_starts_at)}` }] : []),
    ],
    [lead, svc],
  );

  const needSlot = () => {
    if (!dermId) {
      setSlotError("Choose a dermatologist.");
      return false;
    }
    if (!startsAt) {
      setSlotError("Pick a free time slot first.");
      return false;
    }
    return true;
  };

  const doConfirm = (choice?: { patientId?: string | null; createNew?: boolean }) => {
    if (!needSlot() || !startsAt) return;
    confirm.mutate(
      {
        leadId: lead.id,
        dermatologistId: dermId,
        startsAt,
        endsAt: addMinutesISO(startsAt, duration),
        type,
        serviceId: serviceId || null,
        fee,
        patientId: choice?.patientId ?? null,
        createNewPatient: choice?.createNew ?? false,
        notes: lead.concern ? `Concern: ${lead.concern}` : null,
      },
      {
        onSuccess: (apptId) => {
          setDupOpen(false);
          toast({ title: `Request confirmed for ${lead.full_name}`, description: when ?? undefined, action: { label: "Open", onClick: () => navigate(`/appointments?id=${apptId}`) } });
          onDone({
            title: "Let the patient know?",
            description: `Send ${lead.full_name} a WhatsApp confirmation for ${when}${derm ? ` with ${doctorName(derm.full_name)}` : ""}.`,
            input: { templateKey: "appointment_confirmed", appointmentId: apptId },
            sendLabel: "Send confirmation",
          });
          onClose();
        },
        onError: (e) => {
          if (isDuplicatePhone(e)) setDupOpen(true);
          else {
            setSlotError(errorMessage(e));
            toast({ tone: "error", title: errorMessage(e) });
          }
        },
      },
    );
  };

  const doPropose = (message: string) => {
    if (!startsAt) return;
    propose.mutate(
      { leadId: lead.id, startsAt, dermatologistId: dermId || null, message: message || null },
      {
        onSuccess: () => {
          setProposing(false);
          toast({ title: "Alternative time recorded", description: `${when}. The request stays pending until the patient agrees.` });
          onDone({
            title: "Send the proposed time?",
            description: `Offer ${lead.full_name} ${when}${derm ? ` with ${doctorName(derm.full_name)}` : ""} on WhatsApp. Confirm the booking once they agree.`,
            input: {
              templateKey: "appointment_rescheduled",
              leadId: lead.id,
              variables: { appointment_date: msgDate(date), appointment_time: formatTime12(time), doctor_name: derm ? doctorName(derm.full_name) : "" },
            },
            sendLabel: "Send proposed time",
          });
          onClose();
        },
        onError: (e) => {
          setProposing(false);
          setSlotError(errorMessage(e));
          toast({ tone: "error", title: errorMessage(e) });
        },
      },
    );
  };

  // Website requests are no longer acknowledged automatically: staff send it once they've looked
  // at the request (and only to the number on the enquiry).
  const ack = useSendMessage();
  const [ackResult, setAckResult] = useState<SendMessageResult | null>(null);
  const sendAck = () =>
    ack.mutate(
      {
        templateKey: "request_received",
        leadId: lead.id,
        variables: {
          preferred_date: lead.preferred_date ? msgDate(lead.preferred_date) : "",
          preferred_time: lead.preferred_time_window ?? "",
        },
      },
      {
        onSuccess: (r) => {
          if (r.manual) setAckResult(r);
          else toast({ title: "Acknowledgement sent", description: `WhatsApp to ${formatPhone(lead.phone_e164)}` });
        },
        onError: (e) => {
          const hint = (e as { hint?: string } | null)?.hint;
          toast({
            tone: "error",
            title:
              hint === "recipient_not_allowed"
                ? "This number can't receive messages from the clinic (not linked to this enquiry or opted out)."
                : hint === "rate_limited"
                  ? "Too many messages to this number recently. Try again later."
                  : errorMessage(e),
          });
        },
      },
    );

  const doReject = (reason: string) =>
    reject.mutate(
      { leadId: lead.id, reason },
      {
        onSuccess: () => {
          setRejecting(false);
          toast({ title: "Request declined", description: `${lead.full_name} · moved to Lost` });
          onDone({
            title: "Tell the patient?",
            description: `Let ${lead.full_name} know the requested time isn't available.`,
            input: {
              templateKey: "appointment_cancelled",
              leadId: lead.id,
              variables: {
                appointment_date: lead.preferred_date ? msgDate(lead.preferred_date) : "the requested day",
                appointment_time: lead.preferred_time_window ?? "",
                reason,
              },
            },
            sendLabel: "Send message",
          });
          onClose();
        },
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      },
    );

  return (
    <div className="space-y-6 px-6 py-5">
      {question ? (
        <div className="flex items-start gap-2.5 rounded-xl bg-sky-50 px-4 py-3 text-[13px] text-sky-900 ring-1 ring-inset ring-sky-600/15">
          <Info size={15} className="mt-0.5 shrink-0" />
          <span>
            This is a general question from the website, not an appointment request. Reply, convert or book it from the lead record.{" "}
            <button type="button" className="font-medium underline" onClick={() => navigate(`/leads?id=${lead.id}`)}>
              Open the lead
            </button>
          </span>
        </div>
      ) : !pending && (
        <div className="flex items-start gap-2.5 rounded-xl bg-sky-50 px-4 py-3 text-[13px] text-sky-900 ring-1 ring-inset ring-sky-600/15">
          <Info size={15} className="mt-0.5 shrink-0" />
          <span>
            This request has already been handled (status: {lead.status.replace(/_/g, " ")}).{" "}
            <button type="button" className="font-medium underline" onClick={() => navigate(`/leads?id=${lead.id}`)}>
              Open the lead
            </button>
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <a href={telHref(lead.phone_e164)} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-medium text-ink-800 shadow-[0_1px_2px_rgb(15_23_42/0.05),0_0_0_1px_var(--color-line-strong)] hover:bg-canvas">
          <Phone size={14} /> Call
        </a>
        <a
          href={whatsappHref(lead.phone_e164)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-medium text-ink-800 shadow-[0_1px_2px_rgb(15_23_42/0.05),0_0_0_1px_var(--color-line-strong)] hover:bg-canvas"
        >
          <MessageCircle size={14} /> WhatsApp
        </a>
        {lead.email && (
          <a href={mailtoHref(lead.email)} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-medium text-ink-800 shadow-[0_1px_2px_rgb(15_23_42/0.05),0_0_0_1px_var(--color-line-strong)] hover:bg-canvas">
            <Mail size={14} /> Email
          </a>
        )}
        {pending && (
          <Button size="sm" variant="secondary" icon={Send} loading={ack.isPending} onClick={sendAck}>
            Send acknowledgement
          </Button>
        )}
        <Button size="sm" variant="ghost" iconRight={ExternalLink} onClick={() => navigate(`/leads?id=${lead.id}`)}>
          Lead record
        </Button>
      </div>
      <ManualSendDialog result={ackResult} onClose={() => setAckResult(null)} />

      <div className="rounded-xl bg-canvas px-4 py-4 ring-1 ring-inset ring-line/80">
        <DetailList items={details} />
      </div>

      {lead.message && (
        <figure className="relative rounded-xl bg-champagne-50/60 py-3.5 pl-11 pr-4 ring-1 ring-inset ring-champagne-500/15">
          <Quote size={15} className="absolute left-4 top-4 text-champagne-500" aria-hidden />
          <blockquote className="whitespace-pre-line text-[13.5px] leading-relaxed text-ink-800">{lead.message}</blockquote>
        </figure>
      )}

      {!lead.patient_id && (sameNumber.data?.length ?? 0) > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 px-4 py-3 text-[12.5px] text-amber-900 ring-1 ring-inset ring-amber-600/15">
          <Users size={15} className="mt-0.5 shrink-0" />
          <span>
            This number is already registered to {sameNumber.data!.map((p) => `${p.full_name} (${p.patient_no})`).join(", ")}. If the name matches, the booking is linked automatically; otherwise
            you'll be asked to choose.
          </span>
        </div>
      )}

      {pending && (
        <section className="space-y-4">
          <h3 className="text-[12px] font-medium uppercase tracking-[0.06em] text-ink-400">Check availability</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Service" optional>
              {(id) => (
                <Select id={id} value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
                  <option value="">General consultation</option>
                  {(services.data ?? [])
                    .filter((s) => s.is_active || s.id === serviceId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </Select>
              )}
            </Field>
            <Field label="Appointment type">
              {(id) => (
                <Select id={id} value={type} onChange={(e) => setType(e.target.value as AppointmentType)}>
                  {APPOINTMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {APPOINTMENT_TYPE_LABEL[t]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Duration">
              {(id) => (
                <Select id={id} value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                  {(DURATIONS.includes(duration) ? DURATIONS : [...DURATIONS, duration].sort((x, y) => x - y)).map((d) => (
                    <option key={d} value={d}>
                      {formatDuration(d)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Fee" hint={type === "first_consultation" ? "Clinic consultation fee" : "Service price"}>
              <div className="flex h-9 items-center rounded-[10px] bg-muted px-3 text-[13.5px] font-medium text-ink-800 tabular">{formatINR(fee)}</div>
            </Field>
          </div>

          <div role="radiogroup" aria-label="Dermatologist" className="flex flex-wrap gap-2">
            {derms.data.map((d) => {
              const active = d.id === dermId;
              const tone = toneFor(d.calendar_tone, d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setDermId(d.id);
                    setTime("");
                    setSlotError(undefined);
                  }}
                  className={cn(
                    "inline-flex h-9 items-center gap-2 rounded-full pl-2.5 pr-3.5 text-[13px] font-medium ring-1 transition-[box-shadow,background]",
                    active ? "bg-brand-50/60 text-ink-900 ring-[1.5px] ring-brand-500" : "bg-white text-ink-700 ring-line-strong hover:ring-ink-300",
                  )}
                >
                  <span className={cn("h-2.5 w-2.5 rounded-full", tone.dot)} />
                  {doctorName(d.full_name)}
                </button>
              );
            })}
            {!derms.isLoading && derms.data.length === 0 && <p className="text-[12.5px] text-ink-500">No active dermatologists yet. An administrator can invite one from Staff.</p>}
          </div>

          <SlotPicker
            dermatologistId={dermId}
            date={date}
            onDate={(d) => {
              setDate(d);
              setTime("");
              setSlotError(undefined);
            }}
            time={time}
            onTime={(t) => {
              setTime(t);
              setSlotError(undefined);
            }}
            duration={duration}
            highlight={prefWindow}
          />
          {slotError && (
            <p role="alert" className="text-[12.5px] font-medium text-rose-600">
              {slotError}
            </p>
          )}
        </section>
      )}

      {pending && (
        <div className="sticky bottom-0 -mx-6 -mb-5 flex flex-wrap items-center gap-2 border-t border-line bg-white/95 px-6 py-3.5 backdrop-blur">
          <p className="mr-auto min-w-0 basis-full truncate text-[13px] font-medium text-ink-800 tabular sm:basis-auto">
            {when ? `${when}${derm ? ` · ${doctorName(derm.full_name)}` : ""}` : "Pick a slot to confirm or propose"}
          </p>
          <Button variant="ghost" icon={XCircle} className="text-rose-600 hover:bg-rose-50 hover:text-rose-700" onClick={() => setRejecting(true)}>
            Reject
          </Button>
          <Button variant="secondary" icon={CalendarClock} disabled={!startsAt} loading={propose.isPending} onClick={() => needSlot() && setProposing(true)}>
            Propose time
          </Button>
          <Button variant="primary" icon={CalendarCheck} disabled={!startsAt} loading={confirm.isPending} onClick={() => doConfirm()}>
            Confirm booking
          </Button>
        </div>
      )}

      <DuplicatePatientDialog
        open={dupOpen}
        phone={lead.phone_e164}
        name={lead.full_name}
        pending={confirm.isPending}
        onClose={() => setDupOpen(false)}
        onChoose={(pid) => doConfirm(pid ? { patientId: pid } : { createNew: true })}
      />
      <ReasonDialog
        open={rejecting}
        onClose={() => setRejecting(false)}
        title={`Decline ${lead.full_name}'s request?`}
        description="The lead moves to Lost with this reason. You can still contact them later."
        label="Reason"
        confirmLabel="Decline request"
        danger
        suggestions={["No suitable slot", "Service not offered", "Duplicate request", "Couldn't reach the patient"]}
        pending={reject.isPending}
        onSubmit={doReject}
      />
      <ReasonDialog
        open={proposing}
        onClose={() => setProposing(false)}
        title="Propose this time?"
        description={`${when ?? ""}${derm ? ` with ${doctorName(derm.full_name)}` : ""}. The slot isn't held; confirm the booking once the patient agrees.`}
        label="Note for the history (optional)"
        required={false}
        confirmLabel="Record proposal"
        pending={propose.isPending}
        onSubmit={doPropose}
      />
    </div>
  );
}
