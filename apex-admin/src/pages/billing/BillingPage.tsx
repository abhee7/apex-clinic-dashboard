import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Clock, Download, FileText, IndianRupee, Plus, Receipt, SearchX, Wallet } from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  KpiCard,
  PageHeader,
  Pagination,
  SearchInput,
  Segmented,
  Select,
  Skeleton,
  SkeletonTable,
  Table,
  Td,
  Th,
  Tr,
  useToast,
} from "@/components/ui";
import {
  balanceOf,
  fetchInvoicesForExport,
  useBillingStats,
  useInvoice,
  useInvoices,
  PAGE_SIZE,
  type InvoiceFilters,
  type InvoiceListRow,
  type InvoiceStatusFilter,
} from "@/data/api/billing";
import { useRealtimeInvalidate } from "@/data/api/common";
import { logExport } from "@/data/api/security";
import type { InvoiceStatus, PaymentMethod } from "@/data/db";
import { useAuth } from "@/auth";
import { can } from "@/lib/permissions";
import { useDebounced, useDeepLink, useMediaQuery } from "@/lib/hooks";
import { cn, downloadCSV, formatDate, formatDateShort, formatNumber } from "@/lib/utils";
import { CollectionsCard } from "@/features/billing/CollectionsCard";
import { InvoiceComposer } from "@/features/billing/InvoiceComposer";
import { InvoiceDetail } from "@/features/billing/InvoiceDetail";
import { RecordPaymentModal } from "@/features/billing/PaymentModals";
import { INVOICE_STATUS_LABEL, INVOICE_STATUS_TONE, METHODS, METHOD_LABEL, dbError, istToday, money } from "@/features/billing/format";
import { useParamPatch } from "@/features/billing/useParamPatch";

const STATUS_OPTIONS: { value: InvoiceStatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "outstanding", label: "Outstanding" },
  { value: "draft", label: "Drafts" },
  { value: "paid", label: "Paid" },
  { value: "refunded", label: "Refunded" },
  { value: "void", label: "Void" },
];
const VALID_STATUS = new Set<string>(["all", "outstanding", "draft", "issued", "partially_paid", "paid", "void", "refunded"]);

