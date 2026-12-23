import { useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { eraseLead } from "@/data/api/security";
import { can } from "@/lib/permissions";
import {
  Archive,
  BellRing,
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  Clock,
  Globe,
  Hash,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Quote,
  Radio,
  Stethoscope,
  Trash2,
  UserCheck,
  UserRound,
  Users,
  XCircle,
} from "lucide-react";
import type { LeadRow, StaffRole } from "@/data/db";
import { useLead, useLeadAppointments, useUpdateLead } from "@/data/api/leads";
import type { ServiceRow, StaffDirRow } from "@/data/api/appointments";
import { Avatar, Badge, Button, ConfirmDialog, DetailList, FloatingMenu, Select, SlideOver, Skeleton, useToast } from "@/components/ui";
import { errorMessage } from "@/lib/supabase";
import { formatDate, formatPhone, formatWeekday, timeAgo } from "@/lib/utils";
import { mailtoHref, telHref } from "@/lib/contact";
import { AppointmentStatusBadge } from "@/features/appointments/bits";
import { APPOINTMENT_TYPE_LABEL, doctorName, formatApptTime, istDate } from "@/features/appointments/schedule";
import { ActionLink, EnquiryKindBadge, FollowUpChip, LeadSourceBadge, LeadStatusBadge, statusEntries, type LeadActions } from "./LeadBits";
import { LeadActivity } from "./LeadActivity";
import { GENDER_LABEL, SOURCE_LABEL, isPendingRequest, isQuestion, leadAgeText, leadWhatsappHref, serviceName, staffName } from "./leadUtils";

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-ink-400">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function LeadDetailPanel({
  leadId,
  onClose,
  actions,
  clinicName,
  services,
  staff,
  role,
  today,
}: {
  leadId: string | null;
  onClose: () => void;
  actions: LeadActions;
  clinicName: string;
  services: ServiceRow[];
  staff: StaffDirRow[];
  role: StaffRole | undefined;
  today: string;
}) {
  const q = useLead(leadId);
  const last = useRef<LeadRow | null>(null);
  if (q.data) last.current = q.data;
  // keep the last record while the panel animates out
  const shown = leadId ? q.data ?? null : last.current;
  const open = !!leadId;

  // Right to erasure (owner/admin): removes the enquiry, its history and its patient-less messages.
  const toast = useToast();
  const qc = useQueryClient();
  const canErase = can(role, "lead.erase");
  const [erasing, setErasing] = useState<LeadRow | null>(null);
  const [eraseBusy, setEraseBusy] = useState(false);
  const runErase = async (lead: LeadRow) => {
    setEraseBusy(true);
    try {
      await eraseLead(lead.id);
      toast({ title: "Enquiry erased", description: `${lead.lead_no} and its history were removed permanently.` });
      onClose();
      void qc.invalidateQueries({ queryKey: ["leads"] });
      void qc.invalidateQueries({ queryKey: ["shell"] });
      void qc.invalidateQueries({ queryKey: ["appointments", "requests"] });
    } catch (e) {
      toast({ tone: "error", title: errorMessage(e) });
    } finally {
      setEraseBusy(false);
    }
  };

  return (
    <>
    <ConfirmDialog
      open={!!erasing}
      onClose={() => setErasing(null)}
      danger
      title={`Erase ${erasing?.full_name ?? "this enquiry"} permanently?`}
      description="Use this for a data-protection erasure request. It permanently deletes the enquiry, its contact history and any messages not linked to a patient, including their audit copies; only a record that an erasure happened is kept. A patient record created from it is not affected. This can't be undone."
      confirmLabel="Erase permanently"
      onConfirm={() => erasing && void runErase(erasing)}
    />
    <SlideOver
      open={open}
      onClose={onClose}
      width={600}
      label={shown ? `Lead ${shown.full_name}` : "Lead details"}
      header={shown ? <PanelHeader lead={shown} actions={actions} /> : <Skeleton className="h-12 w-60" />}
      footer={
        shown && actions.canWrite ? (
          <>
            <Button variant="ghost" size="sm" icon={Archive} onClick={() => actions.archive(shown, !shown.archived_at)}>
              {shown.archived_at ? "Restore" : "Archive"}
            </Button>
            {canErase && (
              <Button variant="ghost" size="sm" icon={Trash2} className="text-rose-600 hover:bg-rose-50 hover:text-rose-700" loading={eraseBusy} onClick={() => setErasing(shown)}>
                Erase permanently
              </Button>
            )}
            {shown.status !== "lost" && shown.status !== "converted" && (
              <Button variant="ghost" size="sm" icon={XCircle} onClick={() => actions.changeStatus(shown, "lost")}>
                Mark lost
              </Button>
            )}
            <div className="ml-auto flex items-center gap-2">
              <Button variant="secondary" size="sm" icon={Pencil} onClick={() => actions.edit(shown)}>
                Edit lead
              </Button>
            </div>
          </>
        ) : null
      }
    >
      {shown ? (
        <PanelBody lead={shown} actions={actions} clinicName={clinicName} services={services} staff={staff} role={role} today={today} />
      ) : (
        <div className="space-y-4 px-6 py-5">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      )}
    </SlideOver>
    </>
  );
}

