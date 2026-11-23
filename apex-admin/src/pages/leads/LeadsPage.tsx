import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Download, Globe, Inbox, Plus, SearchX } from "lucide-react";
import { LEAD_STATUSES, type Lead, type LeadStatus, type NewAppointment } from "@/types";
import { useData } from "@/data/store";
import { AppointmentFormModal } from "@/features/appointments/AppointmentFormModal";
import { Button, Card, ConfirmDialog, EmptyState, PageHeader, Skeleton, SkeletonTable, useToast } from "@/components/ui";
import { useDebounced, useMediaQuery, usePersistentState, useSimulatedLoading } from "@/lib/hooks";
import { toISODate } from "@/lib/utils";
import { BulkBar } from "./BulkBar";
import { LeadDetailPanel } from "./LeadDetailPanel";
import { LeadFilters } from "./LeadFilters";
import { LeadFormModal } from "./LeadFormModal";
import { LeadsKanban } from "./LeadsKanban";
import { LeadsCardList, LeadsTable, PAGE_SIZE } from "./LeadsTable";
import { PipelineStrip, PipelineStripSkeleton } from "./PipelineStrip";
import {
  EMPTY_FILTERS,
  activeFilterCount,
  exportLeadsCSV,
  filterLeads,
  sortLeads,
  type LeadActions,
  type LeadFilterState,
  type SortKey,
  type ViewMode,
} from "./leadUtils";

interface Overlay<T> {
  open: boolean;
  value?: T;
}

