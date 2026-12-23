import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { CalendarClock, Inbox, Phone, UserPlus } from "lucide-react";
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, SkeletonCard } from "@/components/ui";
import { useAuth } from "@/auth";
import { can, canOpen } from "@/lib/permissions";
import { cn, formatDateShort, formatNumber, formatPhone, timeAgo } from "@/lib/utils";
import { ENQUIRY_KIND_LABEL, ENQUIRY_KIND_TONE } from "@/lib/status";
import type { PendingEnquiries as Data } from "@/data/api/reports";
import { LEAD_SOURCE, LEAD_STATUS } from "@/components/charts/labels";
import { ChartError } from "@/components/charts/chartKit";

function FollowUp({ date, today }: { date: string | null; today: string }) {
  if (!date) return <span className="text-ink-400">No follow-up set</span>;
  if (date < today)
    return (
      <span className="inline-flex items-center gap-1 font-medium text-rose-600">
        <CalendarClock size={12} /> Overdue · {formatDateShort(date)}
      </span>
    );
  if (date === today)
    return (
      <span className="inline-flex items-center gap-1 font-medium text-amber-700">
        <CalendarClock size={12} /> Follow up today
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 text-ink-500">
      <CalendarClock size={12} /> Follow up {formatDateShort(date)}
    </span>
  );
}

export function PendingEnquiries({
  data,
  loading,
  error,
  onRetry,
  today,
  className,
}: {
  data: Data | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  today: string;
  className?: string;
}) {
  const navigate = useNavigate();
  const { role } = useAuth();
  if (loading && !data) return <SkeletonCard lines={5} className={className} />;
  const items = data?.items ?? [];

  const subtitle = !data
    ? "Open enquiries"
    : data.total === 0
      ? "Every enquiry has been handled"
      : [
          `${formatNumber(data.total)} open`,
          data.newCount ? `${formatNumber(data.newCount)} new` : null,
          data.overdueCount ? `${formatNumber(data.overdueCount)} overdue follow-up${data.overdueCount === 1 ? "" : "s"}` : null,
        ]
          .filter(Boolean)
          .join(" · ");

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader
        icon={Inbox}
        title="Pending enquiries"
        subtitle={subtitle}
        action={
          <>
            {canOpen(role, "appointments") && (
              <Button variant="subtle" size="xs" onClick={() => navigate("/appointments?view=requests")}>
                Review requests
                {data && data.requestCount > 0 && (
                  <span className="rounded-full bg-white/80 px-1.5 text-[11px] font-semibold tabular text-brand-800">{data.requestCount}</span>
                )}
              </Button>
            )}
            <Button variant="ghost" size="xs" onClick={() => navigate("/leads")}>
              View all
            </Button>
          </>
        }
      />
      {error ? (
        <div className="px-5 pb-5">
          <ChartError error={error} onRetry={onRetry} height={220} />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          compact
          icon={Inbox}
          title="No open enquiries"
          description="Website, WhatsApp, phone and walk-in enquiries waiting for a response appear here."
          action={
            can(role, "lead.write") ? (
              <Button variant="subtle" size="sm" icon={UserPlus} onClick={() => navigate("/leads?new=1")}>
                Add lead
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="flex-1 divide-y divide-line/70 px-2.5 pb-2.5">
          {items.map((l, i) => {
            const st = LEAD_STATUS[l.status];
            const src = LEAD_SOURCE[l.source];
            return (
              <motion.li
                key={l.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.05 + i * 0.04, ease: [0.22, 1, 0.36, 1] }}
              >
                <button
                  onClick={() => navigate(`/leads?id=${l.id}`)}
                  className="my-0.5 flex w-full items-start gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-canvas focus-visible:bg-canvas focus-visible:outline-none"
                >
                  <Avatar name={l.full_name} size="sm" className="mt-0.5" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-ink-900">{l.full_name}</span>
                      <Badge tone={src.tone} size="sm" className="hidden sm:inline-flex">
                        {src.label}
                      </Badge>
                      {l.enquiry_kind === "question" && (
                        <Badge tone={ENQUIRY_KIND_TONE.question} size="sm">
                          {ENQUIRY_KIND_LABEL.question}
                        </Badge>
                      )}
                    </span>
                    <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] text-ink-500">
                      <Phone size={11.5} className="shrink-0 text-ink-400" />
                      <span className="shrink-0 tabular">{formatPhone(l.phone_e164)}</span>
                      {(l.concern || l.service_name) && (
                        <>
                          <span className="text-ink-300">·</span>
                          <span className="truncate">{l.concern || l.service_name}</span>
                        </>
                      )}
                    </span>
                    <span className="mt-0.5 block text-[11.5px]">
                      <FollowUp date={l.follow_up_date} today={today} />
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <Badge tone={st.tone} dot size="sm">
                      {st.label}
                    </Badge>
                    <span className="text-[11px] text-ink-400 tabular">{timeAgo(l.created_at)}</span>
                  </span>
                </button>
              </motion.li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
