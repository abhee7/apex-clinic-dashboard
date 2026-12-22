import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion } from "framer-motion";
import { AlertCircle, ArrowLeft, ArrowRight, CalendarCheck2, CheckCircle2, FileText, KeyRound, Lock, Mail, RefreshCw, ShieldCheck, Stethoscope, UserX, WifiOff } from "lucide-react";
import { useAuth } from "@/auth";
import { MfaSignInStep } from "@/features/auth/Mfa";
import { Button, Field, Input } from "@/components/ui";
import { LogoLockup, LogoMark } from "@/components/layout/Logo";

/* ------------------------------------------------------------------ schemas */
const signInSchema = z.object({
  email: z.string().trim().min(1, "Enter your email").email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});
const resetSchema = z.object({ email: z.string().trim().min(1, "Enter your email").email("Enter a valid email address") });
const passwordSchema = z
  .object({
    password: z
      .string()
      .min(10, "Use at least 10 characters")
      .regex(/[A-Za-z]/, "Include at least one letter")
      .regex(/\d/, "Include at least one number"),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { message: "Passwords don't match", path: ["confirm"] });

type Mode = "sign_in" | "reset" | "reset_sent";

/* ------------------------------------------------------------------ page */
export default function Login() {
  const auth = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || "/";

  if (auth.status === "ready") return <Navigate to={from} replace />;

  return (
    <div className="grid min-h-dvh bg-canvas lg:grid-cols-[1.05fr_1fr]">
      <BrandPanel />
      <div className="flex items-center justify-center p-6 sm:p-10">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} className="w-full max-w-[400px]">
          <div className="mb-10 lg:hidden">
            <LogoMark size={40} />
          </div>
          {auth.status === "loading" ? (
            <div className="grid place-items-center py-24">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" aria-label="Loading" />
            </div>
          ) : auth.status === "set_password" ? (
            <SetPasswordForm />
          ) : auth.status === "mfa_required" ? (
            <MfaSignInStep />
          ) : auth.status === "error" ? (
            <LoadFailed />
          ) : auth.status === "no_access" || auth.status === "inactive" ? (
            <NoAccess inactive={auth.status === "inactive"} />
          ) : (
            <SignInFlow />
          )}
        </motion.div>
      </div>
    </div>
  );
}

