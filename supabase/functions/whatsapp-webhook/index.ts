// whatsapp-webhook: Meta webhook endpoint for WhatsApp Cloud API delivery receipts.
// Deployed with verify_jwt = false (Meta does not send a Supabase JWT).
//   GET  ?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...  -> echoes challenge
//   POST (X-Hub-Signature-256 verified with WHATSAPP_APP_SECRET)    -> updates notification statuses
// Inbound customer messages are not stored (out of scope); only statuses of
// messages this clinic sent are recorded.
import { env, json, readTextCapped } from "../_shared/http.ts";
import { timingSafeEqual } from "../_shared/net.ts";
import { adminClient } from "../_shared/supabase.ts";
import { extractStatuses, nextStatus, verifyHubSignature } from "../_shared/whatsapp.ts";

const MAX_BODY = 256_000;

Deno.serve(async (req) => {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const verify = env("WHATSAPP_WEBHOOK_VERIFY_TOKEN");
    if (!verify) return new Response("Webhook awaiting configuration", { status: 503 });
    if (url.searchParams.get("hub.mode") === "subscribe" && timingSafeEqual(url.searchParams.get("hub.verify_token") ?? "", verify)) {
      return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    return new Response("Forbidden", { status: 403 });
  }

  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const secret = env("WHATSAPP_APP_SECRET");
  if (!secret) return new Response("Webhook awaiting configuration", { status: 503 });

  // streaming byte cap: stop reading as soon as the limit is exceeded
  const body = await readTextCapped(req, MAX_BODY);
  if (!body.ok) return new Response("Too large", { status: 413 });
  const raw = body.text;
  if (!(await verifyHubSignature(raw, req.headers.get("x-hub-signature-256"), secret))) {
    return new Response("Invalid signature", { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const admin = adminClient();
  let updated = 0;
  for (const s of extractStatuses(payload)) {
    const { data: n } = await admin.from("notifications").select("id, status").eq("provider_message_id", s.id).maybeSingle();
    if (!n) continue;
    const next = nextStatus(n.status as string, s.status);
    if (!next) continue;
    const patch: Record<string, unknown> = { status: next };
    if (next === "failed") {
      const e = s.errors?.[0];
      patch.error = (e?.message ?? e?.title ?? "Delivery failed").slice(0, 500);
    }
    const { error } = await admin.from("notifications").update(patch).eq("id", n.id);
    if (!error) updated++;
  }
  return json({ ok: true, updated });
});
