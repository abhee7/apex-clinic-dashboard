import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { MoreHorizontal } from "lucide-react";
import { Button, type MenuItem } from "@/components/ui";
import { cn } from "@/lib/utils";

const WIDTH = 210;
const ITEM_H = 34;

/**
 * Row actions menu rendered in a portal with fixed positioning, so it is never
 * clipped by a horizontally scrolling table. Clicks never bubble to the row.
 */
export function RowMenu({ items, label }: { items: MenuItem[]; label: string }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setPos(null), []);

  const toggle = () => {
    if (pos) return close();
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const height = items.length * ITEM_H + items.filter((i) => i.divider).length * 9 + 8;
    const below = r.bottom + 6 + height <= window.innerHeight - 8;
    setPos({
      top: below ? r.bottom + 6 : Math.max(8, r.top - 6 - height),
      left: Math.max(8, Math.min(r.right - WIDTH, window.innerWidth - WIDTH - 8)),
    });
  };

  useEffect(() => {
    if (!pos) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !btnRef.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [pos, close]);

  return (
    <span onClick={(e) => e.stopPropagation()}>
      <Button ref={btnRef} variant="ghost" size="icon-sm" icon={MoreHorizontal} aria-label={label} aria-expanded={Boolean(pos)} onClick={toggle} />
      {createPortal(
        <AnimatePresence>
          {pos && (
            <motion.div
              ref={menuRef}
              role="menu"
              onClick={(e) => e.stopPropagation()}
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              style={{ top: pos.top, left: pos.left, width: WIDTH }}
              className="fixed z-[60] overflow-hidden rounded-xl bg-white p-1 shadow-pop"
            >
              {items.map((it, i) => {
                const Icon = it.icon;
                return (
                  <div key={it.label + i}>
                    {it.divider && <div className="my-1 h-px bg-line" />}
                    <button
                      role="menuitem"
                      onClick={() => {
                        close();
                        it.onClick?.();
                      }}
                      className={cn(
                        "flex h-[34px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors",
                        it.danger ? "text-rose-600 hover:bg-rose-50" : "text-ink-700 hover:bg-muted hover:text-ink-900",
                      )}
                    >
                      {Icon && <Icon size={15} className={it.danger ? "" : "text-ink-400"} />}
                      <span className="flex-1">{it.label}</span>
                      {it.hint && <span className="text-[11.5px] text-ink-400 tabular">{it.hint}</span>}
                    </button>
                  </div>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </span>
  );
}
