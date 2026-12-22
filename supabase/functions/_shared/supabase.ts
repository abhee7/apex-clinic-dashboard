// Supabase clients and caller authentication for Edge Functions (Deno).
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided
// to Edge Functions automatically by Supabase.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { requireEnv } from "./http.ts";

export type StaffRole = "owner" | "admin" | "dermatologist" | "receptionist" | "staff";

/** Service-role client: bypasses RLS. Use only after authorising the caller. */
export function adminClient(): SupabaseClient {
  return createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Client acting as the caller (their JWT): RLS, triggers and audit see the real user. */
export function userClient(authorization: string): SupabaseClient {
  return createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
}

export interface Caller {
  userId: string;
  role: StaffRole;
  fullName: string;
  authorization: string;
}

/**
 * Verifies the bearer token with Supabase Auth and loads the caller's active
 * staff row. Returns null when the token is invalid or the user is not active staff.
 */
export async function getCaller(req: Request, admin: SupabaseClient): Promise<Caller | null> {
  const authorization = req.headers.get("authorization") ?? "";
  const m = authorization.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const { data, error } = await admin.auth.getUser(m[1]);
  if (error || !data?.user) return null;
  const { data: staff, error: sErr } = await admin
    .from("staff")
    .select("id, role, full_name, is_active")
    .eq("id", data.user.id)
    .maybeSingle();
  if (sErr || !staff || !staff.is_active) return null;
  return { userId: staff.id as string, role: staff.role as StaffRole, fullName: staff.full_name as string, authorization };
}

/**
 * True when the caller's session satisfies the clinic MFA rule (aal2 for
 * owner/admin/dermatologist while clinic_settings.require_mfa is on), as
 * evaluated by public.mfa_ok() with the caller's own JWT.
 */
export async function callerMfaOk(caller: Caller): Promise<boolean> {
  const { data, error } = await userClient(caller.authorization).rpc("mfa_ok");
  return !error && data === true;
}

/** Writes an audit_log row for actions that happen outside Postgres (Auth admin calls). */
export async function auditEvent(
  admin: SupabaseClient,
  caller: Caller | null,
  action: string,
  tableName: string,
  rowId: string | null,
  details: Record<string, unknown>,
): Promise<void> {
  const { error } = await admin.from("audit_log").insert({
    actor_id: caller?.userId ?? null,
    actor_role: caller?.role ?? "system",
    table_name: tableName,
    row_id: rowId,
    action,
    changed: details,
  });
  if (error) console.error("audit insert failed", error.message);
}
