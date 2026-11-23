import { useCallback, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { useDismiss } from "@/lib/hooks";
import { cn } from "@/lib/utils";

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  onClick?: () => void;
  danger?: boolean;
  hint?: string;
  divider?: boolean; // render a divider BEFORE this item
}

/**
 * Dropdown menu. `trigger` receives (open, toggle).
 * <Menu trigger={(o, t) => <Button onClick={t}>…</Button>} items={[…]} />
 */
export function Menu({
  trigger,
  items,
  align = "end",
  width = 220,
  header,
  className,
}: {
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  items: MenuItem[];
  align?: "start" | "end";
  width?: number;
  header?: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss<HTMLDivElement>(open, close);
  return (
    <div ref={ref} className={cn("relative", className)}>
      {trigger(open, () => setOpen((o) => !o))}
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            style={{ width }}
            className={cn(
              "absolute top-[calc(100%+6px)] z-50 origin-top overflow-hidden rounded-xl bg-white p-1 shadow-pop",
              align === "end" ? "right-0" : "left-0",
            )}
          >
            {header}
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
                      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] transition-colors",
                      it.danger ? "text-rose-600 hover:bg-rose-50" : "text-ink-700 hover:bg-muted hover:text-ink-900",
                    )}
                  >
                    {Icon && <Icon size={15} className={it.danger ? "" : "text-ink-400"} />}
                    <span className="flex-1">{it.label}</span>
                    {it.hint && <span className="text-[11.5px] text-ink-400">{it.hint}</span>}
                  </button>
                </div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
