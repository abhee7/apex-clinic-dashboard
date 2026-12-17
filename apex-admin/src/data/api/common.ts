import { useEffect } from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { db } from "@/lib/supabase";

/*
 * Shared data-access helpers. Conventions (see each src/data/api/<module>.ts):
 *  - Reads: TanStack Query `useQuery` hooks with keys starting with the table/module name.
 *  - Writes: `useMutation` hooks that call a table insert/update or (for anything with business
 *    rules) the module's Postgres RPC, then invalidate affected keys. Errors surface via
 *    `errorMessage()` from lib/supabase in a toast or field error; never swallowed.
 *  - Nothing is cached in localStorage; the server is the only source of truth.
 */

/** Unwrap a supabase-js response or throw its error (so TanStack Query sees a failure). */
export function must<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  return res.data as T;
}

/**
 * Keep a view live: when rows in `table` change (Supabase Realtime, RLS-filtered),
 * invalidate the given query keys. Realtime must be enabled for the table in Supabase.
 */
export function useRealtimeInvalidate(table: string, keys: QueryKey[], enabled = true) {
  const qc = useQueryClient();
  const keySig = JSON.stringify(keys);
  useEffect(() => {
    if (!enabled) return;
    const channel = db()
      .channel(`rt-${table}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table }, () => {
        (JSON.parse(keySig) as QueryKey[]).forEach((k) => void qc.invalidateQueries({ queryKey: k }));
      })
      .subscribe();
    return () => {
      void db().removeChannel(channel);
    };
  }, [table, keySig, enabled, qc]);
}

/** India calendar-day bounds as ISO timestamps, for timestamptz range filters. */
export function istDayRange(dateISO: string) {
  return {
    from: new Date(`${dateISO}T00:00:00+05:30`).toISOString(),
    to: new Date(`${dateISO}T23:59:59.999+05:30`).toISOString(),
  };
}

/** Convert a 10-digit Indian mobile to the stored E.164 form (+91XXXXXXXXXX). */
export function toE164(phone: string) {
  const d = phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  return d.length === 10 ? `+91${d}` : phone;
}
