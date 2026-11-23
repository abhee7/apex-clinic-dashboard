import { motion } from "framer-motion";
import { Bell, Building2, ShieldCheck, Users } from "lucide-react";
import { useData } from "@/data/store";
import { PageHeader, Skeleton, SkeletonCard, Tabs } from "@/components/ui";
import { usePersistentState, useSimulatedLoading } from "@/lib/hooks";
import { ClinicProfileTab } from "./ClinicProfileTab";
import { DataPrivacyTab } from "./DataPrivacyTab";
import { NotificationsTab } from "./NotificationsTab";
import { TeamTab } from "./TeamTab";

type Tab = "profile" | "team" | "notifications" | "data";
const TABS: Tab[] = ["profile", "team", "notifications", "data"];

export default function SettingsPage() {
  const { db } = useData();
  const loading = useSimulatedLoading(400);
  const [stored, setTab] = usePersistentState<Tab>("apex.crm.settings.tab", "profile");
  const tab: Tab = TABS.includes(stored) ? stored : "profile";

  return (
    <>
      <PageHeader eyebrow="Workspace" title="Settings" description={`Manage ${db.settings.clinicName}'s profile, team, notifications and data.`} />

      <Tabs<Tab>
        className="mb-6"
        value={tab}
        onChange={setTab}
        options={[
          { value: "profile", label: "Clinic profile", icon: Building2 },
          { value: "team", label: "Team", icon: Users, count: db.dermatologists.length },
          { value: "notifications", label: "Notifications", icon: Bell },
          { value: "data", label: "Data & privacy", icon: ShieldCheck },
        ]}
      />

      {loading ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
          <SkeletonCard lines={5} />
          <Skeleton className="hidden h-[260px] rounded-2xl xl:block" />
        </div>
      ) : (
        <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
          {tab === "profile" && <ClinicProfileTab />}
          {tab === "team" && <TeamTab />}
          {tab === "notifications" && <NotificationsTab />}
          {tab === "data" && <DataPrivacyTab />}
        </motion.div>
      )}
    </>
  );
}
