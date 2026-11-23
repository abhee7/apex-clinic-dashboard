import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Activity as ActivityIcon, CalendarDays, CreditCard, Inbox, Settings, UserRound, type LucideIcon } from "lucide-react";
import { Card, CardHeader, EmptyState } from "@/components/ui";
import type { Activity, ActivityKind, DB } from "@/types";
import { cn, timeAgo } from "@/lib/utils";

const KIND_ICON: Record<ActivityKind, LucideIcon> = {
  lead: Inbox,
  appointment: CalendarDays,
  patient: UserRound,
  payment: CreditCard,
  system: Settings,
};
const KIND_TONE: Record<ActivityKind, string> = {
  lead: "bg-sky-50 text-sky-700 ring-sky-600/10",
  appointment: "bg-brand-50 text-brand-700 ring-brand-600/10",
  patient: "bg-sage-50 text-sage-700 ring-sage-600/10",
  payment: "bg-champagne-50 text-champagne-700 ring-champagne-500/15",
  system: "bg-muted text-ink-500 ring-ink-900/[0.05]",
};

function targetOf(a: Activity): string | null {
  if (!a.refId) return null;
  switch (a.kind) {
    case "lead":
      return `/leads?id=${a.refId}`;
    case "patient":
      return `/patients?id=${a.refId}`;
    case "appointment":
      return `/appointments?id=${a.refId}`;
    case "payment":
      return `/payments?id=${a.refId}`;
    default:
      return null;
  }
}

export function ActivityFeed({ db, className }: { db: DB; className?: string }) {
  const navigate = useNavigate();
  const items = db.activities.slice(0, 8);

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader icon={ActivityIcon} title="Recent activity" subtitle="Across leads, visits and payments" />
      {items.length === 0 ? (
        <EmptyState compact icon={ActivityIcon} title="No activity yet" description="Updates from your team appear here." />
      ) : (
        <ol className="relative flex-1 px-5 pb-4">
          {items.map((a, i) => {
            const Icon = KIND_ICON[a.kind];
            const to = targetOf(a);
            const last = i === items.length - 1;
            const body = (
              <>
                <span className="relative flex flex-col items-center self-stretch">
                  <span className={cn("relative z-[1] grid h-7 w-7 shrink-0 place-items-center rounded-full ring-1 ring-inset", KIND_TONE[a.kind])}>
                    <Icon size={13.5} strokeWidth={2} />
                  </span>
                  {!last && <span aria-hidden className="mt-1 w-px flex-1 bg-line" />}
                </span>
                <span className="min-w-0 flex-1 pb-4 pt-[3px]">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="line-clamp-2 text-[12.5px] font-medium leading-snug text-ink-800">{a.title}</span>
                    <span className="shrink-0 text-[11px] text-ink-400 tabular">{timeAgo(a.at)}</span>
                  </span>
                  {a.detail && <span className="mt-0.5 block truncate text-[11.5px] text-ink-500">{a.detail}</span>}
                </span>
              </>
            );
            return (
              <motion.li
                key={a.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.05 + i * 0.035, ease: [0.22, 1, 0.36, 1] }}
              >
                {to ? (
                  <button onClick={() => navigate(to)} className="group -mx-2 flex w-[calc(100%+16px)] gap-3 rounded-xl px-2 text-left transition-colors hover:bg-canvas">
                    {body}
                  </button>
                ) : (
                  <div className="flex gap-3">{body}</div>
                )}
              </motion.li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
