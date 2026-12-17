import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CalendarDays, CalendarPlus, CalendarSearch, FilterX, Inbox } from "lucide-react";
import {
  useAppointment,
  useAppointmentsRange,
  useDermatologists,
  useRequestCount,
  useRescheduleAppointment,
  useScheduleContext,
  useStaffDirectory,
  type AppointmentFull,
} from "@/data/api/appointments";
import { useRealtimeInvalidate } from "@/data/api/common";
import { useAuth } from "@/auth";
import { can } from "@/lib/permissions";
import { errorMessage } from "@/lib/supabase";
import { Button, Card, EmptyState, PageHeader, Skeleton, Tabs, useToast } from "@/components/ui";
import { useDeepLink, useMediaQuery, usePersistentState } from "@/lib/hooks";
import { isValidISODate, minutesToTime } from "@/lib/dates";
import { formatWeekday } from "@/lib/utils";
import { AppointmentFormModal, type BookingInitial } from "@/features/appointments/AppointmentFormModal";
import { NotifyOfferDialog, type NotifyOffer } from "@/features/appointments/bits";
import {
  addMinutesISO,
  CALENDAR_VIEWS,
  doctorName,
  formatRangeTitle,
  formatTimeRange,
  gridBounds,
  istDate,
  istISO,
  istToday,
  rangeKey,
  shiftCursor,
  viewRange,
  type CalendarView,
} from "@/features/appointments/schedule";
import { AgendaView } from "./AgendaView";
import { AppointmentDetails } from "./AppointmentDetails";
import { CalendarRail } from "./CalendarRail";
import { CalendarToolbar } from "./CalendarToolbar";
import { DayView, MonthView, WeekView } from "./CalendarViews";
import { RequestReview } from "./RequestReview";
import { RequestsQueue } from "./RequestsQueue";
import type { MoveTarget } from "./TimeGrid";
import { makeNameOf, makeToneOf, matchesStatus, toEvent, type CalEvent, type StatusFilter } from "./calendar";

const MOBILE_QUERY = "(max-width: 767px)";
type Tab = "calendar" | "requests";

