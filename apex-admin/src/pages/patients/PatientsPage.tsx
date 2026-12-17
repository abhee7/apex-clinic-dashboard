import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { CalendarDays, Copy, LayoutGrid, List, SearchX, UserPlus, Users, UserX } from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  KpiCard,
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
} from "@/components/ui";
import { useAuth } from "@/auth";
import { errorMessage } from "@/lib/supabase";
import { useDebounced, useDeepLink, useMediaQuery, usePersistentState } from "@/lib/hooks";
import { formatNumber } from "@/lib/utils";
import type { Gender, PatientRow, PatientStatus } from "@/data/db";
import { PATIENT_SORTS, usePatientList, usePatientSummary, type PatientListRow, type PatientSort } from "@/data/api/patients";
import {
  ageGender,
  clinicDate,
  formatE164,
  GENDER_LABEL,
  GENDERS,
  PATIENT_STATUS_LABEL,
  PATIENT_STATUS_TONE,
  SOURCE_LABEL,
} from "@/features/patients/format";
import { PatientFormModal } from "@/features/patients/PatientFormModal";
import { PatientProfile, PROFILE_TABS, type ProfileTab } from "@/features/patients/PatientProfile";
import { DuplicateReviewModal } from "@/features/patients/DuplicateReviewModal";

type View = "table" | "cards";
type StatusFilter = PatientStatus | "all";

const REGISTER_ROLES = ["owner", "admin", "receptionist"];

