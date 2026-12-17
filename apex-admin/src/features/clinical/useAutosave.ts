import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/supabase";

export type SaveState = "idle" | "dirty" | "saving" | "saved" | "error" | "conflict";

/**
 * Debounced, serialised autosave. `queue(value)` schedules a save of the latest value; only one save
 * runs at a time and the newest value always wins. `save` returns "conflict" when the server row
 * changed elsewhere; autosave then pauses until `resolve()` is called.
 */
export function useAutosave<T>(save: (value: T) => Promise<"ok" | "conflict">, delay = 1200) {
  const [state, setState] = useState<SaveState>("idle");
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<{ v: T } | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  const paused = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const saveRef = useRef(save);
  saveRef.current = save;

  const run = useCallback((): Promise<void> => {
    if (inflight.current) return inflight.current;
    if (paused.current || !pending.current) return Promise.resolve();
    const loop = async () => {
      while (pending.current && !paused.current) {
        const { v } = pending.current;
        pending.current = null;
        setState("saving");
        try {
          const r = await saveRef.current(v);
          if (r === "conflict") {
            paused.current = true;
            pending.current = pending.current ?? { v };
            setState("conflict");
            return;
          }
        } catch (e) {
          pending.current = pending.current ?? { v };
          setError(errorMessage(e));
          setState("error");
          return;
        }
      }
      setError(null);
      setSavedAt(new Date());
      setState("saved");
    };
    inflight.current = loop().finally(() => {
      inflight.current = null;
    });
    return inflight.current;
  }, []);

  const queue = useCallback(
    (v: T) => {
      pending.current = { v };
      if (paused.current) return;
      setState((s) => (s === "saving" ? s : "dirty"));
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void run(), delay);
    },
    [run, delay],
  );

  /** Save now (e.g. before finalising). Resolves when nothing is pending; rejects on failure/conflict. */
  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (inflight.current) await inflight.current;
    if (pending.current && !paused.current) await run();
    if (paused.current) throw new Error("This record was changed elsewhere. Resolve the conflict first.");
    if (pending.current) throw new Error("Your latest changes haven't been saved yet. Check your connection and try again.");
  }, [run]);

  /** Leave conflict mode: either discard local changes or keep them and save again. */
  const resolve = useCallback(
    (keepLocal: boolean) => {
      paused.current = false;
      if (!keepLocal) {
        pending.current = null;
        setState("idle");
        return;
      }
      void run();
    },
    [run],
  );

  const retry = useCallback(() => void run(), [run]);

  const hasUnsaved = state === "dirty" || state === "saving" || state === "error" || state === "conflict";
  useEffect(() => {
    if (!hasUnsaved) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsaved]);

  // Save whatever is pending when the editor unmounts (navigating away inside the app).
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (pending.current && !paused.current && !inflight.current) void saveRef.current(pending.current.v).catch(() => undefined);
    },
    [],
  );

  return { state, savedAt, error, queue, flush, resolve, retry, hasUnsaved };
}
