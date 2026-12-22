// document-url: the only download path for patient documents (security review M2a).
// POST application/json with the caller's JWT (verify_jwt = true):
//   {document_id, purpose?}  ->  200 {url, expires_in: 60, file_name, mime}
//                                401 not signed in | 404 not found / not visible | 4xx/5xx errors
// Steps:
//   1. look the patient_documents row up WITH THE CALLER'S JWT, so RLS decides
//      (role, document category, soft delete, MFA gate);
//   2. write the read-access audit row server-side (service role), so the log
//      cannot be skipped by the client;
//   3. create a 60-second signed URL with the service role (non-owners have no
//      direct SELECT on storage.objects for this bucket).
import { corsHeaders, parseAllowedOrigins } from "../_shared/cors.ts";
import { env, isJsonContentType, json, readJson } from "../_shared/http.ts";
import { adminClient, auditEvent, getCaller, userClient } from "../_shared/supabase.ts";

const ALLOWED = parseAllowedOrigins(env("ALLOWED_ORIGINS"));
const CORS = { methods: "POST, OPTIONS", headers: "authorization, x-client-info, apikey, content-type" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKET = "patient-documents";
const EXPIRES_IN = 60;

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get("origin"), ALLOWED, CORS);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, cors);
  if (!isJsonContentType(req)) return json({ error: "Content-Type must be application/json" }, 415, cors);

  const admin = adminClient();
  const caller = await getCaller(req, admin);
  if (!caller) return json({ error: "Not signed in" }, 401, cors);

  const parsed = await readJson(req, 2_000);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status, cors);
  const b = (parsed.value ?? {}) as Record<string, unknown>;
  const id = typeof b.document_id === "string" ? b.document_id : "";
  if (!UUID.test(id)) return json({ error: "document_id is required" }, 400, cors);
  const purpose = typeof b.purpose === "string" ? b.purpose.trim().slice(0, 200) : "";

  // 1. RLS decides whether this caller may read the document
  const { data: doc, error } = await userClient(caller.authorization)
    .from("patient_documents")
    .select("id, storage_path, file_name, mime")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error("document lookup failed", error.code, error.message);
    return json({ error: "Could not look up the document" }, 500, cors);
  }
  if (!doc) return json({ error: "Document not found" }, 404, cors);

  // 2. access log first (fail closed: no log, no URL)
  const { error: logErr } = await admin.from("audit_log").insert({
    actor_id: caller.userId,
    actor_role: caller.role,
    table_name: "patient_documents",
    row_id: doc.id,
    action: "ACCESS",
    changed: { purpose: purpose || "download", via: "document-url" },
  });
  if (logErr) {
    console.error("access log insert failed", logErr.message);
    return json({ error: "Could not record access; try again" }, 500, cors);
  }

  // 3. short-lived signed URL
  const { data: signed, error: signErr } = await admin.storage
    .from(BUCKET)
    .createSignedUrl(doc.storage_path as string, EXPIRES_IN, { download: doc.file_name as string });
  if (signErr || !signed?.signedUrl) {
    await auditEvent(admin, caller, "ACCESS_FAILED", "patient_documents", doc.id as string, { reason: "sign_failed" });
    return json({ error: "The file could not be found in storage" }, 404, cors);
  }
  return json({ url: signed.signedUrl, expires_in: EXPIRES_IN, file_name: doc.file_name, mime: doc.mime }, 200, cors);
});
