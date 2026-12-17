import { motion } from "framer-motion";
import { Stethoscope } from "lucide-react";
import { Card, CardHeader, EmptyState } from "@/components/ui";
import type { Dermatologist, Tone } from "@/types";
import { CHART, TONE_CLASSES } from "@/lib/status";
import { cn, formatINR, formatNumber } from "@/lib/utils";
import { ShareBar, pctText, sharePct } from "@/components/charts/chartKit";

type Row = { dermatologist: Dermatologist; appointments: number; revenue: number };

const TONE_HEX: Record<Tone, string> = {
  teal: CHART.teal,
  sage: CHART.sage,
  champagne: CHART.champagne,
  navy: CHART.navy,
  rose: CHART.rose,
  sky: CHART.sky,
};

export function DermatologistPerformance({ derms, className }: { derms: Row[]; className?: string }) {
  const totalRevenue = derms.reduce((s, d) => s + d.revenue, 0);
  const totalAppts = derms.reduce((s, d) => s + d.appointments, 0);

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader icon={Stethoscope} title="Dermatologist performance" subtitle="Visits (excl. cancelled) and collected revenue" />
      {derms.length === 0 || totalAppts === 0 ? (
        <EmptyState compact icon={Stethoscope} title="No visits in this period" description="Team performance appears once consultations are booked." />
      ) : (
        <ul className="flex-1 space-y-1 px-3 pb-4">
          {derms.map((d, i) => {
            const tone = TONE_CLASSES[d.dermatologist.tone];
            const share = sharePct(d.revenue, totalRevenue);
            return (
              <motion.li
                key={d.dermatologist.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.05 + i * 0.05, ease: [0.22, 1, 0.36, 1] }}
                className="rounded-xl px-2 py-3"
              >
                <div className="flex items-center gap-3">
                  <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full text-[12.5px] font-semibold ring-2 ring-white", tone.soft, tone.text)}>
                    {d.dermatologist.initials}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-[13.5px] font-medium text-ink-900">{d.dermatologist.name}</span>
                      <span className="shrink-0 text-[13.5px] font-semibold text-ink-900 tabular">{formatINR(d.revenue)}</span>
                    </div>
                    <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[12px] text-ink-500">
                      <span className="truncate">{d.dermatologist.title}</span>
                      <span className="shrink-0 tabular">
                        {formatNumber(d.appointments)} visits · {pctText(sharePct(d.appointments, totalAppts))} of load
                      </span>
                    </div>
                  </div>
                </div>
                <div className="mt-2.5 flex items-center gap-3 pl-[52px]">
                  <ShareBar pct={share} color={TONE_HEX[d.dermatologist.tone]} className="flex-1" delay={i * 60} />
                  <span className="w-10 shrink-0 text-right text-[12px] font-medium text-ink-600 tabular">{pctText(share)}</span>
                </div>
              </motion.li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
