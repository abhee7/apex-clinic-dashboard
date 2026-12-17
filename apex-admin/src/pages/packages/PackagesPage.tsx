import { useEffect, useState } from "react";
import { Boxes, Layers, Package, Pencil, Plus, SearchX, ShoppingBag } from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Pagination,
  SearchInput,
  Segmented,
  SkeletonTable,
  Table,
  Tabs,
  Td,
  Th,
  Tr,
} from "@/components/ui";
import { PAGE_SIZE } from "@/data/api/billing";
import { usePackageCatalogue, usePackageCounts, usePatientPackages, type PackageRow, type SoldFilter } from "@/data/api/packages";
import { useAuth } from "@/auth";
import { can } from "@/lib/permissions";
import { useDebounced, useDeepLink, useMediaQuery } from "@/lib/hooks";
import { cn, formatDate, formatNumber } from "@/lib/utils";
import { PACKAGE_STATUS_LABEL, PACKAGE_STATUS_TONE, daysBetweenISO, dbError, istToday, money } from "@/features/billing/format";
import { useParamPatch } from "@/features/billing/useParamPatch";
import { PackageFormModal, PatientPackageDetail, SellPackageModal, SessionsProgress } from "./PackageModals";

type Tab = "sold" | "catalogue";

export default function PackagesPage() {
  const { role } = useAuth();
  const canSell = can(role, "package.sell");
  const isAdmin = can(role, "package.manageCatalogue");
  const { params, id } = useDeepLink();
  const patch = useParamPatch();
  const tab: Tab = params.get("tab") === "catalogue" ? "catalogue" : "sold";
  const selling = params.get("sell") === "1" && canSell;

  return (
    <>
      <PageHeader
        eyebrow="Treatments"
        title="Treatment packages"
        description="Multi-session packages sold to patients, their sessions and expiry."
        actions={
          canSell && (
            <Button variant="primary" icon={ShoppingBag} onClick={() => patch({ sell: "1", patientId: null })}>
              Sell package
            </Button>
          )
        }
      />
      <Tabs<Tab>
        className="mb-5"
        value={tab}
        onChange={(t) => patch({ tab: t === "sold" ? null : t })}
        options={[
          { value: "sold", label: "Sold packages", icon: Layers },
          { value: "catalogue", label: "Catalogue", icon: Boxes },
        ]}
      />
      {tab === "sold" ? <SoldList onOpen={(ppId) => patch({ id: ppId })} selectedId={id} canSell={canSell} onSell={() => patch({ sell: "1" })} /> : <Catalogue isAdmin={isAdmin} />}

      <SellPackageModal open={selling} patientId={params.get("patientId")} onClose={() => patch({ sell: null, patientId: null })} />
      <PatientPackageDetail id={id} onClose={() => patch({ id: null })} />
    </>
  );
}

