import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, CalendarClock, ClipboardList, FileClock, PlayCircle, SearchX, Stethoscope, X } from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  PAGE_SIZE,
  PageHeader,
  Pagination,
  SearchInput,
  Segmented,
  Select,
  Skeleton,
  SkeletonTable,
  Table,
  Td,
  Th,
  Tr,
  useToast,
} from "@/components/ui";
import { useAuth } from "@/auth";
import { errorMessage } from "@/lib/supabase";
import { useDebounced, useDeepLink, useMediaQuery } from "@/lib/hooks";
import { timeAgo } from "@/lib/utils";
import type { ConsultationStatus } from "@/data/db";
import { useStaffDirectory, usePatient } from "@/data/api/patients";
import {
  useAppointmentForConsult,
  useConsultationList,
  useConsultationQueue,
  useMyDrafts,
  useStartConsultation,
  type ConsultationListRow,
  type QueueAppointment,
} from "@/data/api/consultations";
import { ConsultationWorkspace } from "@/features/clinical/ConsultationWorkspace";
import { CONSULTATION_STATUS_LABEL, CONSULTATION_STATUS_TONE } from "@/features/clinical/format";
import { APPOINTMENT_STATUS_LABEL, APPOINTMENT_STATUS_TONE, APPOINTMENT_TYPE_LABEL, ageGender, clinicDate, clinicTime } from "@/features/patients/format";

export default function ConsultationsPage() {
  const { id, params } = useDeepLink();
  const appointmentId = params.get("appointmentId");
  if (id) return <ConsultationWorkspace consultationId={id} />;
  if (appointmentId) return <StartFromAppointment appointmentId={appointmentId} />;
  return <ConsultationsHome />;
}

/* ------------------------------------------------------ ?appointmentId= */

function StartFromAppointment({ appointmentId }: { appointmentId: string }) {
  const { role, staff } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const q = useAppointmentForConsult(appointmentId);
  const start = useStartConsultation();
  const tried = useRef(false);
  const appt = q.data;
  const existing = appt ? (Array.isArray(appt.consultation) ? appt.consultation[0] : appt.consultation) : null;
  const startable = !!appt && ["checked_in", "in_consultation", "completed"].includes(appt.status);
  const isDerm = role === "dermatologist" && !!staff;
  const mine = !!appt && (appt.dermatologist_id === staff?.id || appt.dermatologist_id === null);

  const begin = () => {
    if (!staff) return;
    start.mutate(
      { appointmentId, dermatologistId: staff.id },
      {
        onSuccess: (cid) => navigate(`/consultations?id=${cid}`, { replace: true }),
        onError: (e) => toast({ tone: "error", title: "Couldn't start the consultation", description: errorMessage(e) }),
      },
    );
  };

  useEffect(() => {
    if (!appt) return;
    if (existing) {
      navigate(`/consultations?id=${existing.id}`, { replace: true });
      return;
    }
    if (isDerm && startable && mine && !tried.current) {
      tried.current = true;
      begin();
    }
  }); // runs after each render; guarded by `tried`

  if (q.isLoading || (appt && (existing || (isDerm && startable && mine && !start.isError))))
    return (
      <Card className="p-8">
        <div className="flex items-center gap-3 text-[13px] text-ink-500">
          <Skeleton className="h-10 w-10 rounded-full" /> Opening the consultation…
        </div>
      </Card>
    );

  let title = "Can't start a consultation here";
  let description = "";
  if (q.isError) description = errorMessage(q.error);
  else if (!appt) description = "The appointment wasn't found.";
  else if (!isDerm) description = "Consultations are written by dermatologists. Owners and admins can read finalised records from the list.";
  else if (!startable) description = `This appointment is ${APPOINTMENT_STATUS_LABEL[appt.status].toLowerCase()}. Check the patient in first, then start the consultation.`;
  else if (!mine) {
    title = "This appointment is assigned to another dermatologist";
    description = "You can still take over and start the consultation; it will be recorded under your name.";
  } else if (start.isError) description = errorMessage(start.error);

  return (
    <Card>
      <EmptyState
        icon={Stethoscope}
        title={title}
        description={description}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="secondary" icon={ArrowLeft} onClick={() => navigate("/consultations")}>
              Consultations
            </Button>
            {appt && (
              <Button variant="secondary" icon={CalendarClock} onClick={() => navigate(`/appointments?id=${appt.id}`)}>
                Open appointment
              </Button>
            )}
            {appt && isDerm && startable && (!mine || start.isError) && (
              <Button variant="primary" icon={PlayCircle} loading={start.isPending} onClick={begin}>
                Start consultation
              </Button>
            )}
          </div>
        }
      />
    </Card>
  );
}

/* ---------------------------------------------------------------- home */