export default function LeadsPage() {
  const { db, syncWebsiteLeads, setLeadStatus, convertLead, deleteLead } = useData();
  const toast = useToast();
  const navigate = useNavigate();
  const loading = useSimulatedLoading();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const clinicName = db.settings.clinicName || "APEX Speciality Clinic";

  /* ---------------------------------------------------------- URL state */
  const [params, setParams] = useSearchParams();
  const urlId = params.get("id");
  const isNew = params.get("new") === "1";
  const setParam = useCallback(
    (key: string, value: string | null) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value === null) next.delete(key);
          else next.set(key, value);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  /* ------------------------------------------------------- list state */
  const [view, setView] = usePersistentState<ViewMode>("apex.crm.leads.view", "table");
  const [search, setSearch] = useState("");
  const query = useDebounced(search, 200);
  const [filters, setFilters] = useState<LeadFilterState>(EMPTY_FILTERS);
  const [sort, setSort] = useState<SortKey>("newest");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [syncing, setSyncing] = useState(false);

  /* ---------------------------------------------------------- overlays */
  const [form, setForm] = useState<Overlay<Lead>>({ open: false });
  const [schedule, setSchedule] = useState<Overlay<Lead>>({ open: false });
  const [convertDlg, setConvertDlg] = useState<Overlay<Lead>>({ open: false });
  const [deleteDlg, setDeleteDlg] = useState<Overlay<Lead[]>>({ open: false });

  /* ------------------------------------------------------ derived list */
  const filtered = useMemo(() => sortLeads(filterLeads(db.leads, filters, query), sort), [db.leads, filters, query, sort]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const selectedLeads = useMemo(() => filtered.filter((l) => selected.has(l.id)), [filtered, selected]);
  const boardColumns = filters.statuses.length ? LEAD_STATUSES.filter((s) => filters.statuses.includes(s)) : LEAD_STATUSES;
  const anyFilter = activeFilterCount(filters) > 0 || query.trim() !== "";

  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [filters, query, sort, view]);

  /* --------------------------------------------------- detail panel */
  const urlLead = urlId ? db.leads.find((l) => l.id === urlId) : undefined;
  const lastPanelLead = useRef<Lead | undefined>(undefined);
  if (urlLead) lastPanelLead.current = urlLead;
  const panelLead = urlLead ?? lastPanelLead.current;

  const missingHandled = useRef<string | null>(null);
  useEffect(() => {
    if (loading || !urlId || urlLead || missingHandled.current === urlId) return;
    missingHandled.current = urlId;
    toast({ tone: "error", title: "Lead not found", description: `${urlId} may have been deleted.` });
    setParam("id", null);
  }, [loading, urlId, urlLead, toast, setParam]);

  /* ----------------------------------------------------- ?new=1 modal */
  useEffect(() => {
    if (isNew) setForm({ open: true, value: undefined });
  }, [isNew]);
  const closeForm = () => {
    setForm((f) => ({ ...f, open: false }));
    if (isNew) setParam("new", null);
  };

  /* ---------------------------------------------------------- actions */
  const convertNow = useCallback(
    (lead: Lead) => {
      const res = convertLead(lead.id);
      if (!res.ok) {
        toast({ tone: "error", title: res.error });
        return;
      }
      const patient = res.value;
      toast({
        title: `${lead.name} is now a patient`,
        description: `Lead marked Converted · ${patient.id}`,
        action: { label: "View patient", onClick: () => navigate(`/patients?id=${patient.id}`) },
      });
    },
    [convertLead, toast, navigate],
  );

  const actions = useMemo<LeadActions>(
    () => ({
      open: (id) => setParam("id", id),
      edit: (lead) => setForm({ open: true, value: lead }),
      schedule: (lead) => setSchedule({ open: true, value: lead }),
      convert: (lead) => {
        if (lead.patientId) navigate(`/patients?id=${lead.patientId}`);
        else setConvertDlg({ open: true, value: lead });
      },
      changeStatus: (lead, status, opts) => {
        if (status === lead.status) return;
        if (status === "Converted") {
          if (opts?.confirmConvert) setConvertDlg({ open: true, value: lead });
          else convertNow(lead);
          return;
        }
        setLeadStatus(lead.id, status);
        toast({ title: `Moved to ${status}`, description: `${lead.name} · ${lead.id}` });
      },
      remove: (leads) => {
        if (leads.length) setDeleteDlg({ open: true, value: leads });
      },
      viewPatient: (patientId) => navigate(`/patients?id=${patientId}`),
    }),
    [setParam, navigate, convertNow, setLeadStatus, toast],
  );

  const runSync = () => {
    setSyncing(true);
    window.setTimeout(() => {
      const n = syncWebsiteLeads();
      setSyncing(false);
      if (n > 0) {
        toast({
          title: `${n} new website ${n === 1 ? "enquiry" : "enquiries"} imported`,
          description: "Added to the pipeline as New leads.",
          action: {
            label: "Show",
            onClick: () => {
              setSearch("");
              setSort("newest");
              setFilters({ ...EMPTY_FILTERS, sources: ["Website"] });
            },
          },
        });
      } else {
        toast({ tone: "info", title: "Everything is up to date", description: "No new enquiries on the website." });
      }
    }, 600);
  };

  const runExport = () => {
    exportLeadsCSV(filtered);
    toast({ title: `Exported ${filtered.length} ${filtered.length === 1 ? "lead" : "leads"}`, description: `apex-leads-${toISODate(new Date())}.csv` });
  };

  const clearAll = () => {
    setFilters(EMPTY_FILTERS);
    setSearch("");
  };

  /* ------------------------------------------------------------- bulk */
  const togglePage = (select: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const l of pageRows) {
        if (select) next.add(l.id);
        else next.delete(l.id);
      }
      return next;
    });

  const bulkMarkContacted = () => {
    const eligible = selectedLeads.filter((l) => l.status === "New" || l.status === "Follow-up" || l.status === "Lost");
    const skipped = selectedLeads.length - eligible.length;
    for (const l of eligible) setLeadStatus(l.id, "Contacted");
    setSelected(new Set());
    toast({
      tone: eligible.length ? "success" : "info",
      title: eligible.length ? `${eligible.length} ${eligible.length === 1 ? "lead" : "leads"} marked contacted` : "Nothing to update",
      description: skipped ? `${skipped} already contacted, booked or converted ${skipped === 1 ? "was" : "were"} left as is.` : undefined,
    });
  };

  const bulkStatus = (status: LeadStatus) => {
    const targets = selectedLeads.filter((l) => l.status !== status);
    let failed = 0;
    for (const l of targets) {
      if (status === "Converted") {
        if (!convertLead(l.id).ok) failed++;
      } else setLeadStatus(l.id, status);
    }
    setSelected(new Set());
    const done = targets.length - failed;
    toast({
      tone: failed && !done ? "error" : "success",
      title: done ? `${done} ${done === 1 ? "lead" : "leads"} moved to ${status}` : targets.length ? "Couldn't update the selected leads" : `Already ${status}`,
      description: failed ? `${failed} could not be converted.` : undefined,
    });
  };

  const confirmDelete = () => {
    const leads = deleteDlg.value ?? [];
    for (const l of leads) deleteLead(l.id);
    if (urlId && leads.some((l) => l.id === urlId)) setParam("id", null);
    setSelected((prev) => {
      const next = new Set(prev);
      for (const l of leads) next.delete(l.id);
      return next;
    });
    toast({
      title: leads.length === 1 ? "Lead deleted" : `${leads.length} leads deleted`,
      description: leads.length === 1 ? `${leads[0].name} · ${leads[0].id}` : undefined,
    });
  };

  /* ---------------------------------------------------- schedule prefill */
  const scheduleLead = schedule.value;
  const scheduleInitial = useMemo<Partial<NewAppointment> | undefined>(() => {
    if (!scheduleLead) return undefined;
    const today = toISODate(new Date());
    return {
      leadId: scheduleLead.id,
      patientId: scheduleLead.patientId,
      patientName: scheduleLead.name,
      phone: scheduleLead.phone,
      treatment: scheduleLead.concern,
      type: "First Consultation",
      date: scheduleLead.preferredDate && scheduleLead.preferredDate >= today ? scheduleLead.preferredDate : undefined,
    };
  }, [scheduleLead]);

  /* ------------------------------------------------------------ render */
  const deleteTargets = deleteDlg.value ?? [];
  const convertTarget = convertDlg.value;

  return (
    <>
      <PageHeader
        title="Leads"
        description="Website enquiries and manual leads in one pipeline."
        actions={
          <>
            <Button variant="ghost" icon={Globe} loading={syncing} onClick={runSync}>
              Sync website
            </Button>
            <Button variant="secondary" icon={Download} onClick={runExport} disabled={loading || filtered.length === 0}>
              Export
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => setForm({ open: true, value: undefined })}>
              Add lead
            </Button>
          </>
        }
      />

      {loading ? (
        <LoadingState />
      ) : db.leads.length === 0 ? (
        <Card>
          <EmptyState
            icon={Inbox}
            title="No leads yet"
            description="Website enquiries appear here after a sync. You can also add walk-in, phone or social enquiries by hand."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button variant="secondary" icon={Globe} loading={syncing} onClick={runSync}>
                  Sync website
                </Button>
                <Button variant="primary" icon={Plus} onClick={() => setForm({ open: true, value: undefined })}>
                  Add lead
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <>
          <PipelineStrip
            leads={db.leads}
            statuses={filters.statuses}
            sources={filters.sources}
            onStatus={(s) => setFilters((f) => ({ ...f, statuses: f.statuses.length === 1 && f.statuses[0] === s ? [] : [s] }))}
            onSources={(sources) => setFilters((f) => ({ ...f, sources }))}
          />
          <LeadFilters
            leads={db.leads}
            search={search}
            onSearch={setSearch}
            filters={filters}
            onFilters={setFilters}
            sort={sort}
            onSort={setSort}
            view={view}
            onView={setView}
          />

          {filtered.length === 0 ? (
            <Card>
              <EmptyState
                icon={SearchX}
                title="No leads match"
                description={
                  query.trim()
                    ? `Nothing matches “${query.trim()}” with the current filters. Try a phone number, lead ID or another spelling.`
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
          ) : view === "board" ? (
            <LeadsKanban leads={filtered} columns={boardColumns} actions={actions} />
          ) : isMobile ? (
            <LeadsCardList rows={pageRows} total={filtered.length} page={safePage} onPage={setPage} actions={actions} clinicName={clinicName} />
          ) : (
            <LeadsTable
              rows={pageRows}
              total={filtered.length}
              page={safePage}
              onPage={setPage}
              actions={actions}
              clinicName={clinicName}
              selected={selected}
              onToggle={(id) =>
                setSelected((prev) => {
                  const next = new Set(prev);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                })
              }
              onTogglePage={togglePage}
            />
          )}
        </>
      )}

      <BulkBar
        count={view === "table" && !isMobile ? selectedLeads.length : 0}
        matching={filtered.length}
        onSelectAllMatching={() => setSelected(new Set(filtered.map((l) => l.id)))}
        onClear={() => setSelected(new Set())}
        onMarkContacted={bulkMarkContacted}
        onStatus={bulkStatus}
        onDelete={() => actions.remove(selectedLeads)}
      />

      <LeadDetailPanel lead={panelLead} open={Boolean(urlLead)} onClose={() => setParam("id", null)} actions={actions} clinicName={clinicName} />

      <LeadFormModal
        open={form.open}
        lead={form.value}
        onClose={closeForm}
        onSaved={(lead, created) =>
          toast(
            created
              ? { title: `Lead added · ${lead.id}`, description: lead.name, action: { label: "View", onClick: () => actions.open(lead.id) } }
              : { title: "Lead updated", description: `${lead.name} · ${lead.id}` },
          )
        }
      />

      <AppointmentFormModal open={schedule.open} onClose={() => setSchedule((s) => ({ ...s, open: false }))} initial={scheduleInitial} />

      <ConfirmDialog
        open={convertDlg.open}
        onClose={() => setConvertDlg((d) => ({ ...d, open: false }))}
        onConfirm={() => convertTarget && convertNow(convertTarget)}
        title={convertTarget ? `Convert ${convertTarget.name} to a patient?` : "Convert to patient?"}
        description="This creates a patient record (or links the existing one with the same phone number) and marks the lead as Converted."
        confirmLabel="Convert to patient"
      />

      <ConfirmDialog
        open={deleteDlg.open}
        onClose={() => setDeleteDlg((d) => ({ ...d, open: false }))}
        onConfirm={confirmDelete}
        danger
        title={deleteTargets.length === 1 ? `Delete ${deleteTargets[0].name}?` : `Delete ${deleteTargets.length} leads?`}
        description={`This permanently removes ${deleteTargets.length === 1 ? "the lead and its activity history" : "these leads and their activity history"}. Patients and appointments already created are kept. This can't be undone.`}
        confirmLabel={deleteTargets.length === 1 ? "Delete lead" : `Delete ${deleteTargets.length} leads`}
      />
    </>
  );
}

function LoadingState() {
  return (
    <>
      <PipelineStripSkeleton />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <Skeleton className="h-9 w-full lg:w-[340px]" />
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
