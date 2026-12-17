import { motion } from "framer-motion";
import { BellRing, Globe, PenLine } from "lucide-react";
import type { LeadSource, LeadStatus } from "@/data/db";
import { LEAD_SOURCES, LEAD_STATUSES, type FollowUpFilter, type LeadStats } from "@/data/api/leads";
import { Card, Skeleton, Trend } from "@/components/ui";
import { cn, formatNumber } from "@/lib/utils";
import { LEAD_STATUS_LABEL, LEAD_STATUS_TONE, TONE_DOT } from "./leadUtils";

const MANUAL_SOURCES = LEAD_SOURCES.filter((s) => s !== "website");

export function PipelineStrip({
  stats,
  statuses,
  sources,
  followUp,
  onStatus,
  onSources,
  onFollowUp,
}: {
  stats: LeadStats;
  statuses: LeadStatus[];
  sources: LeadSource[];
  followUp: FollowUpFilter;
  onStatus: (s: LeadStatus) => void;
  onSources: (s: LeadSource[]) => void;
  onFollowUp: (f: FollowUpFilter) => void;
}) {
  const { total, byStatus, website } = stats;
  const manual = total - website;
  const websitePct = total ? Math.round((website / total) * 100) : 0;
  const weekChange = stats.lastWeek ? Math.round(((stats.thisWeek - stats.lastWeek) / stats.lastWeek) * 1000) / 10 : null;
  const onlyWebsite = sources.length === 1 && sources[0] === "website";
  const onlyManual = sources.length === MANUAL_SOURCES.length && sources.every((s) => s !== "website");

  return (
    <Card className="mb-5 overflow-hidden">
      <div className="flex flex-col 2xl:flex-row">
        <div className="scroll-thin flex flex-1 gap-1 overflow-x-auto p-1.5" role="group" aria-label="Filter by pipeline stage">
          {LEAD_STATUSES.map((s, i) => {
            const active = statuses.length === 1 && statuses[0] === s;
            const pct = total ? (byStatus[s] / total) * 100 : 0;
            return (
              <motion.button
                key={s}
                type="button"
                aria-pressed={active}
                onClick={() => onStatus(s)}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: i * 0.03, ease: [0.22, 1, 0.36, 1] }}
                className={cn(
                  "group min-w-[118px] flex-1 rounded-xl px-3.5 py-3 text-left transition-[background,box-shadow] duration-150",
                  active ? "bg-muted shadow-[inset_0_0_0_1px_var(--color-line-strong)]" : "hover:bg-muted/70",
                )}
              >
                <span className="flex items-center gap-1.5 whitespace-nowrap text-[12px] font-medium text-ink-500 group-hover:text-ink-700">
                  <span className={cn("h-[7px] w-[7px] rounded-full", TONE_DOT[LEAD_STATUS_TONE[s]])} />
                  {LEAD_STATUS_LABEL[s]}
                </span>
                <span className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-[21px] font-semibold leading-none tracking-[-0.035em] text-ink-950 tabular">{formatNumber(byStatus[s])}</span>
                  <span className="text-[11.5px] text-ink-400 tabular">{Math.round(pct)}%</span>
                </span>
                <span className="mt-2.5 block h-[3px] overflow-hidden rounded-full bg-ink-900/[0.05]">
                  <motion.span
                    className={cn("block h-full rounded-full", TONE_DOT[LEAD_STATUS_TONE[s]])}
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.8, delay: 0.15 + i * 0.04, ease: [0.22, 1, 0.36, 1] }}
                  />
                </span>
              </motion.button>
            );
          })}
        </div>

        <div className="flex divide-x divide-line border-t border-line 2xl:border-l 2xl:border-t-0">
          <div className="min-w-0 flex-1 px-5 py-3.5 2xl:w-[240px] 2xl:flex-none">
            <p className="text-[12px] font-medium text-ink-500">Website vs manual</p>
            <div className="mt-2 flex h-[6px] overflow-hidden rounded-full bg-ink-900/[0.05]">
              <motion.span className="h-full bg-brand-500" initial={{ width: 0 }} animate={{ width: `${websitePct}%` }} transition={{ duration: 0.8, delay: 0.2 }} />
              {total > 0 && <span className="h-full w-[2px] shrink-0 bg-white" />}
              {total > 0 && <span className="h-full flex-1 bg-navy-600/70" />}
            </div>
            <div className="mt-2 flex items-center justify-between gap-3 text-[12px]">
              <button
                type="button"
                aria-pressed={onlyWebsite}
                onClick={() => onSources(onlyWebsite ? [] : ["website"])}
                className={cn("-mx-1 inline-flex items-center gap-1.5 rounded-md px-1 transition-colors hover:text-ink-900", onlyWebsite ? "text-brand-800" : "text-ink-600")}
              >
                <Globe size={12.5} className="text-brand-600" />
                Website <span className="font-semibold text-ink-900 tabular">{formatNumber(website)}</span>
              </button>
              <button
                type="button"
                aria-pressed={onlyManual}
                onClick={() => onSources(onlyManual ? [] : [...MANUAL_SOURCES])}
                className={cn("-mx-1 inline-flex items-center gap-1.5 rounded-md px-1 transition-colors hover:text-ink-900", onlyManual ? "text-navy-700" : "text-ink-600")}
              >
                <PenLine size={12.5} className="text-navy-600" />
                Manual <span className="font-semibold text-ink-900 tabular">{formatNumber(manual)}</span>
              </button>
            </div>
          </div>
          <button
            type="button"
            aria-pressed={followUp === "due"}
            onClick={() => onFollowUp(followUp === "due" ? "" : "due")}
            className={cn("w-[150px] shrink-0 px-5 py-3.5 text-left transition-colors hover:bg-muted/60", followUp === "due" && "bg-muted")}
          >
            <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink-500">
              <BellRing size={12} /> Follow-ups due
            </p>
            <p className={cn("mt-1.5 text-[21px] font-semibold leading-none tracking-[-0.035em] tabular", stats.overdue ? "text-rose-600" : "text-ink-950")}>
              {formatNumber(stats.followUpsDue)}
            </p>
            <p className="mt-1.5 text-[11.5px] text-ink-400 tabular">{stats.overdue ? `${formatNumber(stats.overdue)} overdue` : "None overdue"}</p>
          </button>
          <div className="w-[150px] shrink-0 px-5 py-3.5">
            <p className="text-[12px] font-medium text-ink-500">Last 7 days</p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-[21px] font-semibold leading-none tracking-[-0.035em] text-ink-950 tabular">{formatNumber(stats.thisWeek)}</span>
              <Trend change={weekChange} />
            </div>
            <p className="mt-1.5 text-[11.5px] text-ink-400 tabular">vs {formatNumber(stats.lastWeek)} prior 7 days</p>
          </div>
        </div>
      </div>
    </Card>
  );
}

export function PipelineStripSkeleton() {
  return (
    <Card className="mb-5 overflow-hidden">
      <div className="flex flex-col 2xl:flex-row">
        <div className="flex flex-1 gap-1 overflow-hidden p-1.5">
          {LEAD_STATUSES.map((s) => (
            <div key={s} className="min-w-[118px] flex-1 px-3.5 py-3">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="mt-2.5 h-5 w-10" />
              <Skeleton className="mt-3 h-[3px] w-full" />
            </div>
          ))}
        </div>
        <div className="flex border-t border-line 2xl:w-[540px] 2xl:border-l 2xl:border-t-0">
          <div className="flex-1 px-5 py-3.5">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="mt-3 h-[6px] w-full" />
            <Skeleton className="mt-3 h-3 w-full" />
          </div>
        </div>
      </div>
    </Card>
  );
}
