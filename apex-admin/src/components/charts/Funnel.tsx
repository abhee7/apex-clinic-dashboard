import { motion } from "framer-motion";
import { ArrowDown } from "lucide-react";
import type { ReportLeads } from "@/data/db";
import { formatNumber } from "@/lib/utils";
import { pctText, sharePct } from "./chartKit";

export interface FunnelStage {
  label: string;
  hint: string;
  count: number;
}

/* Teal ramp, light → deep, as the funnel narrows. */
const STAGE_FILL = [
  "linear-gradient(90deg, #77d2c0, #5fd0bf)",
  "linear-gradient(90deg, #3fb8a3, #2aa897)",
  "linear-gradient(90deg, #14a394, #0d9488)",
  "linear-gradient(90deg, #0f766e, #115e59)",
];

/**
 * Lead funnel from report_leads (leads created in the period, by their current status):
 *   Enquiries → Followed up (moved past "new") → Booking stage (requested, scheduled or converted) → Converted.
 * Converted uses the database's own definition (linked to a patient, or scheduled/converted).
 */
export function leadFunnelStages(r: ReportLeads): FunnelStage[] {
  const s = r.by_status ?? {};
  const total = Number(r.total) || 0;
  const converted = Number(r.converted) || 0;
  const followedUp = Math.max(0, total - (Number(s.new) || 0));
  const booking = (Number(s.appointment_requested) || 0) + converted;
  return [
    { label: "Enquiries", hint: "All sources", count: total },
    { label: "Followed up", hint: "Moved past New", count: followedUp },
    { label: "Booking stage", hint: "Requested or booked", count: booking },
    { label: "Converted", hint: "Now a patient", count: converted },
  ];
}

export function FunnelBars({ stages }: { stages: FunnelStage[] }) {
  const top = stages[0]?.count ?? 0;
  return (
    <ol>
      {stages.map((s, i) => {
        const pct = sharePct(s.count, top);
        const prev = i > 0 ? stages[i - 1].count : 0;
        return (
          <li key={s.label}>
            {i > 0 && (
              <div className="flex items-center gap-1.5 py-1.5 pl-1 text-[11.5px] text-ink-400">
                <ArrowDown size={12} className="text-ink-300" />
                <span className="font-semibold text-ink-600 tabular">{prev > 0 ? pctText(sharePct(s.count, prev)) : "—"}</span>
                <span>moved on</span>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3">
              <div className="min-w-0 truncate">
                <span className="text-[13px] font-medium text-ink-800">{s.label}</span>
                <span className="ml-2 hidden text-[11.5px] text-ink-400 sm:inline">{s.hint}</span>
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
                animate={{ width: `${Math.min(100, Math.max(pct, s.count > 0 ? 2 : 0))}%` }}
                transition={{ duration: 0.8, delay: 0.15 + i * 0.09, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