export default function PatientsPage() {
  const { role } = useAuth();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const { params, isNew, id, clear, set } = useDeepLink();
  const canRegister = !!role && REGISTER_ROLES.includes(role);
  const isAdmin = role === "owner" || role === "admin";

  const [view, setView] = usePersistentState<View>("apex.patients.view", "table");
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [status, setStatus] = useState<StatusFilter>("active");
  const [gender, setGender] = useState<Gender | "all">("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<PatientSort>("newest");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<PatientRow | null>(null);
  const [dupOpen, setDupOpen] = useState(false);

  useEffect(() => setPage(1), [dq, status, gender, from, to, sort]);

  const list = usePatientList({ q: dq, status, gender, from, to, sort, page, pageSize: PAGE_SIZE });
  const summary = usePatientSummary();
  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;

  const tabParam = params.get("tab") as ProfileTab | null;
  const tab: ProfileTab = tabParam && PROFILE_TABS.includes(tabParam) ? tabParam : "overview";

  const openProfile = useCallback(
    (pid: string) => {
      set("tab", null);
      set("id", pid);
    },
    [set],
  );
  const closeProfile = useCallback(() => clear("id", "tab"), [clear]);

  const filtered = dq.trim() !== "" || status !== "active" || gender !== "all" || !!from || !!to;
  const resetFilters = () => {
    setQ("");
    setStatus("active");
    setGender("all");
    setFrom("");
    setTo("");
  };
  const effectiveView: View = isMobile ? "cards" : view;
  const s = summary.data;
  const newChange = s && s.newPrevPeriod ? ((s.newThisMonth - s.newPrevPeriod) / s.newPrevPeriod) * 100 : null;

  return (
    <>
      <PageHeader
        eyebrow="Directory"
        title="Patients"
        description="Everyone registered at the clinic: contact details, visits, clinical records, billing and documents."
        actions={
          <>
            {isAdmin && (
              <Button variant="secondary" icon={Copy} onClick={() => setDupOpen(true)}>
                Duplicate review
                {s?.duplicateGroups ? <Badge tone="violet" size="sm">{s.duplicateGroups}</Badge> : null}
              </Button>
            )}
            {canRegister && (
              <Button variant="primary" icon={UserPlus} onClick={() => set("new", "1")}>
                Register patient
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 xl:gap-5">
        {summary.isLoading || !s ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[124px] rounded-2xl" />)
        ) : (
          <>
            <KpiCard label="Active patients" value={formatNumber(s.active)} icon={Users} caption="currently active" />
            <KpiCard
              label="New this month"
              value={formatNumber(s.newThisMonth)}
              icon={UserPlus}
              accent="champagne"
              change={newChange}
              caption="vs same days last month"
              delay={0.05}
            />
            <KpiCard label="Registered today" value={formatNumber(s.today)} icon={CalendarDays} accent="sage" caption="clinic day (IST)" delay={0.1} />
            {isAdmin ? (
              <KpiCard
                label="Possible duplicates"
                value={formatNumber(s.duplicateGroups ?? 0)}
                icon={Copy}
                accent="navy"
                caption="shared mobile numbers"
                onClick={() => setDupOpen(true)}
                delay={0.15}
              />
            ) : (
              <KpiCard label="Inactive records" value={formatNumber(s.inactive)} icon={UserX} accent="navy" caption="kept for history" delay={0.15} />
            )}
          </>
        )}
      </div>

      <div className="mt-6 flex flex-col gap-3 xl:flex-row xl:items-center">
        <SearchInput value={q} onChange={setQ} placeholder="Search name, phone, email or patient no." className="w-full xl:w-[320px]" />
        <div className="flex flex-wrap items-center gap-2 xl:ml-auto">
          <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className="h-8 w-[132px] text-[13px]">
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            {isAdmin && <option value="merged">Merged</option>}
            <option value="all">All statuses</option>
          </Select>
          <Select aria-label="Filter by gender" value={gender} onChange={(e) => setGender(e.target.value as Gender | "all")} className="h-8 w-[140px] text-[13px]">
            <option value="all">All genders</option>
            {GENDERS.map((g) => (
              <option key={g} value={g}>
                {GENDER_LABEL[g]}
              </option>
            ))}
          </Select>
          <div className="flex items-center gap-1.5 text-[12.5px] text-ink-500">
            <span className="hidden sm:inline">Registered</span>
            <Input type="date" aria-label="Registered from" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="h-8 w-[140px] text-[13px]" />
            <span>–</span>
            <Input type="date" aria-label="Registered to" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="h-8 w-[140px] text-[13px]" />
          </div>
          <Select aria-label="Sort patients" value={sort} onChange={(e) => setSort(e.target.value as PatientSort)} className="h-8 w-[156px] text-[13px]">
            {PATIENT_SORTS.map((o) => (
              <option key={o.value} value={o.value}>
                Sort: {o.label}
              </option>
            ))}
          </Select>
          {filtered && (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              Clear
            </Button>
          )}
          <Segmented<View>
            ariaLabel="View"
            size="sm"
            className="hidden md:inline-flex"
            value={view}
            onChange={setView}
            options={[
              { value: "table", label: "Table", icon: List },
              { value: "cards", label: "Cards", icon: LayoutGrid },
            ]}
          />
        </div>
      </div>

      <div className="mt-4">
        {list.isLoading ? (
          <Card className="overflow-hidden">
            <SkeletonTable rows={9} cols={6} />
          </Card>
        ) : list.isError ? (
          <Card>
            <EmptyState
              icon={SearchX}
              title="Couldn't load patients"
              description={errorMessage(list.error)}
              action={
                <Button size="sm" onClick={() => void list.refetch()}>
                  Try again
                </Button>
              }
            />
          </Card>
        ) : rows.length === 0 ? (
          <Card>
            <EmptyState
              icon={filtered ? SearchX : Users}
              title={filtered ? "No patients match" : "No patients yet"}
              description={filtered ? "Try another name, number or filter." : "Register your first patient, or convert an enquiry from Leads."}
              action={
                filtered ? (
                  <Button variant="secondary" size="sm" onClick={resetFilters}>
                    Clear filters
                  </Button>
                ) : canRegister ? (
                  <Button variant="primary" size="sm" icon={UserPlus} onClick={() => set("new", "1")}>
                    Register patient
                  </Button>
                ) : undefined
              }
            />
          </Card>
        ) : effectiveView === "table" ? (
          <Card className={list.isFetching ? "overflow-hidden opacity-80 transition-opacity" : "overflow-hidden"}>
            <PatientTable rows={rows} selectedId={id ?? undefined} onOpen={openProfile} />
            <Pagination page={page} total={total} onChange={setPage} noun="patients" />
          </Card>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {rows.map((r, i) => (
                <PatientCard key={r.id} row={r} index={i} onOpen={openProfile} />
              ))}
            </div>
            <Card className="mt-4 overflow-hidden">
              <Pagination page={page} total={total} onChange={setPage} noun="patients" className="border-t-0" />
            </Card>
          </>
        )}
      </div>

      <PatientProfile
        patientId={id}
        tab={tab}
        onTabChange={(t) => set("tab", t === "overview" ? null : t)}
        onClose={closeProfile}
        onEdit={(p) => setEditing(p)}
        onOpenPatient={openProfile}
      />
      <PatientFormModal
        open={(isNew && canRegister) || Boolean(editing)}
        patient={editing}
        onClose={() => {
          setEditing(null);
          if (isNew) clear("new");
        }}
        onSaved={(p, created) => {
          if (created) openProfile(p.id);
        }}
        onOpenPatient={openProfile}
      />
      {isAdmin && <DuplicateReviewModal open={dupOpen} onClose={() => setDupOpen(false)} onOpenPatient={(pid) => { setDupOpen(false); openProfile(pid); }} />}
    </>
  );
}

/* ------------------------------------------------------------------ table */

function PatientTable({ rows, selectedId, onOpen }: { rows: PatientListRow[]; selectedId?: string; onOpen: (id: string) => void }) {
  return (
    <Table>
      <thead>
        <tr>
          <Th>Patient</Th>
          <Th>Contact</Th>
          <Th>Age · Gender</Th>
          <Th>City</Th>
          <Th>Source</Th>
          <Th>Status</Th>
          <Th>Registered</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <Tr
            key={p.id}
            onClick={() => onOpen(p.id)}
            selected={selectedId === p.id}
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && onOpen(p.id)}
            aria-label={`Open ${p.full_name}`}
          >
            <Td>
              <div className="flex min-w-[190px] items-center gap-3">
                <Avatar name={p.full_name} size="sm" />
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink-900">{p.full_name}</p>
                  <p className="font-mono text-[11.5px] text-ink-400">{p.patient_no}</p>
                </div>
              </div>
            </Td>
            <Td>
              <p className="whitespace-nowrap text-ink-800 tabular">{formatE164(p.phone_e164)}</p>
              <p className="max-w-[200px] truncate text-[12px] text-ink-400">{p.email ?? "—"}</p>
            </Td>
            <Td className="whitespace-nowrap">{ageGender(p)}</Td>
            <Td className="whitespace-nowrap">{p.address_city ?? <span className="text-ink-400">—</span>}</Td>
            <Td className="whitespace-nowrap text-ink-600">{SOURCE_LABEL[p.source]}</Td>
            <Td>
              <Badge tone={PATIENT_STATUS_TONE[p.status]} dot size="sm">
                {PATIENT_STATUS_LABEL[p.status]}
              </Badge>
            </Td>
            <Td className="whitespace-nowrap text-ink-500 tabular">{clinicDate(p.created_at)}</Td>
          </Tr>
        ))}
      </tbody>
    </Table>
  );
}

