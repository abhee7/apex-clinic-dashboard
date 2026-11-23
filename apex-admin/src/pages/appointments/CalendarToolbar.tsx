import { CalendarDays, CalendarRange, ChevronDown, ChevronLeft, ChevronRight, Columns3, Filter, List } from "lucide-react";
import { APPOINTMENT_STATUSES, type AppointmentStatus, type Dermatologist, type ID } from "@/types";
import { Button, Menu, Segmented, type MenuItem } from "@/components/ui";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";
import type { CalendarView } from "@/features/appointments/schedule";

export type StatusFilter = "all" | "active" | AppointmentStatus;

export const STATUS_FILTER_LABEL: Record<StatusFilter, string> = {
  all: "All statuses",
  active: "Hide cancelled & no-shows",
  Scheduled: "Scheduled",
  Confirmed: "Confirmed",
  "Checked-in": "Checked-in",
  Completed: "Completed",
  Cancelled: "Cancelled",
  "No-show": "No-show",
};

export function matchesStatus(status: AppointmentStatus, filter: StatusFilter): boolean {
  if (filter === "all") return true;
  if (filter === "active") return status !== "Cancelled" && status !== "No-show";
  return status === filter;
}

const VIEW_OPTIONS = [
  { value: "day" as const, label: "Day", icon: CalendarDays },
  { value: "week" as const, label: "Week", icon: Columns3 },
  { value: "month" as const, label: "Month", icon: CalendarRange },
  { value: "list" as const, label: "List", icon: List },
];

export function CalendarToolbar({
  view,
  onView,
  title,
  isCurrent,
  onToday,
  onPrev,
  onNext,
  dermatologists,
  hidden,
  counts,
  onToggleDerm,
  onShowAll,
  statusFilter,
  onStatusFilter,
}: {
  view: CalendarView;
  onView: (v: CalendarView) => void;
  title: string;
  isCurrent: boolean;
  onToday: () => void;
  onPrev: () => void;
  onNext: () => void;
  dermatologists: Dermatologist[];
  hidden: ID[];
  counts: Map<ID, number>;
  onToggleDerm: (id: ID) => void;
  onShowAll: () => void;
  statusFilter: StatusFilter;
  onStatusFilter: (f: StatusFilter) => void;
}) {
  const filters: StatusFilter[] = ["all", "active", ...APPOINTMENT_STATUSES];
  const items: MenuItem[] = filters.map((f, i) => ({
    label: STATUS_FILTER_LABEL[f],
    hint: f === statusFilter ? "✓" : undefined,
    divider: i === 2,
    onClick: () => onStatusFilter(f),
  }));
  const anyHidden = hidden.length > 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="secondary" onClick={onToday} disabled={isCurrent} aria-label="Go to today">
            Today
          </Button>
          <div className="flex items-center">
            <Button size="icon-sm" variant="ghost" icon={ChevronLeft} aria-label="Previous" onClick={onPrev} />
            <Button size="icon-sm" variant="ghost" icon={ChevronRight} aria-label="Next" onClick={onNext} />
          </div>
        </div>
        <h2 className="min-w-0 flex-1 truncate font-display text-[20px] font-[500] tracking-[-0.015em] text-ink-950 sm:text-[22px]" aria-live="polite">
          {title}
        </h2>
        <Segmented
          options={VIEW_OPTIONS}
          value={view}
          onChange={onView}
          size="sm"
          ariaLabel="Calendar view"
          className="w-full justify-between sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="scroll-thin -mx-1 flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-1 py-0.5">
          {dermatologists.map((d) => {
            const off = hidden.includes(d.id);
            const tone = TONE_CLASSES[d.tone];
            return (
              <button
                key={d.id}
                type="button"
                aria-pressed={!off}
                onClick={() => onToggleDerm(d.id)}
                title={off ? `Show ${d.name}` : `Hide ${d.name}`}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center gap-2 rounded-full pl-2.5 pr-3 text-[12.5px] font-medium ring-1 ring-inset transition-[background,color,box-shadow] duration-150",
                  off
                    ? "bg-transparent text-ink-400 ring-line hover:text-ink-600"
                    : "bg-white text-ink-800 shadow-[0_1px_2px_rgb(15_23_42/0.05)] ring-line-strong hover:ring-ink-300",
                )}
              >
                <span className={cn("h-2 w-2 rounded-full transition-colors", off ? "bg-transparent ring-[1.5px] ring-ink-300" : tone.dot)} />
                <span className={cn(off && "line-through decoration-ink-300")}>{d.name}</span>
                <span className={cn("rounded-full px-1.5 text-[11px] tabular", off ? "bg-ink-900/[0.03]" : "bg-ink-900/5 text-ink-500")}>
                  {counts.get(d.id) ?? 0}
                </span>
              </button>
            );
          })}
          {anyHidden && (
            <button type="button" onClick={onShowAll} className="shrink-0 px-2 text-[12.5px] font-medium text-brand-700 hover:underline">
              Show all
            </button>
          )}
        </div>
        <Menu
          width={230}
          items={items}
          trigger={(open, toggle) => (
            <Button
              size="sm"
              variant={statusFilter === "all" ? "secondary" : "subtle"}
              icon={Filter}
              iconRight={ChevronDown}
              onClick={toggle}
              aria-expanded={open}
              aria-haspopup="menu"
            >
              {statusFilter === "all" ? "Status" : STATUS_FILTER_LABEL[statusFilter]}
            </Button>
          )}
        />
      </div>
    </div>
  );
}
