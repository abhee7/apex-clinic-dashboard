import type { ReactNode } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { LucideIcon } from "lucide-react";
import { Card, CardHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import { ANIM_MS, ChartEmpty, DonutCentre, PieTooltip, pctText, sharePct } from "@/components/charts/chartKit";

export interface DonutSlice {
  name: string;
  value: number;
  color: string;
}

/** Compact donut with a centre figure and a value/percent legend. */
export function DonutCard({
  title,
  subtitle,
  icon,
  slices,
  centreValue,
  centreLabel,
  format,
  tooltipFormat,
  emptyTitle,
  footer,
  className,
}: {
  title: string;
  subtitle?: string;
  icon: LucideIcon;
  slices: DonutSlice[];
  centreValue: ReactNode;
  centreLabel: string;
  format: (v: number) => string;
  tooltipFormat?: (v: number) => string;
  emptyTitle: string;
  footer?: ReactNode;
  className?: string;
}) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const shown = slices.filter((s) => s.value > 0);

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader icon={icon} title={title} subtitle={subtitle} />
      <div className="flex flex-1 flex-col gap-5 px-5 pb-5 pt-1 sm:flex-row sm:items-center md:flex-col md:items-stretch">
        {total === 0 ? (
          <div className="w-full">
            <ChartEmpty height={190} title={emptyTitle} />
          </div>
        ) : (
          <>
            <div className="relative mx-auto h-[168px] w-[168px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip content={<PieTooltip format={tooltipFormat ?? format} />} />
                  <Pie
                    data={shown}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={58}
                    outerRadius={80}
                    paddingAngle={shown.length > 1 ? 2 : 0}
                    cornerRadius={3}
                    stroke="none"
                    startAngle={90}
                    endAngle={-270}
                    animationDuration={ANIM_MS}
                  >
                    {shown.map((s) => (
                      <Cell key={s.name} fill={s.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <DonutCentre value={centreValue} label={centreLabel} />
            </div>
            <div className="min-w-0 flex-1">
              <ul className="space-y-2">
                {slices.map((s) => (
                  <li key={s.name} className="flex items-center justify-between gap-3 text-[12.5px]">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} />
                      <span className="truncate text-ink-700">{s.name}</span>
                    </span>
                    <span className="shrink-0 tabular">
                      <span className="font-semibold text-ink-900">{format(s.value)}</span>
                      <span className="ml-1.5 inline-block w-9 text-right text-ink-400">{pctText(sharePct(s.value, total))}</span>
                    </span>
                  </li>
                ))}
              </ul>
              {footer && <div className="mt-4 border-t border-line pt-3">{footer}</div>}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