function ConsultationsHome() {
  const { role, staff } = useAuth();
  const { params, clear } = useDeepLink();
  const isDerm = role === "dermatologist";
  const patientId = params.get("patientId");
  const filterPatient = usePatient(patientId);
  const isMobile = useMediaQuery("(max-width: 767px)");
  const directory = useStaffDirectory();

  const [scope, setScope] = useState<"mine" | "all">(isDerm ? "mine" : "all");
  const [status, setStatus] = useState<ConsultationStatus | "all">("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [scope, status, from, to, dq, patientId]);

  const list = useConsultationList({ scope, status, from, to, q: dq, patientId, page, pageSize: PAGE_SIZE }, staff?.id);
  const rows = list.data?.rows ?? [];
  const filtered = status !== "all" || !!from || !!to || !!dq || !!patientId;
  const navigate = useNavigate();

  return (
    <>
      <PageHeader
        eyebrow="Clinical"
        title="Consultations"
        description={isDerm ? "Your patients for today, drafts in progress and finalised records." : "Read-only view of clinical records. Every record you open is logged."}
      />

      {isDerm && staff && (
        <div className="mb-6 grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <TodayQueue meId={staff.id} />
          <MyDrafts meId={staff.id} />
        </div>
      )}

      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <SearchInput value={q} onChange={setQ} placeholder="Search patient name or number" className="w-full xl:w-[300px]" />
        {patientId && (
          <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-brand-50 pl-3 pr-1.5 text-[12.5px] font-medium text-brand-800 ring-1 ring-inset ring-brand-200">
            {filterPatient.data?.full_name ?? "Patient"}
            <button type="button" aria-label="Clear patient filter" onClick={() => clear("patientId")} className="grid h-5 w-5 place-items-center rounded-full hover:bg-brand-100">
              <X size={12} />
            </button>
          </span>
        )}
        <div className="flex flex-wrap items-center gap-2 xl:ml-auto">
          {isDerm && (
            <Segmented<"mine" | "all">
              size="sm"
              ariaLabel="Whose consultations"
              value={scope}
              onChange={setScope}
              options={[
                { value: "mine", label: "Mine" },
                { value: "all", label: "All dermatologists" },
              ]}
            />
          )}
          <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as ConsultationStatus | "all")} className="h-8 w-[130px] text-[13px]">
            <option value="all">All statuses</option>
            <option value="draft">Drafts</option>
            <option value="final">Finalised</option>
          </Select>
          <Input type="date" aria-label="From date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="h-8 w-[140px] text-[13px]" />
          <span className="text-ink-400">–</span>
          <Input type="date" aria-label="To date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="h-8 w-[140px] text-[13px]" />
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setStatus("all");
                setFrom("");
                setTo("");
                setQ("");
                if (patientId) clear("patientId");
              }}
            >
              Clear
            </Button>
          )}
        </div>
      </div>

      <Card className="mt-4 overflow-hidden">
        {list.isLoading ? (
          <SkeletonTable rows={8} cols={5} />
        ) : list.isError ? (
          <EmptyState icon={SearchX} title="Couldn't load consultations" description={errorMessage(list.error)} action={<Button size="sm" onClick={() => void list.refetch()}>Try again</Button>} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={filtered ? SearchX : ClipboardList}
            title={filtered ? "No consultations match" : "No consultations yet"}
            description={filtered ? "Try different filters." : isDerm ? "Start one from a checked-in appointment in today's queue." : "Consultations written by dermatologists will appear here."}
          />
        ) : isMobile ? (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => navigate(`/consultations?id=${r.id}`)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-canvas">
                  <Avatar name={r.patients.full_name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-medium text-ink-900">{r.patients.full_name}</p>
                    <p className="truncate text-[12px] text-ink-500">
                      {clinicDate(r.consulted_at)} · {r.diagnosis || r.chief_complaint || "—"}
                    </p>
                  </div>
                  <Badge tone={CONSULTATION_STATUS_TONE[r.status]} dot size="sm">
                    {CONSULTATION_STATUS_LABEL[r.status]}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <ConsultationTable rows={rows} names={directory.data?.byId} onOpen={(cid) => navigate(`/consultations?id=${cid}`)} />
        )}
        {!list.isLoading && !list.isError && <Pagination page={page} total={list.data?.total ?? 0} onChange={setPage} noun="consultations" />}
      </Card>
    </>
  );
}

