import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarOff, Plus, Trash2 } from "lucide-react";
import { useAddLeave, useDeleteLeave, useLeaveConflicts, useStaffLeave, type LeaveEntry } from "@/data/api/staff";
import { errorMessage } from "@/lib/supabase";
import { daysBetween } from "@/lib/dates";
import { istToday } from "@/features/appointments/schedule";
import { formatDate, pluralize } from "@/lib/utils";
import { Badge, Button, ConfirmDialog, EmptyState, Field, Input, Skeleton, useToast } from "@/components/ui";
import { formatDateTimeIST } from "./staffUtils";

/** Leave (date ranges) for a dermatologist. Bookings are blocked on leave days; existing ones are listed so they can be moved. */
export function LeaveManager({ staffId, firstName }: { staffId: string; firstName: string }) {
  const toast = useToast();
  const leave = useStaffLeave(staffId);
  const add = useAddLeave();
  const del = useDeleteLeave();
  const today = istToday();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [showPast, setShowPast] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<LeaveEntry | null>(null);

  const rangeError = from && to && to < from ? "The last day must be on or after the first day." : reason.length > 200 ? "Keep the reason under 200 characters." : null;
  const conflicts = useLeaveConflicts(staffId, from, to || from);
  const upcoming = (leave.data ?? []).filter((l) => l.to >= today).sort((a, b) => a.from.localeCompare(b.from));
  const past = (leave.data ?? []).filter((l) => l.to < today);
  const overlapsExisting = from && (leave.data ?? []).some((l) => l.from <= (to || from) && l.to >= from);

  const submit = () => {
    if (!from || rangeError) return;
    add.mutate(
      { staffId, from, to: to || from, reason: reason || null },
      {
        onSuccess: () => {
          const n = conflicts.data?.total ?? 0;
          toast({
            title: "Leave added",
            description: n ? `${pluralize(n, "existing appointment")} still need to be rescheduled.` : `New bookings with ${firstName} are blocked on these days.`,
            tone: n ? "info" : "success",
          });
          setFrom("");
          setTo("");
          setReason("");
        },
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      },
    );
  };

  return (
    <div className="space-y-5">
      {/* Add leave */}
      <div className="rounded-xl bg-canvas/60 p-4 ring-1 ring-inset ring-line">
        <p className="mb-3 text-[13px] font-semibold text-ink-900">Add leave</p>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr]">
          <Field label="First day" required>
            {(id) => <Input id={id} type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} />}
          </Field>
          <Field label="Last day" hint="Leave blank for a single day.">
            {(id) => <Input id={id} type="date" min={from || today} value={to} onChange={(e) => setTo(e.target.value)} invalid={!!(from && to && to < from)} />}
          </Field>
          <Field label="Reason" optional className="sm:col-span-2" hint="Visible to staff who manage schedules.">
            {(id) => <Input id={id} value={reason} maxLength={200} placeholder="e.g. Conference, personal leave" onChange={(e) => setReason(e.target.value)} />}
          </Field>
        </div>
        {rangeError && (
          <p role="alert" className="mt-2 text-[12px] font-medium text-rose-600">
            {rangeError}
          </p>
        )}
        {overlapsExisting && !rangeError && <p className="mt-2 text-[12px] text-amber-700">This overlaps leave that is already recorded.</p>}
        {from && !rangeError && conflicts.data && conflicts.data.total > 0 && (
          <div className="mt-3 rounded-xl bg-amber-50 px-3.5 py-3 ring-1 ring-inset ring-amber-200">
            <p className="flex items-center gap-2 text-[12.5px] font-semibold text-amber-900">
              <AlertTriangle size={14} />
              {pluralize(conflicts.data.total, "appointment")} already booked with {firstName} in this period
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-amber-800">
              Leave stops new bookings but does not move existing ones. After saving, reschedule or reassign these:
            </p>
            <ul className="mt-2 space-y-1">
              {conflicts.data.rows.map((a) => (
                <li key={a.id} className="text-[12.5px]">
                  <Link to={`/appointments?id=${a.id}`} className="font-medium text-amber-900 underline-offset-2 hover:underline">
                    {a.appt_no}
                  </Link>{" "}
                  <span className="text-amber-800">
                    · {formatDateTimeIST(a.starts_at)}
                    {a.patient?.full_name ? ` · ${a.patient.full_name}` : ""}
                  </span>
                </li>
              ))}
              {conflicts.data.total > conflicts.data.rows.length && (
                <li className="text-[12px] text-amber-800">…and {conflicts.data.total - conflicts.data.rows.length} more</li>
              )}
            </ul>
          </div>
        )}
        <div className="mt-3 flex justify-end">
          <Button variant="primary" icon={Plus} onClick={submit} disabled={!from || !!rangeError} loading={add.isPending}>
            Add leave
          </Button>
        </div>
      </div>

      {/* List */}
      {leave.isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : leave.isError ? (
        <p className="text-[13px] text-rose-600">{errorMessage(leave.error)}</p>
      ) : upcoming.length === 0 && past.length === 0 ? (
        <EmptyState compact icon={CalendarOff} title="No leave recorded" description={`Add ${firstName}'s planned leave so nobody books them on those days.`} />
      ) : (
        <div>
          <p className="mb-2 text-[12px] font-medium uppercase tracking-[0.04em] text-ink-500">Current and upcoming</p>
          {upcoming.length === 0 ? (
            <p className="text-[13px] text-ink-400">Nothing upcoming.</p>
          ) : (
            <ul className="divide-y divide-line rounded-xl ring-1 ring-line">
              {upcoming.map((l) => (
                <LeaveItem key={l.id} l={l} staffId={staffId} today={today} onDelete={() => setConfirmDelete(l)} />
              ))}
            </ul>
          )}
          {past.length > 0 && (
            <div className="mt-4">
              <Button variant="ghost" size="xs" onClick={() => setShowPast((v) => !v)}>
                {showPast ? "Hide past leave" : `Show past leave (${past.length})`}
              </Button>
              {showPast && (
                <ul className="mt-2 divide-y divide-line rounded-xl ring-1 ring-line">
                  {past.map((l) => (
                    <LeaveItem key={l.id} l={l} staffId={staffId} today={today} onDelete={() => setConfirmDelete(l)} />
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        danger
        title="Remove this leave?"
        description={confirmDelete ? `${firstName} becomes bookable again from ${formatDate(confirmDelete.from)} to ${formatDate(confirmDelete.to)}.` : undefined}
        confirmLabel="Remove leave"
        onConfirm={() =>
          confirmDelete &&
          del.mutate(
            { id: confirmDelete.id, staffId },
            {
              onSuccess: () => toast({ title: "Leave removed" }),
              onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
            },
          )
        }
      />
    </div>
  );
}

function LeaveItem({ l, staffId, today, onDelete }: { l: LeaveEntry; staffId: string; today: string; onDelete: () => void }) {
  const days = daysBetween(l.from, l.to) + 1;
  const current = l.from <= today && l.to >= today;
  const conflicts = useLeaveConflicts(l.to >= today ? staffId : null, l.from < today ? today : l.from, l.to);
  return (
    <li className="flex items-start gap-3 px-3.5 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium text-ink-900">
          {l.from === l.to ? formatDate(l.from) : `${formatDate(l.from)} – ${formatDate(l.to)}`}
          <span className="text-[12px] font-normal text-ink-500">{pluralize(days, "day")}</span>
          {current && (
            <Badge tone="amber" size="sm" dot>
              On leave now
            </Badge>
          )}
        </p>
        {l.reason && <p className="mt-0.5 text-[12.5px] text-ink-500">{l.reason}</p>}
        {conflicts.data && conflicts.data.total > 0 && (
          <p className="mt-1 flex items-center gap-1.5 text-[12px] text-amber-700">
            <AlertTriangle size={12.5} />
            {pluralize(conflicts.data.total, "booked appointment")} during this leave need rescheduling
            {conflicts.data.rows[0] && (
              <Link to={`/appointments?id=${conflicts.data.rows[0].id}`} className="font-medium underline-offset-2 hover:underline">
                (open {conflicts.data.rows[0].appt_no})
              </Link>
            )}
          </p>
        )}
      </div>
      <Button variant="ghost" size="icon-sm" icon={Trash2} aria-label="Remove leave" onClick={onDelete} />
    </li>
  );
}
