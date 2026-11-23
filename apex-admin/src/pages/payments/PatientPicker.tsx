import { useMemo, useState } from "react";
import { Search, UserRound } from "lucide-react";
import { Avatar, Button, Input } from "@/components/ui";
import { cn, formatPhone } from "@/lib/utils";
import type { Patient } from "@/types";

/** Inline searchable patient select (list renders in-flow, so it never gets clipped inside a modal). */
export function PatientPicker({
  patients,
  value,
  onChange,
  invalid,
  id,
}: {
  patients: Patient[];
  value: string;
  onChange: (id: string) => void;
  invalid?: boolean;
  id?: string;
}) {
  const [q, setQ] = useState("");
  const [browsing, setBrowsing] = useState(false);
  const selected = patients.find((p) => p.id === value);

  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = needle.replace(/\D/g, "");
    const list = needle
      ? patients.filter(
          (p) =>
            p.name.toLowerCase().includes(needle) ||
            p.id.toLowerCase().includes(needle) ||
            (digits.length >= 3 && p.phone.includes(digits)),
        )
      : [...patients].sort((a, b) => b.registeredAt.localeCompare(a.registeredAt));
    return list.slice(0, 6);
  }, [patients, q]);

  if (selected && !browsing) {
    return (
      <div className="flex items-center gap-3 rounded-xl bg-muted/70 px-3 py-2.5 ring-1 ring-inset ring-line">
        <Avatar name={selected.name} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-medium text-ink-900">{selected.name}</p>
          <p className="truncate text-[12px] text-ink-500 tabular">
            {formatPhone(selected.phone)} · <span className="font-mono">{selected.id}</span>
          </p>
        </div>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            setQ("");
            setBrowsing(true);
          }}
        >
          Change
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <Input
        id={id}
        icon={Search}
        value={q}
        invalid={invalid}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search by name, phone or patient ID"
        autoComplete="off"
        role="combobox"
        aria-expanded
        aria-controls={`${id ?? "patient"}-list`}
      />
      <div id={`${id ?? "patient"}-list`} role="listbox" className="overflow-hidden rounded-xl ring-1 ring-inset ring-line">
        {matches.length === 0 ? (
          <p className="flex items-center gap-2 px-3 py-3 text-[12.5px] text-ink-500">
            <UserRound size={14} /> No patients match “{q}”.
          </p>
        ) : (
          matches.map((p, i) => (
            <button
              key={p.id}
              type="button"
              role="option"
              aria-selected={p.id === value}
              onClick={() => {
                onChange(p.id);
                setBrowsing(false);
              }}
              className={cn(
                "flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-muted/80",
                i > 0 && "border-t border-line/70",
                p.id === value && "bg-brand-50/50",
              )}
            >
              <Avatar name={p.name} size="xs" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-900">{p.name}</span>
              <span className="hidden text-[12px] text-ink-500 tabular sm:inline">{formatPhone(p.phone)}</span>
              <span className="font-mono text-[11.5px] text-ink-400">{p.id}</span>
            </button>
          ))
        )}
        {!q && <p className="border-t border-line/70 bg-canvas/60 px-3 py-1.5 text-[11.5px] text-ink-400">Recently registered · type to search all {patients.length}</p>}
      </div>
    </div>
  );
}
