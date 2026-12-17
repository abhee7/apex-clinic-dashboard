import { useMemo } from "react";
import { Activity, Boxes, CalendarCheck2, HandCoins, IndianRupee, Megaphone, Package, Printer } from "lucide-react";
import { Button, PageHeader, Tabs, type SegmentOption } from "@/components/ui";
import { useAuth } from "@/auth";
import { canOpen } from "@/lib/permissions";
import { useDeepLink, usePersistentState } from "@/lib/hooks";
import { clinicToday, useReportOverview } from "@/data/api/reports";
import { PeriodPicker } from "@/components/charts/PeriodPicker";
import { PRESET_LABEL, isValidPeriodState, periodText, resolvePeriod, type PeriodState } from "@/components/charts/period";
import { AppointmentsTab } from "./AppointmentsTab";
import { InventoryTab } from "./InventoryTab";
import { LeadsTab } from "./LeadsTab";
import { OutstandingTab } from "./OutstandingTab";
import { PackagesTab } from "./PackagesTab";
import { RevenueTab } from "./RevenueTab";
import { StaffActivityTab } from "./StaffActivityTab";
import { SummaryStrip } from "./SummaryStrip";

type TabKey = "revenue" | "outstanding" | "appointments" | "leads" | "packages" | "inventory" | "staff";

const ALL_TABS: (SegmentOption<TabKey> & { adminOnly?: boolean })[] = [
  { value: "revenue", label: "Revenue", icon: IndianRupee },
  { value: "outstanding", label: "Outstanding", icon: HandCoins },
  { value: "appointments", label: "Appointments", icon: CalendarCheck2 },
  { value: "leads", label: "Leads", icon: Megaphone },
  { value: "packages", label: "Packages", icon: Package },
  { value: "inventory", label: "Inventory", icon: Boxes },
  { value: "staff", label: "Staff activity", icon: Activity, adminOnly: true },
];

const PRESETS = ["month", "lastMonth", "last30", "last90", "fy", "last12m"] as const;
const DEFAULT_PERIOD: PeriodState = { preset: "month" };

/* Print: hide app chrome + page controls, flatten shadows. Only mounted while Reports is open. */
const PRINT_CSS = `
@media print {
  aside, header, nav, [data-print-hide], [role="tablist"] { display: none !important; }
  html, body { background: #fff !important; }
  main { padding: 0 !important; max-width: none !important; }
  [data-report] .shadow-card { box-shadow: none !important; border: 1px solid #ebe8e1; }
  [data-report] .rounded-2xl { break-inside: avoid; }
  [data-report] .scroll-thin { overflow: visible !important; max-height: none !important; }
  [data-print-only] { display: block !important; }
}
`;

export default function ReportsPage() {
  const { role } = useAuth();
  const { params, set } = useDeepLink();
  const today = clinicToday();
  const isAdmin = role === "owner" || role === "admin";
  const showMoney = canOpen(role, "billing");

  const tabs = useMemo(() => ALL_TABS.filter((t) => !t.adminOnly || isAdmin), [isAdmin]);
  const requested = params.get("tab") as TabKey | null;
  const tab: TabKey = requested && tabs.some((t) => t.value === requested) ? requested : "revenue";

  const [stored, setStored] = usePersistentState<PeriodState>("apex.reports.period", DEFAULT_PERIOD);
  const state: PeriodState =
    isValidPeriodState(stored) && (stored.preset === "custom" || (PRESETS as readonly string[]).includes(stored.preset)) ? stored : DEFAULT_PERIOD;
  const period = useMemo(() => resolvePeriod(state, today), [state, today]);
  const ov = useReportOverview(period);
  const activeLabel = tabs.find((t) => t.value === tab)?.label ?? "Reports";

  return (
    <>
      <style>{PRINT_CSS}</style>
      <PageHeader
        eyebrow={
          <span>
            {state.preset === "custom" ? "Custom range" : PRESET_LABEL[state.preset]} · {periodText(period)}
          </span>
        }
        title="Reports"
        description="Revenue, collections, appointments, enquiries, packages, stock and team activity from live clinic data."
        actions={
          <div data-print-hide className="flex flex-wrap items-center gap-2">
            <PeriodPicker presets={[...PRESETS]} value={state} resolved={period} today={today} onChange={setStored} />
            <Button variant="secondary" size="sm" icon={Printer} onClick={() => window.print()}>
              Print
            </Button>
          </div>
        }
      />

      <div data-report className="space-y-4 lg:space-y-5">
        <p data-print-only className="hidden text-[13px] text-ink-700">
          {activeLabel} report · {periodText(period)} · printed {new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
        </p>

        <SummaryStrip data={ov.data} loading={ov.isPending} error={ov.error} onRetry={() => void ov.refetch()} showMoney={showMoney} />

        <Tabs options={tabs} value={tab} onChange={(t) => set("tab", t === "revenue" ? null : t)} />

        {tab === "revenue" && <RevenueTab period={period} today={today} />}
        {tab === "outstanding" && <OutstandingTab today={today} />}
        {tab === "appointments" && <AppointmentsTab period={period} />}
        {tab === "leads" && <LeadsTab period={period} />}
        {tab === "packages" && <PackagesTab period={period} today={today} />}
        {tab === "inventory" && <InventoryTab period={period} today={today} />}
        {tab === "staff" && isAdmin && <StaffActivityTab period={period} />}
      </div>
    </>
  );
}
