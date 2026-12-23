import { motion } from "framer-motion";
import { MessageCircle, Phone } from "lucide-react";
import type { LeadRow } from "@/data/db";
import type { ServiceRow, StaffDirRow } from "@/data/api/appointments";
import { Avatar, Card, FloatingMenu, Pagination, Table, Td, Th, Tr } from "@/components/ui";
import { formatDate, formatDateShort, formatPhone, timeAgo } from "@/lib/utils";
import { telHref } from "@/lib/contact";
import { istDate } from "@/features/appointments/schedule";
import { EnquiryKindBadge, FollowUpChip, IconLink, LeadSourceBadge, LeadStatusBadge, leadMenuEntries, type LeadActions } from "./LeadBits";
import { isQuestion, leadTopic, leadWhatsappHref, serviceName, staffName } from "./leadUtils";

interface ListProps {
  rows: LeadRow[];
  total: number;
  page: number;
  pageSize: number;
  onPage: (p: number) => void;
  actions: LeadActions;
  clinicName: string;
  services: ServiceRow[];
  staff: StaffDirRow[];
  today: string;
}

export function LeadsTable({ rows, total, page, pageSize, onPage, actions, clinicName, services, staff, today }: ListProps) {
  return (
    <Card className="overflow-hidden">
      <Table>
        <thead>
          <tr>
            <Th>Lead</Th>
            <Th>Contact</Th>
            <Th>Enquiry</Th>
            <Th>Source</Th>
            <Th>Status</Th>
            <Th className="hidden xl:table-cell">Assigned</Th>
            <Th className="hidden lg:table-cell">Follow-up</Th>
            <Th className="hidden 2xl:table-cell">Created</Th>
            <Th className="w-[1%]">
              <span className="sr-only">Actions</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((l, i) => {
            const svc = serviceName(services, l.service_id);
            return (
              <Tr key={l.id} onClick={() => actions.open(l.id)} className="animate-fade-up" style={{ animationDelay: `${Math.min(i, 12) * 18}ms` }}>
                <Td>
                  <div className="flex min-w-[180px] items-center gap-3">
                    <Avatar name={l.full_name} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink-900">{l.full_name}</p>
                      <p className="font-mono text-[11px] tracking-tight text-ink-400">{l.lead_no}</p>
                    </div>
                  </div>
                </Td>
                <Td>
                  <p className="whitespace-nowrap text-ink-800 tabular">{formatPhone(l.phone_e164)}</p>
                  <p className="max-w-[200px] truncate text-[12px] text-ink-400">{l.email ?? "No email"}</p>
                </Td>
                <Td>
                  {isQuestion(l) ? (
                    <>
                      <p className="flex max-w-[240px] items-center gap-1.5">
                        <EnquiryKindBadge lead={l} />
                        <span className="truncate text-ink-700">{leadTopic(l)}</span>
                      </p>
                      {l.concern && l.message ? <p className="max-w-[240px] truncate text-[12px] text-ink-400">{l.message}</p> : null}
                    </>
                  ) : (
                    <>
                      <p className="line-clamp-1 max-w-[220px] text-ink-700">{svc ?? leadTopic(l)}</p>
                      {(l.concern && svc) || l.preferred_date ? (
                        <p className="max-w-[220px] truncate text-[12px] text-ink-400">
                          {l.preferred_date ? `Prefers ${formatDateShort(l.preferred_date)}${l.preferred_time_window ? `, ${l.preferred_time_window}` : ""}` : l.concern}
                        </p>
                      ) : null}
                    </>
                  )}
                </Td>
                <Td>
                  <LeadSourceBadge source={l.source} />
                </Td>
                <Td>
                  <LeadStatusBadge status={l.status} />
                </Td>
                <Td className="hidden whitespace-nowrap xl:table-cell">
                  {l.assigned_to ? <span className="text-[12.5px] text-ink-700">{staffName(staff, l.assigned_to) ?? "—"}</span> : <span className="text-ink-300">—</span>}
                </Td>
                <Td className="hidden lg:table-cell">{l.follow_up_date ? <FollowUpChip lead={l} today={today} /> : <span className="text-ink-300">—</span>}</Td>
                <Td className="hidden whitespace-nowrap 2xl:table-cell">
                  <span title={formatDate(istDate(l.created_at))} className="text-[12.5px] text-ink-500">
                    {timeAgo(l.created_at)}
                  </span>
                </Td>
                <Td className="w-[1%] py-0!" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-end gap-0.5">
                    <div className="flex items-center gap-0.5 transition-opacity duration-150 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100">
                      <IconLink href={telHref(l.phone_e164)} label={`Call ${l.full_name}`} icon={Phone} />
                      <IconLink href={leadWhatsappHref(l, clinicName)} label={`WhatsApp ${l.full_name}`} icon={MessageCircle} external />
                    </div>
                    <FloatingMenu label={`Actions for ${l.full_name}`} entries={leadMenuEntries(l, actions)} />
                  </div>
                </Td>
              </Tr>
            );
          })}
        </tbody>
      </Table>
      <Pagination total={total} page={page} pageSize={pageSize} onChange={onPage} noun="leads" className="border-t-0" />
    </Card>
  );
}

export function LeadsCardList({ rows, total, page, pageSize, onPage, actions, clinicName, services, today }: ListProps) {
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
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                actions.open(l.id);
              }
            }}
            className="rounded-2xl bg-surface p-4 shadow-card transition-shadow active:shadow-card-hover"
          >
            <div className="flex items-start gap-3">
              <Avatar name={l.full_name} size="md" />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-ink-900">{l.full_name}</p>
                    <p className="text-[12px] text-ink-500 tabular">
                      {formatPhone(l.phone_e164)} <span className="text-ink-300">·</span> <span className="font-mono text-[11px] text-ink-400">{l.lead_no}</span>
                    </p>
                  </div>
                  <LeadStatusBadge status={l.status} size="sm" />
                </div>
                <p className="mt-2 truncate text-[13px] text-ink-700">{(!isQuestion(l) && serviceName(services, l.service_id)) || leadTopic(l)}</p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <EnquiryKindBadge lead={l} />
                  <LeadSourceBadge source={l.source} />
                  <FollowUpChip lead={l} today={today} />
                  <span className="text-[12px] text-ink-400">{timeAgo(l.created_at)}</span>
                  <div className="-mr-1.5 ml-auto flex items-center" onClick={(e) => e.stopPropagation()}>
                    <IconLink href={telHref(l.phone_e164)} label={`Call ${l.full_name}`} icon={Phone} />
                    <IconLink href={leadWhatsappHref(l, clinicName)} label={`WhatsApp ${l.full_name}`} icon={MessageCircle} external />
                    <FloatingMenu label={`Actions for ${l.full_name}`} entries={leadMenuEntries(l, actions, { moveTo: true })} />
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        ))}
      </div>
      <Card className="mt-3 overflow-hidden">
        <Pagination total={total} page={page} pageSize={pageSize} onChange={onPage} noun="leads" className="border-t-0" />
      </Card>
    </div>
  );
}
