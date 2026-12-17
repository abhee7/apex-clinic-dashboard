import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownToLine, Boxes, CalendarClock, ClipboardMinus, History, IndianRupee, PackageSearch, Pencil, Plus, SearchX, Truck } from "lucide-react";
import {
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
  Tabs,
  Td,
  Th,
  Tr,
} from "@/components/ui";
import { PAGE_SIZE, useStaffNames } from "@/data/api/billing";
import { useInventoryItems, useInventorySummary, useLowStock, useMovements, useNearExpiry, useSuppliers, type ItemRow, type SupplierRow } from "@/data/api/inventory";
import type { InventoryCategory, StockReason } from "@/data/db";
import { useAuth } from "@/auth";
import { can } from "@/lib/permissions";
import { useDebounced, useDeepLink } from "@/lib/hooks";
import { cn, formatDate, formatNumber, formatPhone } from "@/lib/utils";
import { CATEGORIES, CATEGORY_LABEL, REASON_LABEL, REASON_TONE, dbError, expiryInfo, formatDateTime, istToday, money, qty as fmtQty } from "@/features/billing/format";
import { useParamPatch } from "@/features/billing/useParamPatch";
import { ItemDetail, ItemFormModal, MovementModal, SupplierFormModal, canDoMode, type MovementMode } from "./InventoryModals";

type Tab = "stock" | "movements" | "suppliers";
type StockFilter = "all" | "low" | "expiry";

