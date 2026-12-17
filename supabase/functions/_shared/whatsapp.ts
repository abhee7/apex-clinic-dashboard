// WhatsApp Cloud API helpers (pure; uses only Web Crypto, available in Deno and Node).

export const DEFAULT_GRAPH_VERSION = "v21.0";

export interface TemplateInfo {
  wa_template_name: string | null;
  wa_variables: string[];
  language: string;
}

/** Builds the Cloud API body for an approved template message. */
export function buildTemplateMessage(toE164: string, tpl: TemplateInfo, variables: Record<string, unknown>) {
  if (!tpl.wa_template_name) throw new Error("template_not_linked");
  const to = toE164.replace(/^\+/, "");
  const parameters = tpl.wa_variables.map((name) => ({
    type: "text",
    text: String(variables[name] ?? "").slice(0, 1024) || "-",
  }));
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "template",
    template: {
      name: tpl.wa_template_name,
      language: { code: tpl.language || "en" },
      components: parameters.length ? [{ type: "body", parameters }] : [],
    },
  };
}

const RANK: Record<string, number> = { queued: 0, awaiting_configuration: 0, sending: 1, sent: 2, sent_manually: 2, delivered: 3, read: 4 };

/** Webhook statuses only move forward (sent -> delivered -> read); failed always applies unless read. */
export function nextStatus(current: string, incoming: string): string | null {
  if (!["sent", "delivered", "read", "failed"].includes(incoming)) return null;
  if (incoming === "failed") return current === "read" ? null : "failed";
  if (current === "failed") return incoming; // a later success supersedes a transient failure
  return (RANK[incoming] ?? -1) > (RANK[current] ?? -1) ? incoming : null;
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** Verifies Meta's X-Hub-Signature-256 header ("sha256=<hex hmac of raw body>"). */
export async function verifyHubSignature(rawBody: string, header: string | null, appSecret: string): Promise<boolean> {
  if (!header || !header.startsWith("sha256=") || !appSecret) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  return timingSafeEqual(header.slice(7).toLowerCase(), toHex(mac));
}

/** Salted SHA-256 hex (used for IP / phone rate-limit keys; raw values are never stored). */
export async function saltedHash(salt: string, value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${value}`));
  return toHex(digest);
}

export interface WebhookStatus {
  id: string;
  status: string;
  timestamp?: string;
  errors?: { code?: number; title?: string; message?: string }[];
}

/** Extracts message status updates from a webhook payload. */
export function extractStatuses(payload: unknown): WebhookStatus[] {
  const out: WebhookStatus[] = [];
  const entries = (payload as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return out;
  for (const e of entries) {
    const changes = (e as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const c of changes) {
      const statuses = (c as { value?: { statuses?: unknown[] } })?.value?.statuses;
      if (!Array.isArray(statuses)) continue;
      for (const s of statuses) {
        const st = s as WebhookStatus;
        if (typeof st?.id === "string" && typeof st?.status === "string") out.push(st);
      }
    }
  }
  return out;
}
