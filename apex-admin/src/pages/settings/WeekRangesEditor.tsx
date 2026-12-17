import { Copy, Plus, Trash2 } from "lucide-react";
import type { WeekdayKey, WeeklyHours } from "@/data/db";
import { Button, Switch } from "@/components/ui";
import { formatTime12, cn } from "@/lib/utils";
import { timeToMinutes } from "@/lib/dates";
import { DAYS } from "@/pages/staff/staffUtils";

/*
 * Weekly time-range editor used for clinic opening hours and dermatologist availability.
 * Each day is either closed/unavailable (no ranges) or has one or more "HH:MM–HH:MM" ranges.
 */

export type Week = WeeklyHours;

export function emptyWeek(): Week {
  return { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] };
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Per-day validation message (or undefined when the day is valid). */
export function validateWeek(w: Week): Partial<Record<WeekdayKey, string>> {
  const out: Partial<Record<WeekdayKey, string>> = {};
  for (const d of DAYS) {
    const ranges = w[d.key];
    if (ranges.some(([a, b]) => !TIME_RE.test(a) || !TIME_RE.test(b))) {
      out[d.key] = "Enter both a start and an end time.";
      continue;
    }
    if (ranges.some(([a, b]) => timeToMinutes(a) >= timeToMinutes(b))) {
      out[d.key] = "Each end time must be after its start time.";
      continue;
    }
    const sorted = [...ranges].sort((x, y) => x[0].localeCompare(y[0]));
    for (let i = 1; i < sorted.length; i++) {
      if (timeToMinutes(sorted[i][0]) < timeToMinutes(sorted[i - 1][1])) {
        out[d.key] = "Ranges overlap. Merge them or adjust the times.";
        break;
      }
    }
  }
  return out;
}

/** Sort each day's ranges by start time (for saving and comparing). */
export function normaliseWeek(w: Week): Week {
  const out = emptyWeek();
  for (const d of DAYS) out[d.key] = [...w[d.key]].map(([a, b]) => [a.slice(0, 5), b.slice(0, 5)] as [string, string]).sort((x, y) => x[0].localeCompare(y[0]));
  return out;
}

/** Parts of `ranges` that fall outside `outer` (e.g. availability outside clinic hours). */
function outsideOf(ranges: [string, string][], outer: [string, string][]) {
  return ranges.some(([a, b]) => {
    const s = TIME_RE.test(a) ? timeToMinutes(a) : NaN;
    const e = TIME_RE.test(b) ? timeToMinutes(b) : NaN;
    if (isNaN(s) || isNaN(e)) return false;
    return !outer.some(([oa, ob]) => timeToMinutes(oa) <= s && timeToMinutes(ob) >= e);
  });
}

