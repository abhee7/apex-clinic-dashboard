import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Clock, Download, Eye, FileText, IndianRupee, Plus, Receipt, RotateCcw, SearchX, Trash2, Wallet } from "lucide-react";
import { useData } from "@/data/store";
import { outstandingOf, paymentById, paymentMethodSplit } from "@/data/selectors";
import {
  Avatar,
  Button,
  Card,
  CardHeader,
  ChartTooltip,
  clampPage,
  ConfirmDialog,
  EmptyState,
  FloatingMenu,
  KpiCard,
  Legend,
  PAGE_SIZE,
  PageHeader,
  Pagination,
  PaymentStatusBadge,
  SearchInput,
  Segmented,
  Select,
  Skeleton,
  SkeletonCard,
  SkeletonTable,
  Table,
  Td,
  Th,
  Tr,
  useToast,
  type FloatingMenuEntry,
} from "@/components/ui";
import { useDebounced, useDeepLink, useMediaQuery, useSimulatedLoading } from "@/lib/hooks";
import { CHART } from "@/lib/status";
import { cn, downloadCSV, formatDate, formatDateShort, formatINR, formatINRCompact, formatNumber } from "@/lib/utils";
import { PAYMENT_METHODS, PAYMENT_STATUSES, type Payment, type PaymentMethod, type PaymentStatus } from "@/types";
import { CollectModal } from "@/features/payments/CollectModal";
import { InvoiceModal } from "@/features/payments/InvoiceModal";
import { METHOD_ICON } from "@/features/payments/MethodPicker";
import { RecordPaymentModal } from "@/features/payments/RecordPaymentModal";
import { DATE_PRESETS, paymentKpis, presetFrom, type DatePreset } from "@/features/payments/paymentStats";
import { todayISO } from "@/lib/dates";

type StatusFilter = "all" | PaymentStatus;
const METHOD_COLOR: Record<PaymentMethod, string> = {
  UPI: CHART.teal,
  Cash: CHART.champagne,
  Card: CHART.navy,
  "Net Banking": CHART.sky,
};

