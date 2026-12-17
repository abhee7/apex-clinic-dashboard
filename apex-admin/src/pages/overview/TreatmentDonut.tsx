import { useMemo } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Sparkles } from "lucide-react";
import { Card, CardHeader } from "@/components/ui";
import { treatmentDistribution } from "@/data/selectors";
import type { DB } from "@/types";
import { CHART } from "@/lib/status";
import { cn, formatNumber } from "@/lib/utils";
import { ANIM_MS, ChartEmpty, DonutCentre, PieTooltip, ShareBar, pctText, sharePct } from "@/components/charts/chartKit";

const OTHER_COLOR = "#cbd5e1";

interface Slice {
  name: string;
  value: number;
  color: string;
}

export function TreatmentDonut({ db, className }: { db: DB; className?: string }) {
  const { slices, total, treated } = useMemo(() => {
    const stats = treatmentDistribution(db);
    const top = stats.slice(0, 6);
    const rest = stats.slice(6).reduce((s, t) => s + t.patients, 0);
    const out: Slice[] = top.map((t, i) => ({ name: t.service, value: t.patients, color: CHART.series[i % CHART.series.length] }));
    if (rest > 0) out.push({ name: "Other", value: rest, color: OTHER_COLOR });
    const ids = new Set<string>();
    for (const a of db.appointments) if (a.status === "Completed") ids.add(a.patientId ?? `phone:${a.phone}`);
    return { slices: out, total: out.reduce((s, x) => s + x.value, 0), treated: ids.size };
  }, [db]);

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader icon={Sparkles} title="Treatment distribution" subtitle="Patients by treatment, completed visits" />
      <div className="flex flex-1 flex-col gap-5 px-5 pb-5 pt-1 md:flex-row md:items-center xl:flex-col xl:items-stretch">
        {total === 0 ? (
          <div className="w-full">
            <ChartEmpty height={200} title="No completed treatments yet" />
          </div>
        ) : (
          <>
            <div className="relative mx-auto h-[176px] w-[176px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip content={<PieTooltip format={(v) => `${formatNumber(v)} patients`} />} />
                  <Pie
                    data={slices}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={60}
                    outerRadius={84}
                    paddingAngle={2}
                    cornerRadius={3}
                    stroke="none"
                    startAngle={90}
                    endAngle={-270}
                    animationDuration={ANIM_MS}
                  >
                    {slices.map((s) => (
                      <Cell key={s.name} fill={s.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <DonutCentre value={formatNumber(treated)} label="patients treated" />
            </div>
            <ul className="min-w-0 flex-1 space-y-2.5">
              {slices.map((s, i) => {
                const pct = sharePct(s.value, total);
                return (
                  <li key={s.name} className="min-w-0">
                    <div className="flex items-center justify-between gap-3 text-[12.5px]">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} />
                        <span className="truncate text-ink-700" title={s.name}>
                          {s.name}
                        </span>
                      </span>
                      <span className="shrink-0 tabular">
                        <span className="font-semibold text-ink-900">{formatNumber(s.value)}</span>
                        <span className="ml-1.5 inline-block w-9 text-right text-ink-400">{pctText(pct)}</span>
                      </span>
                    </div>
                    <ShareBar pct={pct} color={s.color} className="mt-1 h-1" delay={i * 60} />
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Card>
  );
}
