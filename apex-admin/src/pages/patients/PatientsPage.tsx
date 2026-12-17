import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { Activity, CalendarClock, Download, LayoutGrid, List, Repeat, SearchX, UserPlus, Users } from "lucide-react";
import { useData } from "@/data/store";
import { patientById } from "@/data/selectors";
import {
  Avatar,
  Badge,
  Button,
  Card,
  clampPage,
  EmptyState,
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
  useToast,
} from "@/components/ui";
import { useDebounced, useDeepLink, useMediaQuery, usePersistentState, useSimulatedLoading } from "@/lib/hooks";
import { CATEGORY_TONE, CHART } from "@/lib/status";
import { cn, downloadCSV, formatDate, formatDateShort, formatINR, formatNumber, formatPercent, formatPhone, formatTime12, timeAgo } from "@/lib/utils";
import { GENDERS, type Gender, type Patient, type ServiceCategory } from "@/types";
import { PatientFormModal } from "./PatientFormModal";
import { PatientProfile } from "./PatientProfile";
import { ageGender, buildPatientRows, matchesQuery, patientSummary, SORT_OPTIONS, sortRows, type PatientRow, type PatientSort } from "./patientData";
import { isoToLocalDate, todayISO } from "@/lib/dates";

type View = "table" | "cards";
type CategoryFilter = "all" | ServiceCategory;
const CATEGORIES: ServiceCategory[] = ["Skin", "Hair", "Cosmetic", "Laser"];