export default function AppointmentsPage() {
  const { role, staff } = useAuth();
  const toast = useToast();
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const wide = useMediaQuery("(min-width: 1536px)");
  const hourPx = wide ? 72 : 64;
  const manage = can(role, "appointment.manage");
  const { params, set: setParam, clear } = useDeepLink();

  /* --------------------------------------------------------------- state */
  const tab: Tab = params.get("view") === "requests" || params.get("request") ? "requests" : "calendar";
  const setTab = (t: Tab) => setParam("view", t === "requests" ? "requests" : null);
  const [storedView, setView] = usePersistentState<CalendarView>(
    "apex.appointments.view",
    typeof window !== "undefined" && window.matchMedia(MOBILE_QUERY).matches ? "list" : "week",
  );
  const view: CalendarView = CALENDAR_VIEWS.includes(storedView) ? storedView : "week";
  const [hidden, setHidden] = usePersistentState<string[]>("apex.appointments.hiddenDerms", []);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [cursor, setCursor] = useState(istToday);
  const [dir, setDir] = useState(0);
  const [modal, setModal] = useState<{ open: boolean; appointment?: AppointmentFull | null; initial?: BookingInitial }>({ open: false });
  const [offer, setOffer] = useState<NotifyOffer | null>(null);
  const today = istToday();

  /* ---------------------------------------------------------------- data */
  const range = useMemo(() => viewRange(view === "list" ? "week" : view, cursor), [view, cursor]);
  const { ctx, isLoading: ctxLoading } = useScheduleContext(range.from, range.to);
  const appts = useAppointmentsRange(range.from, range.to, tab === "calendar");
  const staffDir = useStaffDirectory();
  const derms = useDermatologists();
  const requestCount = useRequestCount();
  useRealtimeInvalidate("appointments", [["appointments"], ["shell"]]);
  useRealtimeInvalidate("leads", [["appointments", "requests"], ["shell"]]);

  const staffList = useMemo(() => staffDir.data ?? [], [staffDir.data]);
  const toneOf = useMemo(() => makeToneOf(staffList), [staffList]);
  const nameOf = useMemo(() => makeNameOf(staffList), [staffList]);
  const bounds = useMemo(() => gridBounds(ctx.weekly), [ctx.weekly]);

  const allEvents = useMemo(() => (appts.data ?? []).map(toEvent), [appts.data]);
  const visibleDerms = useMemo(() => derms.data.filter((d) => !hidden.includes(d.id)), [derms.data, hidden]);
  const events = useMemo(
    () => allEvents.filter((e) => (!e.dermId || !hidden.includes(e.dermId)) && matchesStatus(e.status, statusFilter)),
    [allEvents, hidden, statusFilter],
  );
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of allEvents) if (e.dermId && matchesStatus(e.status, statusFilter)) m.set(e.dermId, (m.get(e.dermId) ?? 0) + 1);
    return m;
  }, [allEvents, statusFilter]);

  /* ---------------------------------------------------------- navigation */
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
  const isCurrent = rangeKey(view === "list" ? "week" : view, cursor) === rangeKey(view === "list" ? "week" : view, today);

  /* ---------------------------------------------------------- deep links */
  const selectedId = params.get("id");
  const selected = useAppointment(selectedId);
  const jumped = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedId || !selected.data || jumped.current === selectedId) return;
    jumped.current = selectedId;
    const d = istDate(selected.data.starts_at);
    if (!range.dates.includes(d)) {
      setDir(0);
      setCursor(d);
    }
    if (params.get("view") === "requests") setParam("view", null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selected.data]);

  const isNew = params.get("new") === "1";
  useEffect(() => {
    if (!isNew) return;
    if (!manage) {
      clear("new", "patientId", "leadId", "date");
      return;
    }
    const date = params.get("date");
    setModal({
      open: true,
      initial: {
        patientId: params.get("patientId"),
        leadId: params.get("leadId"),
        date: date && isValidISODate(date) ? date : null,
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, manage]);

  const openNew = useCallback((initial?: BookingInitial) => manage && setModal({ open: true, initial: initial ?? {} }), [manage]);
  const closeModal = () => {
    setModal((m) => ({ ...m, open: false }));
    if (isNew) clear("new", "patientId", "leadId", "date");
  };
  const select = (e: CalEvent) => setParam("id", e.id);
  const closeDetails = useCallback(() => setParam("id", null), [setParam]);
  const requestId = params.get("request");

  /* ------------------------------------------------------ drag / move */
  const reschedule = useRescheduleAppointment();
  const moveEvent = useCallback(
    (e: CalEvent, to: MoveTarget) => {
      const prev = { startsAt: e.a.starts_at, endsAt: e.a.ends_at, dermatologistId: e.dermId };
      const startsAt = istISO(to.date, minutesToTime(to.start));
      const endsAt = addMinutesISO(startsAt, e.duration);
      reschedule.mutate(
        { id: e.id, startsAt, endsAt, dermatologistId: to.dermatologistId },
        {
          onSuccess: () => {
            const dermChanged = to.dermatologistId !== e.dermId;
            toast({
              title: `Moved ${e.name}`,
              description: `${formatWeekday(to.date)} · ${formatTimeRange(to.start, e.duration)}${dermChanged && to.dermatologistId ? ` with ${doctorName(nameOf(to.dermatologistId))}` : ""}`,
              duration: 8000,
              action: {
                label: "Undo",
                onClick: () =>
                  reschedule.mutate(
                    { id: e.id, startsAt: prev.startsAt, endsAt: prev.endsAt, dermatologistId: prev.dermatologistId },
                    {
                      onSuccess: () => toast({ tone: "info", title: "Move undone" }),
                      onError: (err) => toast({ tone: "error", title: `Couldn't undo: ${errorMessage(err)}` }),
                    },
                  ),
              },
            });
          },
          onError: (err) => toast({ tone: "error", title: errorMessage(err) }),
        },
      );
    },
    [reschedule, toast, nameOf],
  );
  const canDrag = useCallback((e: CalEvent) => manage && !!e.dermId && (e.status === "confirmed" || e.status === "requested"), [manage]);

  /* --------------------------------------------------- keyboard shortcuts */
  useEffect(() => {
    if (tab !== "calendar") return;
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
      else if (k === "n" && manage) openNew();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, go, goToday, changeView, openNew, manage]);

  /* --------------------------------------------------------------- render */
  const rangeNoun = view === "day" ? "day" : view === "month" ? "month" : "week";
  const filtersActive = hidden.length > 0 || statusFilter !== "all";
  const hiddenCount = allEvents.length - events.length;
  const clearFilters = () => {
    setHidden([]);
    setStatusFilter("all");
  };
  const emptyCard =
    events.length === 0 && !appts.isLoading ? (
      <Card className="max-w-[360px] shadow-pop">
        <EmptyState
          compact
          icon={filtersActive && hiddenCount > 0 ? FilterX : CalendarSearch}
          title={filtersActive && hiddenCount > 0 ? "No appointments match these filters" : `No appointments this ${rangeNoun}`}
          description={
            filtersActive && hiddenCount > 0
              ? `${hiddenCount} appointment${hiddenCount === 1 ? " is" : "s are"} hidden by the dermatologist or status filters.`
              : manage
                ? "Click a free slot on the calendar, or schedule one now."
                : "Nothing booked yet."
          }
          action={
            filtersActive && hiddenCount > 0 ? (
              <Button size="sm" variant="secondary" icon={FilterX} onClick={clearFilters}>
                Clear filters
              </Button>
            ) : manage ? (
              <Button size="sm" variant="primary" icon={CalendarPlus} onClick={() => openNew(view === "day" ? { date: cursor } : undefined)}>
                Schedule one
              </Button>
            ) : undefined
          }
        />
      </Card>
    ) : null;

  const gridProps = {
    cursor,
    events,
    allEvents,
    ctx,
    hourPx,
    gridStart: bounds.start,
    gridEnd: bounds.end,
    toneOf,
    nameOf,
    selectedId,
    onSelect: select,
    onCreate: manage ? (slot: { date: string; time: string; dermatologistId?: string | null }) => openNew({ ...slot }) : undefined,
    onMove: manage ? moveEvent : undefined,
    canDrag,
    overlay: emptyCard,
  };

  let content;
  if (appts.isError && !appts.data) {
    content = (
      <Card>
        <EmptyState icon={AlertTriangle} title="Couldn't load appointments" description={errorMessage(appts.error)} action={<Button onClick={() => void appts.refetch()}>Try again</Button>} />
      </Card>
    );
  } else if ((appts.isLoading && !appts.data) || ctxLoading) {
    content = <CalendarSkeleton view={view} />;
  } else if (view === "week") {
    content = (
      <Card className="overflow-hidden">
        <WeekView {...gridProps} onOpenDay={openDay} />
      </Card>
    );
  } else if (view === "day") {
    content = (
      <Card className="overflow-hidden">
        {visibleDerms.length || events.some((e) => !e.dermId) ? (
          <DayView {...gridProps} dermatologists={visibleDerms} />
        ) : (
          <EmptyState
            icon={derms.data.length ? FilterX : CalendarDays}
            title={derms.data.length ? "All dermatologists are hidden" : "No dermatologists yet"}
            description={derms.data.length ? "Turn at least one dermatologist back on to see their schedule." : "An administrator can invite dermatologists from Staff; their columns appear here."}
            action={
              derms.data.length ? (
                <Button size="sm" variant="secondary" onClick={() => setHidden([])}>
                  Show all
                </Button>
              ) : undefined
            }
            className="min-h-[460px]"
          />
        )}
      </Card>
    );
  } else if (view === "month") {
    content = (
      <Card className="relative overflow-hidden">
        <MonthView cursor={cursor} events={events} ctx={ctx} toneOf={toneOf} onSelect={select} onOpenDay={openDay} />
        {emptyCard && (
          <div className="pointer-events-none absolute inset-0 top-10 grid place-items-center p-6">
            <div className="pointer-events-auto">{emptyCard}</div>
          </div>
        )}
      </Card>
    );
  } else {
    content = <Card>{events.length ? <AgendaView dates={range.dates} events={events} toneOf={toneOf} nameOf={nameOf} selectedId={selectedId} onSelect={select} /> : <div className="grid place-items-center p-6">{emptyCard}</div>}</Card>;
  }

  const pending = requestCount.data ?? 0;

  return (
    <>
      <PageHeader
        title="Appointments"
        description="Pending requests and the clinic calendar across all dermatologists."
        actions={
          manage ? (
            <Button variant="primary" icon={CalendarPlus} onClick={() => openNew()}>
              Schedule appointment
            </Button>
          ) : undefined
        }
      />

      <Tabs<Tab>
        className="mb-5"
        value={tab}
        onChange={setTab}
        options={[
          { value: "calendar", label: "Calendar", icon: CalendarDays },
          { value: "requests", label: "Pending requests", icon: Inbox, count: pending || undefined },
        ]}
      />

      {tab === "requests" ? (
        <RequestsQueue onReview={(id) => setParam("request", id)} />
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_296px] 2xl:grid-cols-[minmax(0,1fr)_320px] 2xl:gap-6">
          <div className="min-w-0 space-y-4">
            {pending > 0 && manage && (
              <button
                type="button"
                onClick={() => setTab("requests")}
                className="flex w-full items-center gap-3 rounded-xl bg-amber-50 px-4 py-2.5 text-left text-[13px] text-amber-900 ring-1 ring-inset ring-amber-600/15 transition-colors hover:bg-amber-100/70"
              >
                <Inbox size={15} className="shrink-0" />
                <span className="flex-1">
                  <span className="font-semibold">{pending}</span> appointment {pending === 1 ? "request is" : "requests are"} waiting for review.
                </span>
                <span className="font-medium underline-offset-2 hover:underline">Review</span>
              </button>
            )}
            <CalendarToolbar
              view={view}
              onView={changeView}
              title={formatRangeTitle(view === "list" ? "week" : view, cursor, today)}
              isCurrent={isCurrent}
              onToday={goToday}
              onPrev={() => go(-1)}
              onNext={() => go(1)}
              dermatologists={derms.data}
              toneOf={toneOf}
              hidden={hidden}
              counts={counts}
              onToggleDerm={(id) => setHidden((h) => (h.includes(id) ? h.filter((x) => x !== id) : [...h, id]))}
              onShowAll={() => setHidden([])}
              statusFilter={statusFilter}
              onStatusFilter={setStatusFilter}
            />
            <AnimatePresence mode="wait" initial={false} custom={dir}>
              <motion.div
                key={`${view}:${rangeKey(view === "list" ? "week" : view, cursor)}`}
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
            {view !== "list" && view !== "month" && !isMobile && manage && (
              <p className="px-1 text-[11.5px] text-ink-400">
                Tip: click a free slot to book; drag a confirmed appointment to reschedule (with undo). Shortcuts: ← → navigate, T today, D / W / M / L views, N book.
              </p>
            )}
          </div>

          <aside className="hidden min-w-0 xl:block" aria-label="Calendar summary">
            <CalendarRail
              cursor={cursor}
              view={view}
              ctx={ctx}
              rangeEvents={allEvents}
              dermatologists={derms.data}
              toneOf={toneOf}
              nameOf={nameOf}
              onPick={(date) => {
                setDir(date > cursor ? 1 : date < cursor ? -1 : 0);
                setCursor(date);
              }}
              onSelect={(id) => setParam("id", id)}
            />
          </aside>
        </div>
      )}

      <AppointmentDetails
        id={selectedId}
        onClose={closeDetails}
        onReschedule={(a) => setModal({ open: true, appointment: a })}
        staff={staffList}
        dermatologists={derms.data}
        role={role}
        staffId={staff?.id}
      />

      <RequestReview leadId={requestId} onClose={() => clear("request")} onDone={setOffer} />

      <AppointmentFormModal
        open={modal.open}
        onClose={closeModal}
        appointment={modal.appointment}
        initial={modal.initial}
        onSaved={(r) => {
          const d = istDate(r.startsAt);
          if (!range.dates.includes(d)) {
            setDir(d > cursor ? 1 : -1);
            setCursor(d);
          }
        }}
      />

      <NotifyOfferDialog offer={offer} onClose={() => setOffer(null)} />
    </>
  );
}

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
  const cols = view === "month" ? 7 : view === "day" ? 3 : 7;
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
        <div className="w-16 shrink-0" />
        {Array.from({ length: cols }).map((_, c) => (
          <div key={c} className="relative flex-1 border-l border-line" style={{ backgroundImage: "linear-gradient(to bottom, var(--color-line) 1px, transparent 1px)", backgroundSize: "100% 64px" }}>
            <div className="absolute inset-x-1.5" style={{ top: ((c * 97) % 380) + 20, height: 52 }}>
              <Skeleton className="h-full w-full rounded-[7px]" />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
