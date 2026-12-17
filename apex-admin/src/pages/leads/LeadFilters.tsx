import { useCallback, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDownAZ,
  ArrowDownWideNarrow,
  ArrowUpDown,
  ArrowUpNarrowWide,
  BellRing,
  Calendar,
  CalendarClock,
  Check,
  ChevronDown,
  CircleDot,
  Columns3,
  List,
  Radio,
  Stethoscope,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { EMPTY_LEAD_FILTERS, LEAD_SOURCES, LEAD_STATUSES, type DatePreset, type FollowUpFilter, type LeadFilters as Filters, type LeadSort } from "@/data/api/leads";
import type { ServiceRow, StaffDirRow } from "@/data/api/appointments";
import { Checkbox, Input, Menu, SearchInput, Segmented } from "@/components/ui";
import { useDismiss } from "@/lib/hooks";
import { cn, formatDateShort } from "@/lib/utils";
import { istToday } from "@/features/appointments/schedule";
import { DATE_PRESET_LABEL, LEAD_STATUS_LABEL, LEAD_STATUS_TONE, SORT_LABEL, SOURCE_LABEL, SOURCE_TONE, TONE_DOT, type ViewMode } from "./leadUtils";

function FilterPopover({
  label,
  icon: Icon,
  value,
  active,
  widthClass = "sm:w-[248px]",
  children,
}: {
  label: string;
  icon: LucideIcon;
  value?: string;
  active: boolean;
  widthClass?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss<HTMLDivElement>(open, close);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-medium transition-[background,color,box-shadow] duration-150",
          active
            ? "bg-brand-50 text-brand-800 shadow-[0_0_0_1px_rgb(13_148_136/0.28)] hover:bg-brand-100/70"
            : "bg-white text-ink-700 shadow-[0_1px_2px_rgb(15_23_42/0.05),0_0_0_1px_var(--color-line-strong)] hover:bg-canvas hover:text-ink-900",
          open && !active && "bg-canvas text-ink-900",
        )}
      >
        <Icon size={14} className={active ? "text-brand-600" : "text-ink-400"} />
        {label}
        {value && (
          <>
            <span className={active ? "text-brand-600/50" : "text-ink-300"}>·</span>
            <span className="max-w-[140px] truncate font-semibold">{value}</span>
          </>
        )}
        <ChevronDown size={13} className={cn("opacity-60 transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label={`${label} filter`}
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              "absolute left-0 top-[calc(100%+6px)] z-50 origin-top-left rounded-xl bg-white p-1 shadow-pop max-sm:fixed max-sm:inset-x-3 max-sm:bottom-3 max-sm:top-auto",
              widthClass,
            )}
          >
            {children(close)}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function PopoverFooter({ onClear, disabled, children }: { onClear: () => void; disabled: boolean; children?: ReactNode }) {
  return (
    <div className="mt-1 flex items-center justify-between gap-2 border-t border-line px-1.5 pb-0.5 pt-1.5">
      <div>{children}</div>
      <button
        type="button"
        disabled={disabled}
        onClick={onClear}
        className="rounded-md px-1.5 py-0.5 text-[12px] font-medium text-ink-500 transition-colors hover:text-ink-900 disabled:opacity-40"
      >
        Clear
      </button>
    </div>
  );
}

function OptionRow({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onClick}
      className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] transition-colors hover:bg-muted", selected ? "text-ink-900" : "text-ink-700")}
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {selected && <Check size={14} className="shrink-0 text-brand-600" />}
    </button>
  );
}

const SORT_ICON: Record<LeadSort, LucideIcon> = {
  newest: ArrowDownWideNarrow,
  oldest: ArrowUpNarrowWide,
  name: ArrowDownAZ,
  preferred: CalendarClock,
  follow_up: BellRing,
};

const FOLLOW_UP_LABEL: Record<Exclude<FollowUpFilter, "">, string> = {
  due: "Due (today or earlier)",
  overdue: "Overdue",
  today: "Due today",
  upcoming: "Upcoming",
};

function toggleIn<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export function activeFilterCount(f: Filters): number {
  return (
    (f.statuses.length ? 1 : 0) +
    (f.sources.length ? 1 : 0) +
    (f.assignee ? 1 : 0) +
    (f.serviceId ? 1 : 0) +
    (f.followUp ? 1 : 0) +
    (f.archived ? 1 : 0) +
    (f.date !== "any" && (f.date !== "custom" || f.from || f.to) ? 1 : 0)
  );
}