export default function BillingPage() {
  const toast = useToast();
  const { role } = useAuth();
  const canWrite = can(role, "invoice.write");
  const canExport = can(role, "invoice.export");
  const isMobile = useMediaQuery("(max-width: 767px)");
  const { params, isNew, id } = useDeepLink();
  const patch = useParamPatch();

  const urlStatus = params.get("status");
  const status: InvoiceStatusFilter = urlStatus && VALID_STATUS.has(urlStatus) ? (urlStatus as InvoiceStatusFilter) : "all";
  const setStatus = (s: InvoiceStatusFilter) => patch({ status: s === "all" ? null : s });

  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [method, setMethod] = useState<PaymentMethod | "all">("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [collecting, setCollecting] = useState<string | null>(null);

  useEffect(() => setPage(1), [dq, status, method, from, to]);

  const filters: InvoiceFilters = useMemo(() => ({ status, q: dq, from, to, method, page }), [status, dq, from, to, method, page]);
  const list = useInvoices(filters);
  const stats = useBillingStats();
  useRealtimeInvalidate("invoices", [["billing"], ["shell"]]);
  useRealtimeInvalidate("payments", [["billing"]]);

  /* ---------- deep links ---------- */
  const current = useInvoice(id);
  const collectInv = useInvoice(collecting);
  const inv = current.data ?? null;
  // Drafts open in the composer; while a just-saved draft reloads, keep the composer (not the detail) open.
  const composerWasOpen = useRef(false);
  const composerOpen = canWrite && (isNew || (!!id && (inv?.status === "draft" || (current.isLoading && composerWasOpen.current))));
  composerWasOpen.current = composerOpen;
  const detailOpen = !!id && !composerOpen;
  const prefill = useMemo(() => ({ patientId: params.get("patientId"), appointmentId: params.get("appointmentId") }), [params]);

  const openInvoice = (invoiceId: string) => patch({ new: null, patientId: null, appointmentId: null, id: invoiceId });
  const newInvoice = () => patch({ id: null, patientId: null, appointmentId: null, new: "1" });

  const filtered = !!dq.trim() || status !== "all" || method !== "all" || !!from || !!to;
  const resetFilters = () => {
    setQ("");
    setStatus("all");
    setMethod("all");
    setFrom("");
    setTo("");
  };

  const exportCSV = async () => {
    if (!canExport) return;
    setExporting(true);
    try {
      const rows = await fetchInvoicesForExport({ status, q: dq, from, to, method });
      // Logged before the file is produced; the search text is not recorded.
      await logExport("invoices", rows.length, { status, from: from || null, to: to || null, method, searched: !!dq.trim() });
      downloadCSV(`apex-invoices-${istToday()}.csv`, [
        ["Invoice no", "Status", "Issue date", "Patient", "Patient no", "Subtotal", "Discount", "GST", "Total", "Paid", "Refunded", "Balance"],
        ...rows.map((r) => [
          r.invoice_no ?? "Draft",
          INVOICE_STATUS_LABEL[r.status],
          r.issue_date ?? "",
          r.patient?.full_name ?? "",
          r.patient?.patient_no ?? "",
          Number(r.subtotal),
          Number(r.discount),
          Number(r.tax_total),
          Number(r.total),
          Number(r.amount_paid),
          Number(r.amount_refunded),
          balanceOf(r),
        ]),
      ]);
      toast({ title: "Invoices exported", description: `${formatNumber(rows.length)} rows downloaded as CSV.` });
    } catch (e) {
      toast({ tone: "error", title: dbError(e) });
    } finally {
      setExporting(false);
    }
  };

  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const s = stats.data;

  return (
    <>
      <PageHeader
        eyebrow="Billing"
        title="Billing & payments"
        description="Invoices, collections and outstanding balances. Totals and GST are calculated by the server."
        actions={
          <>
            {canExport && (
              <Button variant="secondary" icon={Download} loading={exporting} onClick={exportCSV} disabled={!total}>
                Export CSV
              </Button>
            )}
            {canWrite && (
              <Button variant="primary" icon={Plus} onClick={newInvoice}>
                New invoice
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3 xl:gap-5">
        {stats.isLoading || !s ? (
          Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-[124px] rounded-2xl" />)
        ) : (
          <>
            <KpiCard label="Collected today" value={money(s.today.net)} icon={IndianRupee} caption={`${formatNumber(Number(s.today.payments_count))} payments${Number(s.today.refunded) ? ` · ${money(s.today.refunded)} refunded` : ""}`} />
            <KpiCard
              label="Outstanding"
              value={money(s.outstanding.total)}
              icon={Clock}
              accent="champagne"
              caption={`${formatNumber(s.outstanding.count)} unpaid invoices`}
              onClick={() => setStatus("outstanding")}
              delay={0.05}
            />
            <KpiCard label="Invoiced this month" value={money(s.month.value)} icon={FileText} accent="navy" caption={`${formatNumber(s.month.count)} invoices issued`} delay={0.1} />
          </>
        )}
      </div>

      <div className="mt-5 grid gap-5 xl:mt-6 xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-6">
        <Card className="min-w-0 overflow-hidden">
          <div className="flex flex-col gap-3 px-5 pb-4 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink-900">Invoices</h3>
                <p className="mt-0.5 text-[12.5px] text-ink-500 tabular">{list.isLoading ? "Loading…" : `${formatNumber(total)} ${total === 1 ? "invoice" : "invoices"}`}</p>
              </div>
              <SearchInput value={q} onChange={setQ} placeholder="Search invoice no., patient or phone" className="w-full sm:w-[300px]" />
            </div>
            <div className="scroll-thin -mx-1 max-w-full overflow-x-auto px-1">
              <Segmented<InvoiceStatusFilter>
                ariaLabel="Filter by status"
                size="sm"
                value={STATUS_OPTIONS.some((o) => o.value === status) ? status : "all"}
                onChange={setStatus}
                options={STATUS_OPTIONS}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label="Filter by payment method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod | "all")} className="h-8 w-[150px] text-[13px]">
                <option value="all">Any method</option>
                {METHODS.map((m) => (
                  <option key={m} value={m}>
                    Paid by {METHOD_LABEL[m]}
                  </option>
                ))}
              </Select>
              <label className="flex items-center gap-1.5 text-[12px] text-ink-500">
                Issued
                <Input type="date" aria-label="Issued from" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="h-8 w-[140px] text-[12.5px]" />
                to
                <Input type="date" aria-label="Issued to" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="h-8 w-[140px] text-[12.5px]" />
              </label>
              {filtered && (
                <Button variant="ghost" size="sm" onClick={resetFilters}>
                  Clear
                </Button>
              )}
            </div>
          </div>

          {list.isLoading ? (
            <div className="border-t border-line">
              <SkeletonTable rows={8} cols={7} />
            </div>
          ) : list.isError ? (
            <div className="border-t border-line">
              <EmptyState icon={Receipt} title="Couldn't load invoices" description={dbError(list.error)} action={<Button size="sm" onClick={() => list.refetch()}>Try again</Button>} />
            </div>
          ) : rows.length === 0 ? (
            <div className="border-t border-line">
              <EmptyState
                icon={filtered ? SearchX : Receipt}
                title={filtered ? "No invoices match these filters" : "No invoices yet"}
                description={filtered ? "Try a different search, status or date range." : "Create the clinic's first invoice from a visit, a package or a product sale."}
                action={
                  filtered ? (
                    <Button variant="secondary" size="sm" onClick={resetFilters}>
                      Clear filters
                    </Button>
                  ) : canWrite ? (
                    <Button variant="primary" size="sm" icon={Plus} onClick={newInvoice}>
                      New invoice
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : isMobile ? (
            <ul className={cn("divide-y divide-line border-t border-line", list.isPlaceholderData && "opacity-60")}>
              {rows.map((r, i) => (
                <motion.li
                  key={r.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, delay: Math.min(i, 10) * 0.025 }}
                  role="button"
                  tabIndex={0}
                  className="flex cursor-pointer items-start gap-3 px-4 py-3.5 active:bg-canvas"
                  onClick={() => openInvoice(r.id)}
                  onKeyDown={(e) => e.key === "Enter" && openInvoice(r.id)}
                >
                  <Avatar name={r.patient?.full_name ?? "?"} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-[13.5px] font-medium text-ink-900">{r.patient?.full_name}</p>
                      <p className="shrink-0 text-[13.5px] font-semibold text-ink-900 tabular">{money(r.total)}</p>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-ink-400">
                      <StatusBadge status={r.status} />
                      <span className="font-mono">{r.invoice_no ?? "Draft"}</span>
                      <span>· {formatDateShort(r.issue_date ?? r.created_at)}</span>
                      {balanceOf(r) > 0 && <span className="font-medium text-rose-600 tabular">· {money(balanceOf(r))} due</span>}
                    </div>
                  </div>
                </motion.li>
              ))}
            </ul>
          ) : (
            <div className={cn(list.isPlaceholderData && "opacity-60 transition-opacity")}>
              <Table>
                <thead>
                  <tr>
                    <Th>Invoice</Th>
                    <Th>Patient</Th>
                    <Th>Date</Th>
                    <Th className="text-right">Total</Th>
                    <Th className="text-right">Paid</Th>
                    <Th className="text-right">Balance</Th>
                    <Th>Status</Th>
                    <Th className="w-[56px]">
                      <span className="sr-only">Actions</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <InvoiceTableRow key={r.id} r={r} selected={id === r.id} onOpen={() => openInvoice(r.id)} onCollect={canWrite ? () => setCollecting(r.id) : undefined} />
                  ))}
                </tbody>
              </Table>
            </div>
          )}
          {!list.isLoading && <Pagination page={page} total={total} pageSize={PAGE_SIZE} onChange={setPage} noun="invoices" />}
        </Card>

        <CollectionsCard className="h-fit" />
      </div>

      <InvoiceComposer
        open={composerOpen}
        draft={isNew ? null : inv}
        loadingDraft={!isNew && !!id && current.isLoading}
        prefill={prefill}
        onClose={() => patch({ new: null, patientId: null, appointmentId: null, id: null })}
        onOpenInvoice={openInvoice}
      />
      <InvoiceDetail open={detailOpen} invoice={inv} loading={current.isLoading} onClose={() => patch({ id: null })} />
      <RecordPaymentModal invoice={(collecting && collectInv.data) || null} onClose={() => setCollecting(null)} />
    </>
  );
}

function StatusBadge({ status }: { status: InvoiceStatus }) {
  return (
    <Badge tone={INVOICE_STATUS_TONE[status]} dot size="sm">
      {INVOICE_STATUS_LABEL[status]}
    </Badge>
  );
}

function InvoiceTableRow({ r, selected, onOpen, onCollect }: { r: InvoiceListRow; selected: boolean; onOpen: () => void; onCollect?: () => void }) {
  const due = balanceOf(r);
  const paid = Number(r.amount_paid) - Number(r.amount_refunded);
  return (
    <Tr onClick={onOpen} selected={selected}>
      <Td className="whitespace-nowrap font-mono text-[12.5px] text-ink-600">{r.invoice_no ?? <span className="font-sans text-ink-400">Draft</span>}</Td>
      <Td>
        <div className="flex min-w-[170px] items-center gap-2.5">
          <Avatar name={r.patient?.full_name ?? "?"} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium text-ink-900">{r.patient?.full_name}</p>
            <p className="font-mono text-[11.5px] text-ink-400">{r.patient?.patient_no}</p>
          </div>
        </div>
      </Td>
      <Td className="whitespace-nowrap tabular">{r.issue_date ? formatDate(r.issue_date) : <span className="text-ink-400">Created {formatDateShort(r.created_at)}</span>}</Td>
      <Td className="whitespace-nowrap text-right font-medium text-ink-900 tabular">{money(r.total)}</Td>
      <Td className="whitespace-nowrap text-right tabular">{paid ? money(paid) : <span className="text-ink-400">—</span>}</Td>
      <Td className={cn("whitespace-nowrap text-right tabular", due > 0 ? "font-medium text-rose-600" : "text-ink-400")}>{due > 0 ? money(due) : "—"}</Td>
      <Td>
        <StatusBadge status={r.status} />
      </Td>
      <Td className="text-right">
        {onCollect && due > 0 && (
          <Button
            size="icon-sm"
            variant="ghost"
            icon={Wallet}
            aria-label={`Record payment for ${r.invoice_no}`}
            title="Record payment"
            onClick={(e) => {
              e.stopPropagation();
              onCollect();
            }}
          />
        )}
      </Td>
    </Tr>
  );
}
