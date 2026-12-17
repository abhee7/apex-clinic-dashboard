import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, ExternalLink, History } from "lucide-react";
import { AUDIT_ACTIONS, AUDIT_PAGE_SIZE, AUDITED_TABLES, useAuditLog, type AuditFilters, type AuditRow } from "@/data/api/audit";
import { useStaffDirectory } from "@/data/api/staff";
import { errorMessage } from "@/lib/supabase";
import { useDebounced } from "@/lib/hooks";
import { cn, isRecord, timeAgo } from "@/lib/utils";
import { Badge, Button, Card, EmptyState, Input, Pagination, Select, SkeletonTable } from "@/components/ui";
import { formatDateTimeIST, type Tone } from "@/pages/staff/staffUtils";

const TABLE_LABEL: Record<string, string> = {
  patients: "Patients",
  patient_documents: "Patient documents",
  leads: "Leads",
  appointments: "Appointments",
  consultations: "Consultations",
  consultation_addenda: "Consultation addenda",
  prescriptions: "Prescriptions",
  prescription_items: "Prescription lines",
  invoices: "Invoices",
  invoice_items: "Invoice lines",
  payments: "Payments",
  refunds: "Refunds",
  patient_packages: "Patient packages",
  package_sessions: "Package sessions",
  stock_movements: "Stock movements",
  staff: "Staff",
  staff_leave: "Staff leave",
  clinic_settings: "Clinic settings",
};

const ACTION_META: Record<string, { label: string; tone: Tone }> = {
  INSERT: { label: "Created", tone: "teal" },
  UPDATE: { label: "Changed", tone: "sky" },
  DELETE: { label: "Deleted", tone: "rose" },
  ACCESS: { label: "Viewed", tone: "violet" },
  MERGE: { label: "Merged", tone: "champagne" },
  PURGE: { label: "Purged", tone: "neutral" },
};

/** Where a row id can be opened in the app. */
const ROW_LINK: Record<string, (id: string) => string> = {
  patients: (id) => `/patients?id=${id}`,
  leads: (id) => `/leads?id=${id}`,
  appointments: (id) => `/appointments?id=${id}`,
  consultations: (id) => `/consultations?id=${id}`,
  prescriptions: (id) => `/prescriptions?id=${id}`,
  invoices: (id) => `/billing?id=${id}`,
  patient_packages: (id) => `/packages?id=${id}`,
  staff: (id) => `/staff?id=${id}`,
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EMPTY: Omit<AuditFilters, "page"> = { table: "all", actor: "all", action: "all", from: "", to: "", rowId: "" };

export function AuditTab() {
  const directory = useStaffDirectory();
  const [f, setF] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const rowId = useDebounced(f.rowId, 300);
  const rowIdValid = !rowId.trim() || UUID_RE.test(rowId.trim()) || /^\d+$/.test(rowId.trim());
  const filters = { ...f, rowId: rowIdValid ? rowId : "", page };
  useEffect(() => setPage(1), [f.table, f.actor, f.action, f.from, f.to, rowId]);
  const list = useAuditLog(filters);
  const names = useMemo(() => new Map((directory.data ?? []).map((s) => [s.id, s.full_name])), [directory.data]);
  const [open, setOpen] = useState<number | null>(null);
  const rows = list.data?.rows ?? [];
  const filtered = JSON.stringify(f) !== JSON.stringify(EMPTY);
  const upd = (patch: Partial<typeof EMPTY>) => setF((x) => ({ ...x, ...patch }));

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink-900">Audit log</h3>
        <p className="mt-0.5 text-[12.5px] text-ink-500">
          Who created, changed, deleted or viewed patient, clinical, money and staff records. Written by the database itself; nobody can edit or delete entries.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-[170px_190px_150px_140px_140px_minmax(0,1fr)]">
          <Select aria-label="Record type" value={f.table} onChange={(e) => upd({ table: e.target.value })}>
            <option value="all">All record types</option>
            {AUDITED_TABLES.map((t) => (
              <option key={t} value={t}>
                {TABLE_LABEL[t] ?? t}
              </option>
            ))}
          </Select>
          <Select aria-label="Staff member" value={f.actor} onChange={(e) => upd({ actor: e.target.value })}>
            <option value="all">Everyone</option>
            <option value="system">System (automatic jobs)</option>
            {(directory.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.full_name}
                {s.is_active ? "" : " (deactivated)"}
              </option>
            ))}
          </Select>
          <Select aria-label="Action" value={f.action} onChange={(e) => upd({ action: e.target.value })}>
            <option value="all">All actions</option>
            {AUDIT_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {ACTION_META[a]?.label ?? a}
              </option>
            ))}
          </Select>
          <Input type="date" aria-label="From date" value={f.from} max={f.to || undefined} onChange={(e) => upd({ from: e.target.value })} />
          <Input type="date" aria-label="To date" value={f.to} min={f.from || undefined} onChange={(e) => upd({ to: e.target.value })} />
          <Input aria-label="Record id" placeholder="Record id (uuid)" value={f.rowId} invalid={!rowIdValid} onChange={(e) => upd({ rowId: e.target.value })} className="font-mono text-[12.5px]" />
        </div>
        {filtered && (
          <Button variant="ghost" size="xs" className="mt-2" onClick={() => setF(EMPTY)}>
            Clear filters
          </Button>
        )}
      </div>

      {list.isLoading ? (
        <SkeletonTable rows={8} cols={5} />
      ) : list.isError ? (
        <EmptyState icon={History} title="Couldn't load the audit log" description={errorMessage(list.error)} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={History}
          title={filtered ? "No entries match" : "No audit entries yet"}
          description={filtered ? "Try a wider date range or fewer filters." : "Entries appear as soon as staff create or change records."}
        />
      ) : (
        <>
          <ul className={cn("divide-y divide-line", list.isFetching && "opacity-70")}>
            {rows.map((r) => (
              <AuditItem key={r.id} r={r} actor={r.actor_id ? names.get(r.actor_id) ?? null : null} open={open === r.id} onToggle={() => setOpen((o) => (o === r.id ? null : r.id))} />
            ))}
          </ul>
          <Pagination page={page} total={list.data?.total ?? 0} onChange={setPage} pageSize={AUDIT_PAGE_SIZE} noun="entries" />
        </>
      )}
    </Card>
  );
}

