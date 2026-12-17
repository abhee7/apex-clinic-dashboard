import { useMemo } from "react";
import { useData } from "@/data/store";
import { getKpis, monthlySeries } from "@/data/selectors";
import { useSimulatedLoading } from "@/lib/hooks";
import { ActivityFeed } from "./ActivityFeed";
import { CollectionsCard } from "./CollectionsCard";
import { ConsultationsChart } from "./ConsultationsChart";
import { KpiGrid } from "./KpiGrid";
import { LeadFunnel } from "./LeadFunnel";
import { OverviewHeader } from "./OverviewHeader";
import { OverviewSkeleton } from "./OverviewSkeleton";
import { PatientMixChart } from "@/components/charts/PatientMixChart";
import { QuickActions } from "./QuickActions";
import { RecentLeads } from "./RecentLeads";
import { RevenueChart } from "./RevenueChart";
import { TodaySchedule } from "./TodaySchedule";
import { TreatmentDonut } from "./TreatmentDonut";
import { UpcomingList } from "./UpcomingList";

/** Row grid: 1 column on phones, 12 from tablet up. Cards stretch to equal heights per row. */
const ROW = "grid grid-cols-1 gap-4 md:grid-cols-12 lg:gap-5";

export default function OverviewPage() {
  const loading = useSimulatedLoading();
  const { db } = useData();
  const kpis = useMemo(() => getKpis(db), [db]);
  // one 12-month series shared by every monthly chart (each slices the months it shows)
  const series = useMemo(() => monthlySeries(db, 12), [db]);
  const newWaiting = useMemo(() => db.leads.filter((l) => l.status === "New").length, [db.leads]);

  return (
    <>
      <OverviewHeader
        adminName={db.settings.adminName}
        todayCount={kpis.todaysConsultations.value}
        newEnquiries={newWaiting}
        pending={kpis.pendingPayments.value}
      />

      {loading ? (
        <OverviewSkeleton />
      ) : (
        <div className="space-y-4 lg:space-y-5">
          <KpiGrid kpis={kpis} />

          <div className={ROW}>
            <RevenueChart series={series} mtdChange={kpis.monthlyRevenue.change} className="h-full md:col-span-12 xl:col-span-8" />
            <TodaySchedule db={db} className="h-full md:col-span-12 xl:col-span-4" />
          </div>

          <div className={ROW}>
            <ConsultationsChart series={series}className="h-full md:col-span-6 xl:col-span-4" />
            <LeadFunnel db={db} className="h-full md:col-span-6 xl:col-span-4" />
            <TreatmentDonut db={db} className="h-full md:col-span-12 xl:col-span-4" />
          </div>

          <div className={ROW}>
            <PatientMixChart series={series} className="h-full md:col-span-6 xl:col-span-4" />
            <CollectionsCard db={db} series={series} className="h-full md:col-span-6 xl:col-span-4" />
            <UpcomingList db={db} className="h-full md:col-span-12 xl:col-span-4" />
          </div>

          <div className={ROW}>
            <RecentLeads db={db} className="h-full md:col-span-12 xl:col-span-5" />
            <ActivityFeed db={db} className="h-full md:col-span-6 xl:col-span-4" />
            <QuickActions db={db} className="h-full md:col-span-6 xl:col-span-3" />
          </div>
        </div>
      )}
    </>
  );
}
