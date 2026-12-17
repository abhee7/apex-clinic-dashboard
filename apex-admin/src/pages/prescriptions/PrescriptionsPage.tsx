import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, FilePlus2, Pill, Printer, SearchX, Stethoscope, X } from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PAGE_SIZE,
  PageHeader,
  Pagination,
  SearchInput,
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
import type { PrescriptionStatus } from "@/data/db";
import { usePatient, useStaffDirectory } from "@/data/api/patients";
import { useCreatePrescriptionFromConsultation, useMyRecentConsultations, usePrescriptionList, type PrescriptionListRow } from "@/data/api/prescriptions";
import { PrescriptionDetail } from "@/features/clinical/PrescriptionDetail";
import { RX_STATUS_LABEL, RX_STATUS_TONE } from "@/features/clinical/format";
import { ageGender, clinicDate } from "@/features/patients/format";

export default function PrescriptionsPage() {
  const { id, isNew, params, clear } = useDeepLink();
  const consultationId = params.get("consultationId");
  if (id) return <PrescriptionDetail id={id} autoPrint={params.get("print") === "1"} onAutoPrintHandled={() => clear("print")} />;
  if (isNew && consultationId) return <CreateFromConsultation consultationId={consultationId} />;
  return <PrescriptionsList />;
}

/* --------------------------------------------- ?new=1&consultationId= */

function CreateFromConsultation({ consultationId }: { consultationId: string }) {
  const { role, staff } = useAuth();
  const navigate = useNavigate();
  const create = useCreatePrescriptionFromConsultation();
  const tried = useRef(false);
  const isDerm = role === "dermatologist" && !!staff;

  useEffect(() => {
    if (!isDerm || tried.current) return;
    tried.current = true;
    create.mutate(
      { consultationId, meId: staff!.id },
      { onSuccess: (rid) => navigate(`/prescriptions?id=${rid}`, { replace: true }) },
    );
  }, [isDerm, consultationId]); // create once per deep link (guarded by `tried`)

  if (isDerm && !create.isError)
    return (
      <Card className="p-8">
        <div className="flex items-center gap-3 text-[13px] text-ink-500">
          <Skeleton className="h-10 w-10 rounded-full" /> Preparing the prescription…
        </div>
      </Card>
    );
  return (
    <Card>
      <EmptyState
        icon={Pill}
        title="Can't start a prescription here"
        description={!isDerm ? "Prescriptions are written by dermatologists." : errorMessage(create.error)}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="secondary" icon={ArrowLeft} onClick={() => navigate("/prescriptions")}>
              Prescriptions
            </Button>
            <Button variant="secondary" icon={Stethoscope} onClick={() => navigate(`/consultations?id=${consultationId}`)}>
              Open consultation
            </Button>
          </div>
        }
      />
    </Card>
  );
}

/* ------------------------------------------------------------------ list */