export default function PatientsPage() {
  const { db } = useData();
  const toast = useToast();
  const loading = useSimulatedLoading();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [params, setParams] = useSearchParams();
  const { isNew, id, clear } = useDeepLink();

  const [view, setView] = usePersistentState<View>("apex.crm.patients.view", "table");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [gender, setGender] = useState<"all" | Gender>("all");
  const [sort, setSort] = useState<PatientSort>("lastVisit");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Patient | null>(null);
  const created = useRef<string | null>(null);

  /* ---------------- deep links ---------------- */
  const selected = id ? patientById(db, id) : undefined;
  useEffect(() => {
    if (loading || !id || selected) return;
    toast({ tone: "error", title: "Patient not found", description: `${id} may have been removed.` });
    clear("id");
  }, [loading, id, selected, toast, clear]);

  const openProfile = (pid: string) => {
    const next = new URLSearchParams(params);
    next.set("id", pid);
    setParams(next);
  };
  const openCreate = () => {
    const next = new URLSearchParams(params);
    next.set("new", "1");
    setParams(next, { replace: true });
  };

  /* ---------------- data ---------------- */
  const allRows = useMemo(() => buildPatientRows(db), [db]);
  const summary = useMemo(() => patientSummary(db, allRows), [db, allRows]);

  const categoryCounts = useMemo(() => {
    const c: Record<CategoryFilter, number> = { all: allRows.length, Skin: 0, Hair: 0, Cosmetic: 0, Laser: 0 };
    for (const r of allRows) c[r.category]++;
    return c;
  }, [allRows]);

  const rows = useMemo(() => {
    const list = allRows.filter(
      (r) => (category === "all" || r.category === category) && (gender === "all" || r.patient.gender === gender) && matchesQuery(r.patient, dq),
    );
    return sortRows(list, sort);
  }, [allRows, category, gender, dq, sort]);

  useEffect(() => setPage(1), [dq, category, gender, sort]);
  const safePage = clampPage(page, rows.length);
  const pageRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const filtered = dq.trim() !== "" || category !== "all" || gender !== "all";
  const resetFilters = () => {
    setQ("");
    setCategory("all");
    setGender("all");
  };
  const effectiveView: View = isMobile ? "cards" : view;

  const exportCSV = () => {
    downloadCSV(`apex-patients-${todayISO()}.csv`, [
      ["Patient ID", "Name", "Mobile", "Email", "Age", "Gender", "Primary concern", "Category", "Previous treatments", "Visits", "Last consultation", "Next appointment", "Outstanding", "Source", "Registered"],
      ...rows.map((r) => [
        r.patient.id,
        r.patient.name,
        formatPhone(r.patient.phone),
        r.patient.email,
        r.patient.age,
        r.patient.gender,
        r.patient.concern,
        r.category,
        r.patient.treatments.join("; "),
        r.visits,
        r.lastConsultation,
        r.next ? `${r.next.date} ${r.next.time}` : "",
        r.outstanding,
        r.patient.source,
        isoToLocalDate(r.patient.registeredAt),
      ]),
    ]);
    toast({ title: "Patients exported", description: `${formatNumber(rows.length)} records downloaded as CSV.` });
  };

  return (
    <>
      <PageHeader
        eyebrow="Directory"
        title="Patients"
        description="Everyone who has consulted at the clinic, their concerns, visits and balances."
        actions={
          <>
            <Button variant="secondary" icon={Download} onClick={exportCSV} disabled={!rows.length}>
              Export CSV
            </Button>
            <Button variant="primary" icon={UserPlus} onClick={openCreate}>
              Add patient
            </Button>
          </>
        }
      />

      {/* Summary strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 xl:gap-5">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[124px] rounded-2xl" />)
        ) : (
          <>
            <KpiCard label="Total patients" value={formatNumber(summary.total)} icon={Users} change={summary.totalChange} spark={summary.totalSpark} sparkColor={CHART.teal} caption="vs 30 days ago" />
            <KpiCard
              label="New this month"
              value={formatNumber(summary.newThisMonth)}
              icon={UserPlus}
              accent="champagne"
              change={summary.newChange}
              spark={summary.newSpark}
              sparkColor={CHART.champagne}
              caption="vs same period last month"
              delay={0.05}
            />
            <KpiCard
              label="Returning rate"
              value={formatPercent(summary.returningRate, 0)}
              icon={Repeat}
              accent="sage"
              spark={summary.returningSpark}
              sparkColor={CHART.sage}
              caption="2+ visits, of patients seen"
              delay={0.1}
            />
            <KpiCard
              label="Avg visits per patient"
              value={summary.avgVisits.toFixed(1)}
              icon={Activity}
              accent="navy"
              caption="completed consultations"
              delay={0.15}
            />
          </>
        )}
      </div>

      {/* Toolbar */}
      <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchInput value={q} onChange={setQ} placeholder="Search name, phone, email or ID" className="w-full lg:w-[300px]" />
        <div className="scroll-thin -mx-1 max-w-full overflow-x-auto px-1">
          <Segmented<CategoryFilter>
            ariaLabel="Filter by concern category"
            size="sm"
            value={category}
            onChange={setCategory}
            options={[{ value: "all", label: "All", count: categoryCounts.all }, ...CATEGORIES.map((c) => ({ value: c, label: c, count: categoryCounts[c] }))]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          <Select aria-label="Filter by gender" value={gender} onChange={(e) => setGender(e.target.value as "all" | Gender)} className="h-8 w-[136px] text-[13px]">
            <option value="all">All genders</option>
            {GENDERS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </Select>
          <Select aria-label="Sort patients" value={sort} onChange={(e) => setSort(e.target.value as PatientSort)} className="h-8 w-[160px] text-[13px]">
            {SORT_OPTIONS.map((o) => (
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

      {/* Results */}
      <div className="mt-4">
        {loading ? (
          <Card className="overflow-hidden">
            <SkeletonTable rows={9} cols={7} />
          </Card>
        ) : rows.length === 0 ? (
          <Card>
            <EmptyState
              icon={filtered ? SearchX : Users}
              title={filtered ? "No patients match" : "No patients yet"}
              description={filtered ? "Try another name, number or concern category." : "Add your first patient or convert a lead to build the directory."}
              action={
                filtered ? (
                  <Button variant="secondary" size="sm" onClick={resetFilters}>
                    Clear filters
                  </Button>
                ) : (
                  <Button variant="primary" size="sm" icon={UserPlus} onClick={openCreate}>
                    Add patient
                  </Button>
                )
              }
            />
          </Card>
        ) : effectiveView === "table" ? (
          <Card className="overflow-hidden">
            <PatientTable rows={pageRows} selectedId={selected?.id} onOpen={openProfile} />
            <Pagination page={safePage} total={rows.length} onChange={setPage} noun="patients" />
          </Card>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {pageRows.map((r, i) => (
                <PatientCard key={r.patient.id} row={r} index={i} onOpen={openProfile} />
              ))}
            </div>
            <Card className="mt-4 overflow-hidden">
              <Pagination page={safePage} total={rows.length} onChange={setPage} noun="patients" className="border-t-0" />
            </Card>
          </>
        )}
      </div>

      <PatientProfile patient={selected} onClose={() => clear("id")} onEdit={(p) => setEditing(p)} />
      <PatientFormModal
        open={isNew || Boolean(editing)}
        patient={editing ?? undefined}
        onClose={() => {
          setEditing(null);
          const createdId = created.current;
          created.current = null;
          if (createdId) {
            // open the new patient's profile in the same URL update that closes the form
            const next = new URLSearchParams(params);
            next.delete("new");
            next.set("id", createdId);
            setParams(next, { replace: true });
          } else if (isNew) clear("new");
        }}
        onSaved={(p) => {
          if (!editing) created.current = p.id;
        }}
      />
    </>
  );
}

/* ------------------------------------------------------------------ table */

function PatientTable({ rows, selectedId, onOpen }: { rows: PatientRow[]; selectedId?: string; onOpen: (id: string) => void }) {
  return (
    <Table>
      <thead>
        <tr>
          <Th>Patient</Th>
          <Th>Contact</Th>
          <Th>Age · Gender</Th>
          <Th>Primary concern</Th>
          <Th className="text-right">Visits</Th>
          <Th>Last consultation</Th>
          <Th>Next appointment</Th>
          <Th className="text-right">Outstanding</Th>
          <Th>Registered</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const p = r.patient;
          return (
            <Tr
              key={p.id}
              onClick={() => onOpen(p.id)}
              selected={selectedId === p.id}
              tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && onOpen(p.id)}
              aria-label={`Open ${p.name}`}
            >
              <Td>
                <div className="flex min-w-[180px] items-center gap-3">
                  <Avatar name={p.name} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink-900">{p.name}</p>
                    <p className="font-mono text-[11.5px] text-ink-400">{p.id}</p>
                  </div>
                </div>
              </Td>
              <Td>
                <p className="whitespace-nowrap text-ink-800 tabular">{formatPhone(p.phone)}</p>
                <p className="max-w-[190px] truncate text-[12px] text-ink-400">{p.email ?? "—"}</p>
              </Td>
              <Td className="whitespace-nowrap">{ageGender(p)}</Td>
              <Td>
                <div className="flex min-w-[200px] items-center gap-2">
                  <Badge tone={CATEGORY_TONE[r.category]} size="sm">
                    {r.category}
                  </Badge>
                  <span className="truncate text-ink-700">{p.concern}</span>
                </div>
              </Td>
              <Td className="text-right font-medium text-ink-900 tabular">{r.visits}</Td>
              <Td className="whitespace-nowrap">
                {r.lastConsultation ? (
                  <span className="tabular">{formatDate(r.lastConsultation)}</span>
                ) : (
                  <span className="text-ink-400">No visits yet</span>
                )}
              </Td>
              <Td className="whitespace-nowrap">
                {r.next ? (
                  <span className="inline-flex items-center gap-1.5 text-brand-800">
                    <CalendarClock size={13} className="text-brand-600" />
                    <span className="tabular">
                      {formatDateShort(r.next.date)} · {formatTime12(r.next.time)}
                    </span>
                  </span>
                ) : (
                  <span className="text-ink-400">—</span>
                )}
              </Td>
              <Td className={cn("whitespace-nowrap text-right tabular", r.outstanding > 0 ? "font-medium text-rose-600" : "text-ink-400")}>
                {r.outstanding > 0 ? formatINR(r.outstanding) : "—"}
              </Td>
              <Td className="whitespace-nowrap text-ink-500 tabular">{formatDate(p.registeredAt)}</Td>
            </Tr>
          );
        })}
      </tbody>
    </Table>
  );
}

/* ------------------------------------------------------------------ cards */

function PatientCard({ row, index, onOpen }: { row: PatientRow; index: number; onOpen: (id: string) => void }) {
  const p = row.patient;
  const shownTreatments = p.treatments.slice(0, 3);
  const more = p.treatments.length - shownTreatments.length;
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
        <Avatar name={p.name} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-ink-900">{p.name}</p>
          <p className="mt-0.5 truncate text-[12px] text-ink-500">
            <span className="font-mono">{p.id}</span> · {ageGender(p)}
          </p>
        </div>
        {row.outstanding > 0 && (
          <Badge tone="rose" size="sm">
            {formatINR(row.outstanding)} due
          </Badge>
        )}
      </div>

      <div className="mt-4 flex items-center gap-2">
        <Badge tone={CATEGORY_TONE[row.category]} size="sm">
          {row.category}
        </Badge>
        <span className="truncate text-[13px] font-medium text-ink-800">{p.concern}</span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-line ring-1 ring-line">
        <div className="bg-canvas/60 px-3 py-2">
          <p className="text-[11px] text-ink-400">Last visit</p>
          <p className="mt-0.5 truncate text-[12.5px] font-medium text-ink-800 tabular">{row.lastConsultation ? timeAgo(row.lastConsultation) : "—"}</p>
        </div>
        <div className="bg-canvas/60 px-3 py-2">
          <p className="text-[11px] text-ink-400">Visits</p>
          <p className="mt-0.5 text-[12.5px] font-medium text-ink-800 tabular">{row.visits}</p>
        </div>
      </div>

      <div className="mt-4 flex min-h-[24px] flex-wrap gap-1.5">
        {shownTreatments.length ? (
          <>
            {shownTreatments.map((t) => (
              <span key={t} className="inline-flex h-6 max-w-full items-center truncate rounded-full bg-muted px-2 text-[11.5px] text-ink-600">
                {t}
              </span>
            ))}
            {more > 0 && <span className="inline-flex h-6 items-center rounded-full bg-muted px-2 text-[11.5px] font-medium text-ink-500">+{more}</span>}
          </>
        ) : (
          <span className="text-[11.5px] text-ink-400">No previous treatments</span>
        )}
      </div>

      {row.next && (
        <p className="mt-4 flex items-center gap-1.5 border-t border-line pt-3 text-[12px] text-brand-800">
          <CalendarClock size={13} className="text-brand-600" />
          Next: {formatDateShort(row.next.date)} · {formatTime12(row.next.time)}
        </p>
      )}
    </motion.button>
  );
}
