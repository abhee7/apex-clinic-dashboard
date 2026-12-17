// CORS helpers (pure; no Deno APIs). Origins are an exact-match allow-list
// from the ALLOWED_ORIGINS secret (comma-separated, e.g.
// "https://abhee7.github.io,http://localhost:8080"). Unknown origins get no
// Access-Control-Allow-Origin header, so browsers block the response.

export function parseAllowedOrigins(value: string | undefined | null): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter((s) => /^https?:\/\/[^/\s]+$/.test(s));
}

export function isAllowedOrigin(origin: string | null, allowed: string[]): boolean {
  return !!origin && allowed.includes(origin);
}

export function corsHeaders(
  origin: string | null,
  allowed: string[],
  opts: { methods: string; headers: string },
): Record<string, string> {
  const h: Record<string, string> = { Vary: "Origin" };
  if (isAllowedOrigin(origin, allowed)) {
    h["Access-Control-Allow-Origin"] = origin as string;
    h["Access-Control-Allow-Methods"] = opts.methods;
    h["Access-Control-Allow-Headers"] = opts.headers;
    h["Access-Control-Max-Age"] = "86400";
  }
  return h;
}

/** True when `url` starts with one of the allowed origins (used for invite redirect URLs). */
export function isAllowedRedirect(url: string, allowed: string[]): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") return false;
    return allowed.includes(u.origin);
  } catch {
    return false;
  }
}
