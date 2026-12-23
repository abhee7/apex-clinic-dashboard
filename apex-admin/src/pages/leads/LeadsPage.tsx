import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Download, Inbox, Plus, SearchX } from "lucide-react";
import type { LeadRow, LeadSource, LeadStatus } from "@/data/db";
import {
  EMPTY_LEAD_FILTERS,
  fetchLeadsForExport,
  LEAD_STATUSES,
  useConvertLead,
  useDeleteLead,
  useLead as useLeadDetailProbe,
  useLeadList,
  useLeadStats,
  useUpdateLead,
  type FollowUpFilter,
  type LeadFilters as Filters,
  type LeadSort,
} from "@/data/api/leads";
import { isDuplicatePhone, useClinicSettings, useServices, useStaffDirectory } from "@/data/api/appointments";
import { useRealtimeInvalidate } from "@/data/api/common";
import { logExport } from "@/data/api/security";
import { useAuth } from "@/auth";
import { can } from "@/lib/permissions";
import { errorMessage } from "@/lib/supabase";
import { Button, Card, ConfirmDialog, EmptyState, PageHeader, PAGE_SIZE, Skeleton, SkeletonTable, useToast } from "@/components/ui";
import { useDebounced, useDeepLink, useMediaQuery, usePersistentState } from "@/lib/hooks";
import { AppointmentFormModal } from "@/features/appointments/AppointmentFormModal";
import { DuplicatePatientDialog } from "@/features/appointments/DuplicatePatientDialog";
import { ReasonDialog } from "@/features/appointments/bits";
import { istToday } from "@/features/appointments/schedule";
import { LeadDetailPanel } from "./LeadDetailPanel";
import { LeadFilters, activeFilterCount } from "./LeadFilters";
import { LeadFormModal } from "./LeadFormModal";
import { LeadsKanban } from "./LeadsKanban";
import { LeadsCardList, LeadsTable } from "./LeadsTable";
import { PipelineStrip, PipelineStripSkeleton } from "./PipelineStrip";
import type { LeadActions } from "./LeadBits";
import { LEAD_STATUS_LABEL, LOST_REASONS, exportLeadsCSV, isPendingRequest, statusAllowedFor, type ViewMode } from "./leadUtils";

const BOARD_LIMIT = 300;

function initialFilters(params: URLSearchParams): Filters {
  const f: Filters = { ...EMPTY_LEAD_FILTERS };
  const status = params.get("status");
  if (status && (LEAD_STATUSES as readonly string[]).includes(status)) f.statuses = [status as LeadStatus];
  const fu = params.get("followup");
  if (fu === "due" || fu === "overdue" || fu === "today" || fu === "upcoming") f.followUp = fu;
  const source = params.get("source");
  if (source) f.sources = [source as LeadSource];
  return f;
}

