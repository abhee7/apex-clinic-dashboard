import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, MessageCircle, Phone } from "lucide-react";
import type { Lead } from "@/types";
import { Avatar, Button, Card, Checkbox, LeadStatusBadge, Table, Td, Th, Tr } from "@/components/ui";
import { cn, formatDate, formatDateShort, formatNumber, formatPhone, timeAgo } from "@/lib/utils";
import { FloatingMenu, IconLink, LeadSourceBadge, leadMenuEntries } from "./LeadBits";
import { telHref, whatsappHref, type LeadActions } from "./leadUtils";

export const PAGE_SIZE = 20;

interface ListProps {
  rows: Lead[];
  total: number;
  page: number;
  onPage: (p: number) => void;
  actions: LeadActions;
  clinicName: string;
}

interface TableProps extends ListProps {
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onTogglePage: (select: boolean) => void;
}

/* ------------------------------------------------------------ desktop */

export function LeadsTable({ rows, total, page, onPage, actions, clinicName, selected, onToggle, onTogglePage }: TableProps) {
  const allOnPage = rows.length > 0 && rows.every((l) => selected.has(l.id));
  return (
    <Card className="overflow-hidden">
      <Table>
        <thead>
          <tr>
            <Th className="w-10 pr-0!">
              <Checkbox
                checked={allOnPage}
                onChange={(v) => onTogglePage(v)}
                label={<span className="sr-only">Select all leads on this page</span>}
              />
            </Th>
            <Th>Lead</Th>
            <Th>Contact</Th>
            <Th>Concern</Th>
            <Th>Source</Th>
            <Th className="hidden xl:table-cell">Preferred</Th>
            <Th>Status</Th>
            <Th className="hidden lg:table-cell">Created</Th>
            <Th className="w-[1%]">
              <span className="sr-only">Actions</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((l, i) => {
            const isSel = selected.has(l.id);
            return (
              <Tr
                key={l.id}
                onClick={() => actions.open(l.id)}
                selected={isSel}
                className="animate-fade-up"
                style={{ animationDelay: `${Math.min(i, 12) * 18}ms` }}
              >
                <Td className="w-10 pr-0!" onClick={(e) => e.stopPropagation()}>
                  <Checkbox checked={isSel} onChange={() => onToggle(l.id)} label={<span className="sr-only">Select {l.name}</span>} />
                </Td>
                <Td>
                  <div className="flex min-w-[180px] items-center gap-3">
                    <Avatar name={l.name} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink-900">{l.name}</p>
                      <p className="font-mono text-[11px] tracking-tight text-ink-400">{l.id}</p>
                    </div>
                  </div>
                </Td>
                <Td>
                  <p className="whitespace-nowrap text-ink-800 tabular">{formatPhone(l.phone)}</p>
                  <p className="max-w-[200px] truncate text-[12px] text-ink-400">{l.email ?? "No email"}</p>
                </Td>
                <Td>
                  <span className="line-clamp-2 max-w-[200px] text-ink-700">{l.concern}</span>
                </Td>
                <Td>
                  <LeadSourceBadge source={l.source} />
                </Td>
                <Td className="hidden whitespace-nowrap xl:table-cell">
                  {l.preferredDate || l.preferredTime ? (
                    <>
                      <p className="text-ink-800">{l.preferredDate ? formatDateShort(l.preferredDate) : "Any day"}</p>
                      <p className="text-[12px] text-ink-400">{l.preferredTime ?? "Any time"}</p>
                    </>
                  ) : (
                    <span className="text-ink-300">—</span>
                  )}
                </Td>
                <Td>
                  <LeadStatusBadge status={l.status} />
                </Td>
                <Td className="hidden whitespace-nowrap lg:table-cell">
                  <span title={formatDate(l.createdAt)} className="text-[12.5px] text-ink-500">
                    {timeAgo(l.createdAt)}
                  </span>
                </Td>
                <Td className="w-[1%] py-0!" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-end gap-0.5">
                    <div className="flex items-center gap-0.5 transition-opacity duration-150 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100">
                      <IconLink href={telHref(l.phone)} label={`Call ${l.name}`} icon={Phone} />
                      <IconLink href={whatsappHref(l, clinicName)} label={`WhatsApp ${l.name}`} icon={MessageCircle} external />
                    </div>
                    <FloatingMenu label={`Actions for ${l.name}`} entries={leadMenuEntries(l, actions)} />
                  </div>
                </Td>
              </Tr>
            );
          })}
        </tbody>
      </Table>
      <Pagination total={total} page={page} onPage={onPage} />
    </Card>
  );
}

