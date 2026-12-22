import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, Plus, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { MFA_ROLES, useAuth } from "@/auth";
import { db, errorMessage } from "@/lib/supabase";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input, Modal, Skeleton, useToast } from "@/components/ui";
import { formatDateTimeIST } from "@/pages/staff/staffUtils";

/*
 * TOTP two-factor authentication (Supabase Auth MFA). Owner, admin and dermatologist accounts must
 * reach assurance level aal2 while clinic_settings.require_mfa is on; the database enforces it too.
 */

const CODE_RE = /^\d{6}$/;
const cleanCode = (v: string) => v.replace(/\D/g, "").slice(0, 6);

function mfaError(e: unknown) {
  const msg = (e as { message?: string } | null)?.message ?? "";
  if (/invalid (totp )?code|code.*(invalid|expired)|verification failed/i.test(msg)) return "That code didn't match. Check the time on your phone and try the newest code.";
  if (/rate|too many/i.test(msg)) return "Too many attempts. Wait a minute and try again.";
  return errorMessage(e);
}

/* ------------------------------------------------------------------ code input */

function CodeField({ value, onChange, error, autoFocus = true }: { value: string; onChange: (v: string) => void; error?: string | null; autoFocus?: boolean }) {
  return (
    <Field label="6-digit code" error={error ?? undefined}>
      {(id) => (
        <Input
          id={id}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          icon={KeyRound}
          className="tabular tracking-[0.3em]"
          value={value}
          invalid={!!error}
          onChange={(e) => onChange(cleanCode(e.target.value))}
          data-autofocus={autoFocus ? true : undefined}
          autoFocus={autoFocus}
        />
      )}
    </Field>
  );
}

/* ------------------------------------------------------------------ enrolment */

interface Enrolment {
  factorId: string;
  qr: string;
  secret: string;
}

