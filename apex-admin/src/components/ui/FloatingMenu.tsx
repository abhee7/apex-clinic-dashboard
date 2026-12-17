import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./Button";
export type FloatingMenuEntry =
  | {
      kind?: "item";
      label: string;
      icon?: LucideIcon;
      dot?: string; // tailwind bg class for a coloured dot instead of an icon
      onClick: () => void;
      danger?: boolean;
      hint?: string; // small trailing text, e.g. an amount
      divider?: boolean;
    }
  | { kind: "heading"; label: string; divider?: boolean };

interface MenuPos {
  left: number;
  top?: number;
  bottom?: number;
}

/**
 * Dropdown rendered in a portal with fixed positioning, so it is never clipped by
 * scrolling tables or board columns. Flips upward near the bottom of the viewport.
 * Clicks inside never bubble to a clickable row or card.
 */
export function FloatingMenu({
  entries,
  width = 216,
  label = "More actions",
  overlay,
  trigger,
}: {
  entries: FloatingMenuEntry[];
  width?: number;
  label?: string;
  /** Raise above slide-overs (z-65) when used inside one. */
  overlay?: boolean;
  trigger?: (p: { open: boolean; toggle: (e: ReactMouseEvent) => void; ref: RefObject<HTMLButtonElement> }) => ReactNode;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<MenuPos | null>(null);
  const close = useCallback(() => setPos(null), []);

  const toggle = (e: ReactMouseEvent) => {
    e.stopPropagation();
    if (pos) return close();
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const est = entries.reduce((h, en) => h + (en.kind === "heading" ? 28 : 34) + (en.divider ? 9 : 0), 10);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const below = vh - r.bottom;
    const left = Math.max(8, Math.min(r.right - width, vw - width - 8));
    setPos(below < est + 12 && r.top > below ? { left, bottom: vh - r.top + 6 } : { left, top: r.bottom + 6 });
  };

  useEffect(() => {
    if (!pos) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // capture phase on window: keep the Escape from also closing a surrounding slide-over
        e.stopPropagation();
        close();
        btnRef.current?.focus();
      }
    };
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      close();
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    const t = setTimeout(() => menuRef.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus({ preventScroll: true }), 10);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [pos, close]);

  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  const open = pos !== null;
  return (
    <>
      {trigger ? (
        trigger({ open, toggle, ref: btnRef })
      ) : (
        <Button
          ref={btnRef}
          variant="ghost"
          size="icon-sm"
          icon={MoreHorizontal}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={toggle}
        />
      )}
      {createPortal(
        <AnimatePresence>
          {pos && (
            <motion.div
              ref={menuRef}
              role="menu"
              aria-label={label}
              initial={{ opacity: 0, y: pos.top !== undefined ? -4 : 4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.1 } }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width }}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                onMenuKey(e);
                // React events bubble through portals: stop Enter/Space on an item from
                // also triggering a keyboard handler on the row that owns the menu.
                e.stopPropagation();
              }}
              className={cn(
                "scroll-thin fixed max-h-[min(440px,calc(100dvh-24px))] overflow-y-auto rounded-xl bg-white p-1 shadow-pop",
                overlay ? "z-[68]" : "z-[60]",
              )}
            >
              {entries.map((en, i) => (
                <div key={`${en.label}-${i}`}>
                  {en.divider && <div className="my-1 h-px bg-line" />}
                  {en.kind === "heading" ? (
                    <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-[0.05em] text-ink-400">{en.label}</div>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        close();
                        en.onClick();
                      }}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] outline-none transition-colors",
                        en.danger
                          ? "text-rose-600 hover:bg-rose-50 focus-visible:bg-rose-50"
                          : "text-ink-700 hover:bg-muted hover:text-ink-900 focus-visible:bg-muted",
                      )}
                    >
                      {en.dot ? (
                        <span className="grid w-[15px] place-items-center">
                          <span className={cn("h-2 w-2 rounded-full", en.dot)} />
                        </span>
                      ) : en.icon ? (
                        <en.icon size={15} className={en.danger ? "" : "text-ink-400"} />
                      ) : null}
                      <span className="flex-1 truncate">{en.label}</span>
                      {en.hint && <span className="text-[11.5px] text-ink-400 tabular">{en.hint}</span>}
                    </button>
                  )}
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