/* ------------------------------------------------------------- mobile */

export function LeadsCardList({ rows, total, page, onPage, actions, clinicName }: ListProps) {
  return (
    <div>
      <div className="space-y-2.5">
        {rows.map((l, i) => (
          <motion.div
            key={l.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: Math.min(i, 10) * 0.025, ease: [0.22, 1, 0.36, 1] }}
            role="button"
            tabIndex={0}
            onClick={() => actions.open(l.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                actions.open(l.id);
              }
            }}
            className="rounded-2xl bg-surface p-4 shadow-card transition-shadow active:shadow-card-hover"
          >
            <div className="flex items-start gap-3">
              <Avatar name={l.name} size="md" />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-ink-900">{l.name}</p>
                    <p className="text-[12px] text-ink-500 tabular">
                      {formatPhone(l.phone)} <span className="text-ink-300">·</span> <span className="font-mono text-[11px] text-ink-400">{l.id}</span>
                    </p>
                  </div>
                  <LeadStatusBadge status={l.status} size="sm" />
                </div>
                <p className="mt-2 truncate text-[13px] text-ink-700">{l.concern}</p>
                <div className="mt-2.5 flex items-center gap-2">
                  <LeadSourceBadge source={l.source} />
                  <span className="text-[12px] text-ink-400" title={formatDate(l.createdAt)}>
                    {timeAgo(l.createdAt)}
                  </span>
                  <div className="-mr-1.5 ml-auto flex items-center" onClick={(e) => e.stopPropagation()}>
                    <IconLink href={telHref(l.phone)} label={`Call ${l.name}`} icon={Phone} />
                    <IconLink href={whatsappHref(l, clinicName)} label={`WhatsApp ${l.name}`} icon={MessageCircle} external />
                    <FloatingMenu label={`Actions for ${l.name}`} entries={leadMenuEntries(l, actions, { moveTo: true })} />
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        ))}
      </div>
      <Card className="mt-3 overflow-hidden">
        <Pagination total={total} page={page} onPage={onPage} />
      </Card>
    </div>
  );
}

/* --------------------------------------------------------- pagination */

function Pagination({ total, page, onPage }: { total: number; page: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(total, page * PAGE_SIZE);
  const nums = pageWindow(page, pages);
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-3">
      <p className="text-[12.5px] text-ink-500 tabular">
        Showing <span className="font-medium text-ink-800">{from}–{to}</span> of{" "}
        <span className="font-medium text-ink-800">{formatNumber(total)}</span>
      </p>
      {pages > 1 && (
        <nav aria-label="Pagination" className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" icon={ChevronLeft} aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)} />
          <div className="hidden items-center gap-0.5 sm:flex">
            {nums.map((n, i) =>
              n === null ? (
                <span key={`gap-${i}`} className="px-1 text-[12.5px] text-ink-300">…</span>
              ) : (
                <button
                  key={n}
                  type="button"
                  aria-current={n === page ? "page" : undefined}
                  onClick={() => onPage(n)}
                  className={cn(
                    "h-8 min-w-8 rounded-lg px-2 text-[12.5px] font-medium tabular transition-colors",
                    n === page ? "bg-ink-900/[0.06] text-ink-900" : "text-ink-500 hover:bg-ink-900/[0.04] hover:text-ink-900",
                  )}
                >
                  {n}
                </button>
              ),
            )}
          </div>
          <span className="px-1 text-[12.5px] text-ink-500 tabular sm:hidden">
            {page} / {pages}
          </span>
          <Button variant="ghost" size="icon-sm" icon={ChevronRight} aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)} />
        </nav>
      )}
    </div>
  );
}

function pageWindow(page: number, pages: number): Array<number | null> {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: Array<number | null> = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(pages - 1, page + 1);
  if (start > 2) out.push(null);
  for (let n = start; n <= end; n++) out.push(n);
  if (end < pages - 1) out.push(null);
  out.push(pages);
  return out;
}
