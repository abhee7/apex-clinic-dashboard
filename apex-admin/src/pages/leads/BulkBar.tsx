import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, PhoneCall, Trash2, X } from "lucide-react";
import { LEAD_STATUSES, type LeadStatus } from "@/types";
import { Button } from "@/components/ui";
import { LEAD_STATUS_TONE } from "@/lib/status";
import { formatNumber } from "@/lib/utils";
import { FloatingMenu } from "./LeadBits";
import { TONE_DOT } from "./leadUtils";

/** Floating selection bar for the table view (Linear-style). */
export function BulkBar({
  count,
  matching,
  onSelectAllMatching,
  onClear,
  onMarkContacted,
  onStatus,
  onDelete,
}: {
  count: number;
  matching: number;
  onSelectAllMatching: () => void;
  onClear: () => void;
  onMarkContacted: () => void;
  onStatus: (s: LeadStatus) => void;
  onDelete: () => void;
}) {
  return createPortal(
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.98 }}
          transition={{ type: "spring", stiffness: 460, damping: 36 }}
          className="pointer-events-none fixed inset-x-0 bottom-4 z-[55] flex justify-center px-3 sm:bottom-6"
        >
          <div
            role="toolbar"
            aria-label="Bulk actions"
            className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl bg-navy-900 py-1.5 pl-3.5 pr-1.5 text-white shadow-pop ring-1 ring-white/10"
          >
            <span className="whitespace-nowrap pr-1 text-[13px] font-medium tabular">
              {formatNumber(count)} selected
            </span>
            {count < matching && (
              <button
                type="button"
                onClick={onSelectAllMatching}
                className="hidden whitespace-nowrap rounded-md px-1.5 py-0.5 text-[12.5px] font-medium text-brand-300 transition-colors hover:bg-white/10 sm:inline"
              >
                Select all {formatNumber(matching)}
              </button>
            )}
            <span className="mx-1.5 h-5 w-px shrink-0 bg-white/15" />
            <Button variant="dark" size="sm" icon={PhoneCall} onClick={onMarkContacted}>
              <span className="max-sm:hidden">Mark contacted</span>
              <span className="sm:hidden">Contacted</span>
            </Button>
            <FloatingMenu
              width={200}
              label="Change status"
              entries={[
                { kind: "heading", label: "Set status to" },
                ...LEAD_STATUSES.map((s) => ({ label: s, dot: TONE_DOT[LEAD_STATUS_TONE[s]], onClick: () => onStatus(s) })),
              ]}
              trigger={({ open, toggle, ref }) => (
                <Button ref={ref} variant="dark" size="sm" iconRight={ChevronDown} onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
                  Status
                </Button>
              )}
            />
            <Button variant="dark" size="sm" icon={Trash2} onClick={onDelete} aria-label="Delete selected leads">
              <span className="max-sm:hidden">Delete</span>
            </Button>
            <span className="mx-1 h-5 w-px shrink-0 bg-white/15" />
            <Button variant="dark" size="icon-sm" icon={X} aria-label="Clear selection" onClick={onClear} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
