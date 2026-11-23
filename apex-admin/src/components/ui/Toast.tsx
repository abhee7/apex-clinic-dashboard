import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type ToastTone = "success" | "error" | "info";
export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
  action?: { label: string; onClick: () => void };
  duration?: number;
}
interface ToastItem extends ToastInput {
  id: number;
}

const ToastCtx = createContext<((t: ToastInput) => void) | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const dismiss = useCallback((id: number) => setItems((s) => s.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (t: ToastInput) => {
      const id = ++seq.current;
      setItems((s) => [...s.slice(-3), { tone: "success", ...t, id }]);
      // Toasts with an action (e.g. Undo) stay longer so there's time to use it.
      setTimeout(() => dismiss(id), t.duration ?? (t.action ? 8000 : 4200));
    },
    [dismiss],
  );
  const value = useMemo(() => push, [push]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      {createPortal(
        <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-0 z-[90] flex flex-col items-center gap-2 p-4 sm:items-end sm:p-6">
          <AnimatePresence initial={false}>
            {items.map((t) => (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
                transition={{ type: "spring", stiffness: 500, damping: 36 }}
                className="pointer-events-auto flex w-full max-w-[380px] items-start gap-3 rounded-2xl bg-navy-900 px-4 py-3 text-white shadow-pop ring-1 ring-white/10"
              >
                <span className="mt-0.5">
                  {t.tone === "error" ? (
                    <XCircle size={17} className="text-rose-300" />
                  ) : t.tone === "info" ? (
                    <Info size={17} className="text-sky-300" />
                  ) : (
                    <CheckCircle2 size={17} className="text-brand-300" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium leading-snug">{t.title}</p>
                  {t.description && <p className="mt-0.5 text-[12.5px] leading-snug text-white/60">{t.description}</p>}
                </div>
                {t.action && (
                  <button
                    onClick={() => {
                      t.action?.onClick();
                      dismiss(t.id);
                    }}
                    className="rounded-md px-1.5 py-0.5 text-[12.5px] font-semibold text-brand-300 hover:bg-white/10"
                  >
                    {t.action.label}
                  </button>
                )}
                <button aria-label="Dismiss" onClick={() => dismiss(t.id)} className={cn("-mr-1 rounded-md p-0.5 text-white/40 hover:bg-white/10 hover:text-white")}>
                  <X size={14} />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  );
}

/** const toast = useToast(); toast({ title: "Lead added", description: "…", tone: "success" }) */
export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}