function SoldList({ onOpen, selectedId, canSell, onSell }: { onOpen: (id: string) => void; selectedId: string | null; canSell: boolean; onSell: () => void }) {
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [filter, setFilter] = useState<SoldFilter>("active");
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [filter, dq]);
  const list = usePatientPackages({ filter, q: dq, page });
  const counts = usePackageCounts();
  const today = istToday();
  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const c = counts.data;
  const filtered = filter !== "all" || !!dq.trim();

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-3 px-5 pb-4 pt-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="scroll-thin -mx-1 max-w-full overflow-x-auto px-1">
          <Segmented<SoldFilter>
            size="sm"
            ariaLabel="Filter packages"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "active", label: "Active", count: c?.active },
              { value: "expiring", label: "Expiring in 30 days", count: c?.expiring },
              { value: "unused", label: "Unused 60+ days", count: c?.unused },
              { value: "expired", label: "Expired", count: c?.expired },
              { value: "completed", label: "Completed" },
              { value: "cancelled", label: "Cancelled" },
              { value: "all", label: "All" },
            ]}
          />
        </div>
        <SearchInput value={q} onChange={setQ} placeholder="Search patient name, PT no. or phone" className="w-full lg:w-[280px]" />
      </div>
      {list.isLoading ? (
        <div className="border-t border-line">
          <SkeletonTable rows={6} cols={6} />
        </div>
      ) : list.isError ? (
        <div className="border-t border-line">
          <EmptyState icon={Package} title="Couldn't load packages" description={dbError(list.error)} action={<Button size="sm" onClick={() => list.refetch()}>Try again</Button>} />
        </div>
      ) : rows.length === 0 ? (
        <div className="border-t border-line">
          <EmptyState
            icon={filtered ? SearchX : Package}
            title={dq.trim() ? "No packages match this search" : filter === "all" ? "No packages sold yet" : "Nothing here"}
            description={
              filter === "expiring"
                ? "No active package expires in the next 30 days."
                : filter === "unused"
                  ? "Every package older than 60 days has at least one session used."
                  : "Sold packages appear here with their sessions and expiry."
            }
            action={
              canSell && filter === "all" && !dq.trim() ? (
                <Button size="sm" variant="primary" icon={ShoppingBag} onClick={onSell}>
                  Sell package
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : isMobile ? (
        <ul className={cn("divide-y divide-line border-t border-line", list.isPlaceholderData && "opacity-60")}>
          {rows.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onOpen(r.id)} className="flex w-full items-start gap-3 px-4 py-3.5 text-left active:bg-canvas">
                <Avatar name={r.patient?.full_name ?? "?"} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[13.5px] font-medium text-ink-900">{r.patient?.full_name}</p>
                    <Badge size="sm" tone={PACKAGE_STATUS_TONE[r.status]} dot>
                      {PACKAGE_STATUS_LABEL[r.status]}
                    </Badge>
                  </div>
                  <p className="truncate text-[12px] text-ink-500">{r.package?.name}</p>
                  <SessionsProgress used={r.sessions_used} total={r.sessions_total} className="mt-2" />
                  <p className="mt-1 text-[11.5px] text-ink-400">{r.expires_on ? `Expires ${formatDate(r.expires_on)}` : "No expiry"}</p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className={cn(list.isPlaceholderData && "opacity-60 transition-opacity")}>
          <Table>
            <thead>
              <tr>
                <Th>Patient</Th>
                <Th>Package</Th>
                <Th className="w-[200px]">Sessions</Th>
                <Th>Purchased</Th>
                <Th>Expires</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const days = r.expires_on ? daysBetweenISO(today, r.expires_on) : null;
                return (
                  <Tr key={r.id} onClick={() => onOpen(r.id)} selected={selectedId === r.id}>
                    <Td>
                      <div className="flex min-w-[170px] items-center gap-2.5">
                        <Avatar name={r.patient?.full_name ?? "?"} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-ink-900">{r.patient?.full_name}</p>
                          <p className="font-mono text-[11.5px] text-ink-400">{r.patient?.patient_no}</p>
                        </div>
                      </div>
                    </Td>
                    <Td className="max-w-[240px]">
                      <span className="block truncate">{r.package?.name}</span>
                    </Td>
                    <Td>
                      <SessionsProgress used={r.sessions_used} total={r.sessions_total} />
                    </Td>
                    <Td className="whitespace-nowrap tabular">{formatDate(r.purchased_on)}</Td>
                    <Td className="whitespace-nowrap tabular">
                      {r.expires_on ? (
                        <span className={cn(r.status === "active" && days !== null && (days < 0 ? "text-rose-600" : days <= 30 ? "text-amber-700" : ""))}>
                          {formatDate(r.expires_on)}
                          {r.status === "active" && days !== null && days <= 30 && <span className="block text-[11px]">{days < 0 ? "past expiry" : `${days} days left`}</span>}
                        </span>
                      ) : (
                        <span className="text-ink-400">No expiry</span>
                      )}
                    </Td>
                    <Td>
                      <Badge tone={PACKAGE_STATUS_TONE[r.status]} dot>
                        {PACKAGE_STATUS_LABEL[r.status]}
                      </Badge>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      )}
      {!list.isLoading && <Pagination page={page} total={total} pageSize={PAGE_SIZE} onChange={setPage} noun="packages" />}
    </Card>
  );
}

function Catalogue({ isAdmin }: { isAdmin: boolean }) {
  const cat = usePackageCatalogue(true);
  const [editing, setEditing] = useState<PackageRow | null>(null);
  const [creating, setCreating] = useState(false);
  const rows = cat.data ?? [];
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 pb-4 pt-5">
        <div>
          <h3 className="text-[14.5px] font-semibold text-ink-900">Package catalogue</h3>
          <p className="mt-0.5 text-[12.5px] text-ink-500">{cat.isLoading ? "Loading…" : `${formatNumber(rows.length)} packages · prices exclude GST`}</p>
        </div>
        {isAdmin && (
          <Button variant="primary" size="sm" icon={Plus} onClick={() => setCreating(true)}>
            New package
          </Button>
        )}
      </div>
      {cat.isLoading ? (
        <div className="border-t border-line">
          <SkeletonTable rows={5} cols={6} />
        </div>
      ) : rows.length === 0 ? (
        <div className="border-t border-line">
          <EmptyState
            icon={Boxes}
            title="No packages in the catalogue"
            description={isAdmin ? "Add your first package, e.g. “Laser Hair Reduction, 6 sessions”." : "An owner or admin can add packages."}
            action={
              isAdmin ? (
                <Button size="sm" variant="primary" icon={Plus} onClick={() => setCreating(true)}>
                  New package
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Package</Th>
              <Th>Service</Th>
              <Th className="text-right">Sessions</Th>
              <Th className="text-right">Price</Th>
              <Th className="text-right">GST</Th>
              <Th>Validity</Th>
              <Th>Status</Th>
              {isAdmin && (
                <Th className="w-[56px]">
                  <span className="sr-only">Edit</span>
                </Th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <Tr key={p.id} onClick={isAdmin ? () => setEditing(p) : undefined}>
                <Td>
                  <p className="font-medium text-ink-900">{p.name}</p>
                  {p.description && <p className="max-w-[320px] truncate text-[12px] text-ink-500">{p.description}</p>}
                </Td>
                <Td>{p.service?.name ?? <span className="text-ink-400">—</span>}</Td>
                <Td className="text-right tabular">{p.sessions_count}</Td>
                <Td className="whitespace-nowrap text-right font-medium text-ink-900 tabular">{money(p.price)}</Td>
                <Td className="text-right tabular">{Number(p.gst_rate)}%</Td>
                <Td className="whitespace-nowrap">{p.validity_days ? `${p.validity_days} days` : "No expiry"}</Td>
                <Td>
                  <Badge tone={p.is_active ? "teal" : "neutral"} dot>
                    {p.is_active ? "On sale" : "Inactive"}
                  </Badge>
                </Td>
                {isAdmin && (
                  <Td className="text-right">
                    <Button size="icon-sm" variant="ghost" icon={Pencil} aria-label={`Edit ${p.name}`} onClick={(e) => (e.stopPropagation(), setEditing(p))} />
                  </Td>
                )}
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      <PackageFormModal open={creating || !!editing} pkg={editing} onClose={() => (setCreating(false), setEditing(null))} />
    </Card>
  );
}
