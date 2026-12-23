import { useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, Database, Download, ExternalLink, FileLock2, HardDrive, KeyRound, Monitor, ShieldCheck, Timer, UserRound } from "lucide-react";
import { fetchClinicConfiguration, type ClinicSettingsRow } from "@/data/api/settings";
import { errorMessage } from "@/lib/supabase";
import { todayISO } from "@/lib/dates";
import { Button, Card, CardBody, CardHeader, useToast } from "@/components/ui";
import type { LucideIcon } from "lucide-react";

const DOCS_URL = "https://github.com/parthh001/parthh001.github.io/blob/production/docs/production-design.md";

const STORAGE: { icon: LucideIcon; title: string; where: string; detail: string }[] = [
  {
    icon: Database,
    title: "Patient, clinical and billing records",
    where: "Supabase Postgres database",
    detail: "Row Level Security on every table: each role sees only what it needs (e.g. receptionists never see consultation notes).",
  },
  {
    icon: FileLock2,
    title: "Patient documents",
    where: "Private Supabase Storage bucket",
    detail: "Never public. Each download uses a link that expires after 60 seconds; clinical documents are limited to clinical roles.",
  },
  {
    icon: UserRound,
    title: "Staff sign-in",
    where: "Supabase Auth",
    detail: "Invite-only accounts, passwords of at least 10 characters, automatic sign-out after inactivity. Deactivated staff can't sign in.",
  },
  {
    icon: KeyRound,
    title: "Secrets (WhatsApp token, service key)",
    where: "Supabase Edge Function secrets",
    detail: "Never stored in the database, never sent to browsers and never shown in this app.",
  },
  {
    icon: Monitor,
    title: "This browser",
    where: "Local storage",
    detail: "Only your sign-in session and display preferences (e.g. last tab). No patient data is cached on the device.",
  },
];

export function DataPrivacyTab({ settings, isAdmin }: { settings: ClinicSettingsRow | null; isAdmin: boolean }) {
  const toast = useToast();
  const [exporting, setExporting] = useState(false);

  const exportConfig = async () => {
    setExporting(true);
    try {
      const data = await fetchClinicConfiguration();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `apex-clinic-configuration-${todayISO()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast({ title: "Configuration exported", description: "Settings, hours, holidays, services, packages, templates and staff roles. No patient data." });
    } catch (e) {
      toast({ tone: "error", title: "Export failed", description: errorMessage(e) });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-2 xl:gap-6">
      <Card className="lg:col-span-2">
        <CardHeader title="Where your data is stored" subtitle="Everything lives in the clinic's own Supabase project, set up in the Mumbai region (ap-south-1) so patient data stays in India." icon={HardDrive} />
        <CardBody>
          <ul className="grid gap-3 md:grid-cols-2">
            {STORAGE.map((s) => (
              <li key={s.title} className="flex gap-3 rounded-xl bg-canvas/60 p-3.5 ring-1 ring-inset ring-line">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-brand-700 ring-1 ring-line">
                  <s.icon size={15} />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-ink-900">{s.title}</p>
                  <p className="text-[12px] font-medium text-brand-700">{s.where}</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-ink-500">{s.detail}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[12px] text-ink-500">
            The region is chosen when the Supabase project is created; the project owner can confirm it under Supabase → Project Settings → General.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Retention" subtitle="How long records are kept." icon={Timer} />
        <CardBody>
          <ul className="space-y-3 text-[12.5px] leading-relaxed text-ink-600">
            <li>
              <span className="font-medium text-ink-900">Clinical and patient records</span> are kept. The app never hard-deletes them; patients can only be made inactive
              or merged. Finalised consultations, prescriptions and issued invoices can't be edited.
            </li>
            <li>
              <span className="font-medium text-ink-900">Website enquiries that never became patients</span> are deleted automatically after{" "}
              <span className="font-semibold text-ink-900 tabular">{settings ? `${settings.enquiry_retention_days} days` : "the configured period"}</span>, together with their
              messages. {isAdmin && <Link to="/settings?tab=clinic" className="font-medium text-brand-700 hover:underline">Change this in Clinic</Link>}
            </li>
            <li>
              <span className="font-medium text-ink-900">Audit log</span> entries are read-only and kept for accountability (owners and administrators can view
              them). Nobody can edit them. The only removals are entries about enquiries that are purged after the retention period above, or erased on a
              data-protection request; each purge or erasure is itself recorded, without the personal data.
            </li>
            <li>
              <span className="font-medium text-ink-900">Backups</span> come from Supabase's daily backups. Turning on point-in-time recovery in Supabase is recommended.
            </li>
          </ul>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Export" subtitle="Take a copy of the clinic's set-up." icon={Download} />
        <CardBody>
          <p className="text-[12.5px] leading-relaxed text-ink-600">
            Downloads clinic settings, opening hours, holidays, services, packages, message templates, and staff names, roles and availability as JSON.{" "}
            <span className="font-medium text-ink-800">It contains no patient, enquiry, clinical or payment records</span> and no staff contact details.
          </p>
          {isAdmin ? (
            <Button variant="secondary" icon={Download} className="mt-4" onClick={() => void exportConfig()} loading={exporting}>
              Export configuration (JSON)
            </Button>
          ) : (
            <p className="mt-3 text-[12px] text-ink-500">Only owners and administrators can export the configuration.</p>
          )}
          <p className="mt-4 text-[12px] leading-relaxed text-ink-500">
            For patient-level data, use the CSV exports in{" "}
            <Link to="/reports" className="font-medium text-brand-700 hover:underline">
              Reports
            </Link>{" "}
            (owners and administrators), and full database exports from Supabase as described in the operations runbook.
          </p>
        </CardBody>
      </Card>

      <div className="flex flex-col gap-3 rounded-2xl bg-brand-50/50 px-5 py-4 ring-1 ring-inset ring-brand-100 sm:flex-row sm:items-start lg:col-span-2">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-brand-700" />
        <div className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-ink-600">
          <p className="font-medium text-ink-800">Your responsibilities</p>
          <p className="mt-0.5">
            This system provides technical safeguards only. The clinic should review its obligations under India's Digital Personal Data Protection Act 2023 and
            medical-records rules, its patient consent wording, and who on the team has which role.
          </p>
        </div>
        <a
          href={DOCS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium text-brand-700 hover:bg-brand-100/60"
        >
          <BookOpen size={14} /> System design & security <ExternalLink size={12} />
        </a>
      </div>
    </div>
  );
}
