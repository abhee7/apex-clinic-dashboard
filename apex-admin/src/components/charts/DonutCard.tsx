import type { ReactNode } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { LucideIcon } from "lucide-react";
import { Card, CardHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import { ANIM_MS, ChartEmpty, DonutCentre, PieTooltip, ShareBar, pctText, sharePct } from "./chartKit";

export interface DonutSlice {
  name: string;
  value: number;
  color: string;
}

/** Donut + value/percent legend, used for any part-of-whole breakdown. */
export function DonutPlot({
  slices,
  centreValue,
  centreLabel,
  format,
  tooltipFormat,
  bars,
}: {
  slices: DonutSlice[];
  centreValue: ReactNode;
  centreLabel: string;
  format: (v: number) => string;
  tooltipFormat?: (v: number) => string;
  /** show a share bar under each legend row */
  bars?: boolean;
}) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const shown = slices.filter((s) => s.value > 0);
  return (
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
      <ul className={cn("min-w-0 flex-1", bars ? "space-y-2.5" : "space-y-2")}>
        {slices.map((s, i) => (
          <li key={s.name} className="min-w-0">
            <div className="flex items-center justify-between gap-3 text-[12.5px]">
              <span className="flex min-w-0 items-center gap-2">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} />
                <span className="truncate text-ink-700" title={s.name}>
                  {s.name}
                </span>
              </span>
              <span className="shrink-0 tabular">
                <span className="font-semibold text-ink-900">{format(s.value)}</span>
                <span className="ml-1.5 inline-block w-9 text-right text-ink-400">{pctText(sharePct(s.value, total))}</span>
              </span>
            </div>
            {bars && <ShareBar pct={sharePct(s.value, total)} color={s.color} className="mt-1 h-1" delay={i * 60} />}
          </li>
        ))}
      </ul>
    </>
  );
}

export function DonutCard({
  title,
  subtitle,
  icon,
  action,
  slices,
  centreValue,
  centreLabel,
  format,
  tooltipFormat,
  emptyTitle,
  emptyHint,
  footer,
  bars,
  body,
  className,
}: {
  title: string;
  subtitle?: string;
  icon: LucideIcon;
  action?: ReactNode;
  slices: DonutSlice[];
  centreValue: ReactNode;
  centreLabel: string;
  format: (v: number) => string;
  tooltipFormat?: (v: number) => string;
  emptyTitle: string;
  emptyHint?: string;
  footer?: ReactNode;
  bars?: boolean;
  /** replaces the chart (loading / error states) */
  body?: ReactNode;
  className?: string;
}) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader icon={icon} title={title} subtitle={subtitle} action={action} />
      <div className="flex flex-1 flex-col gap-5 px-5 pb-5 pt-1 sm:flex-row sm:items-center xl:flex-col xl:items-stretch">
        {body ??
          (total === 0 ? (
            <div className="w-full">
              <ChartEmpty height={190} title={emptyTitle} hint={emptyHint} />
            </div>
          ) : (
            <>
              <DonutPlot slices={slices} centreValue={centreValue} centreLabel={centreLabel} format={format} tooltipFormat={tooltipFormat} bars={bars} />
            </>
          ))}
      </div>
      {footer && total > 0 && !body && <div className="mx-5 mb-5 border-t border-line pt-3">{footer}</div>}
    </Card>
  );
}
