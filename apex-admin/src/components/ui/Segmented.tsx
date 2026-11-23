import { useId } from "react";
import { motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  count?: number;
}

/** Pill segmented control with a sliding indicator (view switchers, filters). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  className,
  ariaLabel,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (v: T) => void;
  size?: "sm" | "md";
  className?: string;
  ariaLabel?: string;
}) {
  const id = useId();
  return (
    <div role="tablist" aria-label={ariaLabel} className={cn("inline-flex items-center gap-0.5 rounded-[11px] bg-ink-900/[0.045] p-[3px]", className)}>
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-[8px] font-medium transition-colors duration-150",
              size === "sm" ? "h-7 px-2.5 text-[12.5px]" : "h-[30px] px-3 text-[13px]",
              active ? "text-ink-900" : "text-ink-500 hover:text-ink-800",
            )}
          >
            {active && (
              <motion.span
                layoutId={`seg-${id}`}
                className="absolute inset-0 rounded-[8px] bg-white shadow-[0_1px_2px_rgb(15_23_42/0.08),0_0_0_1px_rgb(15_23_42/0.04)]"
                transition={{ type: "spring", stiffness: 500, damping: 38 }}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {Icon && <Icon size={14} />}
              {o.label}
              {o.count != null && (
                <span className={cn("rounded-full px-1.5 text-[11px] tabular", active ? "bg-brand-50 text-brand-700" : "bg-ink-900/5 text-ink-500")}>{o.count}</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Underline tabs for page sections. */
export function Tabs<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  const id = useId();
  return (
    <div role="tablist" className={cn("scroll-thin flex items-center gap-1 overflow-x-auto overflow-y-hidden border-b border-line", className)}>
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative inline-flex h-10 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-medium transition-colors",
              active ? "text-ink-900" : "text-ink-500 hover:text-ink-800",
            )}
          >
            {Icon && <Icon size={14} />}
            {o.label}
            {o.count != null && <span className="rounded-full bg-ink-900/5 px-1.5 text-[11px] text-ink-500 tabular">{o.count}</span>}
            {active && <motion.span layoutId={`tab-${id}`} className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-brand-600" />}
          </button>
        );
      })}
    </div>
  );
}
