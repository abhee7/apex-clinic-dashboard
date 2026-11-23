import { useId, type ReactNode, type ThHTMLAttributes, type TdHTMLAttributes, type HTMLAttributes } from "react";
import { motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/* ---------------- Sparkline ---------------- */
export function Sparkline({
  data,
  color = "#0f9f8f",
  height = 36,
  width = 112,
  className,
}: {
  data: number[];
  color?: string;
  height?: number;
  width?: number;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  if (!data.length) return null;
  const min = Math.min(...data), max = Math.max(...data);
  const span = max - min || 1;
  const pad = 3;
  const pts = data.map((v, i) => [
    (i / Math.max(1, data.length - 1)) * width,
    pad + (1 - (v - min) / span) * (height - pad * 2),
  ]);
  // Smooth path (Catmull-Rom → Bézier)
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${c1x},${c1y} ${c2x},${c2y} ${p2[0]},${p2[1]}`;
  }
  const area = `${d} L${width},${height} L0,${height} Z`;
  const last = pts[pts.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cn("overflow-visible", className)} aria-hidden>
      <defs>
        <linearGradient id={`sg-${id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path d={area} fill={`url(#sg-${id})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.3 }} />
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        className="spark-draw"
      />
      <motion.circle cx={last[0]} cy={last[1]} r={2.6} fill="white" stroke={color} strokeWidth={1.75} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.85 }} />
    </svg>
  );
}

/* ---------------- Trend chip ---------------- */
export function Trend({ change, invert, className, suffix = "%" }: { change: number | null | undefined; invert?: boolean; className?: string; suffix?: string }) {
  if (change == null || !isFinite(change)) {
    return (
      <span aria-label="No comparison available" className={cn("inline-flex items-center rounded-full bg-ink-900/[0.04] px-2 py-px text-[11.5px] font-medium text-ink-500", className)}>
        —
      </span>
    );
  }
  const up = change > 0.05, down = change < -0.05;
  const good = invert ? down : up;
  const bad = invert ? up : down;
  const Icon = up ? ArrowUpRight : down ? ArrowDownRight : Minus;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[11.5px] font-semibold tabular",
        good && "bg-brand-50 text-brand-700",
        bad && "bg-rose-50 text-rose-600",
        !good && !bad && "bg-ink-900/[0.04] text-ink-500",
        className,
      )}
    >
      <Icon size={12} strokeWidth={2.4} />
      {Math.abs(change).toFixed(Math.abs(change) >= 10 ? 0 : 1)}
      {suffix}
    </span>
  );
}

/* ---------------- KPI card ---------------- */
export function KpiCard({
  label,
  value,
  icon: Icon,
  change,
  invertTrend,
  spark,
  sparkColor,
  caption = "vs last period",
  accent = "teal",
  onClick,
  delay = 0,
}: {
  label: string;
  value: ReactNode;
  icon: LucideIcon;
  change?: number | null;
  invertTrend?: boolean;
  spark?: number[];
  sparkColor?: string;
  caption?: string;
  accent?: "teal" | "navy" | "champagne" | "sage" | "rose" | "sky";
  onClick?: () => void;
  delay?: number;
}) {
  const accents = {
    teal: "bg-brand-50 text-brand-700 ring-brand-600/10",
    navy: "bg-indigo-50 text-navy-700 ring-navy-600/10",
    champagne: "bg-champagne-50 text-champagne-600 ring-champagne-500/15",
    sage: "bg-sage-50 text-sage-600 ring-sage-600/10",
    rose: "bg-rose-50 text-rose-600 ring-rose-600/10",
    sky: "bg-sky-50 text-sky-700 ring-sky-600/10",
  };
  const Comp = onClick ? motion.button : motion.div;
  return (
    <Comp
      onClick={onClick}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay, ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-2xl bg-surface p-5 text-left shadow-card transition-[box-shadow,transform] duration-200",
        onClick && "hover:-translate-y-px hover:shadow-card-hover",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-[12.5px] font-medium text-ink-500">{label}</span>
        <span className={cn("grid h-7 w-7 place-items-center rounded-lg ring-1 ring-inset", accents[accent])}>
          <Icon size={14.5} strokeWidth={2} />
        </span>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-[28px] font-semibold leading-none tracking-[-0.035em] text-ink-950 tabular">{value}</div>
          <div className="mt-2.5 flex items-center gap-1.5">
            <Trend change={change} invert={invertTrend} />
            <span className="truncate text-[11.5px] text-ink-400">{caption}</span>
          </div>
        </div>
        {spark && spark.length > 1 && <Sparkline data={spark} color={sparkColor} width={92} height={38} className="mb-0.5 shrink-0" />}
      </div>
    </Comp>
  );
}

/* ---------------- Page header ---------------- */
export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5 text-[12px] font-medium text-ink-500">{eyebrow}</div>}
        <h1 className="font-display text-[26px] font-[500] leading-tight tracking-[-0.02em] text-ink-950 sm:text-[30px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[13.5px] text-ink-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ---------------- Recharts tooltip ---------------- */
interface TooltipEntry {
  name?: string | number;
  value?: number | string | (number | string)[];
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}
/**
 * <Tooltip content={<ChartTooltip format={formatINR} />} />
 * `format` formats values; `labelFormat` the header.
 */
export function ChartTooltip({
  active,
  payload,
  label,
  format,
  labelFormat,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  format?: (v: number, name?: string) => string;
  labelFormat?: (l: string | number) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-[150px] rounded-xl bg-navy-900/95 px-3 py-2.5 text-white shadow-pop ring-1 ring-white/10 backdrop-blur">
      {label != null && <div className="mb-1.5 text-[11.5px] font-medium text-white/55">{labelFormat ? labelFormat(label) : label}</div>}
      <div className="space-y-1">
        {payload.map((p, i) => (
          <div key={i} className="flex items-center justify-between gap-4 text-[12.5px]">
            <span className="flex items-center gap-2 text-white/80">
              <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
              {p.name}
            </span>
            <span className="font-semibold tabular">{typeof p.value === "number" ? (format ? format(p.value, String(p.name)) : p.value.toLocaleString("en-IN")) : String(p.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Small inline legend for charts */
export function Legend({ items, className }: { items: { label: string; color: string; value?: ReactNode }[]; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1.5", className)}>
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5 text-[12px] text-ink-500">
          <span className="h-2 w-2 rounded-full" style={{ background: i.color }} />
          {i.label}
          {i.value != null && <span className="font-semibold text-ink-800 tabular">{i.value}</span>}
        </span>
      ))}
    </div>
  );
}

/* ---------------- Table primitives ---------------- */
export function Table({ className, children, ...rest }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="scroll-thin w-full overflow-x-auto">
      <table className={cn("w-full border-separate border-spacing-0 text-left text-[13px]", className)} {...rest}>
        {children}
      </table>
    </div>
  );
}
export function Th({ className, children, ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        "sticky top-0 z-[1] whitespace-nowrap border-b border-line bg-canvas/90 px-4 py-2.5 text-[11.5px] font-medium uppercase tracking-[0.04em] text-ink-500 backdrop-blur first:pl-5 last:pr-5",
        className,
      )}
      {...rest}
    >
      {children}
    </th>
  );
}
export function Td({ className, children, ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={cn("border-b border-line/70 px-4 py-3 align-middle text-ink-700 first:pl-5 last:pr-5", className)} {...rest}>
      {children}
    </td>
  );
}
/** Row with hover + optional click */
export function Tr({ className, children, onClick, selected, ...rest }: HTMLAttributes<HTMLTableRowElement> & { selected?: boolean }) {
  return (
    <tr
      onClick={onClick}
      className={cn(
        "group transition-colors",
        onClick && "cursor-pointer hover:bg-canvas",
        selected && "bg-brand-50/40",
        className,
      )}
      {...rest}
    >
      {children}
    </tr>
  );
}

/** Label/value pairs for detail panels */
export function DetailList({ items, className }: { items: { label: string; value: ReactNode; icon?: LucideIcon }[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-3.5 sm:grid-cols-2", className)}>
      {items.map((i) => {
        const Icon = i.icon;
        return (
          <div key={i.label} className="min-w-0">
            <dt className="flex items-center gap-1.5 text-[11.5px] font-medium text-ink-400">
              {Icon && <Icon size={12.5} />}
              {i.label}
            </dt>
            <dd className="mt-0.5 truncate text-[13.5px] font-medium text-ink-900">{i.value ?? <span className="text-ink-400">—</span>}</dd>
          </div>
        );
      })}
    </dl>
  );
}
