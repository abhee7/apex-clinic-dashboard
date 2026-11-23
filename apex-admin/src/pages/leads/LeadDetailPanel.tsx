import { useMemo, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  Clock,
  Globe,
  Mail,
  MessageCircle,
  Phone,
  PhoneCall,
  Pencil,
  Quote,
  Radio,
  Stethoscope,
  Trash2,
  UserCheck,
  UserRound,
  Users,
} from "lucide-react";
import type { Lead } from "@/types";
import { useData } from "@/data/store";
import { dermatologistById } from "@/data/selectors";
import { AppointmentStatusBadge, Avatar, Badge, Button, DetailList, LeadStatusBadge, SlideOver } from "@/components/ui";
import { formatDate, formatPhone, formatTime12, formatWeekday, parseISODate, timeAgo } from "@/lib/utils";
import { ActionLink, FloatingMenu, LeadSourceBadge, statusEntries } from "./LeadBits";
import { LeadActivity } from "./LeadActivity";
import { telHref, whatsappHref, type LeadActions } from "./leadUtils";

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
  lead,
  open,
  onClose,
  actions,
  clinicName,
}: {
  lead: Lead | undefined;
  open: boolean;
  onClose: () => void;
  actions: LeadActions;
  clinicName: string;
}) {
  return (
    <SlideOver
      open={open && lead !== undefined}
      onClose={onClose}
      width={600}
      label={lead ? `Lead ${lead.name}` : "Lead details"}
      header={lead ? <PanelHeader lead={lead} actions={actions} /> : null}
      footer={
        lead ? (
          <>
            <Button variant="ghost" size="sm" icon={Trash2} onClick={() => actions.remove([lead])}>
              Delete
            </Button>
            <div className="ml-auto flex items-center gap-2">
              <Button variant="secondary" size="sm" icon={Pencil} onClick={() => actions.edit(lead)}>
                Edit lead
              </Button>
            </div>
          </>
        ) : null
      }
    >
      {lead ? <PanelBody lead={lead} actions={actions} clinicName={clinicName} /> : <span />}
    </SlideOver>
  );
}

function PanelHeader({ lead, actions }: { lead: Lead; actions: LeadActions }) {
  return (
    <div className="flex items-start gap-4">
      <Avatar name={lead.name} size="lg" />
      <div className="min-w-0 flex-1">
        <h2 tabIndex={-1} data-autofocus className="truncate text-[18px] font-semibold leading-tight tracking-[-0.02em] text-ink-950 outline-none">
          {lead.name}
        </h2>
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[12.5px] text-ink-500">
          <span className="font-mono text-[11.5px] text-ink-500">{lead.id}</span>
          <span className="text-ink-300">·</span>
          <span title={formatDate(lead.createdAt)}>Created {timeAgo(lead.createdAt)}</span>
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <FloatingMenu
            overlay
            width={200}
            label="Change status"
            entries={[{ kind: "heading", label: "Change status" }, ...statusEntries(lead, actions, { confirmConvert: true })]}
            trigger={({ open, toggle, ref }) => (
              <button
                ref={ref}
                type="button"
                onClick={toggle}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label={`Status: ${lead.status}. Change status`}
                className="inline-flex items-center gap-0.5 rounded-full transition-opacity hover:opacity-80"
              >
                <LeadStatusBadge status={lead.status} />
                <ChevronDown size={13} className="text-ink-400" />
              </button>
            )}
          />
          <LeadSourceBadge source={lead.source} size="md" />
          {lead.patientId && (
            <Badge tone="sage">
              <UserCheck size={11.5} />
              {lead.patientId}
            </Badge>
          )}
        </div>
      </div>
    </div>
  );
}

