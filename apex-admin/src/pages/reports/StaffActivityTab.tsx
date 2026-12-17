import { Activity, ShieldCheck } from "lucide-react";
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, Table, Td, Th, Tr } from "@/components/ui";
import { useNavigate } from "react-router-dom";
import { useReportStaffActivity, type Period } from "@/data/api/reports";
import { CHART } from "@/lib/status";
import { formatNumber, timeAgo } from "@/lib/utils";
import { ShareBar, sharePct } from "@/components/charts/chartKit";
import { ROLE_SHORT } from "@/components/charts/labels";
import { StatRow, StatTile, TabError, TabHeader, TabLoading, type CsvRows } from "./parts";

const fullStamp = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** Audit-log activity per staff member (owner/admin only: RLS on audit_log). */
export function StaffActivityTab({ period }: { period: Period }) {
  const navigate = useNavigate();
  const q = useReportStaffActivity(period);
  if (q.error && !q.data) return <TabError error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending || !q.data) return <TabLoading />;
  const rows = q.data;
  const totalActions = rows.reduce((s, r) => s + r.action_count, 0);
  const totalViews = rows.reduce((s, r) => s + r.records_viewed, 0);
  const max = rows.reduce((m, r) => Math.max(m, r.action_count), 0);

  const csv = (): CsvRows => [
    ["Staff activity (audit log)", `${period.from} to ${period.to}`],
    [],
    ["Staff member", "Role", "Recorded actions", "Clinical records viewed", "Last action"],
    ...rows.map((r) => [r.actor_name ?? "Former staff member", r.actor_role ?? "", r.action_count, r.records_viewed, r.last_action_at]),
  ];

  return (
    <div className="space-y-4 lg:space-y-5">
      <TabHeader
        title="Staff activity"
        description="Changes and clinical-record views recorded in the audit log, per staff member."
        csv={csv}
        csvName="staff-activity"
        period={period}
        extra={
          <Button variant="ghost" size="sm" icon={ShieldCheck} onClick={() => navigate("/settings?tab=audit")}>
            Open audit log
          </Button>
        }
      />
      <StatRow>
        <StatTile label="Active staff" value={formatNumber(rows.length)} hint="with recorded activity" />
        <StatTile label="Recorded actions" value={formatNumber(totalActions)} />
        <StatTile label="Clinical records viewed" value={formatNumber(totalViews)} hint="audited read access" />
      </StatRow>
      <Card className="overflow-hidden">
        <CardHeader icon={Activity} title="Activity by staff member" subtitle="Most active first" />
        {rows.length === 0 ? (
          <EmptyState compact icon={Activity} title="No recorded activity in this period" description="Every change to patient, clinical and billing records is logged here." />
        ) : (
          <Table className="min-w-[620px]">
            <thead>
              <tr>
                <Th>Staff member</Th>
                <Th className="text-right">Actions</Th>
                <Th className="w-[26%]">Share</Th>
                <Th className="text-right">Records viewed</Th>
                <Th className="text-right">Last action</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <Tr key={r.actor_id}>
                  <Td>
                    <span className="flex items-center gap-2.5">
                      <Avatar name={r.actor_name ?? "?"} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-ink-900">{r.actor_name ?? "Former staff member"}</span>
                        {r.actor_role && (
                          <Badge size="sm" tone="neutral" className="mt-0.5">
                            {ROLE_SHORT[r.actor_role] ?? r.actor_role}
                          </Badge>
                        )}
                      </span>
                    </span>
                  </Td>
                  <Td className="text-right font-semibold text-ink-900 tabular">{formatNumber(r.action_count)}</Td>
                  <Td>
                    <ShareBar pct={sharePct(r.action_count, max)} color={CHART.navy} delay={i * 40} />
                  </Td>
                  <Td className="text-right tabular">{formatNumber(r.records_viewed)}</Td>
                  <Td className="whitespace-nowrap text-right text-[12.5px] text-ink-500" title={fullStamp.format(new Date(r.last_action_at))}>
                    {timeAgo(r.last_action_at)}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