export default function InventoryPage() {
  const { role } = useAuth();
  const isAdmin = can(role, "inventory.manageItems");
  const { params, id } = useDeepLink();
  const patch = useParamPatch();
  const tabParam = params.get("tab");
  const tab: Tab = tabParam === "movements" || tabParam === "suppliers" ? tabParam : "stock";
  const filterParam = params.get("filter");
  const filter: StockFilter = filterParam === "low" || filterParam === "expiry" ? filterParam : "all";

  const [editingItem, setEditingItem] = useState<ItemRow | null>(null);
  const [creatingItem, setCreatingItem] = useState(false);
  const [movement, setMovement] = useState<{ mode: MovementMode; itemId?: string | null; batchId?: string | null } | null>(null);

  // ?consume=1&appointmentId=… opens consumption for that appointment
  const consumeLink = params.get("consume") === "1" && canDoMode(role, "consume");
  const consumeAppt = params.get("appointmentId");

  const summary = useInventorySummary();
  const s = summary.data;
  const nearCount = s ? s.near_expiry.length : 0;

  const closeMovement = () => {
    setMovement(null);
    if (consumeLink) patch({ consume: null, appointmentId: null });
  };

  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Inventory"
        description="Stock by batch with first-expiry-first-out, low-stock and expiry alerts, and every movement on record."
        actions={
          <>
            {canDoMode(role, "consume") && (
              <Button variant="secondary" icon={ClipboardMinus} onClick={() => setMovement({ mode: "consume" })}>
                Record consumption
              </Button>
            )}
            {isAdmin && (
              <Button variant="primary" icon={ArrowDownToLine} onClick={() => setMovement({ mode: "receive" })}>
                Receive stock
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 xl:gap-5">
        {summary.isLoading || !s ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[124px] rounded-2xl" />)
        ) : (
          <>
            <KpiCard label="Stock value" value={money(s.valuation)} icon={IndianRupee} caption="on hand × unit cost" />
            <KpiCard label="Items in stock" value={formatNumber(s.items_in_stock)} icon={Boxes} accent="navy" caption="with stock on hand" delay={0.05} />
            <KpiCard
              label="Low stock"
              value={formatNumber(s.low_stock.length)}
              icon={AlertTriangle}
              accent="rose"
              caption="at or below reorder level"
              onClick={() => patch({ tab: null, filter: "low" })}
              delay={0.1}
            />
            <KpiCard
              label="Expiring ≤ 60 days"
              value={formatNumber(nearCount)}
              icon={CalendarClock}
              accent="champagne"
              caption={Number(s.expired_value) > 0 ? `${money(s.expired_value)} already expired` : "batches incl. expired"}
              onClick={() => patch({ tab: null, filter: "expiry" })}
              delay={0.15}
            />
          </>
        )}
      </div>

      <Tabs<Tab>
        className="mb-5 mt-6"
        value={tab}
        onChange={(t) => patch({ tab: t === "stock" ? null : t })}
        options={[
          { value: "stock", label: "Stock", icon: Boxes },
          { value: "movements", label: "Movements", icon: History },
          { value: "suppliers", label: "Suppliers", icon: Truck },
        ]}
      />

      {tab === "stock" && (
        <StockTab
          filter={filter}
          setFilter={(f) => patch({ filter: f === "all" ? null : f })}
          onOpen={(itemId) => patch({ id: itemId })}
          selectedId={id}
          isAdmin={isAdmin}
          onNew={() => setCreatingItem(true)}
          onWriteOff={(itemId, batchId) => setMovement({ mode: "expired", itemId, batchId })}
        />
      )}
      {tab === "movements" && <MovementsTab onOpen={(itemId) => patch({ id: itemId })} />}
      {tab === "suppliers" && <SuppliersTab isAdmin={isAdmin} />}

      <ItemDetail id={id} onClose={() => patch({ id: null })} onEdit={(it) => setEditingItem(it)} onMove={(mode, itemId, batchId) => setMovement({ mode, itemId, batchId })} />
      <ItemFormModal open={creatingItem || !!editingItem} item={editingItem} onClose={() => (setCreatingItem(false), setEditingItem(null))} />
      <MovementModal
        open={!!movement || consumeLink}
        mode={movement?.mode ?? "consume"}
        itemId={movement?.itemId ?? null}
        batchId={movement?.batchId ?? null}
        appointmentId={consumeLink ? consumeAppt : null}
        onClose={closeMovement}
      />
    </>
  );
}

/* ------------------------------------------------------------------- stock */

function StockTab({
  filter,
  setFilter,
  onOpen,
  selectedId,
  isAdmin,
  onNew,
  onWriteOff,
}: {
  filter: StockFilter;
  setFilter: (f: StockFilter) => void;
  onOpen: (id: string) => void;
  selectedId: string | null;
  isAdmin: boolean;
  onNew: () => void;
  onWriteOff: (itemId: string, batchId: string) => void;
}) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [category, setCategory] = useState<InventoryCategory | "all">("all");
  const [active, setActive] = useState<"active" | "inactive" | "all">("active");
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [dq, category, active, filter]);
  const items = useInventoryItems({ q: dq, category, active, page });
  const low = useLowStock(page);
  const near = useNearExpiry(page);
  const today = istToday();

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-3 px-5 pb-4 pt-5 lg:flex-row lg:items-center lg:justify-between">
        <Segmented<StockFilter>
          size="sm"
          ariaLabel="Stock view"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All items" },
            { value: "low", label: "Low stock" },
            { value: "expiry", label: "Near expiry" },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          {filter === "all" && (
            <>
              <SearchInput value={q} onChange={setQ} placeholder="Search name or SKU" className="w-full sm:w-[220px]" />
              <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value as InventoryCategory | "all")} className="h-8 w-[160px] text-[13px]">
                <option value="all">All categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </Select>
              <Select aria-label="Status" value={active} onChange={(e) => setActive(e.target.value as "active" | "inactive" | "all")} className="h-8 w-[120px] text-[13px]">
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="all">All</option>
              </Select>
            </>
          )}
          {isAdmin && (
            <Button size="sm" variant="secondary" icon={Plus} onClick={onNew}>
              New item
            </Button>
          )}
        </div>
      </div>

      {filter === "all" &&
        (items.isLoading ? (
          <div className="border-t border-line">
            <SkeletonTable rows={8} cols={6} />
          </div>
        ) : items.isError ? (
          <ErrorState error={items.error} retry={() => items.refetch()} />
        ) : (items.data?.rows.length ?? 0) === 0 ? (
          <div className="border-t border-line">
            <EmptyState
              icon={dq || category !== "all" || active !== "active" ? SearchX : PackageSearch}
              title={dq || category !== "all" || active !== "active" ? "No items match" : "No inventory items yet"}
              description={isAdmin ? "Add medicines, consumables and retail products, then receive stock into batches." : "An owner or admin adds items and receives stock."}
              action={
                isAdmin && !dq ? (
                  <Button size="sm" variant="primary" icon={Plus} onClick={onNew}>
                    New item
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            <div className={cn(items.isPlaceholderData && "opacity-60")}>
              <Table>
                <thead>
                  <tr>
                    <Th>Item</Th>
                    <Th>Category</Th>
                    <Th className="text-right">On hand</Th>
                    <Th className="text-right">Reorder at</Th>
                    <Th>Next expiry</Th>
                    <Th className="text-right">Sale price</Th>
                  </tr>
                </thead>
                <tbody>
                  {items.data!.rows.map((it) => {
                    const isLow = it.is_active && it.on_hand <= Number(it.reorder_level);
                    const ex = expiryInfo(it.next_expiry, today);
                    return (
                      <Tr key={it.id} onClick={() => onOpen(it.id)} selected={selectedId === it.id}>
                        <Td>
                          <p className="font-medium text-ink-900">
                            {it.name} {!it.is_active && <Badge size="sm">Inactive</Badge>}
                          </p>
                          <p className="font-mono text-[11.5px] text-ink-400">{it.sku}</p>
                        </Td>
                        <Td className="whitespace-nowrap">{CATEGORY_LABEL[it.category]}</Td>
                        <Td className="whitespace-nowrap text-right tabular">
                          <span className={cn("font-medium", isLow ? "text-rose-600" : "text-ink-900")}>{fmtQty(it.on_hand)}</span> <span className="text-ink-400">{it.unit}</span>
                          {isLow && (
                            <Badge size="sm" tone="rose" className="ml-1.5">
                              Low
                            </Badge>
                          )}
                        </Td>
                        <Td className="text-right tabular text-ink-500">{fmtQty(it.reorder_level)}</Td>
                        <Td className="whitespace-nowrap">
                          {it.next_expiry ? (
                            <span className="inline-flex items-center gap-1.5">
                              {formatDate(it.next_expiry)}
                              {ex.tone !== "sage" && (
                                <Badge size="sm" tone={ex.tone}>
                                  {ex.label}
                                </Badge>
                              )}
                            </span>
                          ) : (
                            <span className="text-ink-400">—</span>
                          )}
                        </Td>
                        <Td className="whitespace-nowrap text-right tabular">{it.sale_price == null ? <span className="text-ink-400">—</span> : money(it.sale_price)}</Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
            <Pagination page={page} total={items.data!.total} pageSize={PAGE_SIZE} onChange={setPage} noun="items" />
          </>
        ))}

      {filter === "low" &&
        (low.isLoading ? (
          <div className="border-t border-line">
            <SkeletonTable rows={5} cols={4} />
          </div>
        ) : low.isError ? (
          <ErrorState error={low.error} retry={() => low.refetch()} />
        ) : (low.data?.rows.length ?? 0) === 0 ? (
          <div className="border-t border-line">
            <EmptyState icon={Boxes} title="Nothing is low on stock" description="Active items at or below their reorder level appear here." />
          </div>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Item</Th>
                  <Th>Category</Th>
                  <Th className="text-right">On hand</Th>
                  <Th className="text-right">Reorder at</Th>
                </tr>
              </thead>
              <tbody>
                {low.data!.rows.map((r) => (
                  <Tr key={r.item_id} onClick={() => onOpen(r.item_id)} selected={selectedId === r.item_id}>
                    <Td>
                      <p className="font-medium text-ink-900">{r.name}</p>
                      <p className="font-mono text-[11.5px] text-ink-400">{r.sku}</p>
                    </Td>
                    <Td>{CATEGORY_LABEL[r.category]}</Td>
                    <Td className="text-right font-medium text-rose-600 tabular">
                      {fmtQty(r.on_hand)} <span className="font-normal text-ink-400">{r.unit}</span>
                    </Td>
                    <Td className="text-right tabular text-ink-500">{fmtQty(r.reorder_level)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} total={low.data!.total} pageSize={PAGE_SIZE} onChange={setPage} noun="items" />
          </>
        ))}

      {filter === "expiry" &&
        (near.isLoading ? (
          <div className="border-t border-line">
            <SkeletonTable rows={5} cols={5} />
          </div>
        ) : near.isError ? (
          <ErrorState error={near.error} retry={() => near.refetch()} />
        ) : (near.data?.rows.length ?? 0) === 0 ? (
          <div className="border-t border-line">
            <EmptyState icon={CalendarClock} title="No batches expiring in the next 60 days" description="Batches with stock that are expired or expire soon appear here, earliest first." />
          </div>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Item</Th>
                  <Th>Batch</Th>
                  <Th>Expiry</Th>
                  <Th className="text-right">On hand</Th>
                  <Th className="text-right">Value</Th>
                  {isAdmin && <Th className="w-[110px]"><span className="sr-only">Actions</span></Th>}
                </tr>
              </thead>
              <tbody>
                {near.data!.rows.map((b) => {
                  const ex = expiryInfo(b.expiry_date, today);
                  return (
                    <Tr key={b.batch_id} onClick={() => onOpen(b.item_id)}>
                      <Td>
                        <p className="font-medium text-ink-900">{b.item_name}</p>
                        <p className="font-mono text-[11.5px] text-ink-400">{b.sku}</p>
                      </Td>
                      <Td className="font-mono text-[12.5px]">{b.batch_no}</Td>
                      <Td className="whitespace-nowrap">
                        {b.expiry_date ? formatDate(b.expiry_date) : "—"}{" "}
                        <Badge size="sm" tone={ex.tone}>
                          {ex.label}
                        </Badge>
                      </Td>
                      <Td className="text-right tabular">
                        {fmtQty(b.qty_on_hand)} <span className="text-ink-400">{b.unit}</span>
                      </Td>
                      <Td className="text-right tabular">{money(Number(b.qty_on_hand) * Number(b.unit_cost))}</Td>
                      {isAdmin && (
                        <Td className="text-right">
                          {ex.days !== null && ex.days < 0 && (
                            <Button
                              size="xs"
                              variant="ghost"
                              className="text-rose-600 hover:bg-rose-50"
                              onClick={(e) => {
                                e.stopPropagation();
                                onWriteOff(b.item_id, b.batch_id);
                              }}
                            >
                              Write off
                            </Button>
                          )}
                        </Td>
                      )}
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
            <Pagination page={page} total={near.data!.total} pageSize={PAGE_SIZE} onChange={setPage} noun="batches" />
          </>
        ))}
    </Card>
  );
}

function ErrorState({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="border-t border-line">
      <EmptyState
        icon={AlertTriangle}
        title="Couldn't load stock"
        description={dbError(error)}
        action={
          <Button size="sm" onClick={retry}>
            Try again
          </Button>
        }
      />
    </div>
  );
}

/* --------------------------------------------------------------- movements */

const REASONS: StockReason[] = ["purchase", "sale", "consumption", "adjustment", "expired", "return"];

function MovementsTab({ onOpen }: { onOpen: (itemId: string) => void }) {
  const [reason, setReason] = useState<StockReason | "all">("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [reason, from, to]);
  const mv = useMovements({ reason, from, to, page });
  const staff = useStaffNames();
  const rows = mv.data?.rows ?? [];
  const filtered = reason !== "all" || !!from || !!to;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-5 pb-4 pt-5">
        <h3 className="mr-auto text-[14.5px] font-semibold text-ink-900">Stock movements</h3>
        <Select aria-label="Movement type" value={reason} onChange={(e) => setReason(e.target.value as StockReason | "all")} className="h-8 w-[170px] text-[13px]">
          <option value="all">All movements</option>
          {REASONS.map((r) => (
            <option key={r} value={r}>
              {REASON_LABEL[r]}
            </option>
          ))}
        </Select>
        <Input type="date" aria-label="From" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="h-8 w-[140px] text-[12.5px]" />
        <Input type="date" aria-label="To" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="h-8 w-[140px] text-[12.5px]" />
        {filtered && (
          <Button size="sm" variant="ghost" onClick={() => (setReason("all"), setFrom(""), setTo(""))}>
            Clear
          </Button>
        )}
      </div>
      {mv.isLoading ? (
        <div className="border-t border-line">
          <SkeletonTable rows={8} cols={6} />
        </div>
      ) : mv.isError ? (
        <ErrorState error={mv.error} retry={() => mv.refetch()} />
      ) : rows.length === 0 ? (
        <div className="border-t border-line">
          <EmptyState icon={History} title={filtered ? "No movements match" : "No stock movements yet"} description="Purchases, sales, consumption, adjustments and write-offs are listed here." />
        </div>
      ) : (
        <>
          <div className={cn(mv.isPlaceholderData && "opacity-60")}>
            <Table>
              <thead>
                <tr>
                  <Th>When</Th>
                  <Th>Item</Th>
                  <Th>Batch</Th>
                  <Th>Type</Th>
                  <Th className="text-right">Qty</Th>
                  <Th>Details</Th>
                  <Th>By</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <Tr key={m.id} onClick={() => onOpen(m.item_id)}>
                    <Td className="whitespace-nowrap text-[12.5px]">{formatDateTime(m.moved_at)}</Td>
                    <Td>
                      <p className="max-w-[200px] truncate font-medium text-ink-900">{m.item?.name}</p>
                      <p className="font-mono text-[11.5px] text-ink-400">{m.item?.sku}</p>
                    </Td>
                    <Td className="font-mono text-[12.5px]">{m.batch?.batch_no}</Td>
                    <Td>
                      <Badge size="sm" tone={REASON_TONE[m.reason]}>
                        {REASON_LABEL[m.reason]}
                      </Badge>
                    </Td>
                    <Td className={cn("whitespace-nowrap text-right font-medium tabular", Number(m.qty) > 0 ? "text-brand-700" : "text-ink-800")}>
                      {Number(m.qty) > 0 ? "+" : "−"}
                      {fmtQty(Math.abs(Number(m.qty)))} <span className="font-normal text-ink-400">{m.item?.unit}</span>
                    </Td>
                    <Td className="max-w-[220px] truncate text-[12.5px] text-ink-500">{[m.appointment?.appt_no, m.note].filter(Boolean).join(" · ") || "—"}</Td>
                    <Td className="whitespace-nowrap text-[12.5px]">{(m.moved_by && staff.data?.[m.moved_by]) || "—"}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          <Pagination page={page} total={mv.data!.total} pageSize={PAGE_SIZE} onChange={setPage} noun="movements" />
        </>
      )}
    </Card>
  );
}

/* --------------------------------------------------------------- suppliers */

function SuppliersTab({ isAdmin }: { isAdmin: boolean }) {
  const sup = useSuppliers(true);
  const [editing, setEditing] = useState<SupplierRow | null>(null);
  const [creating, setCreating] = useState(false);
  const rows = useMemo(() => sup.data ?? [], [sup.data]);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 pb-4 pt-5">
        <div>
          <h3 className="text-[14.5px] font-semibold text-ink-900">Suppliers</h3>
          <p className="mt-0.5 text-[12.5px] text-ink-500">{sup.isLoading ? "Loading…" : `${formatNumber(rows.length)} suppliers`}</p>
        </div>
        {isAdmin && (
          <Button size="sm" variant="primary" icon={Plus} onClick={() => setCreating(true)}>
            New supplier
          </Button>
        )}
      </div>
      {sup.isLoading ? (
        <div className="border-t border-line">
          <SkeletonTable rows={4} cols={5} />
        </div>
      ) : rows.length === 0 ? (
        <div className="border-t border-line">
          <EmptyState icon={Truck} title="No suppliers yet" description={isAdmin ? "Add the distributors you buy from to track batches by supplier." : "An owner or admin manages suppliers."} />
        </div>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Phone</Th>
              <Th>Email</Th>
              <Th>GSTIN</Th>
              <Th>Status</Th>
              {isAdmin && <Th className="w-[56px]"><span className="sr-only">Edit</span></Th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <Tr key={s.id} onClick={isAdmin ? () => setEditing(s) : undefined}>
                <Td>
                  <p className="font-medium text-ink-900">{s.name}</p>
                  {s.notes && <p className="max-w-[260px] truncate text-[12px] text-ink-500">{s.notes}</p>}
                </Td>
                <Td className="whitespace-nowrap">{s.phone ? <a href={`tel:${s.phone.replace(/\s/g, "")}`} onClick={(e) => e.stopPropagation()} className="hover:underline">{/^\+?91?\d{10}$/.test(s.phone.replace(/\s/g, "")) ? formatPhone(s.phone) : s.phone}</a> : "—"}</Td>
                <Td>{s.email ? <a href={`mailto:${s.email}`} onClick={(e) => e.stopPropagation()} className="hover:underline">{s.email}</a> : "—"}</Td>
                <Td className="font-mono text-[12.5px]">{s.gstin ?? "—"}</Td>
                <Td>
                  <Badge tone={s.is_active ? "teal" : "neutral"} dot>
                    {s.is_active ? "Active" : "Inactive"}
                  </Badge>
                </Td>
                {isAdmin && (
                  <Td className="text-right">
                    <Button size="icon-sm" variant="ghost" icon={Pencil} aria-label={`Edit ${s.name}`} onClick={(e) => (e.stopPropagation(), setEditing(s))} />
                  </Td>
                )}
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      <SupplierFormModal open={creating || !!editing} supplier={editing} onClose={() => (setCreating(false), setEditing(null))} />
    </Card>
  );
}