function AuditItem({ r, actor, open, onToggle }: { r: AuditRow; actor: string | null; open: boolean; onToggle: () => void }) {
  const meta = ACTION_META[r.action] ?? { label: r.action, tone: "neutral" as Tone };
  const who = r.actor_id ? actor ?? "Former staff member" : r.actor_role === "system" ? "System" : r.actor_role ? `System (${r.actor_role})` : "System";
  const link = r.row_id && r.action !== "DELETE" && ROW_LINK[r.table_name] ? ROW_LINK[r.table_name](r.row_id) : null;
  const summary =
    r.action === "UPDATE" && r.changed_columns.length
      ? `${r.changed_columns.slice(0, 4).map(prettyCol).join(", ")}${r.changed_columns.length > 4 ? ` +${r.changed_columns.length - 4} more` : ""}`
      : r.action === "ACCESS" && isRecord(r.changed) && typeof r.changed.purpose === "string"
        ? `Purpose: ${r.changed.purpose}`
        : r.action === "PURGE" && isRecord(r.changed)
          ? `${String(r.changed.purged_count ?? "?")} records removed by the retention policy`
          : null;

  return (
    <li>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-canvas">
        <span className="mt-0.5 text-ink-300">{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge tone={meta.tone} size="sm">
              {meta.label}
            </Badge>
            <span className="text-[13px] font-medium text-ink-900">{TABLE_LABEL[r.table_name] ?? r.table_name}</span>
            <span className="text-[12.5px] text-ink-500">by {who}</span>
            {r.actor_role && r.actor_id && <span className="text-[11.5px] text-ink-400">({r.actor_role})</span>}
          </div>
          {summary && <p className="mt-0.5 truncate text-[12.5px] text-ink-500">{summary}</p>}
        </div>
        <span className="shrink-0 text-right text-[12px] text-ink-500" title={formatDateTimeIST(r.at)}>
          <span className="hidden sm:inline">{formatDateTimeIST(r.at)}</span>
          <span className="sm:hidden">{timeAgo(r.at)}</span>
        </span>
      </button>
      {open && (
        <div className="space-y-3 bg-canvas/50 px-5 pb-4 pl-12 pt-1">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-500">
            <span>
              Entry #{r.id} · {formatDateTimeIST(r.at)} IST
            </span>
            {r.row_id && (
              <span className="font-mono">
                Record {r.row_id}
                {link && (
                  <Link to={link} className="ml-2 inline-flex items-center gap-1 font-sans text-brand-700 hover:underline">
                    Open <ExternalLink size={11} />
                  </Link>
                )}
              </span>
            )}
          </div>
          <ChangeView r={r} />
        </div>
      )}
    </li>
  );
}

function prettyCol(c: string) {
  return c.replace(/_/g, " ");
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v === "" ? "(empty)" : v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}

/** UPDATE: old → new per changed column. INSERT/DELETE: the row's fields. Others: the stored details. */
function ChangeView({ r }: { r: AuditRow }) {
  const c = r.changed;
  if (!isRecord(c)) return <p className="text-[12.5px] text-ink-400">No details recorded.</p>;

  if (r.action === "UPDATE") {
    const cols = r.changed_columns.length ? r.changed_columns : Object.keys(c);
    return (
      <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-line">
        <table className="w-full text-left text-[12.5px]">
          <thead>
            <tr className="text-[11px] uppercase tracking-[0.04em] text-ink-400">
              <th className="px-3 py-2 font-medium">Field</th>
              <th className="px-3 py-2 font-medium">Before</th>
              <th className="px-3 py-2 font-medium">After</th>
            </tr>
          </thead>
          <tbody>
            {cols.map((col) => {
              const v = c[col];
              const o = isRecord(v) ? v.old : undefined;
              const n = isRecord(v) ? v.new : undefined;
              return (
                <tr key={col} className="border-t border-line align-top">
                  <td className="px-3 py-2 font-medium text-ink-700">{prettyCol(col)}</td>
                  <td className="max-w-[280px] break-words px-3 py-2 text-rose-700">
                    <span className="rounded bg-rose-50 px-1">{fmt(o)}</span>
                  </td>
                  <td className="max-w-[280px] break-words px-3 py-2 text-brand-800">
                    <span className="rounded bg-brand-50 px-1">{fmt(n)}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  const entries = Object.entries(c).filter(([k]) => k !== "updated_at");
  return (
    <dl className="grid gap-x-6 gap-y-1.5 rounded-xl bg-white p-3 ring-1 ring-line sm:grid-cols-2">
      {entries.map(([k, v]) => (
        <div key={k} className="flex min-w-0 gap-2 text-[12.5px]">
          <dt className="w-[130px] shrink-0 text-ink-400">{prettyCol(k)}</dt>
          <dd className={cn("min-w-0 break-words text-ink-800", r.action === "DELETE" && "line-through decoration-rose-300")}>{fmt(v)}</dd>
        </div>
      ))}
    </dl>
  );
}
