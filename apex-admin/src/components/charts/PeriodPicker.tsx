import { useEffect, useState } from "react";
import { CalendarRange } from "lucide-react";
import { Button, Input, Segmented, Select } from "@/components/ui";
import { useDismiss } from "@/lib/hooks";
import { daysBetween, isValidISODate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { Period } from "@/data/api/reports";
import { MAX_SPAN_DAYS, PRESET_LABEL, PRESET_SHORT, periodText, type PeriodState, type PresetKey } from "./period";

/**
 * Preset segmented control (select on phones) plus a "Custom" range popover.
 * `presets` must not include "custom"; the custom button is always appended.
 */
export function PeriodPicker({
  presets,
  value,
  resolved,
  today,
  onChange,
  className,
}: {
  presets: Exclude<PresetKey, "custom">[];
  value: PeriodState;
  resolved: Period;
  today: string;
  onChange: (v: PeriodState) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(resolved.from);
  const [to, setTo] = useState(resolved.to);
  const ref = useDismiss<HTMLDivElement>(open, () => setOpen(false));

  useEffect(() => {
    if (open) {
      setFrom(resolved.from);
      setTo(resolved.to);
    }
  }, [open, resolved.from, resolved.to]);

  const error = !isValidISODate(from) || !isValidISODate(to)
    ? "Choose both dates."
    : from > to
      ? "The start date must be on or before the end date."
      : daysBetween(from, to) > MAX_SPAN_DAYS
        ? "Choose a range of 10 years or less."
        : null;

  const options = presets.map((p) => ({ value: p, label: PRESET_SHORT[p] }));
  const isCustom = value.preset === "custom";

  return (
    <div ref={ref} className={cn("relative flex flex-wrap items-center gap-2", className)}>
      <div className="hidden sm:block">
        <Segmented
          size="sm"
          ariaLabel="Date range"
          options={isCustom ? [...options, { value: "custom" as PresetKey, label: periodText(resolved) }] : options}
          value={value.preset}
          onChange={(p) => (p === "custom" ? setOpen(true) : onChange({ preset: p }))}
        />
      </div>
      <div className="w-[170px] sm:hidden">
        <Select
          aria-label="Date range"
          value={value.preset}
          onChange={(e) => {
            const p = e.target.value as PresetKey;
            if (p === "custom") setOpen(true);
            else onChange({ preset: p });
          }}
        >
          {presets.map((p) => (
            <option key={p} value={p}>
              {PRESET_LABEL[p]}
            </option>
          ))}
          <option value="custom">{isCustom ? periodText(resolved) : "Custom range…"}</option>
        </Select>
      </div>
      <Button
        variant={isCustom ? "subtle" : "secondary"}
        size="sm"
        icon={CalendarRange}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="hidden md:inline">Custom</span>
      </Button>

      {open && (
        <div
          role="dialog"
          aria-label="Custom date range"
          className="absolute right-0 top-full z-30 mt-2 w-[300px] max-w-[calc(100vw-2rem)] rounded-2xl bg-white p-4 shadow-pop ring-1 ring-line"
        >
          <p className="text-[13px] font-semibold text-ink-900">Custom range</p>
          <p className="mt-0.5 text-[12px] text-ink-500">Clinic dates, both days included.</p>
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-700">
              From
              <Input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-700">
              To
              <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          {error && <p className="mt-2 text-[12px] text-rose-600">{error}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!!error}
              onClick={() => {
                onChange({ preset: "custom", from, to });
                setOpen(false);
              }}
            >
              Apply
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
