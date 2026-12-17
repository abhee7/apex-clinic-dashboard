import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarPlus, CalendarSearch, FilterX } from "lucide-react";
import type { Appointment, ID, NewAppointment } from "@/types";
import { useData } from "@/data/store";
import { appointmentById, leadById, patientById } from "@/data/selectors";
import { Button, Card, ConfirmDialog, EmptyState, PageHeader, Skeleton, useToast } from "@/components/ui";
import { useDeepLink, useMediaQuery, usePersistentState, useSimulatedLoading } from "@/lib/hooks";
import { formatWeekday } from "@/lib/utils";
import { AppointmentFormModal } from "@/features/appointments/AppointmentFormModal";
import {
  CALENDAR_VIEWS,
  formatRangeTitle,
  formatTimeRange,
  monthGridDates,
  rangeKey,
  shiftCursor,
  weekDates,
  type CalendarView,
} from "@/features/appointments/schedule";
import { AgendaView } from "./AgendaView";
import { AppointmentDetails } from "./AppointmentDetails";
import { CalendarRail } from "./CalendarRail";
import { CalendarToolbar, matchesStatus, type StatusFilter } from "./CalendarToolbar";
import { DayView, MonthView, WeekView, nextMonday } from "./CalendarViews";
import type { MoveTarget } from "./TimeGrid";
import { isValidISODate, todayISO } from "@/lib/dates";

const MOBILE_QUERY = "(max-width: 767px)";

interface ModalState {
  open: boolean;
  appointment?: Appointment;
  initial?: Partial<NewAppointment>;
}

