import { useState } from "react";
import { Database, Download, Globe, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import { useData } from "@/data/store";
import { Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, useToast } from "@/components/ui";
import { usePersistentState } from "@/lib/hooks";
import { formatDate, formatNumber, pluralize, timeAgo } from "@/lib/utils";
import { todayISO } from "@/lib/dates";

const LAST_SYNC_KEY = "apex.crm.lastWebsiteSync";

export function DataPrivacyTab() {
  const { db, syncWebsiteLeads, resetDemoData } = useData();
  const toast = useToast();
  const [lastSync, setLastSync] = usePersistentState<string>(LAST_SYNC_KEY, "");
  const [syncing, setSyncing] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const counts = [
    { label: "Leads", value: db.leads.length },
    { label: "Patients", value: db.patients.length },
    { label: "Appointments", value: db.appointments.length },
    { label: "Invoices", value: db.payments.length },
  ];

  const sync = () => {
    setSyncing(true);
    // brief delay so the action reads as a real sync
    window.setTimeout(() => {
      const n = syncWebsiteLeads();
      setLastSync(new Date().toISOString());
      setSyncing(false);
      toast(
        n > 0
          ? { title: `${pluralize(n, "new enquiry", "new enquiries")} imported`, description: "They're waiting in Leads with source “Website”." }
          : { title: "Already up to date", description: "No new website enquiries since the last sync.", tone: "info" },
      );
    }, 500);
  };

  const exportAll = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `apex-crm-export-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast({ title: "Export ready", description: "A JSON copy of all clinic data was downloaded." });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-2 xl:gap-6">
      {/* Website integration */}
      <Card className="lg:col-span-2">
        <CardHeader
          title="Website integration"
          subtitle="Enquiries from the APEX public website booking form flow into Leads."
          icon={Globe}
          action={
            <Badge tone="sage" dot>
              Connected · same-browser demo
            </Badge>
          }
        />
        <CardBody>
          <div className="grid gap-px overflow-hidden rounded-xl bg-line ring-1 ring-line sm:grid-cols-3">
            <div className="bg-canvas/60 px-4 py-3">
              <p className="text-[11.5px] text-ink-400">Website leads imported</p>
              <p className="mt-0.5 text-[20px] font-semibold tracking-[-0.03em] text-ink-900 tabular">{formatNumber(db.importedWebsiteIds.length)}</p>
            </div>
            <div className="bg-canvas/60 px-4 py-3">
              <p className="text-[11.5px] text-ink-400">Last sync</p>
              <p className="mt-1 text-[13.5px] font-medium text-ink-900">{lastSync ? `${timeAgo(lastSync)} · ${formatDate(lastSync)}` : "Not synced from this page yet"}</p>
            </div>
            <div className="flex items-center bg-canvas/60 px-4 py-3">
              <Button variant="secondary" icon={RefreshCw} onClick={sync} loading={syncing}>
                {syncing ? "Syncing…" : "Sync now"}
              </Button>
            </div>
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-ink-500">
            The public site saves enquiries in this browser's storage; the dashboard imports each one exactly once.
          </p>
        </CardBody>
      </Card>

      {/* Export */}
      <Card>
        <CardHeader title="Export all data" subtitle="Download a complete JSON copy of this clinic's records." icon={Database} />
        <CardBody>
          <div className="flex flex-wrap gap-2">
            {counts.map((c) => (
              <span key={c.label} className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[12px] text-ink-600">
                <span className="font-semibold text-ink-900 tabular">{formatNumber(c.value)}</span> {c.label}
              </span>
            ))}
          </div>
          <Button variant="secondary" icon={Download} className="mt-4" onClick={exportAll}>
            Export JSON
          </Button>
        </CardBody>
      </Card>

      {/* Reset */}
      <Card>
        <CardHeader title="Reset demo data" subtitle="Replace every record with a fresh set of sample data." icon={RotateCcw} />
        <CardBody>
          <p className="text-[12.5px] leading-relaxed text-ink-500">
            Useful before a walkthrough. Leads, patients, appointments, payments and settings are all re-seeded. This can't be undone.
          </p>
          <Button variant="danger" icon={RotateCcw} className="mt-4" onClick={() => setConfirmReset(true)}>
            Reset demo data
          </Button>
        </CardBody>
      </Card>

      {/* Privacy */}
      <div className="flex items-start gap-3 rounded-2xl bg-brand-50/50 px-5 py-4 ring-1 ring-inset ring-brand-100 lg:col-span-2">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-brand-700" />
        <div className="text-[12.5px] leading-relaxed text-ink-600">
          <p className="font-medium text-ink-800">Your data stays in this browser.</p>
          <p className="mt-0.5">
            This demo stores everything locally (localStorage) and sends nothing to a server. All patients and records are fictional. In production, keep clinical detail out of free-text notes and follow your data-protection obligations.
          </p>
        </div>
      </div>

      <ConfirmDialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        danger
        title="Reset demo data?"
        description="This replaces every lead, patient, appointment and payment in this browser with a fresh set of sample data. It can't be undone."
        confirmLabel="Reset data"
        onConfirm={() => {
          resetDemoData();
          setLastSync("");
          toast({ title: "Demo data reset", description: "A fresh set of sample records is loaded." });
        }}
      />
    </div>
  );
}
