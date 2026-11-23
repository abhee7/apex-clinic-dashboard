import { Bell } from "lucide-react";
import { useData } from "@/data/store";
import { Card, CardHeader, Switch, useToast } from "@/components/ui";
import type { ClinicSettings } from "@/types";

type NotifKey = keyof ClinicSettings["notifications"];

const ROWS: { key: NotifKey; label: string; description: string }[] = [
  { key: "newLead", label: "New enquiries", description: "Alert the front desk when a website, WhatsApp or walk-in enquiry arrives." },
  { key: "appointmentReminders", label: "Appointment reminders", description: "Send patients a reminder the day before and two hours ahead of their consultation." },
  { key: "paymentReceipts", label: "Payment receipts", description: "Email or WhatsApp a receipt automatically whenever a payment is collected." },
  { key: "dailySummary", label: "Daily summary", description: "A short evening digest of consultations, collections and new enquiries." },
];

export function NotificationsTab() {
  const { db, updateSettings } = useData();
  const toast = useToast();
  const n = db.settings.notifications;

  const toggle = (key: NotifKey, value: boolean) => {
    updateSettings({ notifications: { ...n, [key]: value } });
    const label = ROWS.find((r) => r.key === key)?.label ?? "Notification";
    toast({ title: `${label} ${value ? "turned on" : "turned off"}`, tone: value ? "success" : "info" });
  };

  return (
    <Card className="max-w-[820px]">
      <CardHeader title="Notifications" subtitle="Choose what the clinic team and patients are notified about. Changes save instantly." icon={Bell} />
      <div className="divide-y divide-line px-5 pb-2">
        {ROWS.map((r) => (
          <div key={r.key} className="py-4">
            <Switch checked={n[r.key]} onChange={(v) => toggle(r.key, v)} label={r.label} description={r.description} />
          </div>
        ))}
      </div>
    </Card>
  );
}
