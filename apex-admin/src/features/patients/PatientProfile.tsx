import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  CalendarClock,
  CalendarPlus,
  FileText,
  FolderOpen,
  LayoutGrid,
  Mail,
  MessageCircle,
  Package,
  Pencil,
  Phone,
  Pill,
  Receipt,
  RotateCcw,
  Stethoscope,
  UserX,
} from "lucide-react";
import { Avatar, Badge, Button, ConfirmDialog, EmptyState, Skeleton, SlideOver, Tabs, useToast, type SegmentOption } from "@/components/ui";
import { useAuth } from "@/auth";
import { can } from "@/lib/permissions";
import { errorMessage } from "@/lib/supabase";
import type { PatientRow } from "@/data/db";
import { logPatientAccess, usePatient, useSetPatientStatus } from "@/data/api/patients";
import { ageGender, clinicDate, PATIENT_STATUS_LABEL, PATIENT_STATUS_TONE, SOURCE_LABEL } from "./format";
import { AppointmentsTab, BillingTab, ConsultationsTab, OverviewTab, PackagesTab, PrescriptionsTab } from "./PatientTabs";
import { DocumentsTab } from "./DocumentsTab";

export type ProfileTab = "overview" | "appointments" | "consultations" | "prescriptions" | "billing" | "documents" | "packages";
export const PROFILE_TABS: ProfileTab[] = ["overview", "appointments", "consultations", "prescriptions", "billing", "documents", "packages"];

/** Which profile tabs a role can open (mirrors RLS: clinical data for clinical roles only). */
export function visibleTabs(role: string | undefined): ProfileTab[] {
  const clinical = role === "owner" || role === "admin" || role === "dermatologist";
  const frontOrClinical = clinical || role === "receptionist";
  return PROFILE_TABS.filter((t) => {
    if (t === "consultations") return clinical;
    if (t === "prescriptions" || t === "documents") return frontOrClinical;
    return true;
  });
}

export function PatientProfile({
  patientId,
  tab,
  onTabChange,
  onClose,
  onEdit,
  onOpenPatient,
}: {
  patientId: string | null;
  tab: ProfileTab;
  onTabChange: (t: ProfileTab) => void;
  onClose: () => void;
  onEdit: (p: PatientRow) => void;
  onOpenPatient: (id: string) => void;
}) {
  const q = usePatient(patientId);
  const toast = useToast();
  // keep the last patient so the exit animation has content
  const last = useRef<PatientRow | null>(null);
  if (q.data) last.current = q.data;
  const shown = patientId ? (q.data ?? null) : last.current;

  useEffect(() => {
    if (patientId && q.isSuccess && !q.data) {
      toast({ tone: "error", title: "Patient not found", description: "The record may have been merged or you may not have access." });
      onClose();
    }
  }, [patientId, q.isSuccess, q.data, toast, onClose]);

  useEffect(() => {
    if (patientId && q.data) logPatientAccess("patients", patientId, "profile");
  }, [patientId, q.data?.id]);

  return (
    <SlideOver
      open={Boolean(patientId)}
      onClose={onClose}
      width={720}
      label="Patient profile"
      header={shown ? <ProfileHeader patient={shown} /> : <HeaderSkeleton />}
    >
      {shown ? (
        <ProfileBody key={shown.id} patient={shown} tab={tab} onTabChange={onTabChange} onEdit={() => onEdit(shown)} onOpenPatient={onOpenPatient} />
      ) : q.isError ? (
        <EmptyState icon={UserX} title="Couldn't load this patient" description={errorMessage(q.error)} action={<Button onClick={() => void q.refetch()}>Try again</Button>} />
      ) : (
        <div className="space-y-4 px-6 py-6">
          <Skeleton className="h-9 w-2/3" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-40 w-full rounded-2xl" />
        </div>
      )}
    </SlideOver>
  );
}

function HeaderSkeleton() {
  return (
    <div className="flex items-center gap-4">
      <Skeleton className="h-16 w-16 rounded-full" />
      <div className="space-y-2">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-3 w-64" />
      </div>
    </div>
  );
}

function ProfileHeader({ patient }: { patient: PatientRow }) {
  return (
    <div className="flex items-center gap-4">
      <Avatar name={patient.full_name} size="xl" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="truncate font-display text-[21px] font-[500] leading-tight tracking-[-0.02em] text-ink-950">{patient.full_name}</h2>
          <Badge tone={PATIENT_STATUS_TONE[patient.status]} dot size="sm">
            {PATIENT_STATUS_LABEL[patient.status]}
          </Badge>
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-ink-500">
          <span className="font-mono text-ink-600">{patient.patient_no}</span>
          <span className="text-ink-300">·</span>
          <span>{ageGender(patient)}</span>
          <span className="text-ink-300">·</span>
          <span>Registered {clinicDate(patient.created_at)}</span>
          <span className="text-ink-300">·</span>
          <span>{SOURCE_LABEL[patient.source]}</span>
        </p>
      </div>
    </div>
  );
}

const TAB_META: Record<ProfileTab, { label: string; icon: SegmentOption<ProfileTab>["icon"] }> = {
  overview: { label: "Overview", icon: LayoutGrid },
  appointments: { label: "Appointments", icon: CalendarClock },
  consultations: { label: "Consultations", icon: Stethoscope },
  prescriptions: { label: "Prescriptions", icon: Pill },
  billing: { label: "Billing", icon: Receipt },
  documents: { label: "Documents", icon: FolderOpen },
  packages: { label: "Packages", icon: Package },
};

