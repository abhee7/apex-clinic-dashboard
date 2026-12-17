import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Search, UserPlus, X } from "lucide-react";
import type { DB, ID, Service } from "@/types";
import { Avatar, Badge, Button } from "@/components/ui";
import { cn, formatPhone, matchPerson } from "@/lib/utils";

export interface PersonPick {
  kind: "patient" | "lead";
  id: ID;
  patientId?: ID;
  leadId?: ID;
  name: string;
  phone: string;
  concern: Service;
  meta: string;
}

function toPicks(db: DB, query: string, withLeads: boolean): { groups: Array<{ label: string; items: PersonPick[] }>; total: number } {
  const q = query.trim();
  const match = (name: string, id: string, phone: string) => matchPerson(q, phone, [name, id]);

  const patients: PersonPick[] = [];
  const patientLimit = !withLeads || q ? 6 : 4;
  const sortedPatients = q ? db.patients : [...db.patients].sort((a, b) => b.registeredAt.localeCompare(a.registeredAt));
  for (const p of sortedPatients) {
    if (patients.length >= patientLimit) break;
    if (!match(p.name, p.id, p.phone)) continue;
    patients.push({
      kind: "patient",
      id: p.id,
      patientId: p.id,
      leadId: p.leadId,
      name: p.name,
      phone: p.phone,
      concern: p.concern,
      meta: `${p.id} · ${formatPhone(p.phone)}`,
    });
  }

  const leads: PersonPick[] = [];
  if (withLeads) {
    const openLeads = db.leads
      .filter((l) => l.status !== "Converted" && l.status !== "Lost" && !l.patientId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const l of openLeads) {
      if (leads.length >= (q ? 4 : 3)) break;
      if (!match(l.name, l.id, l.phone)) continue;
      leads.push({
        kind: "lead",
        id: l.id,
        leadId: l.id,
        name: l.name,
        phone: l.phone,
        concern: l.concern,
        meta: `${l.id} · ${l.status} · ${formatPhone(l.phone)}`,
      });
    }
  }

  const groups = [
    { label: q ? "Patients" : "Recent patients", items: patients },
    { label: q ? "Open enquiries" : "Latest enquiries", items: leads },
  ].filter((g) => g.items.length);
  return { groups, total: patients.length + leads.length };
}

/**
 * Search existing patients (and, unless `patientsOnly`, open leads) by name, phone or ID.
 * Results render inline (no clipping inside modals). `onWalkIn` adds a "New walk-in" option.
 */