export default function AppointmentsPage() {
  const api = useData();
  const apiRef = useRef(api);
  apiRef.current = api;
  const { db } = api;
  const toast = useToast();
  const loading = useSimulatedLoading();
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const wide = useMediaQuery("(min-width: 1536px)");
  const hourPx = wide ? 72 : 64;
  const { params, clear } = useDeepLink();

  const [storedView, setView] = usePersistentState<CalendarView>(
    "apex.crm.appointments.view",
    typeof window !== "undefined" && window.matchMedia(MOBILE_QUERY).matches ? "list" : "week",
  );
  const view: CalendarView = CALENDAR_VIEWS.includes(storedView) ? storedView : "week";
  const [hidden, setHidden] = usePersistentState<ID[]>("apex.crm.appointments.hiddenDerms", []);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [cursor, setCursor] = useState(todayISO);
  const [dir, setDir] = useState(0);
  const [selectedId, setSelectedId] = useState<ID | null>(null);
  const [modal, setModal] = useState<ModalState>({ open: false });
  const [toDelete, setToDelete] = useState<Appointment | null>(null);

  const today = todayISO();
  const derms = db.dermatologists;
  const visibleDerms = useMemo(() => derms.filter((d) => !hidden.includes(d.id)), [derms, hidden]);

  /* -------------------------------------------------------- filtering */
  const visible = useMemo(
    () => db.appointments.filter((a) => !hidden.includes(a.dermatologistId) && matchesStatus(a.status, statusFilter)),
    [db.appointments, hidden, statusFilter],
  );
  const rangeDates = useMemo(
    () => (view === "month" ? monthGridDates(cursor) : view === "day" ? [cursor] : weekDates(cursor)),
    [view, cursor],
  );
  const { inRange, totalInRange, counts } = useMemo(() => {
    const set = new Set(rangeDates);
    const counts = new Map<ID, number>();
    let total = 0;
    const list: Appointment[] = [];
    for (const a of db.appointments) {
      if (!set.has(a.date)) continue;
      total++;
      if (matchesStatus(a.status, statusFilter)) counts.set(a.dermatologistId, (counts.get(a.dermatologistId) ?? 0) + 1);
    }
    for (const a of visible) if (set.has(a.date)) list.push(a);
    return { inRange: list, totalInRange: total, counts };
  }, [rangeDates, db.appointments, visible, statusFilter]);

  /* ------------------------------------------------------- navigation */
  const go = useCallback(
    (d: 1 | -1) => {
      setDir(d);
      setCursor((c) => shiftCursor(view, c, d));
    },
    [view],
  );
  const goToday = useCallback(() => {
    setDir(cursor < today ? 1 : -1);
    setCursor(today);
  }, [cursor, today]);
  const changeView = useCallback(
    (v: CalendarView) => {
      setDir(0);
      setView(v);
    },
    [setView],
  );
  const openDay = (date: string) => {
    setDir(0);
    setCursor(date);
    setView("day");
  };
  const isCurrent = rangeKey(view, cursor) === rangeKey(view, today);

  /* ------------------------------------------------------------ modal */
  const openNew = useCallback((initial?: Partial<NewAppointment>) => setModal({ open: true, initial: initial ?? {} }), []);
  const closeModal = () => {
    setModal((m) => ({ ...m, open: false }));
    if (params.get("new")) clear("new", "leadId", "patientId", "date");
  };
  const closeDetails = () => {
    setSelectedId(null);
    if (params.get("id")) clear("id", "date");
  };

  /* --------------------------------------------- move (drag / quick) */
  const moveAppointment = useCallback(
    (a: Appointment, to: MoveTarget): boolean => {
      const prev = { date: a.date, time: a.time, dermatologistId: a.dermatologistId };
      const res = apiRef.current.updateAppointment(a.id, to);
      if (!res.ok) {
        toast({ tone: "error", title: res.error });
        return false;
      }
      const dermChanged = to.dermatologistId !== a.dermatologistId;
      const derm = apiRef.current.db.dermatologists.find((d) => d.id === to.dermatologistId);
      toast({
        title: `Moved ${a.patientName}`,
        description: `${formatWeekday(to.date)} · ${formatTimeRange(to.time, a.duration)}${dermChanged && derm ? ` with ${derm.name}` : ""}`,
        duration: 6500,
        action: {
          label: "Undo",
          onClick: () => {
            const r = apiRef.current.updateAppointment(a.id, prev);
            toast(r.ok ? { tone: "info", title: "Move undone", description: `Back to ${formatWeekday(prev.date)} · ${formatTimeRange(prev.time, a.duration)}` } : { tone: "error", title: r.error });
          },
        },
      });
      return true;
    },
    [toast],
  );

  /* -------------------------------------------------------- deep links */
  useEffect(() => {
    const id = params.get("id");
    const dateParam = params.get("date");
    if (id) {
      const a = appointmentById(apiRef.current.db, id);
      const date = dateParam && isValidISODate(dateParam) ? dateParam : a?.date;
      if (date) {
        setDir(0);
        setCursor(date);
        setView((v) => (v === "day" ? "day" : isMobile ? "day" : "week"));
      }
      if (a) setSelectedId(a.id);
      else {
        toast({ tone: "error", title: "Appointment not found", description: `${id} may have been deleted.` });
        clear("id", "date");
      }
    }
    if (params.get("new") === "1") {
      const db0 = apiRef.current.db;
      const initial: Partial<NewAppointment> = {};
      const lead = leadById(db0, params.get("leadId") ?? undefined);
      const patient = patientById(db0, params.get("patientId") ?? undefined) ?? patientById(db0, lead?.patientId);
      if (lead) {
        initial.leadId = lead.id;
        initial.patientName = lead.name;
        initial.phone = lead.phone;
        initial.treatment = lead.concern;
      }
      if (patient) {
        initial.patientId = patient.id;
        initial.patientName = patient.name;
        initial.phone = patient.phone;
        initial.treatment = initial.treatment ?? patient.concern;
      }
      if (dateParam && isValidISODate(dateParam) && !id) initial.date = dateParam;
      setModal({ open: true, initial });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  /* ---------------------------------------------- keyboard shortcuts */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest("input, textarea, select, [contenteditable=true]") || document.querySelector("[role=dialog]"))) return;
      const k = e.key.toLowerCase();
      if (k === "arrowleft") go(-1);
      else if (k === "arrowright") go(1);
      else if (k === "t") goToday();
      else if (k === "d") changeView("day");
      else if (k === "w") changeView("week");
      else if (k === "m") changeView("month");
      else if (k === "l") changeView("list");
      else if (k === "n") openNew();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, goToday, changeView, openNew]);

  const selected = selectedId ? appointmentById(db, selectedId) : undefined;

  // A deleted record closes the panel.
  useEffect(() => {
    if (selectedId && !selected) setSelectedId(null);
  }, [selectedId, selected]);

  /* ------------------------------------------------------ empty state */
  const rangeNoun = view === "day" ? "day" : view === "month" ? "month" : "week";
  const filtersActive = hidden.length > 0 || statusFilter !== "all";
  const clearFilters = () => {
    setHidden([]);
    setStatusFilter("all");
  };
  const emptyCard =
    inRange.length === 0 && !(view === "day" && !visibleDerms.length) ? (
      <Card className="max-w-[360px] shadow-pop">
        <EmptyState
          compact
          icon={filtersActive && totalInRange > 0 ? FilterX : CalendarSearch}
          title={filtersActive && totalInRange > 0 ? "No appointments match these filters" : `No appointments this ${rangeNoun}`}
          description={
            filtersActive && totalInRange > 0
              ? `${totalInRange} appointment${totalInRange === 1 ? " is" : "s are"} hidden by the dermatologist or status filters.`
              : "Click any free slot on the calendar, or schedule one now."
          }
          action={
            filtersActive && totalInRange > 0 ? (
              <Button size="sm" variant="secondary" icon={FilterX} onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Button size="sm" variant="primary" icon={CalendarPlus} onClick={() => openNew(view === "day" ? { date: cursor } : undefined)}>
                Schedule one
              </Button>
            )
          }
        />
      </Card>
    ) : null;

  const gridProps = {
    cursor,
    appointments: visible,
    allAppointments: db.appointments,
    dermatologists: derms,
    hourPx,
    selectedId,
    onSelect: (a: Appointment) => setSelectedId(a.id),
    onCreate: (slot: { date: string; time: string; dermatologistId?: ID }) => openNew(slot),
    onMove: (a: Appointment, to: MoveTarget) => {
      moveAppointment(a, to);
    },
    overlay: emptyCard,
  };

  let content;
  if (view === "week") {
    content = (
      <Card className="overflow-hidden">
        <WeekView {...gridProps} onOpenDay={openDay} />
      </Card>
    );
  } else if (view === "day") {
    content = (
      <Card className="overflow-hidden">
        {visibleDerms.length ? (
          <DayView {...gridProps} dermatologists={visibleDerms} onNextDay={() => setCursor(nextMonday(cursor))} />
        ) : (
          <EmptyState
            icon={FilterX}
            title="All dermatologists are hidden"
            description="Turn at least one dermatologist back on to see their schedule."
            action={
              <Button size="sm" variant="secondary" onClick={() => setHidden([])}>
                Show all
              </Button>
            }
            className="min-h-[460px]"
          />
        )}
      </Card>
    );
  } else if (view === "month") {
    content = (
      <Card className="relative overflow-hidden">
        <MonthView cursor={cursor} appointments={visible} dermatologists={derms} onSelect={(a) => setSelectedId(a.id)} onOpenDay={openDay} />
        {emptyCard && (
          <div className="pointer-events-none absolute inset-0 top-10 grid place-items-center p-6">
            <div className="pointer-events-auto">{emptyCard}</div>
          </div>
        )}
      </Card>
    );
  } else {
    content = (
      <Card>
        {inRange.length ? (
          <AgendaView cursor={cursor} appointments={visible} dermatologists={derms} selectedId={selectedId} onSelect={(a) => setSelectedId(a.id)} />
        ) : (
          <EmptyState
            icon={filtersActive && totalInRange > 0 ? FilterX : CalendarSearch}
            title={filtersActive && totalInRange > 0 ? "No appointments match these filters" : "No appointments this week"}
            description={
              filtersActive && totalInRange > 0 ? "Try clearing the dermatologist or status filters." : "The week is wide open. Book the first consultation."
            }
            action={
              filtersActive && totalInRange > 0 ? (
                <Button size="sm" variant="secondary" icon={FilterX} onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : (
                <Button size="sm" variant="primary" icon={CalendarPlus} onClick={() => openNew()}>
                  Schedule one
                </Button>
              )
            }
          />
        )}
      </Card>
    );
  }

  return (
    <>
      <PageHeader
        title="Appointments"
        description="The clinic calendar across all dermatologists. Click a free slot to book, drag an appointment to reschedule."
        actions={
          <Button variant="primary" icon={CalendarPlus} onClick={() => openNew()}>
            Schedule appointment
          </Button>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_296px] 2xl:grid-cols-[minmax(0,1fr)_320px] 2xl:gap-6">
        <div className="min-w-0 space-y-4">
          <CalendarToolbar
            view={view}
            onView={changeView}
            title={formatRangeTitle(view, cursor, today)}
            isCurrent={isCurrent}
            onToday={goToday}
            onPrev={() => go(-1)}
            onNext={() => go(1)}
            dermatologists={derms}
            hidden={hidden}
            counts={counts}
            onToggleDerm={(id) => setHidden((h) => (h.includes(id) ? h.filter((x) => x !== id) : [...h, id]))}
            onShowAll={() => setHidden([])}
            statusFilter={statusFilter}
            onStatusFilter={setStatusFilter}
          />
          {loading ? (
            <CalendarSkeleton view={view} />
          ) : (
            <AnimatePresence mode="wait" initial={false} custom={dir}>
              <motion.div
                key={`${view}:${rangeKey(view, cursor)}`}
                custom={dir}
                variants={{
                  enter: (d: number) => ({ opacity: 0, x: d * 14, y: d === 0 ? 6 : 0 }),
                  center: { opacity: 1, x: 0, y: 0 },
                  exit: (d: number) => ({ opacity: 0, x: d * -10 }),
                }}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              >
                {content}
              </motion.div>
            </AnimatePresence>
          )}
          {!loading && view !== "list" && !isMobile && (
            <p className="px-1 text-[11.5px] text-ink-400">
              Tip: drag appointments to reschedule (15-minute snapping). Shortcuts: ← → to navigate, T today, D / W / M / L to switch views, N to book.
            </p>
          )}
        </div>

        <aside className="hidden min-w-0 xl:block" aria-label="Calendar summary">
          {loading ? (
            <div className="space-y-4">
              <Skeleton className="h-[300px] rounded-2xl" />
              <Skeleton className="h-[96px] rounded-2xl" />
              <Skeleton className="h-[220px] rounded-2xl" />
            </div>
          ) : (
            <CalendarRail
              db={db}
              cursor={cursor}
              view={view}
              onPick={(date) => {
                setDir(date > cursor ? 1 : date < cursor ? -1 : 0);
                setCursor(date);
              }}
              onSelect={(a) => {
                setCursor(a.date);
                setSelectedId(a.id);
              }}
            />
          )}
        </aside>
      </div>

      <AppointmentDetails
        appointment={selected}
        onClose={closeDetails}
        onReschedule={(a) => setModal({ open: true, appointment: a })}
        onDelete={(a) => setToDelete(a)}
        onMove={moveAppointment}
      />

      <AppointmentFormModal
        open={modal.open}
        onClose={closeModal}
        appointment={modal.appointment}
        initial={modal.initial}
        onSaved={(a) => {
          if (!rangeDates.includes(a.date)) {
            setDir(a.date > cursor ? 1 : -1);
            setCursor(a.date);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        danger
        title="Delete this appointment?"
        description={
          toDelete
            ? `${toDelete.patientName} · ${formatWeekday(toDelete.date)} at ${formatTimeRange(toDelete.time, toDelete.duration)}. This removes it from the calendar permanently. Cancelling keeps the history instead.`
            : undefined
        }
        confirmLabel="Delete appointment"
        onConfirm={() => {
          if (!toDelete) return;
          api.deleteAppointment(toDelete.id);
          toast({ title: "Appointment deleted", description: `${toDelete.patientName} · ${formatWeekday(toDelete.date)}` });
          closeDetails();
        }}
      />
    </>
  );
}

/* ------------------------------------------------------------ skeleton */

function CalendarSkeleton({ view }: { view: CalendarView }) {
  if (view === "list") {
    return (
      <Card className="divide-y divide-line">
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 px-5 py-3.5">
            <Skeleton className="h-8 w-14" />
            <Skeleton className="h-8 w-8 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-2.5 w-1/4" />
            </div>
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
        ))}
      </Card>
    );
  }
  const cols = view === "month" ? 7 : view === "day" ? 3 : 6;
  const blocks: Array<[number, number, number]> = [
    [0, 1.2, 0.6],
    [1, 2.5, 1],
    [2, 0.6, 0.5],
    [3, 3.2, 0.8],
    [4, 1.6, 1.4],
    [5, 4.4, 0.6],
    [0, 5.2, 1],
    [2, 3.5, 0.5],
    [1, 6.4, 0.75],
  ];
  return (
    <Card className="overflow-hidden" aria-busy="true" aria-label="Loading calendar">
      <div className="flex border-b border-line">
        <div className="w-16 shrink-0" />
        {Array.from({ length: cols }).map((_, i) => (
          <div key={i} className="flex flex-1 flex-col items-center gap-1.5 border-l border-line py-3">
            <Skeleton className="h-2.5 w-8" />
            <Skeleton className="h-6 w-6 rounded-full" />
          </div>
        ))}
      </div>
      <div className="relative flex h-[520px]">
        <div className="w-16 shrink-0 space-y-[52px] pt-3 pl-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-2.5 w-8" />
          ))}
        </div>
        {Array.from({ length: cols }).map((_, c) => (
          <div
            key={c}
            className="relative flex-1 border-l border-line"
            style={{ backgroundImage: "linear-gradient(to bottom, var(--color-line) 1px, transparent 1px)", backgroundSize: "100% 64px" }}
          >
            {blocks
              .filter(([col]) => col === c % 6)
              .map(([, top, h], i) => (
                <div key={i} className="absolute inset-x-1.5" style={{ top: top * 64, height: h * 64 }}>
                  <Skeleton className="h-full w-full rounded-[7px]" />
                </div>
              ))}
          </div>
        ))}
      </div>
    </Card>
  );
}
