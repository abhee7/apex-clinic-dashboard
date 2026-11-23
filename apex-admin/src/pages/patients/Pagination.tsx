import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui";
import { cn, formatNumber } from "@/lib/utils";

export const PAGE_SIZE = 20;

/** Compact "Showing 1–20 of 214" pager used by the Patients and Payments lists. */
export function Pagination({
  page,
  total,
  onChange,
  pageSize = PAGE_SIZE,
  noun = "results",
  className,
}: {
  page: number;
  total: number;
  onChange: (page: number) => void;
  pageSize?: number;
  noun?: string;
  className?: string;
}) {
  if (total === 0) return null;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className={cn("flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-[12.5px] text-ink-500", className)}>
      <span className="tabular">
        {pages > 1 ? (
          <>
            Showing <span className="font-semibold text-ink-800">{formatNumber(from)}–{formatNumber(to)}</span> of{" "}
            <span className="font-semibold text-ink-800">{formatNumber(total)}</span> {noun}
          </>
        ) : (
          <>
            <span className="font-semibold text-ink-800">{formatNumber(total)}</span> {noun}
          </>
        )}
      </span>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <Button size="icon-sm" variant="ghost" aria-label="Previous page" icon={ChevronLeft} disabled={page <= 1} onClick={() => onChange(page - 1)} />
          <span className="min-w-[52px] text-center tabular text-ink-700">
            {page} / {pages}
          </span>
          <Button size="icon-sm" variant="ghost" aria-label="Next page" icon={ChevronRight} disabled={page >= pages} onClick={() => onChange(page + 1)} />
        </div>
      )}
    </div>
  );
}

/** Clamp a page number to the available range for `total` rows. */
export function clampPage(page: number, total: number, pageSize = PAGE_SIZE) {
  return Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / pageSize)));
}
