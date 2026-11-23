import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Inbox, UserPlus } from "lucide-react";
import { Avatar, Button, Card, CardHeader, EmptyState, LeadStatusBadge, SourceBadge } from "@/components/ui";
import type { DB } from "@/types";
import { cn, timeAgo } from "@/lib/utils";

export function RecentLeads({ db, className }: { db: DB; className?: string }) {
  const navigate = useNavigate();
  const leads = useMemo(() => [...db.leads].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6), [db.leads]);
  const fresh = db.leads.filter((l) => l.status === "New").length;

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader
        icon={Inbox}
        title="Recent leads"
        subtitle={fresh ? `${fresh} waiting for a first response` : "Every enquiry has been picked up"}
        action={
          <Button variant="ghost" size="xs" onClick={() => navigate("/leads")}>
            View all
          </Button>
        }
      />
      {leads.length === 0 ? (
        <EmptyState
          compact
          icon={Inbox}
          title="No enquiries yet"
          description="Website, WhatsApp and walk-in enquiries land here."
          action={
            <Button variant="subtle" size="sm" icon={UserPlus} onClick={() => navigate("/leads?new=1")}>
              Add lead
            </Button>
          }
        />
      ) : (
        <ul className="flex-1 divide-y divide-line/70 px-2.5 pb-2.5">
          {leads.map((l, i) => (
            <motion.li
              key={l.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.05 + i * 0.04, ease: [0.22, 1, 0.36, 1] }}
            >
              <button
                onClick={() => navigate(`/leads?id=${l.id}`)}
                className="my-0.5 flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-canvas"
              >
                <Avatar name={l.name} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-medium text-ink-900">{l.name}</span>
                    <span className="hidden sm:inline-flex">
                      <SourceBadge source={l.source} />
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-[12px] text-ink-500">{l.concern}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <LeadStatusBadge status={l.status} size="sm" />
                  <span className="text-[11px] text-ink-400 tabular">{timeAgo(l.createdAt)}</span>
                </span>
              </button>
            </motion.li>
          ))}
        </ul>
      )}
    </Card>
  );
}
