import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { useAvailableSlots, useDermBookings, useScheduleContext, type DermBooking } from "@/data/api/appointments";
import { addDaysISO, isValidISODate, MONTHS_SHORT, toDate, WEEKDAYS_SHORT } from "@/lib/dates";
import { cn, formatTime12, formatWeekday } from "@/lib/utils";
import {
  computeSlots,
  istParts,
  istToday,
  minutesBetween,
  type Booking,
  type MinuteRange,
  type ScheduleContext,
  type Slot,
} from "./schedule";

const STRIP_DAYS = 21;

export function toBookings(rows: readonly DermBooking[]): Booking[] {
  return rows.map((r) => {
    const p = istParts(r.starts_at);
    return {
      id: r.id,
      date: p.date,
      start: p.minutes,
      end: p.minutes + minutesBetween(r.starts_at, r.ends_at),
      status: r.status,
      label: r.patient?.full_name ?? r.lead?.full_name ?? "Booked",
    };
  });
}

/**
 * Availability-aware slot picker: a strip of upcoming clinic days with free-slot counts, then the
 * slot grid for the chosen day. Computed from clinic hours, holidays, the dermatologist's
 * availability and leave, and real bookings. The database re-validates on save.
 */
export function SlotPicker({
  dermatologistId,
  date,
  onDate,
  time,
  onTime,
  duration,
  excludeId,
  highlight,
  current,
}: {
  dermatologistId: string;
  date: string;
  onDate: (date: string) => void;
  time: string;
  onTime: (time: string) => void;
  duration: number;
  /** appointment being rescheduled (doesn't block itself) */
  excludeId?: string;
  /** preferred window to emphasise (requests) */
  highlight?: MinuteRange | null;
  /** the appointment's current slot, marked */
  current?: { date: string; time: string };
}) {
  const today = istToday();
  const stripTo = addDaysISO(today, STRIP_DAYS - 1);
  const validDate = isValidISODate(date) ? date : today;
  const ctxTo = validDate > stripTo ? validDate : stripTo;
  const ctxFrom = validDate < today ? validDate : today;
  const { ctx, isLoading: ctxLoading } = useScheduleContext(ctxFrom, ctxTo);
  const strip = useDermBookings(dermatologistId || null, today, stripTo);
  const outside = validDate < today || validDate > stripTo;
  const day = useDermBookings(outside ? dermatologistId || null : null, validDate, validDate);
  const bookings = useMemo(() => toBookings([...(strip.data ?? []), ...(outside ? day.data ?? [] : [])]), [strip.data, day.data, outside]);
  const dur = Number.isFinite(duration) && duration > 0 ? duration : 30;

  return (
    <div className="space-y-3">
      <DayStrip ctx={ctx} today={today} selected={validDate} dermatologistId={dermatologistId} duration={dur} bookings={bookings} excludeId={excludeId} onSelect={onDate} />
      {ctxLoading || (dermatologistId && (outside ? day.isLoading : strip.isLoading)) ? (
        <SlotMessage>
          <span className="inline-flex items-center gap-2">
            <Loader2 size={14} className="animate-spin" /> Checking availability…
          </span>
        </SlotMessage>
      ) : (
        <SlotGrid
          ctx={ctx}
          date={validDate}
          dermatologistId={dermatologistId}
          duration={dur}
          bookings={bookings}
          excludeId={excludeId}
          selected={date === validDate ? time : ""}
          highlight={highlight}
          current={current}
          onSelect={onTime}
          onJump={onDate}
        />
      )}
    </div>
  );
}