export default function PaymentsPage() {
  const { db, updatePayment, deletePayment } = useData();
  const toast = useToast();
  const loading = useSimulatedLoading();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [params, setParams] = useSearchParams();
  const { isNew, id, clear } = useDeepLink();

  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [method, setMethod] = useState<"all" | PaymentMethod>("all");
  const [range, setRange] = useState<DatePreset>("all");
  const [page, setPage] = useState(1);

  const [collecting, setCollecting] = useState<Payment | null>(null);
  const [refunding, setRefunding] = useState<Payment | null>(null);
  const [deleting, setDeleting] = useState<Payment | null>(null);

  /* ---------------- deep links ---------------- */
  const viewing = id ? paymentById(db, id) ?? null : null;
  useEffect(() => {
    if (loading || !id || viewing) return;
    toast({ tone: "error", title: "Invoice not found", description: `${id} may have been deleted.` });
    clear("id");
  }, [loading, id, viewing, toast, clear]);

  const openInvoice = (p: Payment) => {
    const next = new URLSearchParams(params);
    next.set("id", p.id);
    setParams(next);
  };
  const closeRecord = () => clear("new", "patientId", "appointmentId");
  const prefill = useMemo(
    () => ({ patientId: params.get("patientId") ?? undefined, appointmentId: params.get("appointmentId") ?? undefined }),
    [params],
  );
  const openRecord = () => {
    const next = new URLSearchParams(params);
    next.set("new", "1");
    next.delete("patientId");
    next.delete("appointmentId");
    setParams(next, { replace: true });
  };

  /* ---------------- metrics ---------------- */
  const kpis = useMemo(() => paymentKpis(db), [db]);
  const split = useMemo(() => paymentMethodSplit(db, 30), [db]);
  const splitTotal = split.reduce((s, r) => s + r.amount, 0);

  /* ---------------- filtering ---------------- */
  const base = useMemo(() => {
    const from = presetFrom(range);
    const needle = dq.trim().toLowerCase();
    return db.payments
      .filter((p) => {
        if (method !== "all" && p.method !== method) return false;
        if (from && p.date < from) return false;
        if (needle && !(p.invoiceNo.toLowerCase().includes(needle) || p.patientName.toLowerCase().includes(needle) || p.id.toLowerCase().includes(needle) || p.description.toLowerCase().includes(needle)))
          return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.invoiceNo.localeCompare(a.invoiceNo));
  }, [db.payments, dq, method, range]);

  const counts = useMemo(() => {
    const c: Record<StatusFilter, number> = { all: base.length, Paid: 0, Pending: 0, Partial: 0, Refunded: 0 };
    for (const p of base) c[p.status]++;
    return c;
  }, [base]);

  const rows = useMemo(() => (status === "all" ? base : base.filter((p) => p.status === status)), [base, status]);
  const totals = useMemo(
    () => rows.reduce((t, p) => ({ billed: t.billed + (p.status === "Refunded" ? 0 : p.amount), due: t.due + outstandingOf(p) }), { billed: 0, due: 0 }),
    [rows],
  );

  useEffect(() => setPage(1), [dq, status, method, range]);
  const safePage = clampPage(page, rows.length);
  const pageRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const filtered = dq.trim() !== "" || status !== "all" || method !== "all" || range !== "all";
  const resetFilters = () => {
    setQ("");
    setStatus("all");
    setMethod("all");
    setRange("all");
  };

  const exportCSV = () => {
    downloadCSV(`apex-invoices-${todayISO()}.csv`, [
      ["Invoice", "Payment ID", "Patient", "Patient ID", "Description", "Date", "Amount", "Paid", "Balance", "Method", "Status"],
      ...rows.map((p) => [p.invoiceNo, p.id, p.patientName, p.patientId, p.description, p.date, p.amount, p.paid, outstandingOf(p), p.method, p.status]),
    ]);
    toast({ title: "Invoices exported", description: `${formatNumber(rows.length)} rows downloaded as CSV.` });
  };

  const actionsFor = (p: Payment): FloatingMenuEntry[] => {
    const items: FloatingMenuEntry[] = [];
    if (outstandingOf(p) > 0) items.push({ label: "Collect balance", icon: Wallet, onClick: () => setCollecting(p), hint: formatINRCompact(outstandingOf(p)) });
    items.push({ label: "View invoice", icon: Eye, onClick: () => openInvoice(p) });
    // only money actually collected can be refunded (an unpaid invoice is deleted instead)
    if (p.status !== "Refunded" && p.paid > 0) items.push({ label: "Mark refunded", icon: RotateCcw, onClick: () => setRefunding(p), divider: true });
    items.push({ label: "Delete", icon: Trash2, onClick: () => setDeleting(p), danger: true, divider: p.status === "Refunded" || p.paid === 0 });
    return items;
  };

  return (
    <>
      <PageHeader
        eyebrow="Billing"
        title="Payments"
        description="Invoices, collections and outstanding balances across the clinic."
        actions={
          <>
            <Button variant="secondary" icon={Download} onClick={exportCSV} disabled={!rows.length}>
              Export CSV
            </Button>
            <Button variant="primary" icon={Plus} onClick={openRecord}>
              Record payment
            </Button>
          </>
        }
      />

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 xl:gap-5">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[124px] rounded-2xl" />)
        ) : (
          <>
            <KpiCard
              label="Collected this month"
              value={formatINRCompact(kpis.collected.value)}
              icon={IndianRupee}
              change={kpis.collected.change}
              spark={kpis.collected.spark}
              sparkColor={CHART.teal}
              caption="vs same period last month"
            />
            <KpiCard
              label="Outstanding"
              value={formatINRCompact(kpis.outstanding.value)}
              icon={Clock}
              accent="champagne"
              change={kpis.outstanding.change}
              invertTrend
              spark={kpis.outstanding.spark}
              sparkColor={CHART.champagne}
              caption="vs 30 days ago"
              delay={0.05}
            />
            <KpiCard
              label="Pending invoices"
              value={formatNumber(kpis.openInvoices.value)}
              icon={FileText}
              accent="navy"
              change={kpis.openInvoices.change}
              invertTrend
              spark={kpis.openInvoices.spark}
              sparkColor={CHART.navy}
              caption="open · vs 30 days ago"
              delay={0.1}
            />
            <KpiCard
              label="Average invoice"
              value={formatINR(kpis.avgInvoice.value)}
              icon={Receipt}
              accent="sage"
              change={kpis.avgInvoice.change}
              spark={kpis.avgInvoice.spark}
              sparkColor={CHART.sage}
              caption="this month vs last"
              delay={0.15}
            />
          </>
        )}
      </div>

      {/* Chart card */}
      {loading ? (
        <SkeletonCard chart className="mt-5" />
      ) : (
        <Card className="mt-5 overflow-hidden xl:mt-6">
          <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0">
              <CardHeader
                title="Collected vs outstanding"
                subtitle="By invoice month · last 8 months"
                action={
                  <Legend
                    className="hidden sm:flex"
                    items={[
                      { label: "Collected", color: CHART.teal },
                      { label: "Outstanding", color: CHART.champagne },
                    ]}
                  />
                }
              />
              <div className="h-[240px] px-2 pb-4 sm:px-3">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={kpis.series} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barGap={4}>
                    <CartesianGrid vertical={false} strokeDasharray="0" />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} dy={6} />
                    <YAxis axisLine={false} tickLine={false} width={52} tickFormatter={(v: number) => formatINRCompact(v)} />
                    <Tooltip cursor={{ fill: "rgb(15 23 42 / 0.03)" }} content={<ChartTooltip format={(v) => formatINR(v)} />} />
                    <Bar dataKey="revenue" name="Collected" fill={CHART.teal} radius={[5, 5, 0, 0]} maxBarSize={18} animationDuration={900} />
                    <Bar dataKey="outstanding" name="Outstanding" fill={CHART.champagne} radius={[5, 5, 0, 0]} maxBarSize={18} animationDuration={900} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="border-t border-line lg:border-l lg:border-t-0">
              <CardHeader title="Payment methods" subtitle="Collected · last 30 days" />
              <div className="flex items-center gap-5 px-5 pb-5 lg:flex-col lg:items-stretch lg:gap-3">
                <div className="relative h-[132px] w-[132px] shrink-0 lg:mx-auto">
                  {splitTotal > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={split} dataKey="amount" nameKey="method" innerRadius={44} outerRadius={64} paddingAngle={2} cornerRadius={4} stroke="none" animationDuration={900}>
                          {split.map((r) => (
                            <Cell key={r.method} fill={METHOD_COLOR[r.method]} />
                          ))}
                        </Pie>
                        <Tooltip content={<ChartTooltip format={(v) => formatINR(v)} />} />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full w-full rounded-full border-[18px] border-muted" />
                  )}
                  <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                    <div>
                      <p className="text-[15px] font-semibold tracking-[-0.02em] text-ink-900 tabular">{formatINRCompact(splitTotal)}</p>
                      <p className="text-[10.5px] text-ink-400">collected</p>
                    </div>
                  </div>
                </div>
                <ul className="min-w-0 flex-1 space-y-2">
                  {split.map((r) => {
                    const Icon = METHOD_ICON[r.method];
                    const pct = splitTotal ? Math.round((r.amount / splitTotal) * 100) : 0;
                    return (
                      <li key={r.method} className="flex items-center gap-2.5 text-[12.5px]">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: METHOD_COLOR[r.method] }} />
                        <Icon size={13} className="shrink-0 text-ink-400" />
                        <span className="flex-1 truncate text-ink-600">{r.method}</span>
                        <span className="font-medium text-ink-900 tabular">{formatINRCompact(r.amount)}</span>
                        <span className="w-9 text-right text-ink-400 tabular">{pct}%</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Invoices */}
      <Card className="mt-5 overflow-hidden xl:mt-6">
        <div className="flex flex-col gap-3 px-5 pb-4 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink-900">Invoices</h3>
              <p className="mt-0.5 text-[12.5px] text-ink-500 tabular">
                {formatNumber(rows.length)} invoices · {formatINR(totals.billed)} billed · <span className={totals.due > 0 ? "text-rose-600" : ""}>{formatINR(totals.due)} due</span>
              </p>
            </div>
            <SearchInput value={q} onChange={setQ} placeholder="Search invoice # or patient" className="w-full sm:w-[280px]" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="scroll-thin -mx-1 max-w-full overflow-x-auto px-1">
              <Segmented<StatusFilter>
                ariaLabel="Filter by status"
                size="sm"
                value={status}
                onChange={setStatus}
                options={[{ value: "all", label: "All", count: counts.all }, ...PAYMENT_STATUSES.map((s) => ({ value: s, label: s, count: counts[s] }))]}
              />
            </div>
            <div className="flex flex-1 flex-wrap items-center gap-2 sm:justify-end">
              <Select aria-label="Filter by method" value={method} onChange={(e) => setMethod(e.target.value as "all" | PaymentMethod)} className="h-8 w-[150px] text-[13px]">
                <option value="all">All methods</option>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
              <Select aria-label="Date range" value={range} onChange={(e) => setRange(e.target.value as DatePreset)} className="h-8 w-[150px] text-[13px]">
                {DATE_PRESETS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </Select>
              {filtered && (
                <Button variant="ghost" size="sm" onClick={resetFilters}>
                  Clear
                </Button>
              )}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="border-t border-line">
            <SkeletonTable rows={8} cols={7} />
          </div>
        ) : rows.length === 0 ? (
          <div className="border-t border-line">
            <EmptyState
              icon={filtered ? SearchX : Receipt}
              title={filtered ? "No invoices match these filters" : "No invoices yet"}
              description={filtered ? "Try a different search, status or date range." : "Record a payment to raise the clinic's first invoice."}
              action={
                filtered ? (
                  <Button variant="secondary" size="sm" onClick={resetFilters}>
                    Clear filters
                  </Button>
                ) : (
                  <Button variant="primary" size="sm" icon={Plus} onClick={openRecord}>
                    Record payment
                  </Button>
                )
              }
            />
          </div>
        ) : isMobile ? (
          <ul className="divide-y divide-line border-t border-line">
            {pageRows.map((p, i) => (
              <motion.li
                key={p.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: Math.min(i, 10) * 0.025 }}
                role="button"
                tabIndex={0}
                className="flex cursor-pointer items-start gap-3 px-4 py-3.5 transition-colors active:bg-canvas"
                onClick={() => openInvoice(p)}
                onKeyDown={(e) => e.key === "Enter" && openInvoice(p)}
              >
                <Avatar name={p.patientName} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[13.5px] font-medium text-ink-900">{p.patientName}</p>
                    <p className="shrink-0 text-[13.5px] font-semibold text-ink-900 tabular">{formatINR(p.amount)}</p>
                  </div>
                  <p className="mt-0.5 truncate text-[12px] text-ink-500">{p.description}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-ink-400">
                    <PaymentStatusBadge status={p.status} size="sm" />
                    <span className="font-mono">{p.invoiceNo}</span>
                    <span>· {formatDateShort(p.date)}</span>
                    {outstandingOf(p) > 0 && <span className="font-medium text-rose-600 tabular">· {formatINR(outstandingOf(p))} due</span>}
                  </div>
                </div>
                <FloatingMenu label={`Actions for ${p.invoiceNo}`} entries={actionsFor(p)} width={210} />
              </motion.li>
            ))}
          </ul>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Invoice</Th>
                <Th>Patient</Th>
                <Th>Description</Th>
                <Th>Date</Th>
                <Th className="text-right">Amount</Th>
                <Th className="text-right">Paid</Th>
                <Th className="text-right">Balance</Th>
                <Th>Method</Th>
                <Th>Status</Th>
                <Th className="w-[92px] text-right">
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((p) => {
                const due = outstandingOf(p);
                const Icon = p.method ? METHOD_ICON[p.method] : null;
                return (
                  <Tr key={p.id} onClick={() => openInvoice(p)} selected={viewing?.id === p.id}>
                    <Td className="whitespace-nowrap font-mono text-[12.5px] text-ink-600">{p.invoiceNo}</Td>
                    <Td>
                      <div className="flex min-w-[160px] items-center gap-2.5">
                        <Avatar name={p.patientName} size="sm" />
                        <span className="truncate font-medium text-ink-900">{p.patientName}</span>
                      </div>
                    </Td>
                    <Td className="max-w-[220px]">
                      <span className="block truncate">{p.description}</span>
                    </Td>
                    <Td className="whitespace-nowrap tabular">{formatDate(p.date)}</Td>
                    <Td className="whitespace-nowrap text-right font-medium text-ink-900 tabular">{formatINR(p.amount)}</Td>
                    <Td className={cn("whitespace-nowrap text-right tabular", p.status === "Refunded" && "text-ink-400 line-through")}>{formatINR(p.paid)}</Td>
                    <Td className={cn("whitespace-nowrap text-right tabular", due > 0 ? "font-medium text-rose-600" : "text-ink-400")}>{due > 0 ? formatINR(due) : "—"}</Td>
                    <Td className="whitespace-nowrap">
                      {p.method && Icon ? (
                        <span className="inline-flex items-center gap-1.5 text-ink-600">
                          <Icon size={13.5} className="text-ink-400" />
                          {p.method}
                        </span>
                      ) : (
                        <span className="text-ink-400">—</span>
                      )}
                    </Td>
                    <Td>
                      <PaymentStatusBadge status={p.status} />
                    </Td>
                    <Td className="text-right">
                      <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                        {due > 0 && (
                          <Button size="icon-sm" variant="ghost" icon={Wallet} aria-label={`Collect balance for ${p.invoiceNo}`} title="Collect balance" onClick={() => setCollecting(p)} />
                        )}
                        <FloatingMenu label={`Actions for ${p.invoiceNo}`} entries={actionsFor(p)} width={210} />
                      </div>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {!loading && <Pagination page={safePage} total={rows.length} onChange={setPage} noun="invoices" />}
      </Card>

      {/* Overlays */}
      <RecordPaymentModal open={isNew} onClose={closeRecord} initial={prefill} onViewInvoice={openInvoice} />
      <InvoiceModal payment={viewing} onClose={() => clear("id")} onCollect={(p) => setCollecting(p)} />
      <CollectModal payment={collecting} onClose={() => setCollecting(null)} />
      <ConfirmDialog
        open={Boolean(refunding)}
        onClose={() => setRefunding(null)}
        title="Mark invoice as refunded?"
        description={refunding ? `${refunding.invoiceNo} for ${refunding.patientName} (${formatINR(refunding.paid)} collected) will stop counting towards revenue and outstanding balances.` : undefined}
        confirmLabel="Mark refunded"
        danger
        onConfirm={() => {
          if (!refunding) return;
          const res = updatePayment(refunding.id, { status: "Refunded" });
          if (!res.ok) toast({ tone: "error", title: res.error });
          else toast({ title: `${refunding.invoiceNo} marked refunded`, description: refunding.patientName });
        }}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete this invoice?"
        description={deleting ? `${deleting.invoiceNo} for ${deleting.patientName} will be permanently removed. This can't be undone.` : undefined}
        confirmLabel="Delete invoice"
        danger
        onConfirm={() => {
          if (!deleting) return;
          if (viewing?.id === deleting.id) clear("id");
          deletePayment(deleting.id);
          toast({ title: "Invoice deleted", description: `${deleting.invoiceNo} · ${deleting.patientName}` });
        }}
      />
    </>
  );
}
