import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Info } from "lucide-react";
import { useSaveAvailability, useStaffAvailability } from "@/data/api/staff";
import { useClinicSettings } from "@/data/api/settings";
import { errorMessage } from "@/lib/supabase";
import { Button, Skeleton, useToast } from "@/components/ui";
import { WeekRangesEditor, emptyWeek, normaliseWeek, validateWeek, type Week } from "@/pages/settings/WeekRangesEditor";
import { DAYS, hhmm } from "./staffUtils";

/** Weekly availability of a dermatologist (staff_availability rows; several ranges per weekday). */
export function AvailabilityEditor({ staffId, firstName }: { staffId: string; firstName: string }) {
  const toast = useToast();
  const avail = useStaffAvailability(staffId);
  const clinic = useClinicSettings();
  const save = useSaveAvailability();

  const saved = useMemo<Week>(() => {
    const w = emptyWeek();
    for (const r of avail.data ?? []) {
      const d = DAYS.find((x) => x.iso === r.weekday);
      if (d) w[d.key].push([hhmm(r.start_time), hhmm(r.end_time)]);
    }
    return normaliseWeek(w);
  }, [avail.data]);

  const [draft, setDraft] = useState<Week>(saved);
  useEffect(() => setDraft(saved), [saved]);

  const dirty = JSON.stringify(normaliseWeek(draft)) !== JSON.stringify(saved);
  const invalid = Object.keys(validateWeek(draft)).length > 0;
  const hasRows = (avail.data?.length ?? 0) > 0;
  const draftEmpty = DAYS.every((d) => draft[d.key].length === 0);

  if (avail.isLoading || clinic.isLoading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    );
  }
  if (avail.isError) return <p className="text-[13px] text-rose-600">{errorMessage(avail.error)}</p>;

  const onSave = () => {
    const ranges = DAYS.flatMap((d) => normaliseWeek(draft)[d.key].map(([start, end]) => ({ weekday: d.iso, start, end })));
    save.mutate(
      { staffId, ranges },
      {
        onSuccess: () =>
          toast({
            title: "Availability saved",
            description: ranges.length ? `New bookings for ${firstName} must fit these hours.` : `${firstName} now follows the clinic's opening hours.`,
          }),
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      },
    );
  };

  return (
    <div>
      <div className="mb-3 flex items-start gap-2.5 rounded-xl bg-brand-50/50 px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-600 ring-1 ring-inset ring-brand-100">
        <Info size={15} className="mt-0.5 shrink-0 text-brand-700" />
        <p>
          {!draftEmpty ? (
            <>Appointments with {firstName} can only be booked inside these hours <em>and</em> the clinic's opening hours. Existing bookings are not changed.</>
          ) : hasRows ? (
            <>
              Every day is switched off. Saving removes {firstName}'s personal hours, and they can then be booked whenever the clinic is open. To block days
              off, add leave instead.
            </>
          ) : (
            <>No personal hours are set, so {firstName} can be booked whenever the clinic is open. Switch on a day to set specific hours.</>
          )}
        </p>
      </div>
      <WeekRangesEditor value={draft} onChange={setDraft} reference={clinic.data?.weekly_hours ?? null} closedLabel="Not available" disabled={save.isPending} />
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {dirty && (
          <Button variant="ghost" onClick={() => setDraft(saved)} disabled={save.isPending}>
            Discard
          </Button>
        )}
        <Button variant="primary" icon={CalendarClock} onClick={onSave} disabled={!dirty || invalid} loading={save.isPending}>
          Save availability
        </Button>
      </div>
    </div>
  );
}
