import { AlertTriangle, Check, CircleDot, Loader2, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SaveState } from "./useAutosave";

const timeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });

/** Small "Saving… / Saved 4:32 pm / Not saved" status for autosaved drafts. */
export function SaveIndicator({ state, savedAt, error, onRetry }: { state: SaveState; savedAt: Date | null; error: string | null; onRetry: () => void }) {
  return (
    <span aria-live="polite" className={cn("inline-flex items-center gap-1.5 text-[12px] font-medium", state === "error" || state === "conflict" ? "text-rose-600" : "text-ink-500")}>
      {state === "saving" && (
        <>
          <Loader2 size={13} className="animate-spin" /> Saving…
        </>
      )}
      {state === "dirty" && (
        <>
          <CircleDot size={13} className="text-amber-500" /> Unsaved changes
        </>
      )}
      {state === "saved" && (
        <>
          <Check size={13} className="text-brand-600" /> Saved{savedAt ? ` ${timeFmt.format(savedAt)}` : ""}
        </>
      )}
      {state === "idle" && (
        <>
          <Check size={13} className="text-ink-400" /> All changes saved
        </>
      )}
      {state === "conflict" && (
        <>
          <AlertTriangle size={13} /> Changed elsewhere
        </>
      )}
      {state === "error" && (
        <>
          <AlertTriangle size={13} /> <span title={error ?? undefined}>Not saved</span>
          <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 rounded-md px-1 text-rose-700 underline underline-offset-2 hover:bg-rose-50">
            <RotateCcw size={11} /> Retry
          </button>
        </>
      )}
    </span>
  );
}