export function PatientCombobox({
  db,
  onPick,
  onWalkIn,
  patientsOnly = false,
  defaultOpen = false,
  autoFocus,
  invalid,
  id,
}: {
  db: DB;
  onPick: (p: PersonPick) => void;
  onWalkIn?: (query: string) => void;
  patientsOnly?: boolean;
  /** Show the suggestions straight away (before the input is clicked). */
  defaultOpen?: boolean;
  autoFocus?: boolean;
  invalid?: boolean;
  id?: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(defaultOpen);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const { groups, total } = useMemo(() => toPicks(db, query, !patientsOnly), [db, query, patientsOnly]);
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const optionCount = flat.length + (onWalkIn ? 1 : 0); // + "New walk-in"

  const choose = (index: number) => {
    if (index < flat.length) onPick(flat[index]);
    else if (onWalkIn) onWalkIn(query);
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

  let index = -1;
  return (
    <div>
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && optionCount ? `${listId}-${active}` : undefined}
          aria-invalid={invalid || undefined}
          aria-label={patientsOnly ? "Search patients" : "Search patients and enquiries"}
          value={query}
          placeholder={patientsOnly ? "Search by name, phone or patient ID" : "Search by name, phone or ID (PT-…, LD-…)"}
          autoComplete="off"
          autoFocus={autoFocus}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onClick={() => setOpen(true)}
          onBlur={() => {
            // The payments picker (patientsOnly) keeps its list visible, as it did before the merge.
            if (!patientsOnly) setOpen(false);
          }}
          onKeyDown={onKeyDown}
          className={cn(
            "h-10 w-full rounded-[10px] bg-white pl-9 pr-9 text-[13.5px] text-ink-900 shadow-[0_1px_2px_rgb(15_23_42/0.04)] ring-1 ring-inset ring-line-strong transition-[box-shadow] placeholder:text-ink-400 hover:ring-ink-300 focus:outline-none focus:shadow-glow focus:ring-[1.5px] focus:ring-brand-500",
            invalid && "ring-rose-400",
          )}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            className="absolute right-2.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full text-ink-400 hover:bg-muted hover:text-ink-700"
          >
            <X size={12} />
          </button>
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
              {total === 0 && (
                <p className="px-3 py-3 text-[12.5px] text-ink-500">
                  {patientsOnly ? "No patient matches" : "No patient or open enquiry matches"} “{query.trim()}”.
                </p>
              )}
              {groups.map((g) => (
                <div key={g.label} className="pb-1">
                  <div className="px-2.5 pb-1 pt-2 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-400">{g.label}</div>
                  {g.items.map((p) => {
                    index++;
                    const i = index;
                    return (
                      <button
                        key={`${p.kind}-${p.id}`}
                        id={`${listId}-${i}`}
                        type="button"
                        role="option"
                        aria-selected={active === i}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setActive(i)}
                        onClick={() => choose(i)}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors",
                          active === i ? "bg-muted" : "hover:bg-muted/70",
                        )}
                      >
                        <Avatar name={p.name} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-medium text-ink-900">{p.name}</span>
                          <span className="block truncate text-[12px] text-ink-500 tabular">{p.meta}</span>
                        </span>
                        <Badge size="sm" tone={p.kind === "patient" ? "teal" : "sky"}>
                          {p.kind === "patient" ? "Patient" : "Lead"}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
              ))}
              {onWalkIn && (
                <div className="border-t border-line pt-1">
                  <button
                    id={`${listId}-${flat.length}`}
                    type="button"
                    role="option"
                    aria-selected={active === flat.length}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(flat.length)}
                    onClick={() => choose(flat.length)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-brand-700 transition-colors",
                      active === flat.length ? "bg-brand-50" : "hover:bg-brand-50/70",
                    )}
                  >
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-50 ring-1 ring-brand-600/15">
                      <UserPlus size={15} />
                    </span>
                    New walk-in patient{query.trim() ? ` “${query.trim()}”` : ""}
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

/** Compact chip for the chosen patient / lead / walk-in. */
export function SelectedPatientChip({
  name,
  phone,
  patientId,
  leadId,
  onChange,
}: {
  name: string;
  phone: string;
  patientId?: string;
  leadId?: string;
  onChange: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-canvas px-3 py-2.5 ring-1 ring-line">
      <Avatar name={name || "?"} size="md" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="truncate text-[14px] font-semibold text-ink-900">{name}</span>
          {patientId ? (
            <Badge size="sm" tone="teal">{patientId}</Badge>
          ) : leadId ? (
            <Badge size="sm" tone="sky">Lead {leadId}</Badge>
          ) : (
            <Badge size="sm" tone="champagne">Walk-in</Badge>
          )}
        </div>
        <div className="mt-0.5 text-[12.5px] text-ink-500 tabular">{formatPhone(phone)}</div>
      </div>
      <Button size="xs" variant="ghost" onClick={onChange}>
        Change
      </Button>
    </div>
  );
}

/** Controlled patient-only select: the chip once a patient is chosen, else the search combobox. */
export function PatientSelect({
  db,
  value,
  onChange,
  invalid,
  id,
}: {
  db: DB;
  value: ID;
  onChange: (patientId: ID) => void;
  invalid?: boolean;
  id?: string;
}) {
  const [browsing, setBrowsing] = useState(false);
  const selected = value ? db.patients.find((p) => p.id === value) : undefined;
  if (selected && !browsing) {
    return <SelectedPatientChip name={selected.name} phone={selected.phone} patientId={selected.id} onChange={() => setBrowsing(true)} />;
  }
  return (
    <PatientCombobox
      db={db}
      id={id}
      patientsOnly
      defaultOpen
      autoFocus={browsing}
      invalid={invalid}
      onPick={(p) => {
        if (p.patientId) onChange(p.patientId);
        setBrowsing(false);
      }}
    />
  );
}