function SignInFlow() {
  const { signIn, requestPasswordReset, signOutReason } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || "/";
  const [mode, setMode] = useState<Mode>("sign_in");
  const [error, setError] = useState<string | null>(null);
  const [resetEmail, setResetEmail] = useState("");

  const signInForm = useForm<z.infer<typeof signInSchema>>({ resolver: zodResolver(signInSchema), defaultValues: { email: "", password: "" } });
  const resetForm = useForm<z.infer<typeof resetSchema>>({ resolver: zodResolver(resetSchema), defaultValues: { email: "" } });

  if (mode === "reset_sent") {
    return (
      <div>
        <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
          <Mail size={20} />
        </span>
        <h2 className="mt-5 font-display text-[28px] font-[500] tracking-[-0.02em] text-ink-950">Check your email</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-500">
          If an account exists for <b className="font-medium text-ink-800">{resetEmail}</b>, we've sent a link to choose a new password. It expires in one hour.
        </p>
        <Button variant="secondary" className="mt-8" icon={ArrowLeft} onClick={() => setMode("sign_in")}>Back to sign in</Button>
      </div>
    );
  }

  if (mode === "reset") {
    return (
      <form
        noValidate
        onSubmit={resetForm.handleSubmit(async (v) => {
          setError(null);
          const err = await requestPasswordReset(v.email);
          if (err) return setError(err);
          setResetEmail(v.email);
          setMode("reset_sent");
        })}
      >
        <h2 className="font-display text-[28px] font-[500] tracking-[-0.02em] text-ink-950">Reset your password</h2>
        <p className="mt-2 text-[14px] text-ink-500">Enter your work email and we'll send you a reset link.</p>
        <div className="mt-8 space-y-4">
          <Field label="Email" error={resetForm.formState.errors.email?.message}>
            {(id) => <Input id={id} type="email" autoComplete="email" icon={Mail} invalid={!!resetForm.formState.errors.email} {...resetForm.register("email")} />}
          </Field>
          {error && <ErrorNote text={error} />}
          <Button type="submit" variant="primary" size="lg" className="w-full justify-center" loading={resetForm.formState.isSubmitting}>
            Send reset link
          </Button>
          <Button variant="ghost" className="w-full justify-center" icon={ArrowLeft} onClick={() => setMode("sign_in")}>Back to sign in</Button>
        </div>
      </form>
    );
  }

  return (
    <form
      noValidate
      onSubmit={signInForm.handleSubmit(async (v) => {
        setError(null);
        const err = await signIn(v.email, v.password);
        if (err) return setError(err);
        navigate(from, { replace: true });
      })}
    >
      <h2 className="font-display text-[30px] font-[500] tracking-[-0.02em] text-ink-950">Welcome back</h2>
      <p className="mt-2 text-[14px] text-ink-500">Sign in to the APEX Speciality Clinic workspace.</p>
      {signOutReason && <div className="mt-6"><InfoNote text={signOutReason} /></div>}
      <div className="mt-8 space-y-4">
        <Field label="Email" error={signInForm.formState.errors.email?.message}>
          {(id) => <Input id={id} type="email" autoComplete="username" icon={Mail} invalid={!!signInForm.formState.errors.email} {...signInForm.register("email")} />}
        </Field>
        <Field label="Password" error={signInForm.formState.errors.password?.message}>
          {(id) => <Input id={id} type="password" autoComplete="current-password" icon={Lock} invalid={!!signInForm.formState.errors.password} {...signInForm.register("password")} />}
        </Field>
        {error && <ErrorNote text={error} />}
        <Button type="submit" variant="primary" size="lg" className="w-full justify-center" iconRight={ArrowRight} loading={signInForm.formState.isSubmitting}>
          Sign in
        </Button>
        <button type="button" onClick={() => { setError(null); setMode("reset"); }} className="text-[13px] font-medium text-brand-700 hover:text-brand-800">
          Forgot password?
        </button>
      </div>
      <p className="mt-10 flex items-start gap-2.5 border-t border-line pt-6 text-[12.5px] leading-relaxed text-ink-500">
        <ShieldCheck size={15} className="mt-0.5 shrink-0 text-brand-600" />
        Access is by invitation from the clinic administrator. For patient privacy you're signed out automatically after a period of inactivity.
      </p>
    </form>
  );
}

function SetPasswordForm() {
  const { setPassword, user, signOut } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.infer<typeof passwordSchema>>({ resolver: zodResolver(passwordSchema), defaultValues: { password: "", confirm: "" } });
  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(async (v) => {
        setError(null);
        const err = await setPassword(v.password);
        if (err) return setError(err);
        navigate("/", { replace: true });
      })}
    >
      <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
        <KeyRound size={20} />
      </span>
      <h2 className="mt-5 font-display text-[28px] font-[500] tracking-[-0.02em] text-ink-950">Choose your password</h2>
      <p className="mt-2 text-[14px] text-ink-500">
        {user?.email ? <>For <b className="font-medium text-ink-800">{user.email}</b>. </> : null}At least 10 characters, with a letter and a number.
      </p>
      <div className="mt-8 space-y-4">
        <Field label="New password" error={form.formState.errors.password?.message}>
          {(id) => <Input id={id} type="password" autoComplete="new-password" icon={Lock} invalid={!!form.formState.errors.password} {...form.register("password")} />}
        </Field>
        <Field label="Confirm password" error={form.formState.errors.confirm?.message}>
          {(id) => <Input id={id} type="password" autoComplete="new-password" icon={Lock} invalid={!!form.formState.errors.confirm} {...form.register("confirm")} />}
        </Field>
        {error && <ErrorNote text={error} />}
        <Button type="submit" variant="primary" size="lg" className="w-full justify-center" icon={CheckCircle2} loading={form.formState.isSubmitting}>
          Save password and continue
        </Button>
        <Button variant="ghost" className="w-full justify-center" onClick={() => void signOut()}>Cancel</Button>
      </div>
    </form>
  );
}

