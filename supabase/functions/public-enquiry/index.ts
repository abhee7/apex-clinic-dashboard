// public-enquiry: the only way the public website writes to the database.
// POST application/json (no auth; deployed with verify_jwt = false).
// 200 {enquiry_ref} | 400 {error, fields?} | 405 | 413 | 415 | 429 {error} | 500 {error}
// Never reads or returns stored data. Inserts a lead (source website, status
// appointment_requested) through public.create_website_enquiry(), which also
// enforces per-IP (5/hour) and per-phone (3/day) rate limits on salted hashes.
import { corsHeaders, parseAllowedOrigins } from "../_shared/cors.ts";
import { fakeEnquiryRef, mapDbError, MAX_BODY_BYTES, toDbPayload, validateEnquiry } from "../_shared/enquiry.ts";
import { env, isJsonContentType, json, readJson } from "../_shared/http.ts";
import { adminClient } from "../_shared/supabase.ts";
import { saltedHash } from "../_shared/whatsapp.ts";

const ALLOWED = parseAllowedOrigins(env("ALLOWED_ORIGINS"));
const CORS = { methods: "POST, OPTIONS", headers: "content-type" };

let warnedSalt = false;
let warnedTurnstile = false;

function clientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip")?.trim() ?? "unknown";
}

async function verifyTurnstile(secret: string, token: string | undefined, ip: string): Promise<boolean> {
  if (!token) return false;
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip !== "unknown") form.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const out = (await res.json()) as { success?: boolean };
    return out.success === true;
  } catch (e) {
    console.error("turnstile verification error", (e as Error).message);
    return false;
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const cors = corsHeaders(origin, ALLOWED, CORS);

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405, { ...cors, Allow: "POST, OPTIONS" });
  }
  // Browsers from other sites are refused; non-browser clients (no Origin) are
  // still subject to validation and rate limits.
  if (origin && !cors["Access-Control-Allow-Origin"]) {
    return json({ error: "Origin not allowed" }, 403, cors);
  }
  if (!isJsonContentType(req)) {
    return json({ error: "Content-Type must be application/json" }, 415, cors);
  }
  const body = await readJson(req, MAX_BODY_BYTES);
  if (!body.ok) return json({ error: body.error }, body.status, cors);

  const v = validateEnquiry(body.value, new Date());
  if (!v.ok) return json({ error: v.error, ...(v.fields ? { fields: v.fields } : {}) }, 400, cors);
  if (v.spam) {
    // Honeypot filled: look successful, store nothing.
    return json({ enquiry_ref: fakeEnquiryRef(crypto.getRandomValues(new Uint8Array(6))) }, 200, cors);
  }

  const ip = clientIp(req);
  const turnstileSecret = env("TURNSTILE_SECRET");
  if (turnstileSecret) {
    if (!(await verifyTurnstile(turnstileSecret, v.data.turnstile_token, ip))) {
      return json({ error: "Verification failed. Please reload the page and try again." }, 400, cors);
    }
  } else if (!warnedTurnstile) {
    console.log("Turnstile: awaiting configuration (TURNSTILE_SECRET not set); relying on honeypot, timing and rate limits");
    warnedTurnstile = true;
  }

  let salt = env("ENQUIRY_IP_SALT");
  if (!salt) {
    // Still a server-side secret, never exposed; set ENQUIRY_IP_SALT to rotate independently.
    salt = env("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!warnedSalt) {
      console.warn("ENQUIRY_IP_SALT is not set; using a fallback server secret for rate-limit hashing");
      warnedSalt = true;
    }
  }
  const ipHash = await saltedHash(`ip:${salt}`, ip);
  const phoneHash = await saltedHash(`phone:${salt}`, v.data.phone);

  const { data, error } = await adminClient().rpc("create_website_enquiry", {
    p_payload: toDbPayload(v.data),
    p_ip_hash: ipHash,
    p_phone_hash: phoneHash,
  });
  if (error) {
    const mapped = mapDbError(error);
    if (mapped.status >= 500) console.error("create_website_enquiry failed", error.code, error.message);
    return json(mapped.body, mapped.status, cors);
  }
  return json({ enquiry_ref: data as string }, 200, cors);
});
