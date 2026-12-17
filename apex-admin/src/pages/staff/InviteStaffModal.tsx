import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { BadgeCheck, Mail, Phone, Send } from "lucide-react";
import { appBaseUrl, useAuth } from "@/auth";
import { useInviteStaff } from "@/data/api/staff";
import type { StaffRole } from "@/data/db";
import { Button, Field, Input, Modal, Select, useToast } from "@/components/ui";
import { ROLES, ROLE_HELP, ROLE_LABEL, normaliseMobile } from "./staffUtils";

const schema = z
  .object({
    email: z.string().trim().toLowerCase().email("Enter a valid email address"),
    full_name: z.string().trim().min(2, "Enter their full name").max(120),
    role: z.enum(["owner", "admin", "dermatologist", "receptionist", "staff"]),
    phone: z
      .string()
      .trim()
      .refine((v) => normaliseMobile(v) !== undefined, "Enter a 10-digit Indian mobile number"),
    registration_no: z.string().trim().max(60, "Keep it under 60 characters"),
  })
  .superRefine((v, ctx) => {
    if (v.role === "dermatologist" && !v.registration_no)
      ctx.addIssue({ code: "custom", path: ["registration_no"], message: "Required for dermatologists (printed on prescriptions)" });
  });
type Values = z.infer<typeof schema>;

const EMPTY: Values = { email: "", full_name: "", role: "receptionist", phone: "", registration_no: "" };

export function InviteStaffModal({ open, onClose, onInvited }: { open: boolean; onClose: () => void; onInvited: (staffId: string, role: StaffRole) => void }) {
  const { role: myRole } = useAuth();
  const invite = useInviteStaff();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    if (open) reset(EMPTY);
  }, [open, reset]);

  const role = watch("role");
  const roles = ROLES.filter((r) => r !== "owner" || myRole === "owner");

  const submit = (v: Values) =>
    invite.mutate(
      {
        email: v.email,
        full_name: v.full_name,
        role: v.role,
        phone: normaliseMobile(v.phone) ?? null,
        registration_no: v.registration_no || null,
        redirect_to: appBaseUrl(),
      },
      {
        onSuccess: (staffId) => {
          toast({ title: `Invitation sent to ${v.email}`, description: "They'll set their own password from the link in the email." });
          onClose();
          onInvited(staffId, v.role);
        },
        onError: (e) => toast({ tone: "error", title: "Couldn't send the invitation", description: e.message }),
      },
    );

  return (
    <Modal
      open={open}
      onClose={() => !invite.isPending && onClose()}
      size="md"
      title="Invite a staff member"
      description="They'll receive an email to set a password. Accounts are invite-only; nobody can sign up on their own."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={invite.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon={Send} loading={invite.isPending} onClick={handleSubmit(submit)}>
            Send invitation
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit(submit)} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" required error={errors.full_name?.message} className="sm:col-span-2">
          {(id) => <Input id={id} autoComplete="off" placeholder="e.g. Dr. Ananya Rao" invalid={!!errors.full_name} {...register("full_name")} />}
        </Field>
        <Field label="Work email" required error={errors.email?.message} className="sm:col-span-2">
          {(id) => <Input id={id} type="email" icon={Mail} autoComplete="off" invalid={!!errors.email} {...register("email")} />}
        </Field>
        <Field label="Role" required error={errors.role?.message} hint={ROLE_HELP[role]} className="sm:col-span-2">
          {(id) => (
            <Select id={id} {...register("role")}>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Mobile" optional error={errors.phone?.message}>
          {(id) => <Input id={id} type="tel" inputMode="tel" icon={Phone} placeholder="98XXXXXXXX" className="tabular" invalid={!!errors.phone} {...register("phone")} />}
        </Field>
        <Field
          label="Medical registration no."
          required={role === "dermatologist"}
          optional={role !== "dermatologist"}
          error={errors.registration_no?.message}
          hint={role === "dermatologist" ? "Printed on prescriptions." : undefined}
        >
          {(id) => <Input id={id} icon={BadgeCheck} placeholder="e.g. MMC 2014/05/1234" invalid={!!errors.registration_no} {...register("registration_no")} />}
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
