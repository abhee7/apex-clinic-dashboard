import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { Card, CardHeader, Input, Skeleton } from "@/components/ui";
import { useCollections } from "@/data/api/billing";
import { formatDate, formatNumber } from "@/lib/utils";
import { METHOD_COLOR, METHOD_ICON, METHOD_LABEL, istToday, money } from "./format";

/** Day-end collection summary by payment method (rpc report_collections). */
export function CollectionsCard({ className }: { className?: string }) {
  const [date, setDate] = useState(istToday());
  const q = useCollections(date);
  const d = q.data;
  const max = Math.max(1, ...(d?.by_method ?? []).map((m) => Number(m.collected)));
  return (
    <Card className={className}>
      <CardHeader
        icon={CalendarDays}
        title="Day-end collections"
        subtitle={d ? `${formatDate(date)} · ${formatNumber(Number(d.payments_count))} payments` : formatDate(date)}
        action={<Input type="date" aria-label="Collection date" value={date} max={istToday()} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-8 w-[150px] text-[12.5px]" />}
      />
      <div className="px-5 pb-5">
        {q.isLoading || !d ? (
          <div className="space-y-2.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-6 w-full" />
            ))}
          </div>
        ) : (
          <>
            <ul className="space-y-2.5">
              {d.by_method.map((m) => {
                const Icon = METHOD_ICON[m.method];
                return (
                  <li key={m.method} className="text-[12.5px]">
                    <div className="flex items-center gap-2">
                      <Icon size={13.5} className="text-ink-400" />
                      <span className="flex-1 text-ink-600">
                        {METHOD_LABEL[m.method]}
                        {Number(m.count) > 0 && <span className="text-ink-400"> · {formatNumber(Number(m.count))}</span>}
                      </span>
                      {Number(m.refunded) > 0 && <span className="text-[11.5px] text-violet-700">−{money(m.refunded)}</span>}
                      <span className="font-medium text-ink-900 tabular">{money(m.collected)}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${(Number(m.collected) / max) * 100}%`, background: METHOD_COLOR[m.method] }} />
                    </div>
                  </li>
                );
              })}
            </ul>
            <dl className="mt-4 space-y-1 border-t border-line pt-3 text-[12.5px]">
              <div className="flex justify-between">
                <dt className="text-ink-500">Collected</dt>
                <dd className="tabular">{money(d.collected)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-500">Refunded</dt>
                <dd className="tabular">{Number(d.refunded) ? `− ${money(d.refunded)}` : money(0)}</dd>
              </div>
              <div className="flex justify-between pt-1">
                <dt className="font-semibold text-ink-900">Net for the day</dt>
                <dd className="text-[14px] font-semibold text-ink-950 tabular">{money(d.net)}</dd>
              </div>
            </dl>
          </>
        )}
      </div>
    </Card>
  );
}