function ConsultationTable({ rows, names, onOpen }: { rows: ConsultationListRow[]; names?: Map<string, { full_name: string }>; onOpen: (id: string) => void }) {
  return (
    <Table>
      <thead>
        <tr>
          <Th>Patient</Th>
          <Th>Date</Th>
          <Th>Chief complaint · Diagnosis</Th>
          <Th>Dermatologist</Th>
          <Th>Status</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <Tr key={r.id} onClick={() => onOpen(r.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen(r.id)} aria-label={`Open consultation for ${r.patients.full_name}`}>
            <Td>
              <div className="flex min-w-[180px] items-center gap-3">
                <Avatar name={r.patients.full_name} size="sm" />
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink-900">{r.patients.full_name}</p>
                  <p className="text-[11.5px] text-ink-400">
                    <span className="font-mono">{r.patients.patient_no}</span> · {ageGender(r.patients)}
                  </p>
                </div>
              </div>
            </Td>
            <Td className="whitespace-nowrap tabular">
              {clinicDate(r.consulted_at)}
              <p className="text-[11.5px] text-ink-400">{clinicTime(r.consulted_at)}</p>
            </Td>
            <Td>
              <p className="max-w-[360px] truncate text-ink-800">{r.chief_complaint || <span className="text-ink-400">No complaint recorded</span>}</p>
              {r.diagnosis && <p className="max-w-[360px] truncate text-[12px] text-ink-500">{r.diagnosis}</p>}
            </Td>
            <Td className="whitespace-nowrap">{names?.get(r.dermatologist_id)?.full_name ?? "—"}</Td>
            <Td>
              <Badge tone={CONSULTATION_STATUS_TONE[r.status]} dot size="sm">
                {CONSULTATION_STATUS_LABEL[r.status]}
              </Badge>
            </Td>
          </Tr>
        ))}
      </tbody>
    </Table>
  );
}

/* --------------------------------------------------------- today's queue */

function TodayQueue({ meId }: { meId: string }) {
  const q = useConsultationQueue(meId);
  const navigate = useNavigate();
  const rows = q.data ?? [];
  const waiting = rows.filter((r) => r.status === "checked_in" || r.status === "in_consultation").length;
  return (
    <Card>
      <CardHeader
        title="Today's patients"
        icon={CalendarClock}
        subtitle={q.isLoading ? "Loading…" : rows.length ? `${waiting} checked in · ${rows.length} booked with you today` : "Nothing booked with you today"}
      />
      <div className="px-3 pb-4">
        {q.isLoading ? (
          <div className="space-y-2 px-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : q.isError ? (
          <p className="px-2 text-[12.5px] text-rose-600">{errorMessage(q.error)}</p>
        ) : !rows.length ? (
          <EmptyState compact icon={CalendarClock} title="No appointments today" description="Checked-in patients booked with you appear here so you can start their consultation." />
        ) : (
          <ul className="space-y-1">
            {rows.map((r) => (
              <QueueRow key={r.id} r={r} onGo={(to) => navigate(to)} />
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function QueueRow({ r, onGo }: { r: QueueAppointment; onGo: (to: string) => void }) {
  const ready = r.status === "checked_in" || r.status === "in_consultation" || r.status === "completed";
  const c = r.consultation;
  return (
    <li className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-canvas">
      <div className="w-[64px] shrink-0 text-[12.5px] font-semibold text-ink-900 tabular">{clinicTime(r.starts_at)}</div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-ink-900">{r.patient?.full_name ?? "Patient"}</p>
        <p className="truncate text-[12px] text-ink-500">
          {r.patient ? `${r.patient.patient_no} · ${ageGender(r.patient)} · ` : ""}
          {APPOINTMENT_TYPE_LABEL[r.type]}
        </p>
      </div>
      <Badge tone={APPOINTMENT_STATUS_TONE[r.status]} size="sm" className="hidden sm:inline-flex">
        {APPOINTMENT_STATUS_LABEL[r.status]}
      </Badge>
      {c ? (
        <Button size="xs" variant={c.status === "draft" ? "primary" : "secondary"} iconRight={ArrowRight} onClick={() => onGo(`/consultations?id=${c.id}`)}>
          {c.status === "draft" ? "Continue" : "Open"}
        </Button>
      ) : ready ? (
        <Button size="xs" variant="primary" icon={PlayCircle} onClick={() => onGo(`/consultations?appointmentId=${r.id}`)}>
          Start
        </Button>
      ) : (
        <span className="text-[11.5px] text-ink-400">Awaiting check-in</span>
      )}
    </li>
  );
}

function MyDrafts({ meId }: { meId: string }) {
  const q = useMyDrafts(meId);
  const navigate = useNavigate();
  const rows = q.data ?? [];
  return (
    <Card>
      <CardHeader title="My drafts" icon={FileClock} subtitle={q.isLoading ? "Loading…" : rows.length ? `${rows.length} not yet finalised` : "All consultations finalised"} />
      <div className="px-3 pb-4">
        {q.isLoading ? (
          <div className="space-y-2 px-2">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : !rows.length ? (
          <p className="px-2 text-[12.5px] text-ink-500">No drafts in progress.</p>
        ) : (
          <ul className="space-y-1">
            {rows.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => navigate(`/consultations?id=${r.id}`)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-canvas">
                  <Avatar name={r.patients.full_name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink-900">{r.patients.full_name}</p>
                    <p className="truncate text-[12px] text-ink-500">
                      {r.chief_complaint || "No complaint yet"} · edited {timeAgo(r.updated_at)}
                    </p>
                  </div>
                  <ArrowRight size={14} className="text-ink-300" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
