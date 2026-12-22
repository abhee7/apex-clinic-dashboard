import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/data/db";

/*
 * Supabase client. Only the project URL and the anon (public) key ship to the browser;
 * every protection is enforced by Row Level Security and Edge Functions on the server.
 * Never put the service-role key or any other secret in VITE_* variables: Vite inlines them.
 */
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? "";
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? "";

export const supabaseConfigured = /^https:\/\/[^\s]+$/.test(url) && anonKey.length > 20;

export type Supabase = SupabaseClient<Database>;

export const supabase: Supabase | null = supabaseConfigured
  ? createClient<Database>(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // Invite and recovery links are handled explicitly in auth.tsx (token_hash + verifyOtp),
        // which works with the hash router; don't let the client parse URL fragments itself.
        detectSessionInUrl: false,
        storageKey: "apex.auth",
      },
      global: { headers: { "x-client-info": "apex-admin" } },
    })
  : null;

/** Use inside code paths that only run once configuration is confirmed (the app gates on it at startup). */
export function db(): Supabase {
  if (!supabase) throw new Error("Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.");
  return supabase;
}

/** URL of Edge Functions, e.g. functionsUrl("staff-admin"). */
export function functionsUrl(name: string) {
  return `${url.replace(/\/$/, "")}/functions/v1/${name}`;
}

/** Friendly message for a PostgREST / Postgres error, mapping our own RAISE messages through. */
export function errorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  if (!err) return fallback;
  if (typeof err === "string") return err;
  if (typeof err === "object") {
    const e = err as { message?: string; code?: string; details?: string; hint?: string };
    if (e.code === "23P01") return "That time overlaps another appointment for this dermatologist.";
    if (e.hint === "recipient_not_allowed") return "This number can't be messaged from here (it isn't linked to this patient or enquiry).";
    if (e.hint === "rate_limited") return "Too many requests in a short time. Please wait a little and try again.";
    if (e.hint === "mfa_required" || /aal2|assurance level/i.test(e.message ?? "")) return "Two-step verification is required for this. Sign in again with your authenticator code.";
    if (e.code === "23505") return "A record with these details already exists.";
    if (e.code === "42501" || /row-level security|permission denied/i.test(e.message ?? "")) return "You don't have permission to do that.";
    if (e.code === "PGRST301" || /JWT expired/i.test(e.message ?? "")) return "Your session has expired. Please sign in again.";
    if (/Failed to fetch|NetworkError|Load failed/i.test(e.message ?? "")) return "Can't reach the server. Check your internet connection.";
    if (e.message) return e.message;
  }
  return fallback;
}
