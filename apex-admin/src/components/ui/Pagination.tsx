import { useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn, formatNumber } from "@/lib/utils";
import { Button } from "./Button";

export const PAGE_SIZE = 20;

/**
 * "Showing 1–20 of 214" pager with numbered pages (1 … 4 5 6 … 11) from `sm` up and
 * "page / pages" on phones. With a `noun`, a single page reads "12 patients".
 */
export function Pagination({
  page,
  total,
  onChange,
  pageSize = PAGE_SIZE,
  noun,
  className,
}: {
  page: number;
  total: number;
  onChange: (page: number) => void;
  pageSize?: number;
  noun?: string;
  className?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  // The list shrank under us (rows removed, filters, another user's change): move to the last page.
  const outOfRange = total > 0 && page > pages;
  useEffect(() => {
    if (outOfRange) onChange(pages);
  }, [outOfRange, pages, onChange]);
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const nums = pageWindow(page, pages);
  return (
    <div className={cn("flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-[12.5px] text-ink-500", className)}>
      <p className="tabular">
        {pages > 1 || !noun ? (
          <>
            Showing <span className="font-semibold text-ink-800">{formatNumber(from)}–{formatNumber(to)}</span> of{" "}
            <span className="font-semibold text-ink-800">{formatNumber(total)}</span>
            {noun && ` ${noun}`}
          </>
        ) : (
          <>
            <span className="font-semibold text-ink-800">{formatNumber(total)}</span> {noun}
          </>
        )}
      </p>
      {pages > 1 && (
        <nav aria-label="Pagination" className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" icon={ChevronLeft} aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)} />
          <div className="hidden items-center gap-0.5 sm:flex">
            {nums.map((n, i) =>
              n === null ? (
                <span key={`gap-${i}`} className="px-1 text-ink-300">
                  …
                </span>
              ) : (
                <button
                  key={n}
                  type="button"
                  aria-current={n === page ? "page" : undefined}
                  onClick={() => onChange(n)}
                  className={cn(
                    "h-8 min-w-8 rounded-lg px-2 font-medium tabular transition-colors",
                    n === page ? "bg-ink-900/[0.06] text-ink-900" : "text-ink-500 hover:bg-ink-900/[0.04] hover:text-ink-900",
                  )}
                >
                  {n}
                </button>
              ),
            )}
          </div>
          <span className="px-1 tabular sm:hidden">
            {page} / {pages}
          </span>
          <Button variant="ghost" size="icon-sm" icon={ChevronRight} aria-label="Next page" disabled={page >= pages} onClick={() => onChange(page + 1)} />
        </nav>
      )}
    </div>
  );
}

/** Clamp a page number to the available range for `total` rows. */
export function clampPage(page: number, total: number, pageSize = PAGE_SIZE) {
  return Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / pageSize)));
}

/** 1 … (page-1) page (page+1) … last; every page when there are 7 or fewer. */
function pageWindow(page: number, pages: number): Array<number | null> {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: Array<number | null> = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(pages - 1, page + 1);
  if (start > 2) out.push(null);
  for (let n = start; n <= end; n++) out.push(n);
  if (end < pages - 1) out.push(null);
  out.push(pages);
  return out;
}
