import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { BadgeCheck, CalendarClock, CalendarOff, Check, Lock, Mail, Phone, ShieldCheck, UserRound, UserX, UserCheck } from "lucide-react";
import { useAuth } from "@/auth";
import { useSetStaffActive, useSetStaffRole, useStaffMember, useUpdateStaff, staffErrorMessage, type StaffRow } from "@/data/api/staff";
import type { StaffRole } from "@/data/db";
import { mailtoHref, telHref } from "@/lib/contact";
import { cn, firstName, formatDate, formatPhone } from "@/lib/utils";
import { Avatar, Badge, Button, ConfirmDialog, DetailList, EmptyState, Field, Input, Segmented, SlideOver, Skeleton, useToast } from "@/components/ui";
import { AvailabilityEditor } from "./AvailabilityEditor";
import { LeaveManager } from "./LeaveManager";
import { CALENDAR_TONES, ROLES, ROLE_HELP, ROLE_LABEL, ROLE_TONE, TONE_SWATCH, normaliseMobile, toneOf, formatDateTimeIST, type CalendarTone } from "./staffUtils";

type Section = "profile" | "availability" | "leave" | "access";

/** Why the signed-in admin can't change this person's role/status, or null when they can. */
export function accessBlockReason(me: { id: string; role: StaffRole } | null, target: StaffRow): string | null {
  if (!me) return "Sign in again to manage staff.";
  if (me.id === target.id) return "You can't change your own role or deactivate yourself. Ask another owner or administrator.";
  if (target.role === "owner" && me.role !== "owner") return "Only the clinic owner can change an owner account.";
  return null;
}