function ProfileBody({
  patient,
  tab,
  onTabChange,
  onEdit,
  onOpenPatient,
}: {
  patient: PatientRow;
  tab: ProfileTab;
  onTabChange: (t: ProfileTab) => void;
  onEdit: () => void;
  onOpenPatient: (id: string) => void;
}) {
  const { role } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const setStatus = useSetPatientStatus();
  const [confirm, setConfirm] = useState<"inactive" | "active" | null>(null);
  const tabs = visibleTabs(role);
  const current = tabs.includes(tab) ? tab : "overview";
  const merged = patient.status === "merged";
  const isAdmin = role === "owner" || role === "admin";
  const digits = patient.phone_e164.replace(/\D/g, "");

  const changeStatus = (status: "active" | "inactive") =>
    setStatus.mutate(
      { id: patient.id, status },
      {
        onSuccess: () => toast({ title: status === "inactive" ? "Patient deactivated" : "Patient reactivated", description: `${patient.full_name} · ${patient.patient_no}` }),
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      },
    );

  return (
    <div className="px-6 pb-8 pt-5">
      {merged && (
        <div className="mb-4 rounded-xl bg-violet-50 px-4 py-3 text-[12.5px] text-violet-800 ring-1 ring-inset ring-violet-200">
          This record was merged into another patient and is kept for history only.
          {patient.merged_into && (
            <button type="button" className="ml-1.5 font-semibold underline underline-offset-2" onClick={() => onOpenPatient(patient.merged_into!)}>
              Open the surviving record
            </button>
          )}
        </div>
      )}
      {patient.status === "inactive" && (
        <div className="mb-4 rounded-xl bg-muted px-4 py-3 text-[12.5px] text-ink-600 ring-1 ring-inset ring-line">
          This patient is inactive. Their history is kept; reactivate the record to use it again.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {!merged && can(role, "appointment.manage") && (
          <Button variant="primary" size="sm" icon={CalendarPlus} onClick={() => navigate(`/appointments?new=1&patientId=${patient.id}`)}>
            Book appointment
          </Button>
        )}
        {!merged && can(role, "invoice.write") && (
          <Button variant="secondary" size="sm" icon={FileText} onClick={() => navigate(`/billing?new=1&patientId=${patient.id}`)}>
            New invoice
          </Button>
        )}
        <div className="flex items-center gap-1 sm:ml-auto">
          <a
            href={`tel:${patient.phone_e164}`}
            aria-label={`Call ${patient.full_name}`}
            title="Call"
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-600 hover:bg-ink-900/[0.045] hover:text-ink-900"
          >
            <Phone size={15} />
          </a>
          <a
            href={`https://wa.me/${digits}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`WhatsApp ${patient.full_name}`}
            title="WhatsApp"
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-600 hover:bg-ink-900/[0.045] hover:text-ink-900"
          >
            <MessageCircle size={15} />
          </a>
          {patient.email && (
            <a
              href={`mailto:${patient.email}`}
              aria-label={`Email ${patient.full_name}`}
              title="Email"
              className="grid h-8 w-8 place-items-center rounded-lg text-ink-600 hover:bg-ink-900/[0.045] hover:text-ink-900"
            >
              <Mail size={15} />
            </a>
          )}
          {!merged && can(role, "patient.write") && <Button variant="ghost" size="icon-sm" icon={Pencil} aria-label="Edit patient" title="Edit" onClick={onEdit} />}
          {!merged && isAdmin && patient.status === "active" && (
            <Button
              variant="ghost"
              size="icon-sm"
              icon={UserX}
              aria-label="Deactivate patient"
              title="Deactivate"
              className="hover:bg-rose-50 hover:text-rose-600"
              onClick={() => setConfirm("inactive")}
            />
          )}
          {!merged && isAdmin && patient.status === "inactive" && (
            <Button variant="ghost" size="sm" icon={RotateCcw} loading={setStatus.isPending} onClick={() => setConfirm("active")}>
              Reactivate
            </Button>
          )}
        </div>
      </div>

      <Tabs<ProfileTab>
        className="mt-5"
        value={current}
        onChange={onTabChange}
        options={tabs.map((t) => ({ value: t, label: TAB_META[t].label, icon: TAB_META[t].icon }))}
      />

      <motion.div key={current} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="pt-5">
        {current === "overview" && <OverviewTab patient={patient} />}
        {current === "appointments" && <AppointmentsTab patient={patient} />}
        {current === "consultations" && <ConsultationsTab patient={patient} />}
        {current === "prescriptions" && <PrescriptionsTab patient={patient} />}
        {current === "billing" && <BillingTab patient={patient} />}
        {current === "documents" && <DocumentsTab patient={patient} />}
        {current === "packages" && <PackagesTab patient={patient} />}
      </motion.div>

      <ConfirmDialog
        open={confirm === "inactive"}
        onClose={() => setConfirm(null)}
        danger
        title={`Deactivate ${patient.full_name}?`}
        description="The patient is hidden from active lists and can't be booked. Nothing is deleted: appointments, clinical records and invoices are kept, and you can reactivate the record at any time."
        confirmLabel="Deactivate"
        onConfirm={() => changeStatus("inactive")}
      />
      <ConfirmDialog
        open={confirm === "active"}
        onClose={() => setConfirm(null)}
        title={`Reactivate ${patient.full_name}?`}
        description="The patient will appear in active lists again and can be booked."
        confirmLabel="Reactivate"
        onConfirm={() => changeStatus("active")}
      />
    </div>
  );
}
