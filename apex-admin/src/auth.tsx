import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import type { Session, User } from "@supabase/supabase-js";
import { supabase, supabaseConfigured, errorMessage } from "@/lib/supabase";
import { canOpen, type Area, type StaffRole } from "@/lib/permissions";

/*
 * Real authentication (Supabase Auth). Staff accounts are invite-only (public sign-up is disabled
 * in the Supabase project). A signed-in user must also have an active row in `staff`, which carries
 * their role; RLS uses the same row, so the role shown here is the role the database enforces.
 *
 * Hardening:
 *  - idle sign-out survives reloads: the last activity time is kept in localStorage and a stale
 *    session is signed out locally at start-up before it is restored;
 *  - only invite/recovery email links are accepted, and "must choose a password" survives a reload
 *    (sessionStorage) so an invite can't be used to skip setting a password;
 *  - owner/admin/dermatologist accounts must pass TOTP MFA (aal2) while the clinic requires it;
 *    anyone who has a verified authenticator is always challenged for it;
 *  - API auth failures (expired JWT, deactivated account) re-check the session/profile.
 */

export interface StaffProfile {
  id: string;
  full_name: string;
  email: string | null;
  role: StaffRole;
  is_active: boolean;
  registration_no: string | null;
}

export type AuthStatus =
  | "not_configured" // VITE_SUPABASE_* missing
  | "loading"
  | "signed_out"
  | "set_password" // arrived from an invite/recovery link: must choose a password
  | "mfa_required" // signed in with a password only (aal1) but a second factor is required
  | "no_access" // signed in but no staff row (not invited properly)
  | "inactive" // staff row deactivated
  | "error" // the profile could not be loaded (network or server problem): offer a retry
  | "ready";

export type MfaMode = "enroll" | "challenge";

interface AuthApi {
  status: AuthStatus;
  session: Session | null;
  user: User | null;
  staff: StaffProfile | null;
  role: StaffRole | undefined;
  /** When status is mfa_required: enrol a first authenticator, or verify an existing one. */
  mfaMode: MfaMode | null;
  /** When status is error: what went wrong. */
  loadError: string | null;
  signIn(email: string, password: string): Promise<string | null>; // returns error message or null
  signOut(reason?: string): Promise<void>;
  requestPasswordReset(email: string): Promise<string | null>;
  setPassword(password: string): Promise<string | null>;
  /** Set when the last sign-out was automatic (idle timeout) so the login page can explain it. */
  signOutReason: string | null;
  refreshProfile(): Promise<void>;
}

const AuthCtx = createContext<AuthApi | null>(null);

/** Default idle sign-out; the clinic can change it in Settings (clinic_settings.idle_timeout_minutes). */
const DEFAULT_IDLE_MINUTES = 30;
/** Roles that must use a second factor while clinic_settings.require_mfa is on. */
export const MFA_ROLES: readonly StaffRole[] = ["owner", "admin", "dermatologist"];

const LAST_ACTIVE_KEY = "apex.auth.lastActive";
const IDLE_MINUTES_KEY = "apex.auth.idleMinutes";
const MUST_SET_PASSWORD_KEY = "apex.auth.mustSetPassword";

/* ------------------------------------------------------------------ storage helpers (never throw) */

