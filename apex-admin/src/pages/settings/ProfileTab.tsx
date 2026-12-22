import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff, KeyRound, LogOut, MonitorSmartphone, Phone, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "@/auth";
import { useChangePassword, useClinicSettings, useMyStaffRow, useUpdateMyProfile } from "@/data/api/settings";
import { db, errorMessage } from "@/lib/supabase";
import { Avatar, Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, DetailList, Field, Input, Skeleton, useToast } from "@/components/ui";
import { ROLE_HELP, ROLE_LABEL, ROLE_TONE, normaliseMobile, formatDateTimeIST } from "@/pages/staff/staffUtils";
import { formatPhone } from "@/lib/utils";
import { MfaSettingsCard } from "@/features/auth/Mfa";

const profileSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name").max(120),
  phone: z
    .string()
    .trim()
    .refine((v) => normaliseMobile(v) !== undefined, "Enter a 10-digit Indian mobile number"),
});
type ProfileValues = z.infer<typeof profileSchema>;

const passwordSchema = z
  .object({
    current: z.string().min(1, "Enter your current password"),
    next: z
      .string()
      .min(10, "Use at least 10 characters")
      .max(72, "Use at most 72 characters")
      .regex(/[A-Za-z]/, "Include at least one letter")
      .regex(/\d/, "Include at least one number"),
    confirm: z.string(),
  })
  .refine((v) => v.next === v.confirm, { path: ["confirm"], message: "The passwords don't match" })
  .refine((v) => v.next !== v.current, { path: ["next"], message: "Choose a different password from your current one" });
type PasswordValues = z.infer<typeof passwordSchema>;

export function ProfileTab() {
  const { user, session, staff, role, signOut, refreshProfile } = useAuth();
  const me = useMyStaffRow(user?.id);

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-6">
      <div className="space-y-5">
        <Card>
          <CardHeader
            title="My profile"
            subtitle="Your name and mobile as other staff see them. Your role and sign-in email are managed by an owner or administrator."
            icon={UserRound}
          />
          <CardBody>
            {me.isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-2/3" />
              </div>
            ) : me.isError || !me.data ? (
              <p className="text-[13px] text-rose-600">{me.isError ? errorMessage(me.error) : "Your staff profile could not be found."}</p>
            ) : (
              <ProfileForm
                key={me.data.updated_at}
                defaults={{ full_name: me.data.full_name, phone: me.data.phone ?? "" }}
                editable
                onSaved={() => void refreshProfile()}
              />
            )}
          </CardBody>
        </Card>

        <PasswordCard email={user?.email ?? staff?.email ?? ""} />
        <MfaSettingsCard />
      </div>

      <aside className="space-y-5 xl:sticky xl:top-24 xl:self-start">
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <Avatar name={staff?.full_name ?? "?"} size="lg" />
            <div className="min-w-0">
              <p className="truncate text-[14.5px] font-semibold text-ink-900">{staff?.full_name}</p>
              <p className="truncate text-[12.5px] text-ink-500">{user?.email}</p>
            </div>
          </div>
          {role && (
            <div className="mt-4 rounded-xl bg-canvas/70 px-3.5 py-3 ring-1 ring-inset ring-line">
              <Badge tone={ROLE_TONE[role]} size="sm">
                {ROLE_LABEL[role]}
              </Badge>
              <p className="mt-1.5 text-[12px] leading-relaxed text-ink-500">{ROLE_HELP[role]}</p>
            </div>
          )}
          {me.data?.phone && <p className="mt-3 text-[12.5px] text-ink-500 tabular">{formatPhone(me.data.phone)}</p>}
        </Card>
        <SessionCard
          lastSignIn={user?.last_sign_in_at ?? null}
          expiresAt={session?.expires_at ? new Date(session.expires_at * 1000).toISOString() : null}
          onSignOut={() => void signOut()}
        />
      </aside>
    </div>
  );
}