function NoAccess({ inactive }: { inactive: boolean }) {
  const { signOut, user } = useAuth();
  return (
    <div>
      <span className="grid h-11 w-11 place-items-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
        <UserX size={20} />
      </span>
      <h2 className="mt-5 font-display text-[28px] font-[500] tracking-[-0.02em] text-ink-950">{inactive ? "Account deactivated" : "No clinic access yet"}</h2>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-500">
        {inactive
          ? "Your staff account has been deactivated. Contact the clinic administrator if you think this is a mistake."
          : <>You're signed in as <b className="font-medium text-ink-800">{user?.email}</b>, but this account hasn't been added as clinic staff. Ask the administrator to invite you from Staff Management.</>}
      </p>
      <Button variant="secondary" className="mt-8" icon={ArrowLeft} onClick={() => void signOut()}>Sign out</Button>
    </div>
  );
}

function LoadFailed() {
  const { signOut, refreshProfile, loadError } = useAuth();
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <span className="grid h-11 w-11 place-items-center rounded-2xl bg-amber-50 text-amber-700 ring-1 ring-amber-100">
        <WifiOff size={20} />
      </span>
      <h2 className="mt-5 font-display text-[28px] font-[500] tracking-[-0.02em] text-ink-950">Couldn't load your account</h2>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-500">{loadError ?? "Something went wrong while loading your staff profile."}</p>
      <div className="mt-8 flex flex-wrap gap-2">
        <Button
          variant="primary"
          icon={RefreshCw}
          loading={busy}
          onClick={async () => {
            setBusy(true);
            await refreshProfile();
            setBusy(false);
          }}
        >
          Try again
        </Button>
        <Button variant="ghost" icon={ArrowLeft} onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
    </div>
  );
}

function ErrorNote({ text }: { text: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-[13px] text-rose-700 ring-1 ring-rose-100">
      <AlertCircle size={15} className="mt-0.5 shrink-0" />
      {text}
    </p>
  );
}

function InfoNote({ text }: { text: string }) {
  return (
    <p role="status" className="flex items-start gap-2 rounded-xl bg-champagne-50 px-3 py-2.5 text-[13px] text-champagne-700 ring-1 ring-champagne-200/70">
      <AlertCircle size={15} className="mt-0.5 shrink-0" />
      {text}
    </p>
  );
}

/* ------------------------------------------------------------------ brand panel (no figures: nothing fabricated) */
function BrandPanel() {
  const features = [
    { icon: CalendarCheck2, title: "Appointment requests", text: "Website and phone requests wait for review, then confirm into a free slot." },
    { icon: Stethoscope, title: "Consultations & prescriptions", text: "Structured notes, drafts and finalised prescriptions on the clinic letterhead." },
    { icon: FileText, title: "Billing, packages & stock", text: "Invoices, part payments, treatment sessions and inventory in one place." },
  ];
  return (
    <div className="relative hidden overflow-hidden bg-navy-900 p-12 text-white lg:flex lg:flex-col">
      <div className="pointer-events-none absolute -left-32 -top-32 h-[480px] w-[480px] rounded-full bg-brand-500/20 blur-[100px]" />
      <div className="pointer-events-none absolute -bottom-40 right-0 h-[420px] w-[420px] rounded-full bg-champagne-400/10 blur-[100px]" />
      <div className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:radial-gradient(rgb(255_255_255/0.08)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_75%)]" />
      <div className="relative">
        <LogoLockup />
      </div>
      <div className="relative mt-auto max-w-[520px]">
        <h1 className="font-display text-[44px] font-[450] leading-[1.05] tracking-[-0.025em]">
          The clinic, in one calm workspace. <span className="text-brand-300">From enquiry to follow-up.</span>
        </h1>
        <div className="mt-10 space-y-3">
          {features.map(({ icon: Icon, title, text }, i) => (
            <motion.div
              key={title}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + i * 0.1, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="flex items-start gap-3.5 rounded-2xl bg-white/[0.05] p-4 ring-1 ring-white/[0.08]"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-500/15 text-brand-200 ring-1 ring-brand-300/20">
                <Icon size={17} />
              </span>
              <span>
                <span className="block text-[14px] font-medium">{title}</span>
                <span className="mt-0.5 block text-[12.5px] leading-relaxed text-white/55">{text}</span>
              </span>
            </motion.div>
          ))}
        </div>
      </div>
      <p className="relative mt-12 text-[12px] text-white/35">© {new Date().getFullYear()} APEX Speciality Clinic · Bibwewadi, Pune</p>
    </div>
  );
}
