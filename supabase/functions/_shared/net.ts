// Network helpers (pure; no Deno APIs) shared by the Edge Functions and unit-tested in Node.

/**
 * Client IP for rate limiting.
 *   1. `cf-connecting-ip` when present (set by Cloudflare in front of Supabase);
 *   2. otherwise the LAST `x-forwarded-for` hop, i.e. the address appended by
 *      the proxy nearest to us. Earlier hops are supplied by the client and can
 *      be forged, so they are ignored;
 *   3. otherwise `x-real-ip`, else "unknown".
 * How to verify on a deployed project: README "Verifying the client IP".
 */
export function clientIpFrom(headers: { get(name: string): string | null }): string {
  const cf = headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const hops = xff.split(",").map((s) => s.trim()).filter(Boolean);
    if (hops.length) return hops[hops.length - 1];
  }
  return headers.get("x-real-ip")?.trim() || "unknown";
}

/** Comma-separated hostnames (no scheme/port), lower-cased. */
export function parseHostnames(value: string | undefined | null): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z0-9.-]+$/.test(s));
}

/** Hostnames of the allowed origins (fallback for ALLOWED_TURNSTILE_HOSTNAMES). */
export function hostnamesOfOrigins(origins: string[]): string[] {
  const out: string[] = [];
  for (const o of origins) {
    try {
      out.push(new URL(o).hostname.toLowerCase());
    } catch {
      /* ignore */
    }
  }
  return [...new Set(out)];
}

export interface TurnstileOutcome {
  success?: boolean;
  hostname?: string;
  "error-codes"?: string[];
}

/** A siteverify response is accepted only if it succeeded AND was solved on one of our hostnames. */
export function turnstileAccepted(out: TurnstileOutcome, allowedHostnames: string[]): boolean {
  if (out?.success !== true) return false;
  const host = (out.hostname ?? "").toLowerCase();
  return allowedHostnames.length > 0 && allowedHostnames.includes(host);
}

/** Constant-time string comparison (for shared secrets / verify tokens). */
export function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  // compare over the longer length so timing doesn't reveal the prefix length
  const len = Math.max(ea.length, eb.length);
  let r = ea.length ^ eb.length;
  for (let i = 0; i < len; i++) r |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return r === 0;
}

/**
 * Reads a body stream up to `maxBytes`, aborting as soon as the limit is
 * exceeded (does not trust Content-Length). Returns null when too large.
 */
export async function readStreamCapped(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<string | null> {
  if (!body) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder().decode(all);
}
