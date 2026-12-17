import { AnimatePresence, motion } from "framer-motion";
import { Button } from "@/components/ui";

/** Sticky "unsaved changes" bar shown at the bottom of a settings form while it is dirty. */
export function SaveBar({
  show,
  saving,
  onDiscard,
  onSave,
  message = "You have unsaved changes",
  submit,
}: {
  show: boolean;
  saving?: boolean;
  onDiscard: () => void;
  /** Click handler; omit and pass `submit` when the bar sits inside a <form>. */
  onSave?: () => void;
  message?: string;
  submit?: boolean;
}) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
          className="sticky bottom-4 z-30 mt-6"
        >
          <div className="mx-auto flex max-w-[720px] flex-wrap items-center justify-between gap-3 rounded-2xl bg-navy-900 px-4 py-3 text-white shadow-pop ring-1 ring-white/10 sm:px-5">
            <span className="flex items-center gap-2 text-[13px] font-medium" role="status">
              <span className="h-2 w-2 rounded-full bg-champagne-400" aria-hidden />
              {message}
            </span>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" className="text-white/75 hover:bg-white/10 hover:text-white" onClick={onDiscard} disabled={saving}>
                Discard
              </Button>
              <Button variant="primary" size="sm" type={submit ? "submit" : "button"} onClick={onSave} loading={saving}>
                Save changes
              </Button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
