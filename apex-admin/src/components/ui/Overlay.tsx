import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./Button";

/* Open overlays, innermost last. Only the topmost one reacts to Escape/Tab, so a modal
   opened from a slide-over closes on its own without taking the panel with it. */
const overlayStack: symbol[] = [];

/* Shared overlay behaviour: Escape to close, focus trap, body scroll lock, focus first field, restore focus.
   Exported so custom overlays (⌘K palette, mobile nav) join the same Escape stack. Attach the ref to the panel. */
export function useOverlay(open: boolean, onClose: () => void) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const token = Symbol("overlay");
    overlayStack.push(token);
    const prev = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (overlayStack[overlayStack.length - 1] !== token) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
      }
      if (e.key === "Tab" && panelRef.current) {
        const f = panelRef.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    const t = setTimeout(() => {
      const el = panelRef.current?.querySelector<HTMLElement>("[data-autofocus], input:not([type=hidden]):not([disabled]), textarea, select");
      (el ?? panelRef.current)?.focus({ preventScroll: true });
    }, 60);
    return () => {
      clearTimeout(t);
      const i = overlayStack.indexOf(token);
      if (i >= 0) overlayStack.splice(i, 1);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      prev?.focus?.({ preventScroll: true });
    };
  }, [open]);
  return panelRef;
}

const modalSizes = { sm: "max-w-[420px]", md: "max-w-[560px]", lg: "max-w-[720px]", xl: "max-w-[920px]" };

export function Modal({
  open,
  onClose,
  title,
  description,
  icon,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof modalSizes;
}) {
  const ref = useOverlay(open, onClose);
  const titleId = useId();
  const descId = useId();
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
          <motion.div
            className="absolute inset-0 bg-navy-950/35 backdrop-blur-[3px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
          />
          <motion.div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={description ? descId : undefined}
            tabIndex={-1}
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 34, mass: 0.8 }}
            className={cn(
              "relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[20px] bg-white shadow-pop outline-none sm:rounded-[20px]",
              modalSizes[size],
            )}
          >
            <div className="flex items-start gap-3 px-6 pt-5 pb-4">
              {icon && <div className="mt-0.5 shrink-0">{icon}</div>}
              <div className="min-w-0 flex-1">
                <h2 id={titleId} className="text-[16px] font-semibold tracking-[-0.015em] text-ink-900">{title}</h2>
                {description && <p id={descId} className="mt-1 text-[13px] leading-relaxed text-ink-500">{description}</p>}
              </div>
              <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose} icon={X} className="-mr-2 -mt-1" />
            </div>
            {children != null && children !== false && <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 pb-5">{children}</div>}
            {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-canvas/70 px-6 py-3.5">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function SlideOver({
  open,
  onClose,
  header,
  children,
  footer,
  width = 560,
  label = "Details",
}: {
  open: boolean;
  onClose: () => void;
  /** Custom header content (rendered beside the close button) */
  header?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  label?: string;
}) {
  const ref = useOverlay(open, onClose);
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[65]">
          <motion.div
            className="absolute inset-0 bg-navy-950/25 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
          />
          <motion.aside
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={label}
            tabIndex={-1}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 38, mass: 0.9 }}
            style={{ maxWidth: width }}
            className="absolute inset-y-0 right-0 flex w-full flex-col bg-white shadow-pop outline-none sm:inset-y-2 sm:right-2 sm:rounded-[20px]"
          >
            <div className="flex items-start gap-3 border-b border-line px-6 py-4">
              <div className="min-w-0 flex-1">{header}</div>
              <Button variant="ghost" size="icon-sm" aria-label="Close panel" onClick={onClose} icon={X} className="-mr-2" />
            </div>
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">{children}</div>
            {footer && <div className="flex flex-wrap items-center gap-2 border-t border-line bg-canvas/60 px-6 py-3.5 sm:rounded-b-[20px]">{footer}</div>}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  danger,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={title}
      description={description}
      icon={
        danger ? (
          <span className="grid h-9 w-9 place-items-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-100">
            <AlertTriangle size={17} />
          </span>
        ) : undefined
      }
      footer={
        <>
          {/* Destructive dialogs focus Cancel first so Enter can't delete by accident. */}
          <Button variant="secondary" onClick={onClose} data-autofocus={danger ? true : undefined}>Cancel</Button>
          <Button
            variant={danger ? "danger" : "primary"}
            data-autofocus={danger ? undefined : true}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {null}
    </Modal>
  );
}
