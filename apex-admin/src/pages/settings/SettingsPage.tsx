import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { Building2, CalendarClock, History, MessageCircle, MessageSquareText, ShieldCheck, Sparkles, UserRound } from "lucide-react";
import { useAuth } from "@/auth";
import { useClinicSettings, type ClinicSettingsRow } from "@/data/api/settings";
import { useNotificationAttention } from "@/data/api/notifications";
import { can, canOpen } from "@/lib/permissions";
import { errorMessage } from "@/lib/supabase";
import { Button, Card, EmptyState, PageHeader, Skeleton, SkeletonCard, Tabs, type SegmentOption } from "@/components/ui";
import { ProfileTab } from "./ProfileTab";
import { ClinicTab } from "./ClinicTab";
import { HoursTab } from "./HoursTab";
import { ServicesTab } from "./ServicesTab";
import { TemplatesTab } from "./TemplatesTab";
import { MessagesTab } from "./MessagesTab";
import { AuditTab } from "./AuditTab";
import { DataPrivacyTab } from "./DataPrivacyTab";

/*
 * Settings. Deep links: ?tab=profile|clinic|hours|services|templates|messages|audit|data
 * (messages also accepts &id=<notification uuid> to open one message).
 * Clinic-wide tabs are for owners/admins; the message log is also open to receptionists, who send
 * the manual WhatsApp messages. Everyone gets My profile.
 */
type Tab = "profile" | "clinic" | "hours" | "services" | "templates" | "messages" | "audit" | "data";

export default function SettingsPage() {
  const { role } = useAuth();
  const [params, setParams] = useSearchParams();
  const isAdmin = can(role, "settings.clinic");
  const canMessages = role === "owner" || role === "admin" || role === "receptionist";
  const canAudit = canOpen(role, "audit");
  const attention = useNotificationAttention(canMessages);
  const pending = (attention.data?.awaiting ?? 0) + (attention.data?.failed ?? 0);

  const options: SegmentOption<Tab>[] = [
    { value: "profile", label: "My profile", icon: UserRound },
    ...(isAdmin
      ? [
          { value: "clinic" as const, label: "Clinic", icon: Building2 },
          { value: "hours" as const, label: "Hours & holidays", icon: CalendarClock },
          { value: "services" as const, label: "Services", icon: Sparkles },
          { value: "templates" as const, label: "Message templates", icon: MessageSquareText },
        ]
      : []),
    ...(canMessages ? [{ value: "messages" as const, label: "Messages", icon: MessageCircle, count: pending || undefined }] : []),
    ...(canAudit ? [{ value: "audit" as const, label: "Audit log", icon: History }] : []),
    ...(isAdmin ? [{ value: "data" as const, label: "Data & privacy", icon: ShieldCheck }] : []),
  ];

  const requested = params.get("tab") as Tab | null;
  const fallback: Tab = isAdmin ? "clinic" : "profile";
  const tab: Tab = requested && options.some((o) => o.value === requested) ? requested : fallback;

  const setTab = (t: Tab) => {
    const next = new URLSearchParams();
    next.set("tab", t);
    setParams(next, { replace: true });
  };

  return (
    <>
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        description={isAdmin ? "Clinic profile, hours, services, patient messages and records of who did what." : "Your profile, password and session."}
      />
      <Tabs<Tab> className="mb-6" value={tab} onChange={setTab} options={options} />
      <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
        {tab === "profile" && <ProfileTab />}
        {tab === "clinic" && <WithSettings>{(s) => <ClinicTab settings={s} />}</WithSettings>}
        {tab === "hours" && <WithSettings>{(s) => <HoursTab settings={s} />}</WithSettings>}
        {tab === "services" && <ServicesTab />}
        {tab === "templates" && <TemplatesTab />}
        {tab === "messages" && <WithSettings optional>{(s) => <MessagesTab settings={s} canConfigure={isAdmin} />}</WithSettings>}
        {tab === "audit" && <AuditTab />}
        {tab === "data" && <WithSettings optional>{(s) => <DataPrivacyTab settings={s} isAdmin={isAdmin} />}</WithSettings>}
      </motion.div>
    </>
  );
}

/** Loads the single clinic_settings row; `optional` tabs still render (with null) when it's missing. */
function WithSettings({ children, optional }: { children: (s: ClinicSettingsRow) => ReactNode; optional?: false } | { children: (s: ClinicSettingsRow | null) => ReactNode; optional: true }) {
  const q = useClinicSettings();
  if (q.isLoading)
    return (
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <SkeletonCard lines={5} />
        <Skeleton className="hidden h-[260px] rounded-2xl xl:block" />
      </div>
    );
  if (q.isError)
    return (
      <Card>
        <EmptyState
          icon={Building2}
          title="Couldn't load clinic settings"
          description={errorMessage(q.error)}
          action={
            <Button variant="secondary" onClick={() => void q.refetch()}>
              Try again
            </Button>
          }
        />
      </Card>
    );
  if (!q.data && !optional)
    return (
      <Card>
        <EmptyState
          icon={Building2}
          title="Clinic settings haven't been created yet"
          description="Run supabase/seed-config.sql once in the Supabase SQL editor to create the clinic's settings row, services and message templates."
        />
      </Card>
    );
  return <>{(children as (s: ClinicSettingsRow | null) => ReactNode)(q.data ?? null)}</>;
}