function readNumber(storage: Storage, key: string): number | null {
  try {
    const v = Number(storage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}
function writeItem(storage: Storage, key: string, value: string | null) {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    /* private mode / quota: the in-memory checks still apply */
  }
}
const markActive = () => writeItem(localStorage, LAST_ACTIVE_KEY, String(Date.now()));
const storedIdleMinutes = () => {
  const m = readNumber(localStorage, IDLE_MINUTES_KEY);
  return m && m >= 5 && m <= 240 ? m : DEFAULT_IDLE_MINUTES;
};
const setMustSetPasswordFlag = (on: boolean) => writeItem(sessionStorage, MUST_SET_PASSWORD_KEY, on ? "1" : null);
const mustSetPasswordFlag = () => {
  try {
    return sessionStorage.getItem(MUST_SET_PASSWORD_KEY) === "1";
  } catch {
    return false;
  }
};

/* ------------------------------------------------------------------ error classification */

export function isNetworkError(e: unknown): boolean {
  const msg = (e as { message?: string } | null)?.message ?? (typeof e === "string" ? e : "");
  return /Failed to fetch|NetworkError|Load failed|fetch failed|network request failed|ERR_NETWORK|timed? ?out/i.test(msg);
}
function isJwtError(e: unknown): boolean {
  const x = e as { code?: string; message?: string; status?: number } | null;
  if (!x) return false;
  return x.status === 401 || /^PGRST30[0-3]$/.test(x.code ?? "") || /JWT|invalid claim|token (is )?expired/i.test(x.message ?? "");
}
function isPermissionError(e: unknown): boolean {
  const x = e as { code?: string; message?: string } | null;
  return !!x && (x.code === "42501" || /row-level security|permission denied/i.test(x.message ?? ""));
}

/* API errors reported by the query/mutation caches (see App.tsx) reach the provider through this. */
let apiErrorListener: ((e: unknown) => void) | null = null;
export function reportApiError(e: unknown) {
  apiErrorListener?.(e);
}

/* ------------------------------------------------------------------ data */

async function loadIdleMinutes(): Promise<number> {
  if (!supabase) return DEFAULT_IDLE_MINUTES;
  const { data } = await supabase.from("clinic_settings").select("idle_timeout_minutes").limit(1).maybeSingle();
  const m = Number(data?.idle_timeout_minutes);
  // Same bounds as the database check (5 minutes to 4 hours).
  return Number.isFinite(m) && m >= 5 && m <= 240 ? m : DEFAULT_IDLE_MINUTES;
}

/** clinic_settings.require_mfa (defaults to required when the row can't be read at aal1). */
async function loadRequireMfa(): Promise<boolean> {
  if (!supabase) return true;
  const { data, error } = await supabase.from("clinic_settings").select("*").limit(1).maybeSingle();
  if (error || !data) return true;
  const v = (data as Record<string, unknown>).require_mfa;
  return v !== false;
}

/** Public URL of this app, used in invite/recovery emails (works on GitHub Pages sub-paths). */
export function appBaseUrl() {
  return `${location.origin}${location.pathname}`;
}

async function loadProfile(userId: string): Promise<StaffProfile | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("staff")
    .select("id, full_name, email, role, is_active, registration_no")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return (data as StaffProfile | null) ?? null;
}

/**
 * Invite and password-recovery emails link to `<app>/?token_hash=…&type=invite|recovery`
 * (see supabase/README.md → email templates). Only those two link types are accepted.
 * Verify once, then clean the URL.
 */
async function consumeEmailLink(): Promise<"set_password" | null> {
  if (!supabase) return null;
  const params = new URLSearchParams(location.search);
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  if (!tokenHash && !type) return null;
  const clean = () => history.replaceState(null, "", `${location.pathname}${location.hash || "#/"}`);
  if (!tokenHash || (type !== "invite" && type !== "recovery")) {
    clean();
    return null;
  }
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  clean();
  if (error) throw new Error("This link has expired or was already used. Ask your administrator for a new invite, or use “Forgot password”.");
  markActive(); // a fresh session from the link: not idle
  return "set_password";
}

