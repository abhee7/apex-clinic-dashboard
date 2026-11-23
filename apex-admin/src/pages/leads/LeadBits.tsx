/* Small building blocks shared by the leads table, board and panel. */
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
import {
  CalendarPlus,
  Eye,
  Globe,
  MoreHorizontal,
  Pencil,
  Trash2,
  UserCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { LEAD_STATUSES, type Lead, type LeadSource, type LeadStatus } from "@/types";
import { Badge, Button } from "@/components/ui";
import { LEAD_STATUS_TONE, SOURCE_TONE } from "@/lib/status";
import { cn } from "@/lib/utils";
import { TONE_DOT, type LeadActions } from "./leadUtils";

/* ------------------------------------------------------------ badges */

/** SourceBadge with a tiny globe for website enquiries. */
export function LeadSourceBadge({ source, size = "sm" }: { source: LeadSource; size?: "sm" | "md" }) {
  return (
    <Badge tone={SOURCE_TONE[source]} size={size}>
      {source === "Website" && <Globe size={11} strokeWidth={2.2} aria-hidden className="-ml-0.5" />}
      {source}
    </Badge>
  );
}

export function StatusDot({ status, className }: { status: LeadStatus; className?: string }) {
  return <span aria-hidden className={cn("inline-block h-2 w-2 shrink-0 rounded-full", TONE_DOT[LEAD_STATUS_TONE[status]], className)} />;
}

/* ------------------------------------------------------------- links */

/** Icon-only anchor sized like Button icon-sm (tel:, wa.me, mailto:). */
export function IconLink({ href, label, icon: Icon, external }: { href: string; label: string; icon: LucideIcon; external?: boolean }) {
  return (
    <a
      href={href}
      aria-label={label}
      title={label}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
      onClick={(e) => e.stopPropagation()}
      className="grid h-8 w-8 place-items-center rounded-lg text-ink-500 transition-colors hover:bg-ink-900/[0.05] hover:text-ink-900"
    >
      <Icon size={15} strokeWidth={2} />
    </a>
  );
}

/** Anchor styled like a secondary sm Button, for real links (tel:, wa.me, mailto:). */
export function ActionLink({
  href,
  icon: Icon,
  children,
  external,
  disabled,
  title,
}: {
  href?: string;
  icon: LucideIcon;
  children: ReactNode;
  external?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  const cls =
    "inline-flex h-8 select-none items-center gap-1.5 whitespace-nowrap rounded-lg bg-white px-3 text-[13px] font-medium text-ink-800 shadow-[0_1px_2px_rgb(15_23_42/0.05),0_0_0_1px_var(--color-line-strong)] transition-[background,color] duration-150 hover:bg-canvas hover:text-ink-900";
  if (disabled || !href) {
    return (
      <span aria-disabled="true" title={title} className={cn(cls, "pointer-events-none opacity-50")}>
        <Icon size={14} strokeWidth={2} />
        {children}
      </span>
    );
  }
  return (
    <a href={href} title={title} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined} className={cls}>
      <Icon size={14} strokeWidth={2} />
      {children}
    </a>
  );
}

/* ------------------------------------------------------ floating menu */

export type FloatingMenuEntry =
  | {
      kind?: "item";
      label: string;
      icon?: LucideIcon;
      dot?: string; // tailwind bg class for a coloured dot instead of an icon
      onClick: () => void;
      danger?: boolean;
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
              onKeyDown={onMenuKey}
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

/* --------------------------------------------------- lead menu entries */

export function statusEntries(lead: Lead, actions: LeadActions, opts: { confirmConvert?: boolean } = {}): FloatingMenuEntry[] {
  return LEAD_STATUSES.filter((s) => s !== lead.status).map((s) => ({
    label: s === "Converted" ? "Converted (patient)" : s,
    dot: TONE_DOT[LEAD_STATUS_TONE[s]],
    onClick: () => actions.changeStatus(lead, s, opts),
  }));
}

/** The ⋯ menu used on table rows, mobile cards and board cards. */
export function leadMenuEntries(lead: Lead, actions: LeadActions, opts: { moveTo?: boolean } = {}): FloatingMenuEntry[] {
  const entries: FloatingMenuEntry[] = [
    { label: "View details", icon: Eye, onClick: () => actions.open(lead.id) },
    { label: "Edit lead", icon: Pencil, onClick: () => actions.edit(lead) },
    { label: "Schedule appointment", icon: CalendarPlus, onClick: () => actions.schedule(lead) },
    lead.patientId
      ? { label: "View patient", icon: UserRound, onClick: () => actions.viewPatient(lead.patientId as string) }
      : { label: "Convert to patient", icon: UserCheck, onClick: () => actions.convert(lead) },
  ];
  if (opts.moveTo) {
    entries.push({ kind: "heading", label: "Move to", divider: true }, ...statusEntries(lead, actions, { confirmConvert: false }));
  }
  entries.push({ label: "Delete lead", icon: Trash2, danger: true, divider: true, onClick: () => actions.remove([lead]) });
  return entries;
}