/* ------------------------------------------------------------------ cards */

function PatientCard({ row: p, index, onOpen }: { row: PatientListRow; index: number; onOpen: (id: string) => void }) {
  return (
    <motion.button
      type="button"
      onClick={() => onOpen(p.id)}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index, 12) * 0.025, ease: [0.22, 1, 0.36, 1] }}
      className="group flex flex-col rounded-2xl bg-surface p-5 text-left shadow-card transition-[box-shadow,transform] duration-200 hover:-translate-y-px hover:shadow-card-hover"
    >
      <div className="flex items-start gap-3">
        <Avatar name={p.full_name} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-ink-900">{p.full_name}</p>
          <p className="mt-0.5 truncate text-[12px] text-ink-500">
            <span className="font-mono">{p.patient_no}</span> · {ageGender(p)}
          </p>
        </div>
        {p.status !== "active" && (
          <Badge tone={PATIENT_STATUS_TONE[p.status]} size="sm">
            {PATIENT_STATUS_LABEL[p.status]}
          </Badge>
        )}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-line ring-1 ring-line">
        <div className="bg-canvas/60 px-3 py-2">
          <p className="text-[11px] text-ink-400">Mobile</p>
          <p className="mt-0.5 truncate text-[12.5px] font-medium text-ink-800 tabular">{formatE164(p.phone_e164)}</p>
        </div>
        <div className="bg-canvas/60 px-3 py-2">
          <p className="text-[11px] text-ink-400">Registered</p>
          <p className="mt-0.5 truncate text-[12.5px] font-medium text-ink-800 tabular">{clinicDate(p.created_at)}</p>
        </div>
      </div>
      <p className="mt-3 truncate text-[12px] text-ink-500">
        {[p.address_city, SOURCE_LABEL[p.source], p.email].filter(Boolean).join(" · ")}
      </p>
    </motion.button>
  );
}
