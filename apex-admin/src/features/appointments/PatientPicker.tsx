import { useId, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Search, UserPlus, X } from "lucide-react";
import { Avatar, Badge, Button } from "@/components/ui";
import { usePatientLite, usePatientSearch, type PatientLite } from "@/data/api/appointments";
import { useDebounced } from "@/lib/hooks";
import { cn, formatPhone } from "@/lib/utils";

/**
 * Server-side patient search (name, phone, patient no.). Results render inline so they're never
 * clipped inside modals. `onNew` adds a "New patient" option that receives the typed text.
 */
export function PatientCombobox({
  onPick,
  onNew,
  defaultOpen = false,
  autoFocus,
  invalid,
  id,
}: {
  onPick: (p: PatientLite) => void;
  onNew?: (query: string) => void;
  defaultOpen?: boolean;
  autoFocus?: boolean;
  invalid?: boolean;
  id?: string;
}) {
  const [query, setQuery] = useState("");
  const debounced = useDebounced(query, 220);
  const [open, setOpen] = useState(defaultOpen);
  const [active, setActive] = useState(0);
  const listId = useId();
  const search = usePatientSearch(debounced);
  const items = search.data ?? [];
  const optionCount = items.length + (onNew ? 1 : 0);

  const choose = (index: number) => {
    if (index < items.length) onPick(items[index]);
    else if (onNew) onNew(query);
    else return;
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (optionCount) setActive((a) => (a + 1) % optionCount);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (optionCount) setActive((a) => (a - 1 + optionCount) % optionCount);
    } else if (e.key === "Enter") {
      if (!open) return;
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div>
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && optionCount ? `${listId}-${active}` : undefined}
          aria-invalid={invalid || undefined}
          aria-label="Search patients"
          value={query}
          placeholder="Search by name, phone or patient no. (PT-…)"
          autoComplete="off"
          autoFocus={autoFocus}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onClick={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className={cn(
            "h-10 w-full rounded-[10px] bg-white pl-9 pr-9 text-[13.5px] text-ink-900 shadow-[0_1px_2px_rgb(15_23_42/0.04)] ring-1 ring-inset ring-line-strong transition-[box-shadow] placeholder:text-ink-400 hover:ring-ink-300 focus:outline-none focus:shadow-glow focus:ring-[1.5px] focus:ring-brand-500",
            invalid && "ring-rose-400",
          )}
        />
        {search.isFetching ? (
          <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-ink-400" />
        ) : (
          query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery("")}
              className="absolute right-2.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full text-ink-400 hover:bg-muted hover:text-ink-700"
            >
              <X size={12} />
            </button>
          )
        )}
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div id={listId} role="listbox" className="scroll-thin mt-2 max-h-[280px] overflow-y-auto rounded-xl bg-white p-1 ring-1 ring-line">
              {search.isError && <p className="px-3 py-3 text-[12.5px] text-rose-600">Couldn't search patients. Check your connection.</p>}
              {!search.isLoading && !search.isError && items.length === 0 && (
                <p className="px-3 py-3 text-[12.5px] text-ink-500">
                  {debounced.trim() ? <>No patient matches “{debounced.trim()}”.</> : "No patients registered yet."}
                </p>
              )}
              {items.length > 0 && (
                <div className="px-2.5 pb-1 pt-2 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-400">
                  {debounced.trim() ? "Patients" : "Recently registered"}
                </div>
              )}
              {items.map((p, i) => (
                <button
                  key={p.id}
                  id={`${listId}-${i}`}
                  type="button"
                  role="option"
                  aria-selected={active === i}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(i)}
                  className={cn("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors", active === i ? "bg-muted" : "hover:bg-muted/70")}
                >
                  <Avatar name={p.full_name} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium text-ink-900">{p.full_name}</span>
                    <span className="block truncate text-[12px] text-ink-500 tabular">
                      {p.patient_no} · {formatPhone(p.phone_e164)}
                    </span>
                  </span>
                  <Badge size="sm" tone="teal">
                    Patient
                  </Badge>
                </button>
              ))}
              {onNew && (
                <div className="border-t border-line pt-1">
                  <button
                    id={`${listId}-${items.length}`}
                    type="button"
                    role="option"
                    aria-selected={active === items.length}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(items.length)}
                    onClick={() => choose(items.length)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-brand-700 transition-colors",
                      active === items.length ? "bg-brand-50" : "hover:bg-brand-50/70",
                    )}
                  >
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-50 ring-1 ring-brand-600/15">
                      <UserPlus size={15} />
                    </span>
                    New patient{query.trim() ? ` “${query.trim()}”` : ""}
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Compact chip for the chosen patient or enquiry. */
export function SelectedPatientChip({
  name,
  phone,
  badge,
  badgeTone = "teal",
  onChange,
}: {
  name: string;
  phone: string;
  badge: string;
  badgeTone?: "teal" | "sky" | "champagne";
  onChange?: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-canvas px-3 py-2.5 ring-1 ring-line">
      <Avatar name={name || "?"} size="md" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="truncate text-[14px] font-semibold text-ink-900">{name}</span>
          <Badge size="sm" tone={badgeTone}>
            {badge}
          </Badge>
        </div>
        <div className="mt-0.5 text-[12.5px] text-ink-500 tabular">{formatPhone(phone)}</div>
      </div>
      {onChange && (
        <Button size="xs" variant="ghost" onClick={onChange}>
          Change
        </Button>
      )}
    </div>
  );
}

/** Controlled patient select (chip once chosen, else the search). For other modules' forms. */
export function PatientSelect({ value, onChange, invalid, id }: { value: string; onChange: (patientId: string) => void; invalid?: boolean; id?: string }) {
  const [browsing, setBrowsing] = useState(false);
  const selected = usePatientLite(value || null);
  if (value && selected.data && !browsing) {
    return (
      <SelectedPatientChip name={selected.data.full_name} phone={selected.data.phone_e164} badge={selected.data.patient_no} onChange={() => setBrowsing(true)} />
    );
  }
  return (
    <PatientCombobox
      id={id}
      defaultOpen
      autoFocus={browsing}
      invalid={invalid}
      onPick={(p) => {
        onChange(p.id);
        setBrowsing(false);
      }}
    />
  );
}