export default function LeadsPage() {
  const { staff, role } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const canWrite = can(role, "lead.write");
  const canExport = can(role, "lead.export");
  const isAdmin = role === "owner" || role === "admin";
  const today = istToday();

  const staffDir = useStaffDirectory();
  const servicesQ = useServices();
  const settings = useClinicSettings();
  const staffList = useMemo(() => staffDir.data ?? [], [staffDir.data]);
  const services = useMemo(() => servicesQ.data ?? [], [servicesQ.data]);
  const clinicName = settings.data?.name || "our clinic";

  /* ---------------------------------------------------------- URL state */
  const { params, id: urlId, isNew, set: setParam, clear } = useDeepLink();

  /* ------------------------------------------------------- list state */
  const [view, setView] = usePersistentState<ViewMode>("apex.leads.view", "table");
  const [search, setSearch] = useState("");
  const query = useDebounced(search, 250);
  const [filters, setFilters] = useState<Filters>(() => initialFilters(params));
  const [sort, setSort] = useState<LeadSort>("newest");
  const [page, setPage] = useState(1);
  const board = view === "board";
  const pageSize = board ? BOARD_LIMIT : PAGE_SIZE;

  // ?status= / ?followup= arriving later (e.g. from the sidebar while already on the page)
  const statusParam = params.get("status");
  const followParam = params.get("followup");
  useEffect(() => {
    if (statusParam || followParam) {
      setFilters(initialFilters(params));
      clear("status", "followup", "source");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusParam, followParam]);

  useEffect(() => setPage(1), [filters, query, sort, view]);

  const list = useLeadList({ filters, search: query, sort, page, pageSize, me: staff?.id });
  const stats = useLeadStats();
  useRealtimeInvalidate("leads", [["leads"], ["shell"]]);
  useRealtimeInvalidate("lead_activities", [["leads", "activities"]]);

  const rows = list.data?.rows ?? [];
  const total = list.data?.count ?? 0;
  const anyFilter = activeFilterCount(filters) > 0 || query.trim() !== "";
  const boardColumns = filters.statuses.length ? LEAD_STATUSES.filter((s) => filters.statuses.includes(s)) : LEAD_STATUSES;

  // clamp the page when the result set shrinks
  useEffect(() => {
    if (list.data && page > 1 && (page - 1) * pageSize >= total) setPage(Math.max(1, Math.ceil(total / pageSize)));
  }, [list.data, page, pageSize, total]);

  /* ---------------------------------------------------------- overlays */
  const [form, setForm] = useState<{ open: boolean; lead?: LeadRow | null }>({ open: false });
  const [booking, setBooking] = useState<{ open: boolean; leadId?: string }>({ open: false });
  const [convertDlg, setConvertDlg] = useState<LeadRow | null>(null);
  const [dupLead, setDupLead] = useState<LeadRow | null>(null);
  const [lostDlg, setLostDlg] = useState<LeadRow | null>(null);
  const [deleteDlg, setDeleteDlg] = useState<LeadRow | null>(null);

  useEffect(() => {
    if (isNew && canWrite) setForm({ open: true, lead: null });
  }, [isNew, canWrite]);
  const closeForm = () => {
    setForm((f) => ({ ...f, open: false }));
    if (isNew) setParam("new", null);
  };

  /* ---------------------------------------------------------- actions */
  const update = useUpdateLead();
  const convert = useConvertLead();
  const del = useDeleteLead();

  const runConvert = useCallback(
    (lead: LeadRow, choice?: { patientId?: string | null; createNew?: boolean }) =>
      convert.mutate(
        { leadId: lead.id, patientId: choice?.patientId ?? null, createNew: choice?.createNew ?? false },
        {
          onSuccess: (patientId) => {
            setDupLead(null);
            toast({
              title: `${lead.full_name} is now a patient`,
              description: choice?.patientId ? "Linked to the existing patient record." : "Lead marked converted.",
              action: { label: "View patient", onClick: () => navigate(`/patients?id=${patientId}`) },
            });
          },
          onError: (e) => {
            if (isDuplicatePhone(e)) setDupLead(lead);
            else toast({ tone: "error", title: errorMessage(e) });
          },
        },
      ),
    [convert, toast, navigate],
  );

  const setStatus = useCallback(
    (lead: LeadRow, status: LeadStatus, lostReason?: string) =>
      update.mutate(
        { id: lead.id, patch: status === "lost" ? { status, lost_reason: lostReason ?? "" } : { status } },
        {
          onSuccess: () => toast({ title: `Moved to ${LEAD_STATUS_LABEL[status]}`, description: `${lead.full_name} · ${lead.lead_no}` }),
          onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
        },
      ),
    [update, toast],
  );

  const schedule = useCallback(
    (lead: LeadRow) => {
      // Requests (website or phone) go through the review flow; they're never confirmed blindly.
      // Questions have no requested slot: they are booked directly.
      if (isPendingRequest(lead)) navigate(`/appointments?request=${lead.id}`);
      else setBooking({ open: true, leadId: lead.id });
    },
    [navigate],
  );

  const actions = useMemo<LeadActions>(
    () => ({
      canWrite,
      isAdmin,
      open: (id) => setParam("id", id),
      edit: (lead) => setForm({ open: true, lead }),
      schedule,
      convert: (lead) => {
        if (lead.patient_id && lead.status === "converted") navigate(`/patients?id=${lead.patient_id}`);
        else setConvertDlg(lead);
      },
      changeStatus: (lead, status) => {
        if (status === lead.status) return;
        if (lead.status === "converted") {
          toast({ tone: "info", title: "Converted leads stay converted", description: "Open the patient record to continue." });
          return;
        }
        if (!statusAllowedFor(lead, status)) {
          toast({ tone: "info", title: "Questions are booked directly", description: "Use Schedule to book an appointment for this enquiry." });
          return;
        }
        if (status === "converted") setConvertDlg(lead);
        else if (status === "appointment_scheduled") schedule(lead);
        else if (status === "lost") setLostDlg(lead);
        else setStatus(lead, status);
      },
      archive: (lead, archived) =>
        update.mutate(
          { id: lead.id, patch: { archived_at: archived ? new Date().toISOString() : null } },
          {
            onSuccess: () =>
              toast({
                title: archived ? "Lead archived" : "Lead restored",
                description: lead.full_name,
                action: archived ? { label: "Undo", onClick: () => update.mutate({ id: lead.id, patch: { archived_at: null } }) } : undefined,
              }),
            onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
          },
        ),
      remove: (lead) => setDeleteDlg(lead),
      viewPatient: (patientId) => navigate(`/patients?id=${patientId}`),
    }),
    [canWrite, isAdmin, setParam, schedule, navigate, toast, setStatus, update],
  );

  const [exporting, setExporting] = useState(false);
  const runExport = async () => {
    if (!canExport) return;
    setExporting(true);
    try {
      const all = await fetchLeadsForExport({ filters, search: query, sort, me: staff?.id });
      // Logged before the file is produced (filter keys only; the search text is never sent).
      await logExport("leads", all.length, { ...filters, sort, searched: query.trim() !== "" });
      const name = exportLeadsCSV(all, services, staffList);
      toast({ title: `Exported ${all.length} ${all.length === 1 ? "lead" : "leads"}`, description: name });
    } catch (e) {
      toast({ tone: "error", title: errorMessage(e) });
    } finally {
      setExporting(false);
    }
  };

  const clearAll = () => {
    setFilters(EMPTY_LEAD_FILTERS);
    setSearch("");
  };

  /* ------------------------------------------------------------ render */
  const firstLoad = list.isLoading || stats.isLoading;
  const empty = !firstLoad && stats.data && stats.data.total === 0 && !anyFilter && !filters.archived;

  return (
    <>
      <PageHeader
        title="Leads & enquiries"
        description="Website enquiries and phone, walk-in and social leads in one pipeline."
        actions={
          <>
            {canExport && (
              <Button variant="secondary" icon={Download} onClick={runExport} loading={exporting} disabled={firstLoad || total === 0}>
                Export
              </Button>
            )}
            {canWrite && (
              <Button variant="primary" icon={Plus} onClick={() => setForm({ open: true, lead: null })}>
                Add lead
              </Button>
            )}
          </>
        }
      />

      {list.isError && !list.data ? (
        <Card>
          <EmptyState
            icon={AlertTriangle}
            title="Couldn't load leads"
            description={errorMessage(list.error)}
            action={
              <Button variant="secondary" onClick={() => void list.refetch()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : firstLoad ? (
        <LoadingState />
      ) : empty ? (
        <Card>
          <EmptyState
            icon={Inbox}
            title="No leads yet"
            description="Website enquiries appear here automatically. You can also add walk-in, phone or social enquiries by hand."
            action={
              canWrite ? (
                <Button variant="primary" icon={Plus} onClick={() => setForm({ open: true, lead: null })}>
                  Add lead
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <>
          {stats.data ? (
            <PipelineStrip
              stats={stats.data}
              statuses={filters.statuses}
              sources={filters.sources}
              followUp={filters.followUp}
              onStatus={(s) => setFilters((f) => ({ ...f, statuses: f.statuses.length === 1 && f.statuses[0] === s ? [] : [s] }))}
              onSources={(sources) => setFilters((f) => ({ ...f, sources }))}
              onFollowUp={(followUp: FollowUpFilter) => setFilters((f) => ({ ...f, followUp }))}
            />
          ) : (
            <PipelineStripSkeleton />
          )}
          <LeadFilters
            search={search}
            onSearch={setSearch}
            filters={filters}
            onFilters={setFilters}
            sort={sort}
            onSort={setSort}
            view={view}
            onView={setView}
            staff={staffList}
            services={services}
          />

          {total === 0 ? (
            <Card>
              <EmptyState
                icon={SearchX}
                title="No leads match"
                description={
                  query.trim()
                    ? `Nothing matches “${query.trim()}” with the current filters. Try a phone number, LD- number or another spelling.`
                    : "No leads match these filters. Widen the date range or clear a filter."
                }
                action={
                  anyFilter ? (
                    <Button variant="secondary" onClick={clearAll}>
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            </Card>
          ) : board ? (
            <>
              {total > BOARD_LIMIT && (
                <p className="mb-3 text-[12.5px] text-ink-500">
                  Showing the first {BOARD_LIMIT} of {total} matching leads. Narrow the filters or use the table to see the rest.
                </p>
              )}
              <LeadsKanban leads={rows} columns={boardColumns} actions={actions} services={services} today={today} />
            </>
          ) : isMobile ? (
            <LeadsCardList
              rows={rows}
              total={total}
              page={page}
              pageSize={pageSize}
              onPage={setPage}
              actions={actions}
              clinicName={clinicName}
              services={services}
              staff={staffList}
              today={today}
            />
          ) : (
            <LeadsTable
              rows={rows}
              total={total}
              page={page}
              pageSize={pageSize}
              onPage={setPage}
              actions={actions}
              clinicName={clinicName}
              services={services}
              staff={staffList}
              today={today}
            />
          )}
        </>
      )}

      <LeadDetailPanel
        leadId={urlId}
        onClose={() => setParam("id", null)}
        actions={actions}
        clinicName={clinicName}
        services={services}
        staff={staffList}
        role={role}
        today={today}
      />
      <MissingLeadGuard id={urlId} onMissing={() => setParam("id", null)} />

      <LeadFormModal
        open={form.open}
        lead={form.lead}
        onClose={closeForm}
        services={services}
        staff={staffList}
        onSaved={(lead, created) =>
          toast(
            created
              ? { title: `Lead added · ${lead.lead_no}`, description: lead.full_name, action: { label: "View", onClick: () => actions.open(lead.id) } }
              : { title: "Lead updated", description: `${lead.full_name} · ${lead.lead_no}` },
          )
        }
      />

      <AppointmentFormModal open={booking.open} onClose={() => setBooking((b) => ({ ...b, open: false }))} initial={{ leadId: booking.leadId ?? null }} />

      <ConfirmDialog
        open={!!convertDlg}
        onClose={() => setConvertDlg(null)}
        onConfirm={() => convertDlg && runConvert(convertDlg)}
        title={convertDlg ? `Convert ${convertDlg.full_name} to a patient?` : "Convert to patient?"}
        description="This creates a patient record (or links the existing one with the same name and phone) and marks the lead converted."
        confirmLabel="Convert to patient"
      />

      <DuplicatePatientDialog
        open={!!dupLead}
        phone={dupLead?.phone_e164 ?? null}
        name={dupLead?.full_name ?? ""}
        pending={convert.isPending}
        onClose={() => setDupLead(null)}
        onChoose={(pid) => dupLead && runConvert(dupLead, pid ? { patientId: pid } : { createNew: true })}
      />

      <ReasonDialog
        open={!!lostDlg}
        onClose={() => setLostDlg(null)}
        title={lostDlg ? `Mark ${lostDlg.full_name} as lost?` : "Mark as lost"}
        description="The reason is kept on the lead and in the lost-reasons report."
        label="Reason"
        confirmLabel="Mark lost"
        suggestions={LOST_REASONS}
        pending={update.isPending}
        onSubmit={(reason) => {
          if (lostDlg) setStatus(lostDlg, "lost", reason);
          setLostDlg(null);
        }}
      />

      <ConfirmDialog
        open={!!deleteDlg}
        onClose={() => setDeleteDlg(null)}
        danger
        title={deleteDlg ? `Delete ${deleteDlg.full_name} permanently?` : "Delete lead?"}
        description="This permanently removes the lead and its contact history. Patients and appointments already created are kept. Archiving is usually better. This can't be undone."
        confirmLabel="Delete permanently"
        onConfirm={() =>
          deleteDlg &&
          del.mutate(deleteDlg.id, {
            onSuccess: () => {
              if (urlId === deleteDlg.id) setParam("id", null);
              toast({ title: "Lead deleted", description: deleteDlg.full_name });
            },
            onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
          })
        }
      />
    </>
  );
}

/** Closes ?id= links to leads that don't exist (deleted or no access). */
function MissingLeadGuard({ id, onMissing }: { id: string | null; onMissing: () => void }) {
  const toast = useToast();
  const handled = useRef<string | null>(null);
  const q = useLeadDetailProbe(id);
  useEffect(() => {
    if (!id || q.isLoading || q.data || handled.current === id) return;
    handled.current = id;
    toast({ tone: "error", title: "Lead not found", description: "It may have been deleted." });
    onMissing();
  }, [id, q.isLoading, q.data, toast, onMissing]);
  return null;
}

function LoadingState() {
  return (
    <>
      <PipelineStripSkeleton />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <Skeleton className="h-9 w-full lg:w-[320px]" />
        <div className="flex gap-2">
          {["w-[74px]", "w-[78px]", "w-[90px]", "w-[84px]"].map((w) => (
            <Skeleton key={w} className={`h-8 ${w}`} />
          ))}
        </div>
      </div>
      <Card className="overflow-hidden">
        <SkeletonTable rows={9} cols={7} />
      </Card>
    </>
  );
}