export function WeekRangesEditor({
  value,
  onChange,
  reference,
  closedLabel = "Closed",
  openLabel = "Open",
  defaultRange = ["10:00", "19:00"],
  disabled,
}: {
  value: Week;
  onChange: (w: Week) => void;
  /** When given (clinic hours), ranges outside it are flagged. */
  reference?: Week | null;
  closedLabel?: string;
  openLabel?: string;
  defaultRange?: [string, string];
  disabled?: boolean;
}) {
  const errors = validateWeek(value);
  const setDay = (key: WeekdayKey, ranges: [string, string][]) => onChange({ ...value, [key]: ranges });
  const copyToWeekdays = (from: WeekdayKey) => {
    const next = { ...value };
    for (const d of DAYS) if (d.key !== from && d.key !== "sun" && d.key !== "sat") next[d.key] = value[from].map((r) => [...r] as [string, string]);
    onChange(next);
  };

  return (
    <div className="divide-y divide-line">
      {DAYS.map((d) => {
        const ranges = value[d.key];
        const open = ranges.length > 0;
        const err = errors[d.key];
        const ref = reference?.[d.key];
        const refWarning =
          reference && open && !err
            ? ref && ref.length === 0
              ? "The clinic is closed on this day, so these hours can't be booked."
              : ref && outsideOf(ranges, ref)
                ? `Part of this falls outside clinic hours (${ref.map(([a, b]) => `${formatTime12(a)}–${formatTime12(b)}`).join(", ")}).`
                : null
            : null;
        return (
          <div key={d.key} className="grid gap-3 py-3.5 sm:grid-cols-[150px_minmax(0,1fr)] sm:items-start">
            <div className="flex items-center justify-between gap-3 sm:pt-1.5">
              <span className="text-[13.5px] font-medium text-ink-900">{d.label}</span>
              <div className="sm:hidden">
                <Switch checked={open} onChange={(v) => !disabled && setDay(d.key, v ? [ref?.[0] ? [...ref[0]] : [...defaultRange]] : [])} />
              </div>
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-start gap-3">
                <div className="hidden pt-1.5 sm:block">
                  <Switch checked={open} onChange={(v) => !disabled && setDay(d.key, v ? [ref?.[0] ? [...ref[0]] : [...defaultRange]] : [])} />
                </div>
                {!open ? (
                  <span className="pt-2 text-[13px] text-ink-400">{closedLabel}</span>
                ) : (
                  <div className="min-w-0 flex-1 space-y-2">
                    {ranges.map(([a, b], i) => (
                      <div key={i} className="flex flex-wrap items-center gap-2">
                        <TimeInput
                          label={`${d.label} range ${i + 1} start`}
                          value={a}
                          disabled={disabled}
                          onChange={(v) => setDay(d.key, ranges.map((r, j) => (j === i ? [v, r[1]] : r)))}
                        />
                        <span className="text-[12.5px] text-ink-400">to</span>
                        <TimeInput
                          label={`${d.label} range ${i + 1} end`}
                          value={b}
                          disabled={disabled}
                          onChange={(v) => setDay(d.key, ranges.map((r, j) => (j === i ? [r[0], v] : r)))}
                        />
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          icon={Trash2}
                          aria-label={`Remove ${d.label} range ${i + 1}`}
                          disabled={disabled}
                          onClick={() => setDay(d.key, ranges.filter((_, j) => j !== i))}
                        />
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center gap-1">
                      <Button
                        variant="ghost"
                        size="xs"
                        icon={Plus}
                        disabled={disabled}
                        onClick={() => {
                          const last = ranges[ranges.length - 1];
                          const start = last && TIME_RE.test(last[1]) ? last[1] : defaultRange[0];
                          const endMin = Math.min(timeToMinutes(start) + 120, 23 * 60 + 59);
                          const end = `${String(Math.floor(endMin / 60)).padStart(2, "0")}:${String(endMin % 60).padStart(2, "0")}`;
                          setDay(d.key, [...ranges, [start, end]]);
                        }}
                      >
                        Add a range
                      </Button>
                      {d.key === "mon" && (
                        <Button variant="ghost" size="xs" icon={Copy} disabled={disabled || !!err} onClick={() => copyToWeekdays("mon")}>
                          Copy to Tue–Fri
                        </Button>
                      )}
                    </div>
                    {err && (
                      <p role="alert" className="text-[12px] font-medium text-rose-600">
                        {err}
                      </p>
                    )}
                    {refWarning && <p className="text-[12px] text-amber-700">{refWarning}</p>}
                  </div>
                )}
                {open && <span className="sr-only">{openLabel}</span>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TimeInput({ value, onChange, label, disabled }: { value: string; onChange: (v: string) => void; label: string; disabled?: boolean }) {
  return (
    <input
      type="time"
      step={300}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value.slice(0, 5))}
      className={cn(
        "h-9 w-[118px] rounded-[10px] bg-white px-2.5 text-[13.5px] text-ink-900 tabular shadow-[0_1px_2px_rgb(15_23_42/0.04)] ring-1 ring-inset ring-line-strong",
        "hover:ring-ink-300 focus:outline-none focus:ring-[1.5px] focus:ring-brand-500 disabled:bg-muted",
      )}
    />
  );
}