function PanelHeader({ lead, actions }: { lead: LeadRow; actions: LeadActions }) {
  return (
    <div className="flex items-start gap-4">
      <Avatar name={lead.full_name} size="lg" />
      <div className="min-w-0 flex-1">
        <h2 tabIndex={-1} data-autofocus className="truncate text-[18px] font-semibold leading-tight tracking-[-0.02em] text-ink-950 outline-none">
          {lead.full_name}
        </h2>
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[12.5px] text-ink-500">
          <span className="font-mono text-[11.5px]">{lead.lead_no}</span>
          <span className="text-ink-300">·</span>
          <span title={formatDate(istDate(lead.created_at))}>Created {timeAgo(lead.created_at)}</span>
          {lead.archived_at && (
            <>
              <span className="text-ink-300">·</span>
              <span className="font-medium text-ink-600">Archived</span>
            </>
          )}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {actions.canWrite && lead.status !== "converted" ? (
            <FloatingMenu
              overlay
              width={220}
              label="Change status"
              entries={[{ kind: "heading", label: "Change status" }, ...statusEntries(lead, actions)]}
              trigger={({ open, toggle, ref }) => (
                <button
                  ref={ref}
                  type="button"
                  onClick={toggle}
                  aria-haspopup="menu"
                  aria-expanded={open}
                  aria-label="Change status"
                  className="inline-flex items-center gap-0.5 rounded-full transition-opacity hover:opacity-80"
                >
                  <LeadStatusBadge status={lead.status} />
                  <ChevronDown size={13} className="text-ink-400" />
                </button>
              )}
            />
          ) : (
            <LeadStatusBadge status={lead.status} />
          )}
          <EnquiryKindBadge lead={lead} size="md" />
          <LeadSourceBadge source={lead.source} size="md" />
          {lead.patient_id && (
            <button type="button" onClick={() => actions.viewPatient(lead.patient_id as string)}>
              <Badge tone="sage">
                <UserCheck size={11.5} />
                Patient record
              </Badge>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function PanelBody({
  lead,
  actions,
  clinicName,
  services,
  staff,
  role,
  today,
}: {
  lead: LeadRow;
  actions: LeadActions;
  clinicName: string;
  services: ServiceRow[];
  staff: StaffDirRow[];
  role: StaffRole | undefined;
  today: string;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const update = useUpdateLead();
  const appts = useLeadAppointments(lead.id, lead.patient_id);
  const activeStaff = staff.filter((s) => s.is_active || s.id === lead.assigned_to);

  const patch = (p: Partial<LeadRow>, done: string) =>
    update.mutate(
      { id: lead.id, patch: p },
      { onSuccess: () => toast({ title: done, description: lead.full_name }), onError: (e) => toast({ tone: "error", title: errorMessage(e) }) },
    );

  const question = isQuestion(lead);
  const details = [
    { label: "Phone", icon: Phone, value: <span className="tabular">{formatPhone(lead.phone_e164)}</span> },
    { label: "Email", icon: Mail, value: lead.email ? <span title={lead.email}>{lead.email}</span> : undefined },
    { label: "Age", icon: UserRound, value: leadAgeText(lead) ?? undefined },
    { label: "Gender", icon: Users, value: lead.gender ? GENDER_LABEL[lead.gender] : undefined },
    // questions have no requested service or slot
    ...(question
      ? [{ label: "Subject", icon: Stethoscope, value: lead.concern ? <span title={lead.concern}>{lead.concern}</span> : undefined }]
      : [
          { label: "Service", icon: Stethoscope, value: serviceName(services, lead.service_id) ?? undefined },
          { label: "Concern", icon: Stethoscope, value: lead.concern ? <span title={lead.concern}>{lead.concern}</span> : undefined },
          { label: "Preferred date", icon: CalendarDays, value: lead.preferred_date ? formatWeekday(lead.preferred_date) : undefined },
          { label: "Preferred time", icon: Clock, value: lead.preferred_time_window ?? undefined },
        ]),
    { label: "Source", icon: Radio, value: SOURCE_LABEL[lead.source] + (lead.heard_via ? ` · heard via ${lead.heard_via}` : "") },
    { label: "Enquiry reference", icon: Hash, value: <span className="font-mono text-[12.5px]">{lead.enquiry_ref}</span> },
    ...(lead.source_page ? [{ label: "Website page", icon: Globe, value: lead.source_page }] : []),
    ...(lead.proposed_starts_at
      ? [{ label: "Proposed time", icon: CalendarPlus, value: `${formatWeekday(istDate(lead.proposed_starts_at))}, ${formatApptTime(lead.proposed_starts_at)}` }]
      : []),
  ];

  return (
    <div className="space-y-7 px-6 py-5">
      <div className="flex flex-wrap items-center gap-2">
        <ActionLink href={telHref(lead.phone_e164)} icon={Phone}>
          Call
        </ActionLink>
        <ActionLink href={leadWhatsappHref(lead, clinicName)} icon={MessageCircle} external>
          WhatsApp
        </ActionLink>
        <ActionLink href={lead.email ? mailtoHref(lead.email) : undefined} icon={Mail} title={lead.email ? undefined : "No email on file"}>
          Email
        </ActionLink>
        {actions.canWrite && lead.status !== "converted" && lead.status !== "lost" && (
          <Button variant="secondary" size="sm" icon={CalendarPlus} onClick={() => actions.schedule(lead)}>
            {isPendingRequest(lead) ? "Review request" : "Schedule"}
          </Button>
        )}
        <div className="sm:ml-auto">
          {lead.patient_id ? (
            <Button variant="subtle" size="sm" icon={UserRound} onClick={() => actions.viewPatient(lead.patient_id as string)}>
              View patient
            </Button>
          ) : (
            actions.canWrite && (
              <Button variant="primary" size="sm" icon={UserCheck} onClick={() => actions.convert(lead)}>
                Convert to patient
              </Button>
            )
          )}
        </div>
      </div>

      {lead.status === "lost" && lead.lost_reason && (
        <div className="rounded-xl bg-muted px-4 py-3 text-[13px] text-ink-700">
          <span className="font-medium">Lost:</span> {lead.lost_reason}
        </div>
      )}

      <Section title="Ownership & follow-up">
        <div className="grid gap-3 rounded-xl bg-canvas px-4 py-4 ring-1 ring-inset ring-line/80 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-[11.5px] font-medium text-ink-400">
            Assigned to
            {actions.canWrite ? (
              <Select
                value={lead.assigned_to ?? ""}
                onChange={(e) => {
                  const id = e.target.value || null;
                  patch({ assigned_to: id }, id ? `Assigned to ${staffName(staff, id) ?? "staff"}` : "Unassigned");
                }}
              >
                <option value="">Unassigned</option>
                {activeStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </Select>
            ) : (
              <span className="text-[13.5px] font-medium text-ink-900">{staffName(staff, lead.assigned_to) ?? "Unassigned"}</span>
            )}
          </label>
          <label className="flex flex-col gap-1.5 text-[11.5px] font-medium text-ink-400">
            <span className="flex items-center gap-1.5">
              <BellRing size={12} /> Follow-up date <FollowUpChip lead={lead} today={today} />
            </span>
            {actions.canWrite ? (
              <input
                type="date"
                value={lead.follow_up_date ?? ""}
                onChange={(e) => patch({ follow_up_date: e.target.value || null }, e.target.value ? `Follow-up set for ${formatDate(e.target.value)}` : "Follow-up cleared")}
                className="h-9 rounded-[10px] bg-white px-3 text-[13.5px] text-ink-900 ring-1 ring-inset ring-line-strong tabular hover:ring-ink-300 focus:outline-none focus:ring-[1.5px] focus:ring-brand-500"
              />
            ) : (
              <span className="text-[13.5px] font-medium text-ink-900">{lead.follow_up_date ? formatDate(lead.follow_up_date) : "Not set"}</span>
            )}
          </label>
        </div>
      </Section>

      <Section title="Details">
        <div className="rounded-xl bg-canvas px-4 py-4 ring-1 ring-inset ring-line/80">
          <DetailList items={details} />
        </div>
      </Section>

      {lead.message && (
        <Section title={question ? "Question" : lead.source === "website" ? "Message from the enquiry" : "Message"}>
          <figure className="relative rounded-xl bg-champagne-50/60 py-3.5 pl-11 pr-4 ring-1 ring-inset ring-champagne-500/15">
            <Quote size={15} className="absolute left-4 top-4 text-champagne-500" aria-hidden />
            <blockquote className="whitespace-pre-line text-[13.5px] leading-relaxed text-ink-800">{lead.message}</blockquote>
            <figcaption className="mt-2 text-[11.5px] text-ink-400">
              {lead.full_name} · {formatDate(istDate(lead.created_at))}
            </figcaption>
          </figure>
        </Section>
      )}

      <Section
        title={`Appointments${appts.data?.length ? ` · ${appts.data.length}` : ""}`}
        action={
          actions.canWrite && lead.status !== "converted" && lead.status !== "lost" ? (
            <Button variant="ghost" size="xs" icon={CalendarPlus} onClick={() => actions.schedule(lead)}>
              Schedule
            </Button>
          ) : undefined
        }
      >
        {appts.isLoading ? (
          <Skeleton className="h-16 w-full rounded-xl" />
        ) : !appts.data?.length ? (
          <div className="rounded-xl border border-dashed border-line-strong px-4 py-5 text-center text-[13px] text-ink-500">No appointments yet.</div>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-inset ring-line">
            {appts.data.map((a) => {
              const date = istDate(a.starts_at);
              const d = new Date(`${date}T00:00:00`);
              const derm = staffName(staff, a.dermatologist_id);
              return (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/appointments?id=${a.id}`)}
                    className="group flex w-full items-center gap-3.5 px-3.5 py-3 text-left transition-colors hover:bg-canvas"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-muted text-center leading-none">
                      <span>
                        <span className="block text-[14px] font-semibold text-ink-900 tabular">{d.getDate()}</span>
                        <span className="mt-0.5 block text-[10px] font-medium uppercase text-ink-500">{d.toLocaleString("en-IN", { month: "short" })}</span>
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink-900">{a.service?.name ?? APPOINTMENT_TYPE_LABEL[a.type]}</span>
                      <span className="block truncate text-[12px] text-ink-500">
                        {formatWeekday(date)} · {formatApptTime(a.starts_at)}
                        {derm ? ` · ${doctorName(derm)}` : ""}
                      </span>
                    </span>
                    <AppointmentStatusBadge status={a.status} size="sm" />
                    <ChevronRight size={14} className="shrink-0 text-ink-300 transition-transform group-hover:translate-x-0.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Contact history">
        <LeadActivity key={lead.id} leadId={lead.id} role={role} staff={staff} />
      </Section>
    </div>
  );
}