function PrescriptionsList() {
  const { role, staff } = useAuth();
  const { params, isNew, clear, set } = useDeepLink();
  const navigate = useNavigate();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const directory = useStaffDirectory();
  const isDerm = role === "dermatologist";
  const frontDesk = role === "receptionist";
  const patientId = params.get("patientId");
  const filterPatient = usePatient(patientId);

  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [status, setStatus] = useState<PrescriptionStatus | "all">(frontDesk ? "final" : "all");
  const [derm, setDerm] = useState<string>(isDerm && staff ? staff.id : "all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [dq, status, derm, from, to, patientId]);

  const list = usePrescriptionList({ q: dq, patientId, status, from, to, dermatologistId: derm, page, pageSize: PAGE_SIZE });
  const rows = list.data?.rows ?? [];
  const dermatologists = (directory.data?.list ?? []).filter((s) => s.role === "dermatologist");
  const filtered = !!dq || (!frontDesk && status !== "all") || !!from || !!to || !!patientId || derm !== (isDerm && staff ? staff.id : "all");
  const open = (rid: string) => navigate(`/prescriptions?id=${rid}`);

  return (
    <>
      <PageHeader
        eyebrow="Clinical"
        title="Prescriptions"
        description={frontDesk ? "Finalised prescriptions, ready to print and hand over to patients." : "Digital prescriptions on the clinic letterhead: drafts, finalised and voided versions."}
        actions={
          isDerm ? (
            <Button variant="primary" icon={FilePlus2} onClick={() => set("new", "1")}>
              New prescription
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <SearchInput value={q} onChange={setQ} placeholder="Search patient name, number or RX no." className="w-full xl:w-[320px]" />
        {patientId && (
          <span className="inline-flex h-8 items-center gap-1.5 self-start rounded-full bg-brand-50 pl-3 pr-1.5 text-[12.5px] font-medium text-brand-800 ring-1 ring-inset ring-brand-200">
            {filterPatient.data?.full_name ?? "Patient"}
            <button type="button" aria-label="Clear patient filter" onClick={() => clear("patientId")} className="grid h-5 w-5 place-items-center rounded-full hover:bg-brand-100">
              <X size={12} />
            </button>
          </span>
        )}
        <div className="flex flex-wrap items-center gap-2 xl:ml-auto">
          {!frontDesk && (
            <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as PrescriptionStatus | "all")} className="h-8 w-[130px] text-[13px]">
              <option value="all">All statuses</option>
              <option value="draft">Drafts</option>
              <option value="final">Final</option>
              <option value="void">Void</option>
            </Select>
          )}
          <Select aria-label="Dermatologist" value={derm} onChange={(e) => setDerm(e.target.value)} className="h-8 w-[180px] text-[13px]">
            <option value="all">All dermatologists</option>
            {dermatologists.map((d) => (
              <option key={d.id} value={d.id}>
                {d.id === staff?.id ? `${d.full_name} (me)` : d.full_name}
              </option>
            ))}
          </Select>
          <Input type="date" aria-label="From date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="h-8 w-[140px] text-[13px]" />
          <span className="text-ink-400">–</span>
          <Input type="date" aria-label="To date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="h-8 w-[140px] text-[13px]" />
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setQ("");
                setStatus(frontDesk ? "final" : "all");
                setDerm(isDerm && staff ? staff.id : "all");
                setFrom("");
                setTo("");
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
          <EmptyState icon={SearchX} title="Couldn't load prescriptions" description={errorMessage(list.error)} action={<Button size="sm" onClick={() => void list.refetch()}>Try again</Button>} />
        ) : !rows.length ? (
          <EmptyState
            icon={filtered ? SearchX : Pill}
            title={filtered ? "No prescriptions match" : "No prescriptions yet"}
            description={filtered ? "Try different filters." : isDerm ? "Write one from a consultation, or use New prescription." : "Prescriptions finalised by dermatologists will appear here."}
          />
        ) : isMobile ? (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => open(r.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-canvas">
                  <Avatar name={r.patients.full_name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-medium text-ink-900">{r.patients.full_name}</p>
                    <p className="truncate text-[12px] text-ink-500">
                      <span className="font-mono">{r.rx_no ?? "Draft"}</span> · {clinicDate(r.finalised_at ?? r.created_at)}
                    </p>
                  </div>
                  <Badge tone={RX_STATUS_TONE[r.status]} dot size="sm">
                    {RX_STATUS_LABEL[r.status]}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <RxTable rows={rows} names={directory.data?.byId} onOpen={open} onPrint={(rid) => navigate(`/prescriptions?id=${rid}&print=1`)} />
        )}
        {!list.isLoading && !list.isError && <Pagination page={page} total={list.data?.total ?? 0} onChange={setPage} noun="prescriptions" />}
      </Card>

      {isDerm && <ChooseConsultationModal open={isNew} onClose={() => clear("new")} meId={staff?.id} />}
    </>
  );
}

function RxTable({
  rows,
  names,
  onOpen,
  onPrint,
}: {
  rows: PrescriptionListRow[];
  names?: Map<string, { full_name: string }>;
  onOpen: (id: string) => void;
  onPrint: (id: string) => void;
}) {
  return (
    <Table>
      <thead>
        <tr>
          <Th>Rx no.</Th>
          <Th>Patient</Th>
          <Th>Diagnosis</Th>
          <Th>Dermatologist</Th>
          <Th>Date</Th>
          <Th>Status</Th>
          <Th className="text-right">
            <span className="sr-only">Actions</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <Tr key={r.id} onClick={() => onOpen(r.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen(r.id)} aria-label={`Open prescription for ${r.patients.full_name}`}>
            <Td className="whitespace-nowrap font-mono text-[12.5px] font-semibold text-ink-800">{r.rx_no ?? <span className="font-sans font-normal text-ink-400">Draft</span>}</Td>
            <Td>
              <div className="flex min-w-[170px] items-center gap-3">
                <Avatar name={r.patients.full_name} size="sm" />
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink-900">{r.patients.full_name}</p>
                  <p className="text-[11.5px] text-ink-400">
                    <span className="font-mono">{r.patients.patient_no}</span> · {ageGender(r.patients)}
                  </p>
                </div>
              </div>
            </Td>
            <Td>
              <p className="max-w-[300px] truncate">{r.diagnosis || <span className="text-ink-400">—</span>}</p>
            </Td>
            <Td className="whitespace-nowrap">{names?.get(r.dermatologist_id)?.full_name ?? "—"}</Td>
            <Td className="whitespace-nowrap tabular">{clinicDate(r.finalised_at ?? r.created_at)}</Td>
            <Td>
              <Badge tone={RX_STATUS_TONE[r.status]} dot size="sm">
                {RX_STATUS_LABEL[r.status]}
              </Badge>
            </Td>
            <Td className="text-right">
              {r.status === "final" && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  icon={Printer}
                  aria-label={`Print ${r.rx_no}`}
                  title="Print"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPrint(r.id);
                  }}
                />
              )}
            </Td>
          </Tr>
        ))}
      </tbody>
    </Table>
  );
}

function ChooseConsultationModal({ open, onClose, meId }: { open: boolean; onClose: () => void; meId: string | undefined }) {
  const q = useMyRecentConsultations(meId, open);
  const navigate = useNavigate();
  const toast = useToast();
  return (
    <Modal open={open} onClose={onClose} size="md" title="New prescription" description="Prescriptions are written from a consultation. Choose one of your recent consultations." footer={<Button onClick={onClose}>Cancel</Button>}>
      {q.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : q.isError ? (
        <p className="text-[12.5px] text-rose-600">{errorMessage(q.error)}</p>
      ) : !q.data?.length ? (
        <EmptyState compact icon={Stethoscope} title="No consultations yet" description="Start a consultation from a checked-in appointment first." />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
          {q.data.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => {
                  if (c.patients.status === "merged") {
                    toast({ tone: "error", title: "This patient record was merged", description: "Open the surviving patient record instead." });
                    return;
                  }
                  navigate(`/prescriptions?new=1&consultationId=${c.id}`);
                }}
                className="flex w-full items-center gap-3 bg-white px-3 py-2.5 text-left hover:bg-canvas"
              >
                <Avatar name={c.patients.full_name} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink-900">{c.patients.full_name}</p>
                  <p className="truncate text-[12px] text-ink-500">
                    {clinicDate(c.consulted_at)} · {c.diagnosis || c.chief_complaint || "No diagnosis yet"}
                  </p>
                </div>
                <Badge tone={c.status === "final" ? "sage" : "amber"} size="sm">
                  {c.status === "final" ? "Finalised" : "Draft"}
                </Badge>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
