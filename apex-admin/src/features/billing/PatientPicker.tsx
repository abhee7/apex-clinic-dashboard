import { useState } from "react";
import { Loader2, UserRound, X } from "lucide-react";
import { Avatar, SearchInput } from "@/components/ui";
import { usePatientSearch, type PatientBrief } from "@/data/api/billing";
import { useDebounced } from "@/lib/hooks";
import { formatPhone } from "@/lib/utils";

/** Server-side patient search (name, patient no. or phone) with a selected-patient chip. */
export function PatientPicker({
  value,
  onChange,
  disabled,
  invalid,
}: {
  value: PatientBrief | null;
  onChange: (p: PatientBrief | null) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 250);
  const search = usePatientSearch(dq);
  const hits = search.data ?? [];

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-[10px] bg-white px-3 py-2 ring-1 ring-inset ring-line-strong">
        <Avatar name={value.full_name} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-medium text-ink-900">{value.full_name}</p>
          <p className="truncate text-[12px] text-ink-500">
            <span className="font-mono">{value.patient_no}</span> · {formatPhone(value.phone_e164)}
          </p>
        </div>
        {!disabled && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="grid h-7 w-7 place-items-center rounded-lg text-ink-400 hover:bg-muted hover:text-ink-700"
            aria-label="Change patient"
          >
            <X size={14} />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="relative">
      <div className={invalid ? "rounded-[10px] ring-1 ring-rose-400" : undefined}>
        <SearchInput value={q} onChange={setQ} placeholder="Search patient by name, PT number or phone" />
      </div>
      {dq.trim().length >= 2 && (
        <div className="absolute inset-x-0 top-[calc(100%+6px)] z-20 overflow-hidden rounded-xl bg-white p-1 shadow-pop">
          {search.isFetching && !hits.length ? (
            <div className="flex items-center gap-2 px-3 py-3 text-[12.5px] text-ink-500">
              <Loader2 size={14} className="animate-spin" /> Searching…
            </div>
          ) : hits.length === 0 ? (
            <div className="flex items-center gap-2 px-3 py-3 text-[12.5px] text-ink-500">
              <UserRound size={14} /> No active patient matches “{dq.trim()}”. Register the patient first in Patients.
            </div>
          ) : (
            <ul role="listbox" aria-label="Patients">
              {hits.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    onClick={() => {
                      onChange(p);
                      setQ("");
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-muted"
                  >
                    <Avatar name={p.full_name} size="xs" />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-900">{p.full_name}</span>
                    <span className="shrink-0 font-mono text-[11.5px] text-ink-400">{p.patient_no}</span>
                    <span className="hidden shrink-0 text-[11.5px] text-ink-400 sm:inline">{formatPhone(p.phone_e164)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