function DayStrip({
  ctx,
  today,
  selected,
  dermatologistId,
  duration,
  bookings,
  excludeId,
  onSelect,
}: {
  ctx: ScheduleContext;
  today: string;
  selected: string;
  dermatologistId: string;
  duration: number;
  bookings: Booking[];
  excludeId?: string;
  onSelect: (date: string) => void;
}) {
  const days = useMemo(() => {
    const out: Array<{ date: string; free: number | null; closed?: string }> = [];
    for (let i = 0; i < STRIP_DAYS; i++) {
      const date = addDaysISO(today, i);
      const r = computeSlots({ ctx, date, dermatologistId: dermatologistId || null, duration, bookings, excludeId });
      if (r.closed && !dermatologistId) continue;
      if (r.closed === "Clinic closed") continue;
      out.push({ date, free: r.closed ? 0 : dermatologistId ? r.slots.filter((s) => s.state === "free").length : null, closed: r.closed });
    }
    return out;
  }, [ctx, today, dermatologistId, duration, bookings, excludeId]);

  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[data-active=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected]);

  return (
    <div ref={ref} className="scroll-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1.5 pt-0.5">
      {days.map(({ date, free, closed }) => {
        const d = toDate(date);
        const active = date === selected;
        return (
          <button
            key={date}
            type="button"
            data-active={active}
            aria-pressed={active}
            aria-label={`${formatWeekday(date)}${closed ? `, ${closed}` : free != null ? `, ${free} free slots` : ""}`}
            title={closed}
            onClick={() => onSelect(date)}
            className={cn(
              "flex w-[62px] shrink-0 flex-col items-center rounded-xl px-1 py-2 ring-1 transition-[background,box-shadow,color] duration-150",
              active ? "bg-brand-600 text-white ring-brand-600 shadow-[0_6px_16px_-8px_rgb(13_148_136/0.7)]" : "bg-white text-ink-800 ring-line-strong hover:ring-ink-300",
            )}
          >
            <span className={cn("text-[10.5px] font-medium uppercase tracking-[0.06em]", active ? "text-white/80" : "text-ink-400")}>
              {date === today ? "Today" : WEEKDAYS_SHORT[d.getDay()]}
            </span>
            <span className="mt-0.5 text-[16px] font-semibold leading-tight tabular">{d.getDate()}</span>
            <span className={cn("text-[10.5px]", active ? "text-white/75" : "text-ink-400")}>{MONTHS_SHORT[d.getMonth()]}</span>
            {free != null && (
              <span
                className={cn(
                  "mt-1 rounded-full px-1.5 text-[10px] font-medium tabular",
                  active ? "bg-white/20 text-white" : closed ? "bg-ink-900/5 text-ink-500" : free === 0 ? "bg-rose-50 text-rose-600" : free < 6 ? "bg-amber-50 text-amber-700" : "bg-brand-50 text-brand-700",
                )}
              >
                {closed ? "Off" : free === 0 ? "Full" : `${free} free`}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function SlotGrid({
  ctx,
  date,
  dermatologistId,
  duration,
  bookings,
  excludeId,
  selected,
  highlight,
  current,
  onSelect,
  onJump,
}: {
  ctx: ScheduleContext;
  date: string;
  dermatologistId: string;
  duration: number;
  bookings: Booking[];
  excludeId?: string;
  selected: string;
  highlight?: MinuteRange | null;
  current?: { date: string; time: string };
  onSelect: (time: string) => void;
  onJump: (date: string) => void;
}) {
  // The server's available_slots is authoritative; our own calculation adds the "why" (booked by whom, past).
  const server = useAvailableSlots(dermatologistId ? date : null, dermatologistId || null, duration);
  const { closed, slots } = useMemo(() => {
    const r = computeSlots({ ctx, date, dermatologistId: dermatologistId || null, duration, bookings, excludeId });
    if (!server.data) return r;
    const free = new Set(server.data.map((s) => istParts(s.starts_at).minutes));
    const own = excludeId ? bookings.find((b) => b.id === excludeId && b.date === date) : undefined;
    return {
      ...r,
      slots: r.slots.map((s): Slot => {
        if (s.state !== "free" || free.has(s.start)) return s;
        // the appointment being rescheduled blocks itself in the server's view
        if (own && s.start < own.end && own.start < s.start + duration) return s;
        return { ...s, state: "booked", conflict: s.conflict ?? { id: "", date, start: s.start, end: s.start + duration, status: "confirmed", label: "Not available" } };
      }),
    };
  }, [ctx, date, dermatologistId, duration, bookings, excludeId, server.data]);
  const nextOpen = useMemo(() => {
    for (let i = 1; i < 30; i++) {
      const d = addDaysISO(date, i);
      const r = computeSlots({ ctx, date: d, dermatologistId: dermatologistId || null, duration, bookings, excludeId });
      if (!r.closed && r.slots.some((s) => s.state === "free")) return d;
    }
    return null;
  }, [ctx, date, dermatologistId, duration, bookings, excludeId]);

  if (!ctx.weekly) return <SlotMessage>Clinic hours aren't set up yet. An administrator can add them in Settings → Hours.</SlotMessage>;
  if (!dermatologistId) return <SlotMessage>Choose a dermatologist to see their free times.</SlotMessage>;
  const jump = nextOpen ? (
    <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => onJump(nextOpen)}>
      Try {formatWeekday(nextOpen)}
    </button>
  ) : null;
  if (closed) {
    return (
      <SlotMessage>
        {closed} on {formatWeekday(date)}. {jump}
      </SlotMessage>
    );
  }

  const usable = slots.filter((s) => s.state === "free");
  const groups: Array<{ label: string; items: Slot[] }> = [
    { label: "Morning", items: slots.filter((s) => s.start < 12 * 60) },
    { label: "Afternoon", items: slots.filter((s) => s.start >= 12 * 60 && s.start < 17 * 60) },
    { label: "Evening", items: slots.filter((s) => s.start >= 17 * 60) },
  ].filter((g) => g.items.length);
  const inWindow = (s: Slot) => !!highlight && s.start >= highlight.start && s.start < highlight.end;

  return (
    <div className="space-y-3 rounded-xl bg-canvas p-3 ring-1 ring-line">
      {usable.length === 0 && (
        <p className="text-[12.5px] text-ink-600">
          No free {duration}-minute slots on this day. {jump}
        </p>
      )}
      {groups.map((g) => (
        <div key={g.label}>
          <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-400">{g.label}</div>
          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
            {g.items.map((s) => {
              const isCurrent = current && current.date === date && current.time === s.time;
              const disabled = s.state !== "free" && !isCurrent;
              const active = selected === s.time;
              const label = formatTime12(s.time);
              return (
                <button
                  key={s.time}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  title={s.conflict ? `Booked: ${s.conflict.label}` : s.state === "past" ? "In the past" : inWindow(s) ? "Within the preferred time" : undefined}
                  onClick={() => onSelect(s.time)}
                  className={cn(
                    "relative h-8 rounded-lg text-[12.5px] font-medium tabular ring-1 transition-[background,box-shadow,color] duration-150",
                    active
                      ? "bg-brand-600 text-white ring-brand-600 shadow-[0_4px_12px_-6px_rgb(13_148_136/0.8)]"
                      : s.state === "booked" && !isCurrent
                        ? "bg-muted text-ink-300 line-through ring-transparent"
                        : disabled
                          ? "bg-transparent text-ink-300 ring-transparent"
                          : inWindow(s)
                            ? "bg-champagne-50 text-ink-900 ring-champagne-400/60 hover:ring-brand-400"
                            : "bg-white text-ink-800 ring-line-strong hover:text-brand-800 hover:ring-brand-400",
                    disabled && "cursor-not-allowed",
                  )}
                >
                  {label.replace(/ (AM|PM)$/, "")}
                  <span className={cn("ml-0.5 text-[10px]", active ? "text-white/75" : "text-ink-400")}>{label.slice(-2)}</span>
                  {isCurrent && !active && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-champagne-400" aria-label="Current slot" />}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-ink-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-white ring-1 ring-line-strong" /> Free
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-ink-300" /> Booked
        </span>
        {highlight && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-champagne-300" /> Preferred time
          </span>
        )}
        {current && current.date === date && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-champagne-400" /> Current slot
          </span>
        )}
      </div>
    </div>
  );
}

function SlotMessage({ children }: { children: ReactNode }) {
  return <div className="rounded-xl bg-canvas px-4 py-4 text-[12.5px] text-ink-600 ring-1 ring-line">{children}</div>;
}