/* ------------------------------------------------------------------ provider */

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(supabaseConfigured ? "loading" : "not_configured");
  const [session, setSession] = useState<Session | null>(null);
  const [staff, setStaff] = useState<StaffProfile | null>(null);
  const [mfaMode, setMfaMode] = useState<MfaMode | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [signOutReason, setSignOutReason] = useState<string | null>(null);
  const mustSetPassword = useRef(mustSetPasswordFlag());

  // Shared front-desk computers: never show one user's cached rows (patients, clinical, money) to
  // the next person. Drop the whole query cache whenever the signed-in user changes or signs out.
  const qc = useQueryClient();
  const lastUserId = useRef<string | null | undefined>(undefined);
  const userId = session?.user.id ?? null;
  useEffect(() => {
    if (lastUserId.current !== undefined && lastUserId.current !== userId) qc.clear();
    lastUserId.current = userId;
  }, [userId, qc]);

  const applySession = useCallback(async (s: Session | null) => {
    setSession(s);
    setLoadError(null);
    if (!s) {
      setStaff(null);
      setMfaMode(null);
      setStatus("signed_out");
      return;
    }
    if (mustSetPassword.current) {
      setStatus("set_password");
      return;
    }
    if (!supabase) return;

    // Anyone with a verified authenticator must use it before reaching any data.
    const aal = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    const current = aal.data?.currentLevel ?? "aal1";
    if (!aal.error && current === "aal1" && aal.data?.nextLevel === "aal2") {
      setMfaMode("challenge");
      setStatus("mfa_required");
      return;
    }

    let p: StaffProfile | null;
    try {
      p = await loadProfile(s.user.id);
    } catch (e) {
      setStaff(null);
      setLoadError(isNetworkError(e) ? "Can't reach the server. Check your internet connection and try again." : errorMessage(e));
      setStatus("error");
      return;
    }
    setStaff(p);
    if (!p) return setStatus("no_access");
    if (!p.is_active) return setStatus("inactive");

    if (MFA_ROLES.includes(p.role) && current !== "aal2" && (await loadRequireMfa())) {
      setMfaMode("enroll");
      setStatus("mfa_required");
      return;
    }
    setMfaMode(null);
    setStatus("ready");
  }, []);

  const signOut = useCallback(async (reason?: string) => {
    mustSetPassword.current = false;
    setMustSetPasswordFlag(false);
    writeItem(localStorage, LAST_ACTIVE_KEY, null);
    setSignOutReason(reason ?? null);
    if (supabase) await supabase.auth.signOut({ scope: "local" });
    setSession(null);
    setStaff(null);
    setMfaMode(null);
    setStatus(supabaseConfigured ? "signed_out" : "not_configured");
  }, []);

  // Boot: consume an invite/recovery link if present, sign out a session that went idle while the
  // app was closed, then restore the session and listen for changes.
  useEffect(() => {
    if (!supabase) return;
    const sb = supabase;
    let alive = true;
    (async () => {
      try {
        if ((await consumeEmailLink()) === "set_password") {
          mustSetPassword.current = true;
          setMustSetPasswordFlag(true);
        }
      } catch (e) {
        setSignOutReason(errorMessage(e));
      }
      const { data } = await sb.auth.getSession();
      if (data.session) {
        const last = readNumber(localStorage, LAST_ACTIVE_KEY);
        const limit = storedIdleMinutes();
        if (last === null || Date.now() - last > limit * 60_000) {
          mustSetPassword.current = false;
          setMustSetPasswordFlag(false);
          await sb.auth.signOut({ scope: "local" });
          if (alive) {
            setSignOutReason(last === null ? null : `You were signed out after ${limit} minutes of inactivity.`);
            await applySession(null);
          }
          return;
        }
      }
      if (alive) await applySession(data.session);
    })();
    const { data: sub } = sb.auth.onAuthStateChange((event, s) => {
      if (event === "PASSWORD_RECOVERY") {
        mustSetPassword.current = true;
        setMustSetPasswordFlag(true);
      }
      if (event === "INITIAL_SESSION") return; // handled by getSession above
      // An hourly token refresh changes nothing about the user: don't re-run the checks (a network
      // blip there must not throw people out of their work).
      if (event === "TOKEN_REFRESHED" && s) return void setSession(s);
      // Defer: calling supabase inside this callback can deadlock the auth lock.
      setTimeout(() => alive && applySession(s), 0);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [applySession]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) return "Supabase is not configured.";
    setSignOutReason(null);
    markActive();
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (!error) return null;
    if (/invalid login credentials/i.test(error.message)) return "Email or password is incorrect.";
    if (/email not confirmed/i.test(error.message)) return "Please accept your invitation email first.";
    if (/banned|user is banned/i.test(error.message)) return "This account has been deactivated. Contact the clinic administrator.";
    return errorMessage(error);
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    if (!supabase) return "Supabase is not configured.";
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: appBaseUrl() });
    // Don't reveal whether an account exists: report only transport errors.
    return error && /fetch|network|rate/i.test(error.message) ? errorMessage(error) : null;
  }, []);

  const setPassword = useCallback(
    async (password: string) => {
      if (!supabase) return "Supabase is not configured.";
      const { error } = await supabase.auth.updateUser({ password });
      if (error) return /weak|short|length/i.test(error.message) ? "Choose a stronger password (at least 10 characters)." : errorMessage(error);
      mustSetPassword.current = false;
      setMustSetPasswordFlag(false);
      const { data } = await supabase.auth.getSession();
      await applySession(data.session);
      return null;
    },
    [applySession],
  );

  const refreshProfile = useCallback(async () => {
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    await applySession(data.session);
  }, [applySession]);

  // API failures: an expired/invalid JWT refreshes the session (or signs out); a permission error
  // re-checks the profile at most every 30 s, so a deactivated account is signed out promptly.
  const lastPermCheck = useRef(0);
  useEffect(() => {
    if (!supabase) return;
    const sb = supabase;
    apiErrorListener = (e) => {
      if (isJwtError(e)) {
        void sb.auth.refreshSession().then(({ data, error }) => {
          if (error || !data.session) void signOut("Your session has expired. Please sign in again.");
        });
        return;
      }
      if (isPermissionError(e) && Date.now() - lastPermCheck.current > 30_000) {
        lastPermCheck.current = Date.now();
        void sb.auth.getSession().then(async ({ data }) => {
          const uid = data.session?.user.id;
          if (!uid) return void signOut("Your session has ended. Please sign in again.");
          try {
            const p = await loadProfile(uid);
            if (!p || !p.is_active) {
              setStaff(p);
              setStatus(p ? "inactive" : "no_access");
            }
          } catch {
            /* network problem: leave the session alone */
          }
        });
      }
    };
    return () => {
      apiErrorListener = null;
    };
  }, [signOut]);

  // Idle sign-out for shared front-desk computers; the limit comes from clinic settings.
  const [idleMinutes, setIdleMinutes] = useState(storedIdleMinutes);
  useEffect(() => {
    if (status !== "ready") return;
    let alive = true;
    loadIdleMinutes()
      .then((m) => {
        if (!alive) return;
        setIdleMinutes(m);
        writeItem(localStorage, IDLE_MINUTES_KEY, String(m));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [status]);
  useEffect(() => {
    if (status !== "ready" && status !== "mfa_required" && status !== "set_password") return;
    markActive();
    let lastWrite = Date.now();
    const bump = () => {
      const now = Date.now();
      if (now - lastWrite > 15_000) {
        lastWrite = now;
        markActive();
      }
    };
    // Real interaction only (a tab merely becoming visible is not activity).
    const events = ["mousemove", "mousedown", "keydown", "touchstart", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = window.setInterval(() => {
      // Activity in another tab of the app counts too (shared localStorage).
      const last = Math.max(lastWrite, readNumber(localStorage, LAST_ACTIVE_KEY) ?? 0);
      if (Date.now() - last > idleMinutes * 60_000) void signOut(`You were signed out after ${idleMinutes} minutes of inactivity.`);
    }, 30_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      window.clearInterval(t);
    };
  }, [status, signOut, idleMinutes]);

  const value = useMemo<AuthApi>(
    () => ({
      status,
      session,
      user: session?.user ?? null,
      staff,
      role: status === "ready" && staff?.is_active ? staff.role : undefined,
      mfaMode,
      loadError,
      signIn,
      signOut,
      requestPasswordReset,
      setPassword,
      signOutReason,
      refreshProfile,
    }),
    [status, session, staff, mfaMode, loadError, signIn, signOut, requestPasswordReset, setPassword, signOutReason, refreshProfile],
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

/** Gate for the signed-in app; sends everyone else (incl. MFA and password set-up) to /login. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading") return <FullScreenSpinner />;
  if (status !== "ready") return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

/** Per-area gate inside the app (the database enforces the same rule). */
export function RequireArea({ area, children }: { area: Area; children: ReactNode }) {
  const { role } = useAuth();
  if (!canOpen(role, area)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function FullScreenSpinner() {
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" aria-label="Loading" />
    </div>
  );
}
