// whatsapp-send: sends a queued notification through the WhatsApp Cloud API.
// POST application/json, caller's JWT (verify_jwt = true):
//   {notification_id}        send one message (owner/admin/receptionist/dermatologist)
//   {action: "status"}       report whether WhatsApp is configured (no secrets returned)
// POST with header x-dispatch-secret = WHATSAPP_DISPATCH_SECRET (optional scheduled
// dispatcher, see README): {action: "dispatch", limit?} sends queued messages,
// except 'request_received' (staff send that one after reviewing the request).
//
// A notification in status queued, awaiting_configuration or failed can be
// (re)sent; a retry reuses the same row and increments `attempts`.
// Honesty rules: if WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID are not set, the
// message is marked 'awaiting_configuration' and that status is returned. A
// message is 'sent' only when the Cloud API accepted it (provider id stored).
import { corsHeaders, parseAllowedOrigins } from "../_shared/cors.ts";
import { env, isJsonContentType, json, readJson } from "../_shared/http.ts";
import { timingSafeEqual } from "../_shared/net.ts";
import { adminClient, getCaller, userClient } from "../_shared/supabase.ts";
import { buildTemplateMessage, DEFAULT_GRAPH_VERSION } from "../_shared/whatsapp.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";

const ALLOWED = parseAllowedOrigins(env("ALLOWED_ORIGINS"));
const CORS = { methods: "POST, OPTIONS", headers: "authorization, x-client-info, apikey, content-type" };
const SENDER_ROLES = ["owner", "admin", "receptionist", "dermatologist"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function configured(): { token: string; phoneId: string; version: string } | null {
  const token = env("WHATSAPP_TOKEN");
  const phoneId = env("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneId) return null;
  return { token, phoneId, version: env("WHATSAPP_GRAPH_VERSION") ?? DEFAULT_GRAPH_VERSION };
}

async function setClinicStatus(admin: SupabaseClient, status: "not_configured" | "configured" | "error") {
  await admin.from("clinic_settings").update({ whatsapp_status: status }).eq("id", true);
}

interface SendResult {
  notification_id: string;
  status: string;
  provider_message_id?: string | null;
  error?: string | null;
}

async function sendOne(admin: SupabaseClient, id: string): Promise<SendResult> {
  const { data: n, error } = await admin
    .from("notifications")
    .select("id, status, to_phone, template_key, variables, attempts")
    .eq("id", id)
    .maybeSingle();
  if (error || !n) return { notification_id: id, status: "failed", error: "Notification not found" };
  if (!["queued", "awaiting_configuration", "failed"].includes(n.status)) {
    return { notification_id: id, status: n.status, error: "Already processed" };
  }

  const cfg = configured();
  if (!cfg) {
    await admin.from("notifications").update({ status: "awaiting_configuration", error: null }).eq("id", id);
    await setClinicStatus(admin, "not_configured");
    return { notification_id: id, status: "awaiting_configuration", error: "WhatsApp Cloud API is not configured yet" };
  }

  const { data: tpl } = await admin
    .from("message_templates")
    .select("wa_template_name, wa_variables, language, is_active")
    .eq("key", n.template_key)
    .maybeSingle();
  if (!tpl?.wa_template_name || !tpl.is_active) {
    const msg = "No approved WhatsApp template is linked to this message type (set wa_template_name in Settings)";
    await admin.from("notifications").update({ status: "awaiting_configuration", error: msg }).eq("id", id);
    return { notification_id: id, status: "awaiting_configuration", error: msg };
  }

  // claim the row (prevents double sends from concurrent calls). 'failed'
  // messages are retried in place: same row, attempts + 1.
  const { data: claimed } = await admin
    .from("notifications")
    .update({ status: "sending", error: null, attempts: (Number(n.attempts) || 0) + 1, last_attempt_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", ["queued", "awaiting_configuration", "failed"])
    .select("id")
    .maybeSingle();
  if (!claimed) return { notification_id: id, status: "sending", error: "Already being sent" };

  let body: unknown;
  try {
    body = buildTemplateMessage(n.to_phone, tpl, (n.variables ?? {}) as Record<string, unknown>);
  } catch (e) {
    const msg = (e as Error).message;
    await admin.from("notifications").update({ status: "failed", error: msg }).eq("id", id);
    return { notification_id: id, status: "failed", error: msg };
  }

  try {
    const res = await fetch(`https://graph.facebook.com/${cfg.version}/${encodeURIComponent(cfg.phoneId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const out = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
    if (res.ok && out.messages?.[0]?.id) {
      const providerId = out.messages[0].id;
      await admin
        .from("notifications")
        .update({ status: "sent", provider_message_id: providerId, sent_at: new Date().toISOString(), error: null })
        .eq("id", id);
      await setClinicStatus(admin, "configured");
      return { notification_id: id, status: "sent", provider_message_id: providerId };
    }
    const msg = (out.error?.message ?? `WhatsApp API error (HTTP ${res.status})`).slice(0, 500);
    await admin.from("notifications").update({ status: "failed", error: msg }).eq("id", id);
    if (res.status === 401 || out.error?.code === 190) await setClinicStatus(admin, "error");
    return { notification_id: id, status: "failed", error: msg };
  } catch (e) {
    const msg = `Network error: ${(e as Error).message}`.slice(0, 500);
    await admin.from("notifications").update({ status: "failed", error: msg }).eq("id", id);
    return { notification_id: id, status: "failed", error: msg };
  }
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get("origin"), ALLOWED, CORS);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, cors);
  if (!isJsonContentType(req)) return json({ error: "Content-Type must be application/json" }, 415, cors);
  const parsed = await readJson(req, 2_000);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status, cors);
  const b = (parsed.value ?? {}) as Record<string, unknown>;
  const admin = adminClient();

  // Scheduled dispatcher (no user): shared secret header.
  const dispatchSecret = env("WHATSAPP_DISPATCH_SECRET");
  const presented = req.headers.get("x-dispatch-secret");
  if (presented !== null) {
    if (!dispatchSecret || !timingSafeEqual(presented, dispatchSecret)) return json({ error: "Forbidden" }, 403, cors);
    if (b.action !== "dispatch") return json({ error: "Unknown action" }, 400, cors);
    if (!configured()) return json({ status: "awaiting_configuration", sent: 0 }, 200, cors);
    const limit = Math.min(Math.max(Number(b.limit ?? 25) || 25, 1), 100);
    // The dispatcher never sends 'request_received' (an acknowledgement to an
    // unverified website number): staff send those individually after review.
    const { data: rows } = await admin
      .from("notifications")
      .select("id")
      .eq("status", "queued")
      .neq("template_key", "request_received")
      .order("created_at")
      .limit(limit);
    const results: SendResult[] = [];
    for (const r of rows ?? []) results.push(await sendOne(admin, r.id as string));
    return json({ processed: results.length, results }, 200, cors);
  }

  const caller = await getCaller(req, admin);
  if (!caller) return json({ error: "Not signed in" }, 401, cors);
  if (!SENDER_ROLES.includes(caller.role)) return json({ error: "Not allowed" }, 403, cors);

  if (b.action === "status") {
    return json({ configured: configured() !== null }, 200, cors);
  }

  const id = typeof b.notification_id === "string" ? b.notification_id : "";
  if (!UUID.test(id)) return json({ error: "notification_id is required" }, 400, cors);
  // The caller must be able to see the message under RLS (includes the MFA gate).
  const { data: visible } = await userClient(caller.authorization).from("notifications").select("id").eq("id", id).maybeSingle();
  if (!visible) return json({ error: "Notification not found" }, 404, cors);
  return json(await sendOne(admin, id), 200, cors);
});