export function StaffDetailPanel({ staffId, onClose }: { staffId: string | null; onClose: () => void }) {
  const q = useStaffMember(staffId);
  const s = q.data;
  const [section, setSection] = useState<Section>("profile");
  useEffect(() => setSection("profile"), [staffId]);
  const isDerm = s?.role === "dermatologist";
  const tone = toneOf(s?.calendar_tone);

  const sections: { value: Section; label: string }[] = [
    { value: "profile", label: "Profile" },
    ...(isDerm ? [{ value: "availability" as const, label: "Availability" }, { value: "leave" as const, label: "Leave" }] : []),
    { value: "access", label: "Role & access" },
  ];
  const active: Section = sections.some((x) => x.value === section) ? section : "profile";

  return (
    <SlideOver
      open={!!staffId}
      onClose={onClose}
      width={620}
      label="Staff member"
      header={
        s ? (
          <div className="flex items-center gap-3">
            <span className="relative">
              <Avatar name={s.full_name} size="lg" />
              {tone && <span className={cn("absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full ring-2 ring-white", TONE_SWATCH[tone].dot)} aria-hidden />}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[16px] font-semibold tracking-[-0.015em] text-ink-900">{s.full_name}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <Badge tone={ROLE_TONE[s.role]} size="sm">
                  {ROLE_LABEL[s.role]}
                </Badge>
                {s.is_active ? (
                  <Badge tone="sage" size="sm" dot>
                    Active
                  </Badge>
                ) : (
                  <Badge tone="neutral" size="sm" dot>
                    Deactivated
                  </Badge>
                )}
              </div>
            </div>
          </div>
        ) : (
          <Skeleton className="h-12 w-56" />
        )
      }
    >
      {q.isLoading ? (
        <div className="space-y-3 p-6">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : q.isError ? (
        <EmptyState icon={UserRound} title="Couldn't load this staff member" description={staffErrorMessage(q.error)} />
      ) : !s ? (
        <EmptyState icon={UserRound} title="Staff member not found" description="The link may be out of date, or the account was removed." />
      ) : (
        <div className="px-6 py-5">
          <Segmented<Section> size="sm" options={sections} value={active} onChange={setSection} ariaLabel="Staff sections" className="mb-5" />
          {active === "profile" && <ProfileSection s={s} />}
          {active === "availability" && <AvailabilityEditor staffId={s.id} firstName={firstName(s.full_name)} />}
          {active === "leave" && <LeaveManager staffId={s.id} firstName={firstName(s.full_name)} />}
          {active === "access" && <AccessSection s={s} />}
        </div>
      )}
    </SlideOver>
  );
}

/* ------------------------------------------------------------------ profile */

const profileSchema = z.object({
  full_name: z.string().trim().min(2, "Enter the full name").max(120),
  phone: z
    .string()
    .trim()
    .refine((v) => normaliseMobile(v) !== undefined, "Enter a 10-digit Indian mobile number"),
  registration_no: z.string().trim().max(60, "Keep it under 60 characters"),
  calendar_tone: z.string(),
});
type ProfileValues = z.infer<typeof profileSchema>;

function toValues(s: StaffRow): ProfileValues {
  return { full_name: s.full_name, phone: s.phone ?? "", registration_no: s.registration_no ?? "", calendar_tone: toneOf(s.calendar_tone) ?? "" };
}

function ProfileSection({ s }: { s: StaffRow }) {
  const toast = useToast();
  const update = useUpdateStaff();
  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    formState: { errors, isDirty },
  } = useForm<ProfileValues>({ resolver: zodResolver(profileSchema), defaultValues: toValues(s) });
  useEffect(() => reset(toValues(s)), [s, reset]);
  const tone = watch("calendar_tone");

  const save = (v: ProfileValues) => {
    if (s.role === "dermatologist" && !v.registration_no) {
      setError("registration_no", { message: "Required for dermatologists (printed on prescriptions)" });
      return;
    }
    update.mutate(
      {
        id: s.id,
        patch: {
          full_name: v.full_name,
          phone: normaliseMobile(v.phone) ?? null,
          registration_no: v.registration_no || null,
          calendar_tone: v.calendar_tone || null,
        },
      },
      {
        onSuccess: () => toast({ title: "Profile saved", description: `${v.full_name}'s details are updated everywhere.` }),
        onError: (e) => toast({ tone: "error", title: staffErrorMessage(e) }),
      },
    );
  };

  return (
    <form onSubmit={handleSubmit(save)} noValidate className="space-y-5">
      <DetailList
        items={[
          {
            label: "Sign-in email",
            icon: Mail,
            value: (
              <a href={mailtoHref(s.email)} className="hover:underline">
                {s.email}
              </a>
            ),
          },
          { label: "Joined", value: formatDate(s.created_at) },
          {
            label: "Mobile",
            icon: Phone,
            value: s.phone ? (
              <a href={telHref(s.phone)} className="tabular hover:underline">
                {formatPhone(s.phone)}
              </a>
            ) : null,
          },
          { label: "Last updated", value: formatDateTimeIST(s.updated_at) },
        ]}
      />
      <p className="text-[12px] text-ink-500">The sign-in email can't be changed here. To use a different email, invite the person again with the new address and deactivate this account.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" required error={errors.full_name?.message} className="sm:col-span-2">
          {(id) => <Input id={id} invalid={!!errors.full_name} {...register("full_name")} />}
        </Field>
        <Field label="Mobile" optional error={errors.phone?.message}>
          {(id) => <Input id={id} type="tel" icon={Phone} className="tabular" invalid={!!errors.phone} {...register("phone")} />}
        </Field>
        <Field
          label="Medical registration no."
          required={s.role === "dermatologist"}
          optional={s.role !== "dermatologist"}
          error={errors.registration_no?.message}
        >
          {(id) => <Input id={id} icon={BadgeCheck} invalid={!!errors.registration_no} {...register("registration_no")} />}
        </Field>
      </div>
      <div>
        <p className="text-[12.5px] font-medium text-ink-700">Calendar colour</p>
        <p className="mt-0.5 text-[12px] text-ink-500">Used for this person's appointments in the calendar.</p>
        <div className="mt-2.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Calendar colour">
          {CALENDAR_TONES.map((t: CalendarTone) => {
            const sel = tone === t;
            return (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={sel}
                onClick={() => setValue("calendar_tone", t, { shouldDirty: true })}
                className={cn(
                  "inline-flex h-8 items-center gap-2 rounded-full px-3 text-[12.5px] font-medium ring-1 ring-inset transition",
                  sel ? cn(TONE_SWATCH[t].soft, TONE_SWATCH[t].text, "ring-2", TONE_SWATCH[t].ring) : "bg-white text-ink-600 ring-line-strong hover:bg-canvas",
                )}
              >
                <span className={cn("h-3 w-3 rounded-full", TONE_SWATCH[t].dot)} aria-hidden />
                {TONE_SWATCH[t].label}
                {sel && <Check size={13} />}
              </button>
            );
          })}
          {tone && (
            <Button variant="ghost" size="sm" onClick={() => setValue("calendar_tone", "", { shouldDirty: true })}>
              No colour
            </Button>
          )}
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        {isDirty && (
          <Button variant="ghost" onClick={() => reset(toValues(s))} disabled={update.isPending}>
            Discard
          </Button>
        )}
        <Button variant="primary" type="submit" disabled={!isDirty} loading={update.isPending}>
          Save profile
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ role & access */

function AccessSection({ s }: { s: StaffRow }) {
  const { staff: me } = useAuth();
  const toast = useToast();
  const setRole = useSetStaffRole();
  const setActive = useSetStaffActive();
  const [role, setRoleDraft] = useState<StaffRole>(s.role);
  const [confirm, setConfirm] = useState<"role" | "deactivate" | "reactivate" | null>(null);
  useEffect(() => setRoleDraft(s.role), [s.role]);

  const blocked = accessBlockReason(me ? { id: me.id, role: me.role } : null, s);
  const roles = ROLES.filter((r) => r !== "owner" || me?.role === "owner");
  const name = firstName(s.full_name);

  return (
    <div className="space-y-6">
      {blocked && (
        <div className="flex items-start gap-2.5 rounded-xl bg-champagne-50/70 px-3.5 py-3 text-[12.5px] text-ink-700 ring-1 ring-inset ring-champagne-200/80">
          <Lock size={14} className="mt-0.5 shrink-0 text-champagne-600" />
          {blocked}
        </div>
      )}

      <section>
        <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-ink-900">
          <ShieldCheck size={15} className="text-ink-400" /> Role
        </h3>
        <p className="mt-0.5 text-[12.5px] text-ink-500">The role decides what {name} can see and change. The database enforces it on every request.</p>
        <div className="mt-3 space-y-2" role="radiogroup" aria-label="Role">
          {roles.map((r) => (
            <label
              key={r}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-xl px-3.5 py-2.5 ring-1 ring-inset transition",
                role === r ? "bg-brand-50/50 ring-brand-300" : "ring-line hover:bg-canvas",
                blocked && "cursor-not-allowed opacity-60",
              )}
            >
              <input type="radio" name="role" value={r} checked={role === r} disabled={!!blocked} onChange={() => setRoleDraft(r)} className="mt-1 accent-brand-600" />
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-ink-900">
                  {ROLE_LABEL[r]} {r === s.role && <span className="font-normal text-ink-400">(current)</span>}
                </span>
                <span className="block text-[12px] text-ink-500">{ROLE_HELP[r]}</span>
              </span>
            </label>
          ))}
        </div>
        {s.role === "owner" && me?.role !== "owner" && (
          <p className="mt-2 text-[12px] text-ink-500">Owner is not offered because only an owner can grant it.</p>
        )}
        <div className="mt-3 flex justify-end">
          <Button variant="primary" disabled={!!blocked || role === s.role} loading={setRole.isPending} onClick={() => setConfirm("role")}>
            Change role
          </Button>
        </div>
      </section>

      <section className="border-t border-line pt-5">
        <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-ink-900">
          {s.is_active ? <UserX size={15} className="text-ink-400" /> : <UserCheck size={15} className="text-ink-400" />}
          {s.is_active ? "Deactivate account" : "Reactivate account"}
        </h3>
        <p className="mt-0.5 text-[12.5px] text-ink-500">
          {s.is_active
            ? `${name} will be signed out and can't sign in again. Their name stays on past records (appointments, prescriptions, invoices).`
            : `${name} will be able to sign in again with their existing password, with the role shown above.`}
        </p>
        <div className="mt-3 flex justify-end">
          {s.is_active ? (
            <Button variant="danger" icon={UserX} disabled={!!blocked} loading={setActive.isPending} onClick={() => setConfirm("deactivate")}>
              Deactivate
            </Button>
          ) : (
            <Button variant="secondary" icon={UserCheck} disabled={!!blocked} loading={setActive.isPending} onClick={() => setConfirm("reactivate")}>
              Reactivate
            </Button>
          )}
        </div>
        {s.role === "dermatologist" && s.is_active && (
          <p className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-500">
            <CalendarOff size={12.5} /> Deactivated dermatologists can't be booked; move their upcoming appointments first.
          </p>
        )}
        {s.role === "dermatologist" && !s.is_active && (
          <p className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-500">
            <CalendarClock size={12.5} /> Check their availability after reactivating.
          </p>
        )}
      </section>

      <ConfirmDialog
        open={confirm === "role"}
        onClose={() => setConfirm(null)}
        title={`Change ${name}'s role to ${ROLE_LABEL[role]}?`}
        description={`${ROLE_HELP[role]} The change applies on their next request.`}
        confirmLabel="Change role"
        onConfirm={() =>
          setRole.mutate(
            { staffId: s.id, role },
            {
              onSuccess: () => toast({ title: "Role changed", description: `${s.full_name} is now ${ROLE_LABEL[role]}.` }),
              onError: (e) => {
                setRoleDraft(s.role);
                toast({ tone: "error", title: "Couldn't change the role", description: e.message });
              },
            },
          )
        }
      />
      <ConfirmDialog
        open={confirm === "deactivate"}
        onClose={() => setConfirm(null)}
        danger
        title={`Deactivate ${s.full_name}?`}
        description="They are signed out and blocked from signing in. You can reactivate the account later; nothing is deleted."
        confirmLabel="Deactivate"
        onConfirm={() =>
          setActive.mutate(
            { staffId: s.id, active: false },
            {
              onSuccess: () => toast({ title: `${s.full_name} deactivated` }),
              onError: (e) => toast({ tone: "error", title: "Couldn't deactivate", description: e.message }),
            },
          )
        }
      />
      <ConfirmDialog
        open={confirm === "reactivate"}
        onClose={() => setConfirm(null)}
        title={`Reactivate ${s.full_name}?`}
        description={`They can sign in again as ${ROLE_LABEL[s.role]}.`}
        confirmLabel="Reactivate"
        onConfirm={() =>
          setActive.mutate(
            { staffId: s.id, active: true },
            {
              onSuccess: () => toast({ title: `${s.full_name} reactivated` }),
              onError: (e) => toast({ tone: "error", title: "Couldn't reactivate", description: e.message }),
            },
          )
        }
      />
    </div>
  );
}