export function LeadFilters({
  search,
  onSearch,
  filters,
  onFilters,
  sort,
  onSort,
  view,
  onView,
  staff,
  services,
}: {
  search: string;
  onSearch: (v: string) => void;
  filters: Filters;
  onFilters: (f: Filters) => void;
  sort: LeadSort;
  onSort: (s: LeadSort) => void;
  view: ViewMode;
  onView: (v: ViewMode) => void;
  staff: StaffDirRow[];
  services: ServiceRow[];
}) {
  const set = (patch: Partial<Filters>) => onFilters({ ...filters, ...patch });
  const anyActive = activeFilterCount(filters) > 0;
  const multiLabel = (list: string[]) => (list.length === 0 ? undefined : list.length === 1 ? list[0] : String(list.length));
  const dateActive = filters.date !== "any" && (filters.date !== "custom" || Boolean(filters.from || filters.to));
  const dateValue = !dateActive
    ? undefined
    : filters.date === "custom"
      ? `${filters.from ? formatDateShort(filters.from) : "…"} – ${filters.to ? formatDateShort(filters.to) : "…"}`
      : DATE_PRESET_LABEL[filters.date];
  const today = istToday();
  const activeStaff = staff.filter((s) => s.is_active);
  const assigneeLabel =
    filters.assignee === "me" ? "Me" : filters.assignee === "none" ? "Unassigned" : filters.assignee ? staff.find((s) => s.id === filters.assignee)?.full_name ?? "1" : undefined;

  return (
    <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center">
      <SearchInput value={search} onChange={onSearch} placeholder="Search name, phone, email, LD-/APX- ref or concern…" className="w-full xl:w-[320px]" />

      <div className="flex flex-wrap items-center gap-2">
        <FilterPopover label="Status" icon={CircleDot} active={filters.statuses.length > 0 || filters.archived} value={filters.archived ? "Archived" : multiLabel(filters.statuses.map((s) => LEAD_STATUS_LABEL[s]))}>
          {() => (
            <div role="listbox" aria-multiselectable="true">
              {LEAD_STATUSES.map((s) => (
                <div key={s}>
                  <Checkbox
                    checked={filters.statuses.includes(s)}
                    onChange={() => set({ statuses: toggleIn(filters.statuses, s) })}
                    className="w-full rounded-lg px-2.5 py-[6px] hover:bg-muted"
                    label={
                      <span className="flex flex-1 items-center gap-2">
                        <span className={cn("h-[7px] w-[7px] rounded-full", TONE_DOT[LEAD_STATUS_TONE[s]])} />
                        <span className="flex-1">{LEAD_STATUS_LABEL[s]}</span>
                      </span>
                    }
                  />
                </div>
              ))}
              <PopoverFooter disabled={!filters.statuses.length && !filters.archived} onClear={() => set({ statuses: [], archived: false })}>
                <Checkbox checked={filters.archived} onChange={(v) => set({ archived: v })} label={<span className="text-[12px]">Archived only</span>} className="px-1" />
              </PopoverFooter>
            </div>
          )}
        </FilterPopover>

        <FilterPopover label="Source" icon={Radio} active={filters.sources.length > 0} value={multiLabel(filters.sources.map((s) => SOURCE_LABEL[s]))}>
          {() => (
            <div role="listbox" aria-multiselectable="true">
              {LEAD_SOURCES.map((s) => (
                <div key={s}>
                  <Checkbox
                    checked={filters.sources.includes(s)}
                    onChange={() => set({ sources: toggleIn(filters.sources, s) })}
                    className="w-full rounded-lg px-2.5 py-[6px] hover:bg-muted"
                    label={
                      <span className="flex flex-1 items-center gap-2">
                        <span className={cn("h-[7px] w-[7px] rounded-full", TONE_DOT[SOURCE_TONE[s]])} />
                        <span className="flex-1">{SOURCE_LABEL[s]}</span>
                      </span>
                    }
                  />
                </div>
              ))}
              <PopoverFooter disabled={!filters.sources.length} onClear={() => set({ sources: [] })} />
            </div>
          )}
        </FilterPopover>

        <FilterPopover label="Assigned" icon={UserRound} active={!!filters.assignee} value={assigneeLabel} widthClass="sm:w-[260px]">
          {(close) => (
            <div role="listbox" className="scroll-thin max-h-[340px] overflow-y-auto">
              {[
                { v: "", l: "Anyone" },
                { v: "me", l: "Assigned to me" },
                { v: "none", l: "Unassigned" },
              ].map((o) => (
                <OptionRow
                  key={o.v}
                  selected={filters.assignee === o.v}
                  onClick={() => {
                    set({ assignee: o.v });
                    close();
                  }}
                >
                  {o.l}
                </OptionRow>
              ))}
              {activeStaff.length > 0 && <div className="my-1 h-px bg-line" />}
              {activeStaff.map((s) => (
                <OptionRow
                  key={s.id}
                  selected={filters.assignee === s.id}
                  onClick={() => {
                    set({ assignee: s.id });
                    close();
                  }}
                >
                  {s.full_name}
                </OptionRow>
              ))}
            </div>
          )}
        </FilterPopover>

        <FilterPopover label="Service" icon={Stethoscope} active={!!filters.serviceId} value={services.find((s) => s.id === filters.serviceId)?.name} widthClass="sm:w-[280px]">
          {(close) => (
            <div role="listbox" className="scroll-thin max-h-[340px] overflow-y-auto">
              <OptionRow
                selected={!filters.serviceId}
                onClick={() => {
                  set({ serviceId: "" });
                  close();
                }}
              >
                All services
              </OptionRow>
              <div className="my-1 h-px bg-line" />
              {services.map((s) => (
                <OptionRow
                  key={s.id}
                  selected={filters.serviceId === s.id}
                  onClick={() => {
                    set({ serviceId: s.id });
                    close();
                  }}
                >
                  {s.name}
                </OptionRow>
              ))}
            </div>
          )}
        </FilterPopover>

        <FilterPopover label="Follow-up" icon={BellRing} active={!!filters.followUp} value={filters.followUp ? FOLLOW_UP_LABEL[filters.followUp] : undefined}>
          {(close) => (
            <div role="listbox">
              <OptionRow
                selected={!filters.followUp}
                onClick={() => {
                  set({ followUp: "" });
                  close();
                }}
              >
                Any
              </OptionRow>
              {(Object.keys(FOLLOW_UP_LABEL) as Exclude<FollowUpFilter, "">[]).map((k) => (
                <OptionRow
                  key={k}
                  selected={filters.followUp === k}
                  onClick={() => {
                    set({ followUp: k });
                    close();
                  }}
                >
                  {FOLLOW_UP_LABEL[k]}
                </OptionRow>
              ))}
            </div>
          )}
        </FilterPopover>

        <FilterPopover label="Created" icon={Calendar} active={dateActive} value={dateValue} widthClass="sm:w-[264px]">
          {(close) => (
            <div role="listbox">
              {(Object.keys(DATE_PRESET_LABEL) as DatePreset[]).map((p) => (
                <OptionRow
                  key={p}
                  selected={filters.date === p}
                  onClick={() => {
                    if (p === "custom") set({ date: "custom", from: filters.from || "", to: filters.to || today });
                    else {
                      set({ date: p, from: "", to: "" });
                      close();
                    }
                  }}
                >
                  {DATE_PRESET_LABEL[p]}
                </OptionRow>
              ))}
              {filters.date === "custom" && (
                <div className="mt-1 grid grid-cols-2 gap-2 border-t border-line px-1.5 pb-1.5 pt-2.5">
                  <label className="flex flex-col gap-1 text-[11.5px] font-medium text-ink-500">
                    From
                    <Input type="date" value={filters.from} max={filters.to || today} onChange={(e) => set({ from: e.target.value })} className="h-8 px-2 text-[12.5px]" />
                  </label>
                  <label className="flex flex-col gap-1 text-[11.5px] font-medium text-ink-500">
                    To
                    <Input type="date" value={filters.to} min={filters.from || undefined} max={today} onChange={(e) => set({ to: e.target.value })} className="h-8 px-2 text-[12.5px]" />
                  </label>
                </div>
              )}
            </div>
          )}
        </FilterPopover>

        <AnimatePresence>
          {anyActive && (
            <motion.button
              type="button"
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -4 }}
              transition={{ duration: 0.15 }}
              onClick={() => onFilters(EMPTY_LEAD_FILTERS)}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-ink-500 transition-colors hover:bg-ink-900/[0.04] hover:text-ink-900"
            >
              <X size={13} />
              Clear filters
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      <div className="flex items-center gap-2 xl:ml-auto">
        <Menu
          width={200}
          trigger={(open, toggle) => (
            <button
              type="button"
              onClick={toggle}
              aria-expanded={open}
              aria-haspopup="menu"
              aria-label={`Sort: ${SORT_LABEL[sort]}`}
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-medium text-ink-600 transition-colors hover:bg-ink-900/[0.045] hover:text-ink-900"
            >
              <ArrowUpDown size={14} className="text-ink-400" />
              {SORT_LABEL[sort]}
            </button>
          )}
          items={(Object.keys(SORT_LABEL) as LeadSort[]).map((k) => ({
            label: SORT_LABEL[k],
            icon: SORT_ICON[k],
            hint: k === sort ? "✓" : undefined,
            onClick: () => onSort(k),
          }))}
        />
        <Segmented<ViewMode>
          size="sm"
          ariaLabel="View"
          value={view}
          onChange={onView}
          className="ml-auto xl:ml-0"
          options={[
            { value: "table", label: "Table", icon: List },
            { value: "board", label: "Board", icon: Columns3 },
          ]}
        />
      </div>
    </div>
  );
}
