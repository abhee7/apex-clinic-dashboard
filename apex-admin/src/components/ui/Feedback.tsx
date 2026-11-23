import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton rounded-lg", className)} />;
}

/** Generic skeleton for a card with a header and N lines. */
export function SkeletonCard({ lines = 4, className, chart }: { lines?: number; className?: string; chart?: boolean }) {
  return (
    <div className={cn("rounded-2xl bg-surface p-5 shadow-card", className)}>
      <Skeleton className="h-4 w-36" />
      <Skeleton className="mt-2 h-3 w-24" />
      {chart ? (
        <Skeleton className="mt-6 h-[220px] w-full rounded-xl" />
      ) : (
        <div className="mt-6 space-y-3">
          {Array.from({ length: lines }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="h-8 w-8 rounded-full" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3 w-2/3" />
                <Skeleton className="h-2.5 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SkeletonTable({ rows = 8, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-line">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 px-5 py-3.5">
          <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
          {Array.from({ length: cols - 1 }).map((_, c) => (
            <Skeleton key={c} className={cn("h-3", c === 0 ? "w-40" : "w-20", c > 2 && "hidden md:block")} />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Elegant empty state: soft layered icon, title, one line, optional action.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  compact,
}: {
  icon: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center text-center", compact ? "px-6 py-10" : "px-6 py-16", className)}>
      <div className="relative mb-4">
        <div className="absolute inset-0 -m-3 rounded-full bg-gradient-to-b from-brand-100/60 to-transparent blur-md" />
        <div className="relative grid h-12 w-12 place-items-center rounded-2xl bg-white text-brand-700 shadow-card ring-1 ring-line">
          <Icon size={20} strokeWidth={1.8} />
        </div>
      </div>
      <h3 className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink-900">{title}</h3>
      {description && <p className="mt-1 max-w-[340px] text-[13px] leading-relaxed text-ink-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
