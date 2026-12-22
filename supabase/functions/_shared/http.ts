// Small HTTP helpers shared by the Edge Functions (Deno runtime).
import { readStreamCapped } from "./net.ts";

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

export function env(name: string): string | undefined {
  const v = Deno.env.get(name);
  return v && v.trim() !== "" ? v.trim() : undefined;
}

export function requireEnv(name: string): string {
  const v = env(name);
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

/** Reads the raw body with a streaming byte cap (Content-Length is not trusted). */
export async function readTextCapped(req: Request, maxBytes: number): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(len) && len > maxBytes) return { ok: false, status: 413, error: "Request too large" };
  const text = await readStreamCapped(req.body, maxBytes);
  if (text === null) return { ok: false, status: 413, error: "Request too large" };
  return { ok: true, text };
}

/** Reads a JSON body with a streaming size cap. */
export async function readJson(req: Request, maxBytes: number): Promise<{ ok: true; value: unknown } | { ok: false; status: number; error: string }> {
  const raw = await readTextCapped(req, maxBytes);
  if (!raw.ok) return raw;
  try {
    return { ok: true, value: JSON.parse(raw.text) };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON" };
  }
}

export function isJsonContentType(req: Request): boolean {
  return (req.headers.get("content-type") ?? "").toLowerCase().split(";")[0].trim() === "application/json";
}