function PanelBody({ lead, actions, clinicName }: { lead: Lead; actions: LeadActions; clinicName: string }) {
  const { db } = useData();
  const navigate = useNavigate();

  const appointments = useMemo(
    () =>
      db.appointments
        .filter((a) => a.leadId === lead.id || (lead.patientId !== undefined && a.patientId === lead.patientId))
        .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)),
    [db.appointments, lead.id, lead.patientId],
  );

  const details = [
    { label: "Phone", icon: Phone, value: <span className="tabular">{formatPhone(lead.phone)}</span> },
    { label: "Email", icon: Mail, value: lead.email ? <span title={lead.email}>{lead.email}</span> : undefined },
    { label: "Age", icon: UserRound, value: lead.age ? `${lead.age} years` : undefined },
    { label: "Gender", icon: Users, value: lead.gender },
    { label: "Concern", icon: Stethoscope, value: <span title={lead.concern}>{lead.concern}</span> },
    { label: "Preferred date", icon: CalendarDays, value: lead.preferredDate ? formatWeekday(lead.preferredDate) + ` ${parseISODate(lead.preferredDate).getFullYear()}` : undefined },
    { label: "Preferred time", icon: Clock, value: lead.preferredTime },
    { label: "Source", icon: Radio, value: lead.source },
    { label: "Created", icon: CalendarPlus, value: formatDate(lead.createdAt) },
    {
      label: "Last contacted",
      icon: PhoneCall,
      value: lead.lastContactedAt ? <span title={formatDate(lead.lastContactedAt)}>{timeAgo(lead.lastContactedAt)}</span> : undefined,
    },
    ...(lead.websiteRef ? [{ label: "Website reference", icon: Globe, value: <span className="font-mono text-[12.5px]">{lead.websiteRef}</span> }] : []),
  ];

  return (
    <div className="space-y-7 px-6 py-5">
      {/* primary actions */}
      <div className="flex flex-wrap items-center gap-2">
        <ActionLink href={telHref(lead.phone)} icon={Phone}>
          Call
        </ActionLink>
        <ActionLink href={whatsappHref(lead, clinicName)} icon={MessageCircle} external>
          WhatsApp
        </ActionLink>
        <ActionLink href={lead.email ? `mailto:${lead.email.split("@").map(encodeURIComponent).join("@")}` : undefined} icon={Mail} disabled={!lead.email} title={lead.email ? undefined : "No email on file"}>
          Email
        </ActionLink>
        <Button variant="secondary" size="sm" icon={CalendarPlus} onClick={() => actions.schedule(lead)}>
          Schedule
        </Button>
        <div className="sm:ml-auto">
          {lead.patientId ? (
            <Button variant="subtle" size="sm" icon={UserRound} onClick={() => actions.viewPatient(lead.patientId as string)}>
              View patient
            </Button>
          ) : (
            <Button variant="primary" size="sm" icon={UserCheck} onClick={() => actions.convert(lead)}>
              Convert to patient
            </Button>
          )}
        </div>
      </div>

      <Section title="Details">
        <div className="rounded-xl bg-canvas px-4 py-4 ring-1 ring-inset ring-line/80">
          <DetailList items={details} />
        </div>
      </Section>

      {lead.message && (
        <Section title={lead.source === "Website" ? "Message from the enquiry" : "Message"}>
          <figure className="relative rounded-xl bg-champagne-50/60 py-3.5 pl-11 pr-4 ring-1 ring-inset ring-champagne-500/15">
            <Quote size={15} className="absolute left-4 top-4 text-champagne-500" aria-hidden />
            <blockquote className="whitespace-pre-line text-[13.5px] leading-relaxed text-ink-800">{lead.message}</blockquote>
            <figcaption className="mt-2 text-[11.5px] text-ink-400">
              {lead.name} · {formatDate(lead.createdAt)}
            </figcaption>
          </figure>
        </Section>
      )}

      <Section
        title={`Appointments${appointments.length ? ` · ${appointments.length}` : ""}`}
        action={
          <Button variant="ghost" size="xs" icon={CalendarPlus} onClick={() => actions.schedule(lead)}>
            Schedule
          </Button>
        }
      >
        {appointments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong px-4 py-5 text-center text-[13px] text-ink-500">
            No appointments yet.{" "}
            <button type="button" onClick={() => actions.schedule(lead)} className="font-medium text-brand-700 hover:text-brand-800">
              Schedule a first consultation
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-inset ring-line">
            {appointments.map((a) => {
              const d = parseISODate(a.date);
              const derm = dermatologistById(db, a.dermatologistId);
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
                        <span className="mt-0.5 block text-[10px] font-medium uppercase text-ink-500">
                          {d.toLocaleString("en-IN", { month: "short" })}
                        </span>
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink-900">{a.type}</span>
                      <span className="block truncate text-[12px] text-ink-500">
                        {formatWeekday(a.date)} · {formatTime12(a.time)}
                        {derm ? ` · ${derm.name}` : ""}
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

      <Section title="Activity">
        <LeadActivity key={lead.id} lead={lead} />
      </Section>
    </div>
  );
}