/** Enrol a new authenticator app: QR code + manual secret, then verify one code. */
export function MfaEnrollPanel({ onDone, onCancel, cancelLabel = "Cancel" }: { onDone: () => void; onCancel?: () => void; cancelLabel?: string }) {
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [starting, setStarting] = useState(true);
  const [startError, setStartError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [copied, setCopied] = useState(false);

  const start = useCallback(async () => {
    setStarting(true);
    setStartError(null);
    try {
      const mfa = db().auth.mfa;
      // Remove a half-finished set-up from an earlier attempt (unverified factors only).
      const list = await mfa.listFactors();
      for (const f of list.data?.all ?? []) {
        if (f.factor_type === "totp" && f.status !== "verified") await mfa.unenroll({ factorId: f.id });
      }
      const { data, error: e } = await mfa.enroll({
        factorType: "totp",
        issuer: "APEX Clinic",
        friendlyName: `Authenticator ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
      });
      if (e) throw e;
      setEnrolment({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    } catch (e) {
      setStartError(mfaError(e));
    } finally {
      setStarting(false);
    }
  }, []);

  useEffect(() => {
    void start();
  }, [start]);

  const verify = async () => {
    if (!enrolment) return;
    if (!CODE_RE.test(code)) return setError("Enter the 6-digit code from your authenticator app.");
    setVerifying(true);
    setError(null);
    const { error: e } = await db().auth.mfa.challengeAndVerify({ factorId: enrolment.factorId, code });
    setVerifying(false);
    if (e) return setError(mfaError(e));
    onDone();
  };

  if (starting) return <Skeleton className="h-56 w-full" />;
  if (startError || !enrolment)
    return (
      <div className="space-y-3">
        <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2.5 text-[13px] text-rose-700 ring-1 ring-rose-100">
          {startError ?? "Could not start the set-up."}
        </p>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => void start()}>
            Try again
          </Button>
          {onCancel && (
            <Button variant="ghost" onClick={onCancel}>
              {cancelLabel}
            </Button>
          )}
        </div>
      </div>
    );

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void verify();
      }}
      className="space-y-4"
    >
      <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-ink-600">
        <li>Open an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…).</li>
        <li>Scan this QR code, or enter the key manually.</li>
        <li>Type the 6-digit code it shows.</li>
      </ol>
      <div className="flex flex-col items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-line sm:flex-row sm:items-start">
        <img src={enrolment.qr} alt="QR code for your authenticator app" width={168} height={168} className="h-[168px] w-[168px] shrink-0" />
        <div className="min-w-0 text-[12.5px] text-ink-500">
          <p>Can't scan? Enter this key:</p>
          <p className="mt-1 break-all font-mono text-[13px] text-ink-900 select-all">{enrolment.secret}</p>
          <Button
            variant="ghost"
            size="sm"
            icon={Copy}
            className="mt-1 -ml-2"
            onClick={() =>
              void navigator.clipboard
                ?.writeText(enrolment.secret)
                .then(() => setCopied(true))
                .catch(() => undefined)
            }
          >
            {copied ? "Copied" : "Copy key"}
          </Button>
        </div>
      </div>
      <CodeField value={code} onChange={setCode} error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon={ShieldCheck} loading={verifying}>
          Verify and turn on
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel} disabled={verifying}>
            {cancelLabel}
          </Button>
        )}
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ challenge */

async function firstVerifiedTotp() {
  const { data, error } = await db().auth.mfa.listFactors();
  if (error) throw error;
  return (data?.totp ?? []).find((f) => f.status === "verified") ?? null;
}

/** Verify a code from an already-enrolled authenticator (raises the session to aal2). */
export function MfaChallengeForm({ onDone, onCancel, cancelLabel = "Cancel", submitLabel = "Verify" }: { onDone: () => void; onCancel?: () => void; cancelLabel?: string; submitLabel?: string }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const verify = async () => {
    if (!CODE_RE.test(code)) return setError("Enter the 6-digit code from your authenticator app.");
    setBusy(true);
    setError(null);
    try {
      const factor = await firstVerifiedTotp();
      if (!factor) throw new Error("No authenticator is set up for this account. Ask an administrator for help.");
      const { error: e } = await db().auth.mfa.challengeAndVerify({ factorId: factor.id, code });
      if (e) throw e;
      onDone();
    } catch (e) {
      setError(mfaError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void verify();
      }}
      className="space-y-4"
    >
      <CodeField value={code} onChange={setCode} error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon={ShieldCheck} loading={busy}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
        )}
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ sign-in step */

/** Shown on the login page while auth status is "mfa_required". */
export function MfaSignInStep() {
  const { mfaMode, user, signOut, refreshProfile } = useAuth();
  const done = () => void refreshProfile();
  return (
    <div>
      <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
        <Smartphone size={20} />
      </span>
      <h2 className="mt-5 font-display text-[28px] font-[500] tracking-[-0.02em] text-ink-950">
        {mfaMode === "enroll" ? "Set up two-step sign-in" : "Two-step verification"}
      </h2>
      <p className="mt-2 mb-6 text-[14px] leading-relaxed text-ink-500">
        {mfaMode === "enroll" ? (
          <>The clinic requires a second step for accounts that can see clinical or administrative data{user?.email ? <> (<b className="font-medium text-ink-800">{user.email}</b>)</> : null}. It takes a minute.</>
        ) : (
          <>Enter the code from your authenticator app{user?.email ? <> for <b className="font-medium text-ink-800">{user.email}</b></> : null}.</>
        )}
      </p>
      {mfaMode === "enroll" ? (
        <MfaEnrollPanel onDone={done} onCancel={() => void signOut()} cancelLabel="Sign out" />
      ) : (
        <MfaChallengeForm onDone={done} onCancel={() => void signOut()} cancelLabel="Sign out" />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ settings: my authenticators */

function useFactors() {
  return useQuery({
    queryKey: ["auth", "mfa-factors"],
    queryFn: async () => {
      const { data, error } = await db().auth.mfa.listFactors();
      if (error) throw error;
      return (data?.all ?? []).filter((f) => f.factor_type === "totp" && f.status === "verified");
    },
  });
}

export function MfaSettingsCard() {
  const toast = useToast();
  const qc = useQueryClient();
  const { role } = useAuth();
  const factors = useFactors();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const list = factors.data ?? [];
  const required = !!role && MFA_ROLES.includes(role);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["auth", "mfa-factors"] });

  return (
    <Card>
      <CardHeader
        title="Two-step sign-in"
        subtitle={
          required
            ? "Required for your role while the clinic setting is on: a code from an authenticator app after your password."
            : "Optional extra protection: a code from an authenticator app after your password."
        }
        icon={ShieldCheck}
        action={
          <Button variant="secondary" size="sm" icon={Plus} onClick={() => setAdding(true)}>
            Add authenticator
          </Button>
        }
      />
      <CardBody>
        {factors.isLoading ? (
          <Skeleton className="h-10 w-full" />
        ) : factors.isError ? (
          <p className="text-[13px] text-rose-600">{errorMessage(factors.error)}</p>
        ) : list.length === 0 ? (
          <p className="text-[13px] text-ink-500">No authenticator app is set up yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {list.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-medium text-ink-900">{f.friendly_name || "Authenticator app"}</p>
                  <p className="text-[12px] text-ink-500">Added {formatDateTimeIST(f.created_at)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="sage" size="sm">
                    Active
                  </Badge>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    icon={Trash2}
                    aria-label="Remove authenticator"
                    disabled={required && list.length === 1}
                    title={required && list.length === 1 ? "Add another authenticator before removing your only one" : "Remove"}
                    onClick={() => setRemoving({ id: f.id, name: f.friendly_name || "Authenticator app" })}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardBody>

      <Modal open={adding} onClose={() => setAdding(false)} title="Add an authenticator app" size="sm">
        {adding && (
          <MfaEnrollPanel
            onDone={() => {
              setAdding(false);
              refresh();
              toast({ title: "Authenticator added", description: "You'll be asked for a code when you sign in." });
            }}
            onCancel={() => setAdding(false)}
          />
        )}
      </Modal>

      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Remove “${removing?.name ?? ""}”?`}
        description="Confirm with a current code from one of your authenticators. Codes from the removed app will stop working."
        size="sm"
      >
        {removing && (
          <MfaChallengeForm
            submitLabel="Verify and remove"
            onCancel={() => setRemoving(null)}
            onDone={async () => {
              const { error } = await db().auth.mfa.unenroll({ factorId: removing.id });
              if (error) {
                toast({ tone: "error", title: mfaError(error) });
                return;
              }
              setRemoving(null);
              refresh();
              toast({ title: "Authenticator removed" });
            }}
          />
        )}
      </Modal>
    </Card>
  );
}
