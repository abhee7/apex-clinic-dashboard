import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowDown, Filter } from "lucide-react";
import { Button, Card, CardHeader } from "@/components/ui";
import { leadFunnel } from "@/data/selectors";
import type { DB } from "@/types";
import { cn, formatNumber } from "@/lib/utils";
import { Figure, pctText, sharePct } from "@/components/charts/chartKit";

/* Teal ramp, light → deep, as the funnel narrows. */
const STAGE_FILL = [
  "linear-gradient(90deg, #77d2c0, #5fd0bf)",
  "linear-gradient(90deg, #3fb8a3, #2aa897)",
  "linear-gradient(90deg, #14a394, #0d9488)",
  "linear-gradient(90deg, #0f766e, #115e59)",
];

const STAGE_HINT: Record<string, string> = {
  Enquiries: "All sources",
  Contacted: "Reached out",
  Booked: "Visit booked",
  Converted: "Now a patient",
};

export function LeadFunnel({ db, className }: { db: DB; className?: string }) {
  const navigate = useNavigate();
  const stages = useMemo(() => leadFunnel(db, 90), [db]);
  const top = stages[0]?.count ?? 0;
  const converted = stages[stages.length - 1]?.count ?? 0;

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader
        icon={Filter}
        title="Lead conversion funnel"
        subtitle="Enquiries from the last 90 days"
        action={
          <Button variant="ghost" size="xs" onClick={() => navigate("/leads")}>
            View leads
          </Button>
        }
      />
      <div className="px-5">
        <Figure value={pctText(sharePct(converted, top))}>
          <span className="text-[12px] text-ink-500">
            of <span className="font-semibold text-ink-800 tabular">{formatNumber(top)}</span> enquiries converted
          </span>
        </Figure>
      </div>
      <div className="flex flex-1 flex-col justify-center px-5 pb-5 pt-4">
        {top === 0 ? (
          <p className="rounded-xl bg-muted/70 px-4 py-10 text-center text-[13px] text-ink-500">No enquiries in the last 90 days.</p>
        ) : (
          <ol className="space-y-0">
            {stages.map((s, i) => {
              const pct = sharePct(s.count, top);
              const prev = i > 0 ? stages[i - 1].count : 0;
              const step = i > 0 ? sharePct(s.count, prev) : 0;
              return (
                <li key={s.stage}>
                  {i > 0 && (
                    <div className="flex items-center gap-1.5 py-1.5 pl-1 text-[11.5px] text-ink-400">
                      <ArrowDown size={12} className="text-ink-300" />
                      <span className="font-semibold text-ink-600 tabular">{pctText(step)}</span>
                      <span>moved on</span>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="min-w-0 truncate">
                      <span className="text-[13px] font-medium text-ink-800">{s.stage}</span>
                      <span className="ml-2 hidden text-[11.5px] text-ink-400 sm:inline">{STAGE_HINT[s.stage]}</span>
                    </div>
                    <div className="shrink-0 text-[12.5px] tabular">
                      <span className="font-semibold text-ink-900">{formatNumber(s.count)}</span>
                      <span className="ml-1.5 text-ink-400">{pctText(pct)}</span>
                    </div>
                  </div>
                  <div className="mt-1.5 h-[22px] w-full overflow-hidden rounded-[7px] bg-ink-900/[0.035]">
                    <motion.div
                      className="h-full rounded-[7px]"
                      style={{ background: STAGE_FILL[i] ?? STAGE_FILL[STAGE_FILL.length - 1] }}
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(pct, s.count > 0 ? 2 : 0)}%` }}
                      transition={{ duration: 0.8, delay: 0.15 + i * 0.09, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Card>
  );
}
