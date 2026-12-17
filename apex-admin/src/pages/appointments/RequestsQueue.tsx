import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, CalendarDays, ChevronRight, Globe, Inbox, Phone } from "lucide-react";
import { useRequestQueue, useServices } from "@/data/api/appointments";
import { Avatar, Badge, Button, Card, EmptyState, Pagination, SearchInput, SkeletonTable, Table, Td, Th, Tr } from "@/components/ui";
import { errorMessage } from "@/lib/supabase";
import { useDebounced, useMediaQuery } from "@/lib/hooks";
import { cn, formatPhone, formatWeekday, timeAgo } from "@/lib/utils";
import { istToday } from "@/features/appointments/schedule";

const PAGE = 20;
const SOURCE: Record<string, string> = { website: "Website", walk_in: "Walk-in", phone: "Phone", whatsapp: "WhatsApp", instagram: "Instagram", referral: "Referral", manual: "Manual" };

function ageText(age: number | null, dob: string | null) {
  if (age != null) return `${age} yrs`;
  if (dob) return `${new Date().getFullYear() - Number(dob.slice(0, 4))} yrs`;
  return "—";
}

/** Pending appointment requests (website + phone). Each opens the review panel; nothing is auto-confirmed. */
export function RequestsQueue({ onReview }: { onReview: (leadId: string) => void }) {
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 250);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [q]);
  const list = useRequestQueue({ search: q, page, pageSize: PAGE });
  const services = useServices();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const today = istToday();
  const svcName = (id: string | null) => (id ? services.data?.find((s) => s.id === id)?.name ?? null : null);
  const rows = list.data?.rows ?? [];
  const total = list.data?.count ?? 0;

  const preferred = (date: string | null, win: string | null) => (
    <span className={cn("tabular", date && date < today && "text-rose-600")}>
      {date ? formatWeekday(date) : "Any day"}
      {win ? <span className="text-ink-400"> · {win}</span> : null}
    </span>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchInput value={search} onChange={setSearch} placeholder="Search name, phone, APX- ref or concern…" className="w-full sm:w-[340px]" />
        <p className="text-[12.5px] text-ink-500 sm:ml-auto">
          Requests from the website and by phone. Review each one: confirm into a slot, propose another time, or decline.
        </p>
      </div>

      {list.isError && !list.data ? (
        <Card>
          <EmptyState icon={AlertTriangle} title="Couldn't load requests" description={errorMessage(list.error)} action={<Button onClick={() => void list.refetch()}>Try again</Button>} />
        </Card>
      ) : list.isLoading ? (
        <Card className="overflow-hidden">
          <SkeletonTable rows={6} cols={6} />
        </Card>
      ) : total === 0 ? (
        <Card>
          <EmptyState
            icon={Inbox}
            title={q.trim() ? "No requests match" : "No pending requests"}
            description={q.trim() ? "Try a phone number or the APX- reference." : "New website and phone requests appear here for review. You're all caught up."}
          />
        </Card>
      ) : isMobile ? (
        <div className="space-y-2.5">
          {rows.map((l, i) => (
            <motion.button
              key={l.id}
              type="button"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: Math.min(i, 8) * 0.025 }}
              onClick={() => onReview(l.id)}
              className="w-full rounded-2xl bg-surface p-4 text-left shadow-card"
            >
              <div className="flex items-start gap-3">
                <Avatar name={l.full_name} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate text-[14px] font-semibold text-ink-900">{l.full_name}</p>
                    <Badge size="sm" tone={l.source === "website" ? "teal" : "navy"}>
                      {SOURCE[l.source]}
                    </Badge>
                  </div>
                  <p className="text-[12px] text-ink-500 tabular">{formatPhone(l.phone_e164)}</p>
                  <p className="mt-1.5 truncate text-[13px] text-ink-700">{svcName(l.service_id) ?? l.concern ?? "General consultation"}</p>
                  <p className="mt-1 flex items-center gap-1.5 text-[12px] text-ink-500">
                    <CalendarDays size={12} /> {preferred(l.preferred_date, l.preferred_time_window)}
                  </p>
                </div>
              </div>
            </motion.button>
          ))}
          <Card className="overflow-hidden">
            <Pagination total={total} page={page} pageSize={PAGE} onChange={setPage} noun="requests" className="border-t-0" />
          </Card>
        </div>
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <thead>
              <tr>
                <Th>Requested by</Th>
                <Th>Service / concern</Th>
                <Th>Preferred</Th>
                <Th>Source</Th>
                <Th className="hidden lg:table-cell">Age</Th>
                <Th>Received</Th>
                <Th className="w-[1%]">
                  <span className="sr-only">Review</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => (
                <Tr key={l.id} onClick={() => onReview(l.id)}>
                  <Td>
                    <div className="flex min-w-[180px] items-center gap-3">
                      <Avatar name={l.full_name} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-ink-900">{l.full_name}</p>
                        <p className="flex items-center gap-1 text-[12px] text-ink-500 tabular">
                          <Phone size={11} /> {formatPhone(l.phone_e164)}
                        </p>
                      </div>
                    </div>
                  </Td>
                  <Td>
                    <p className="max-w-[240px] truncate text-ink-800">{svcName(l.service_id) ?? "General consultation"}</p>
                    {l.concern && <p className="max-w-[240px] truncate text-[12px] text-ink-500">{l.concern}</p>}
                  </Td>
                  <Td className="whitespace-nowrap">{preferred(l.preferred_date, l.preferred_time_window)}</Td>
                  <Td>
                    <Badge size="sm" tone={l.source === "website" ? "teal" : "navy"}>
                      {l.source === "website" && <Globe size={11} className="-ml-0.5" />}
                      {SOURCE[l.source]}
                    </Badge>
                  </Td>
                  <Td className="hidden whitespace-nowrap text-ink-600 lg:table-cell">{ageText(l.age_years, l.date_of_birth)}</Td>
                  <Td className="whitespace-nowrap text-[12.5px] text-ink-500">
                    {timeAgo(l.created_at)}
                    {l.proposed_starts_at && (
                      <Badge size="sm" tone="champagne" className="ml-2">
                        Time proposed
                      </Badge>
                    )}
                  </Td>
                  <Td className="w-[1%]">
                    <Button size="sm" variant="secondary" iconRight={ChevronRight} onClick={(e) => (e.stopPropagation(), onReview(l.id))}>
                      Review
                    </Button>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <Pagination total={total} page={page} pageSize={PAGE} onChange={setPage} noun="requests" className="border-t-0" />
        </Card>
      )}
    </div>
  );
}
