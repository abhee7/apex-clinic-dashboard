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
  | "no_access" // signed in but no staff row (not invited properly)
  | "inactive" // staff row deactivated
  | "ready";

interface AuthApi {
  status: AuthStatus;
  session: Session | null;
  user: User | null;
  staff: StaffProfile | null;
  role: StaffRole | undefined;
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

async function loadIdleMinutes(): Promise<number> {
  if (!supabase) return DEFAULT_IDLE_MINUTES;
  const { data } = await supabase.from("clinic_settings").select("idle_timeout_minutes").limit(1).maybeSingle();
  const m = Number(data?.idle_timeout_minutes);
  // Same bounds as the database check (5 minutes to 4 hours).
  return Number.isFinite(m) && m >= 5 && m <= 240 ? m : DEFAULT_IDLE_MINUTES;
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
 * (see supabase/README.md → email templates). Verify once, then clean the URL.
 */
async function consumeEmailLink(): Promise<"set_password" | null> {
  if (!supabase) return null;
  const params = new URLSearchParams(location.search);
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  if (!tokenHash || !type) return null;
  const clean = () => history.replaceState(null, "", `${location.pathname}${location.hash || "#/"}`);
  if (type !== "invite" && type !== "recovery" && type !== "magiclink" && type !== "email") {
    clean();
    return null;
  }
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  clean();
  if (error) throw new Error("This link has expired or was already used. Ask your administrator for a new invite, or use “Forgot password”.");
  return type === "invite" || type === "recovery" ? "set_password" : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(supabaseConfigured ? "loading" : "not_configured");
  const [session, setSession] = useState<Session | null>(null);
  const [staff, setStaff] = useState<StaffProfile | null>(null);
  const [signOutReason, setSignOutReason] = useState<string | null>(null);
  const mustSetPassword = useRef(false);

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
    if (!s) {
      setStaff(null);
      setStatus("signed_out");
      return;
    }
    if (mustSetPassword.current) {
      setStatus("set_password");
      return;
    }
    try {
      const p = await loadProfile(s.user.id);
      setStaff(p);
      setStatus(!p ? "no_access" : !p.is_active ? "inactive" : "ready");
    } catch {
      setStaff(null);
      setStatus("no_access");
    }
  }, []);

  // Boot: consume an invite/recovery link if present, then restore the session and listen for changes.
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    (async () => {
      try {
        if ((await consumeEmailLink()) === "set_password") mustSetPassword.current = true;
      } catch (e) {
        setSignOutReason(errorMessage(e));
      }
      const { data } = await supabase.auth.getSession();
      if (alive) await applySession(data.session);
    })();
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "PASSWORD_RECOVERY") mustSetPassword.current = true;
      if (event === "INITIAL_SESSION") return; // handled by getSession above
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
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (!error) return null;
    if (/invalid login credentials/i.test(error.message)) return "Email or password is incorrect.";
    if (/email not confirmed/i.test(error.message)) return "Please accept your invitation email first.";
    if (/banned|user is banned/i.test(error.message)) return "This account has been deactivated. Contact the clinic administrator.";
    return errorMessage(error);
  }, []);

  const signOut = useCallback(async (reason?: string) => {
    mustSetPassword.current = false;
    setSignOutReason(reason ?? null);
    if (supabase) await supabase.auth.signOut({ scope: "local" });
    setSession(null);
    setStaff(null);
    setStatus(supabaseConfigured ? "signed_out" : "not_configured");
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

  // Idle sign-out for shared front-desk computers; the limit comes from clinic settings.
  const [idleMinutes, setIdleMinutes] = useState(DEFAULT_IDLE_MINUTES);
  useEffect(() => {
    if (status !== "ready") return;
    let alive = true;
    loadIdleMinutes()
      .then((m) => alive && setIdleMinutes(m))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [status]);
  useEffect(() => {
    if (status !== "ready") return;
    let last = Date.now();
    const bump = () => (last = Date.now());
    const events = ["mousemove", "mousedown", "keydown", "touchstart", "scroll", "visibilitychange"] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = window.setInterval(() => {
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
      role: staff?.is_active ? staff.role : undefined,
      signIn,
      signOut,
      requestPasswordReset,
      setPassword,
      signOutReason,
      refreshProfile,
    }),
    [status, session, staff, signIn, signOut, requestPasswordReset, setPassword, signOutReason, refreshProfile],
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

/** Gate for the signed-in app; sends everyone else to the right screen. */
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