function ProfileForm({ defaults, editable, onSaved }: { defaults: ProfileValues; editable: boolean; onSaved: () => void }) {
  const toast = useToast();
  const update = useUpdateMyProfile();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<ProfileValues>({ resolver: zodResolver(profileSchema), defaultValues: defaults });

  const save = (v: ProfileValues) =>
    update.mutate(
      { full_name: v.full_name, phone: normaliseMobile(v.phone) ?? null },
      {
        onSuccess: () => {
          toast({ title: "Profile saved" });
          onSaved();
        },
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      },
    );

  return (
    <form onSubmit={handleSubmit(save)} noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" required error={errors.full_name?.message}>
          {(fid) => <Input id={fid} disabled={!editable} invalid={!!errors.full_name} {...register("full_name")} />}
        </Field>
        <Field label="Mobile" optional error={errors.phone?.message}>
          {(fid) => <Input id={fid} type="tel" icon={Phone} disabled={!editable} className="tabular" invalid={!!errors.phone} {...register("phone")} />}
        </Field>
      </div>
      {editable ? (
        <div className="mt-4 flex justify-end gap-2">
          {isDirty && (
            <Button variant="ghost" onClick={() => reset(defaults)} disabled={update.isPending}>
              Discard
            </Button>
          )}
          <Button variant="primary" type="submit" disabled={!isDirty} loading={update.isPending}>
            Save profile
          </Button>
        </div>
      ) : (
        <p className="mt-3 text-[12px] text-ink-500">To correct your name or mobile number, ask the clinic owner or an administrator (Staff management).</p>
      )}
    </form>
  );
}

function PasswordCard({ email }: { email: string }) {
  const toast = useToast();
  const change = useChangePassword();
  const [show, setShow] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<PasswordValues>({ resolver: zodResolver(passwordSchema), defaultValues: { current: "", next: "", confirm: "" } });

  const submit = (v: PasswordValues) =>
    change.mutate(
      { email, current: v.current, next: v.next },
      {
        onSuccess: () => {
          reset();
          toast({ title: "Password changed", description: "Use the new password next time you sign in." });
        },
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      },
    );

  const type = show ? "text" : "password";
  return (
    <Card>
      <CardHeader
        title="Change password"
        subtitle="At least 10 characters with letters and numbers. Don't reuse a password from another site."
        icon={KeyRound}
        action={
          <Button variant="ghost" size="sm" icon={show ? EyeOff : Eye} onClick={() => setShow((s) => !s)} aria-pressed={show}>
            {show ? "Hide" : "Show"}
          </Button>
        }
      />
      <CardBody>
        <form onSubmit={handleSubmit(submit)} noValidate className="grid gap-4 sm:grid-cols-3">
          {/* Hidden username helps password managers associate the new password with the right account. */}
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <Field label="Current password" required error={errors.current?.message}>
            {(id) => <Input id={id} type={type} autoComplete="current-password" invalid={!!errors.current} {...register("current")} />}
          </Field>
          <Field label="New password" required error={errors.next?.message}>
            {(id) => <Input id={id} type={type} autoComplete="new-password" invalid={!!errors.next} {...register("next")} />}
          </Field>
          <Field label="Confirm new password" required error={errors.confirm?.message}>
            {(id) => <Input id={id} type={type} autoComplete="new-password" invalid={!!errors.confirm} {...register("confirm")} />}
          </Field>
          <div className="flex justify-end sm:col-span-3">
            <Button variant="primary" type="submit" icon={ShieldCheck} loading={change.isPending} disabled={!email}>
              Update password
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function SessionCard({ lastSignIn, expiresAt, onSignOut }: { lastSignIn: string | null; expiresAt: string | null; onSignOut: () => void }) {
  const toast = useToast();
  const { signOut } = useAuth();
  const [confirmAll, setConfirmAll] = useState(false);
  const clinic = useClinicSettings();
  const idle = Number(clinic.data?.idle_timeout_minutes);
  const idleMinutes = Number.isFinite(idle) && idle >= 5 && idle <= 240 ? idle : 30;
  return (
    <Card>
      <CardHeader title="Session" subtitle="This browser's sign-in." icon={MonitorSmartphone} />
      <CardBody>
        <DetailList
          className="sm:grid-cols-1"
          items={[
            { label: "Last signed in", value: formatDateTimeIST(lastSignIn) },
            { label: "Access token renews", value: expiresAt ? `${formatDateTimeIST(expiresAt)} (automatically)` : "—" },
            { label: "Automatic sign-out", value: `After ${idleMinutes} minutes without activity` },
          ]}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="secondary" icon={LogOut} onClick={onSignOut}>
            Sign out
          </Button>
          <Button variant="ghost" onClick={() => setConfirmAll(true)}>
            Sign out everywhere
          </Button>
        </div>
      </CardBody>
      <ConfirmDialog
        open={confirmAll}
        onClose={() => setConfirmAll(false)}
        title="Sign out on every device?"
        description="Ends your sessions on all computers and phones, including this one. Use this if you signed in on a shared or lost device."
        confirmLabel="Sign out everywhere"
        onConfirm={async () => {
          try {
            const { error } = await db().auth.signOut({ scope: "global" });
            if (error) throw error;
          } catch (e) {
            toast({ tone: "error", title: errorMessage(e) });
            return;
          }
          await signOut("You signed out on every device.");
        }}
      />
    </Card>
  );
}
