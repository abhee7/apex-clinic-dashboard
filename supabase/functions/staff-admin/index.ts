// staff-admin: staff invitations and account control (owner/admin only).
// POST application/json with the caller's JWT (verify_jwt = true).
//   {action:"invite", email, full_name, role, phone?, registration_no?, redirect_to}
//   {action:"set_role", staff_id, role}
//   {action:"deactivate", staff_id} | {action:"reactivate", staff_id}
// Staff-row changes are made with the CALLER's JWT so RLS, the staff guard
// trigger (owner-only rules, no self-demotion, last owner) and the audit
// trigger all apply. The service role is used only for Auth admin calls
// (invite, ban/unban) and for the extra audit entries describing them.
import { corsHeaders, isAllowedRedirect, parseAllowedOrigins } from "../_shared/cors.ts";
import { env, isJsonContentType, json, readJson } from "../_shared/http.ts";
import { adminClient, auditEvent, callerMfaOk, getCaller, type StaffRole, userClient } from "../_shared/supabase.ts";

const ALLOWED = parseAllowedOrigins(env("ALLOWED_ORIGINS"));
const CORS = { methods: "POST, OPTIONS", headers: "authorization, x-client-info, apikey, content-type" };
const ROLES: StaffRole[] = ["owner", "admin", "dermatologist", "receptionist", "staff"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAN_FOREVER = "876000h"; // ~100 years

function str(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 && t.length <= max ? t : null;
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get("origin"), ALLOWED, CORS);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405, cors);
  if (!isJsonContentType(req)) return json({ ok: false, error: "Content-Type must be application/json" }, 415, cors);

  const admin = adminClient();
  const caller = await getCaller(req, admin);
  if (!caller) return json({ ok: false, error: "Not signed in" }, 401, cors);
  if (caller.role !== "owner" && caller.role !== "admin") {
    return json({ ok: false, error: "Only an owner or admin can manage staff" }, 403, cors);
  }
  if (!(await callerMfaOk(caller))) {
    return json({ ok: false, error: "Two-factor authentication is required to manage staff", code: "mfa_required" }, 403, cors);
  }

  const parsed = await readJson(req, 4_000);
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, parsed.status, cors);
  const b = parsed.value as Record<string, unknown>;
  const asCaller = userClient(caller.authorization);

  switch (b?.action) {
    case "invite": {
      const email = str(b.email, 254)?.toLowerCase();
      const fullName = str(b.full_name, 120);
      const role = b.role as StaffRole;
      const redirectTo = str(b.redirect_to, 500);
      if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: "Enter a valid email" }, 400, cors);
      if (!fullName) return json({ ok: false, error: "Enter the staff member's name" }, 400, cors);
      if (!ROLES.includes(role)) return json({ ok: false, error: "Choose a valid role" }, 400, cors);
      if ((role === "owner" || role === "admin") && caller.role !== "owner") {
        return json({ ok: false, error: "Only an owner can invite an owner or admin" }, 403, cors);
      }
      if (!redirectTo || !isAllowedRedirect(redirectTo, ALLOWED)) {
        return json({ ok: false, error: "redirect_to must be the admin app URL on an allowed origin" }, 400, cors);
      }

      const { data: invited, error: invErr } = await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo,
        data: { full_name: fullName },
      });
      if (invErr || !invited?.user) {
        const msg = invErr?.message ?? "Invite failed";
        const exists = /already been registered|already exists/i.test(msg);
        return json({ ok: false, error: exists ? "A user with this email already exists" : msg }, exists ? 409 : 400, cors);
      }
      const userId = invited.user.id;
      const { error: insErr } = await asCaller.from("staff").insert({
        id: userId,
        full_name: fullName,
        role,
        email,
        phone: str(b.phone, 20),
        registration_no: str(b.registration_no, 60),
        is_active: true,
      });
      if (insErr) {
        // roll back the auth user so the invite can be retried cleanly
        await admin.auth.admin.deleteUser(userId).catch(() => undefined);
        return json({ ok: false, error: insErr.message }, 400, cors);
      }
      await auditEvent(admin, caller, "STAFF_INVITE", "staff", userId, { email, role });
      return json({ ok: true, staff_id: userId }, 200, cors);
    }

    case "set_role": {
      const id = str(b.staff_id, 36);
      const role = b.role as StaffRole;
      if (!id || !UUID.test(id) || !ROLES.includes(role)) return json({ ok: false, error: "Invalid request" }, 400, cors);
      // granting/removing owner or admin is owner-only (also enforced by the staff guard trigger)
      if ((role === "owner" || role === "admin") && caller.role !== "owner") {
        return json({ ok: false, error: "Only an owner can grant the owner or admin role" }, 403, cors);
      }
      const { data, error } = await asCaller.from("staff").update({ role }).eq("id", id).select("id").maybeSingle();
      if (error) return json({ ok: false, error: error.message }, 400, cors);
      if (!data) return json({ ok: false, error: "Staff member not found" }, 404, cors);
      return json({ ok: true, staff_id: id }, 200, cors);
    }

    case "deactivate":
    case "reactivate": {
      const id = str(b.staff_id, 36);
      if (!id || !UUID.test(id)) return json({ ok: false, error: "Invalid request" }, 400, cors);
      const active = b.action === "reactivate";
      const { data, error } = await asCaller.from("staff").update({ is_active: active }).eq("id", id).select("id").maybeSingle();
      if (error) return json({ ok: false, error: error.message }, 400, cors);
      if (!data) return json({ ok: false, error: "Staff member not found" }, 404, cors);
      // Block (or restore) sign-in at the Auth level too. RLS already denies an inactive account.
      const { error: banErr } = await admin.auth.admin.updateUserById(id, { ban_duration: active ? "none" : BAN_FOREVER });
      if (banErr) {
        console.error("ban update failed", banErr.message);
        return json({ ok: false, error: `Access updated in the database, but sign-in could not be ${active ? "restored" : "blocked"}: ${banErr.message}` }, 502, cors);
      }
      await auditEvent(admin, caller, active ? "STAFF_REACTIVATE" : "STAFF_DEACTIVATE", "staff", id, {});
      return json({ ok: true, staff_id: id }, 200, cors);
    }

    default:
      return json({ ok: false, error: "Unknown action" }, 400, cors);
  }
});
