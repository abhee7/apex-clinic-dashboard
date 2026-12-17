import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, CalendarX2, Plus, Trash2 } from "lucide-react";
import { useAddHoliday, useBookedOnDate, useDeleteHoliday, useHolidays, useUpdateClinicSettings, type ClinicSettingsRow, type HolidayRow } from "@/data/api/settings";
import { errorMessage } from "@/lib/supabase";
import { istToday } from "@/features/appointments/schedule";
import { formatWeekday, pluralize } from "@/lib/utils";
import { Button, Card, CardBody, CardHeader, ConfirmDialog, EmptyState, Field, Input, Skeleton, useToast } from "@/components/ui";
import { SaveBar } from "./SaveBar";
import { WeekRangesEditor, normaliseWeek, validateWeek, type Week } from "./WeekRangesEditor";

export function HoursTab({ settings }: { settings: ClinicSettingsRow }) {
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px] xl:gap-6">
      <WeeklyHoursCard settings={settings} />
      <HolidaysCard />
    </div>
  );
}

function WeeklyHoursCard({ settings }: { settings: ClinicSettingsRow }) {
  const toast = useToast();
  const update = useUpdateClinicSettings();
  const saved = useMemo(() => normaliseWeek(settings.weekly_hours), [settings.weekly_hours]);
  const [draft, setDraft] = useState<Week>(saved);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched) setDraft(saved);
  }, [saved, touched]);

  const dirty = JSON.stringify(normaliseWeek(draft)) !== JSON.stringify(saved);
  const invalid = Object.keys(validateWeek(draft)).length > 0;

  const save = () => {
    if (invalid) {
      toast({ tone: "error", title: "Fix the highlighted days first" });
      return;
    }
    update.mutate(
      { weekly_hours: normaliseWeek(draft) },
      {
        onSuccess: () => {
          setTouched(false);
          toast({ title: "Opening hours saved", description: "New bookings must fit these hours. Existing appointments are not moved." });
        },
        onError: (e) => toast({ tone: "error", title: "Couldn't save the hours", description: errorMessage(e) }),
      },
    );
  };

  return (
    <div>
      <Card>
        <CardHeader title="Opening hours" subtitle="Appointments can only be booked inside these hours (and each dermatologist's own availability)." icon={CalendarClock} />
        <CardBody>
          <WeekRangesEditor
            value={draft}
            onChange={(w) => {
              setTouched(true);
              setDraft(w);
            }}
            closedLabel="Closed"
            defaultRange={["11:00", "20:00"]}
            disabled={update.isPending}
          />
          <p className="mt-3 text-[12px] text-ink-500">Use more than one range for a lunch break, e.g. 11:00–14:00 and 15:00–21:00.</p>
        </CardBody>
      </Card>
      <SaveBar
        show={dirty}
        saving={update.isPending}
        onSave={save}
        onDiscard={() => {
          setTouched(false);
          setDraft(saved);
        }}
        message={invalid ? "Some days need fixing" : "Unsaved changes to opening hours"}
      />
    </div>
  );
}

function HolidaysCard() {
  const toast = useToast();
  const [scope, setScope] = useState<"upcoming" | "past">("upcoming");
  const list = useHolidays(scope);
  const add = useAddHoliday();
  const del = useDeleteHoliday();
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState<HolidayRow | null>(null);
  const booked = useBookedOnDate(date);
  const today = istToday();

  const submit = () => {
    if (!date || !reason.trim()) return;
    add.mutate(
      { holiday_date: date, reason },
      {
        onSuccess: () => {
          const n = booked.data ?? 0;
          toast({
            title: `${formatWeekday(date)} marked as a holiday`,
            description: n ? `${pluralize(n, "existing appointment")} on that day still need to be moved.` : "No new appointments can be booked that day.",
            tone: n ? "info" : "success",
          });
          setDate("");
          setReason("");
        },
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      },
    );
  };

  return (
    <Card className="xl:self-start">
      <CardHeader
        title="Holidays"
        subtitle="Days the clinic is closed. Booking is blocked on these dates."
        icon={CalendarX2}
        action={
          <Button variant="ghost" size="xs" onClick={() => setScope((s) => (s === "upcoming" ? "past" : "upcoming"))}>
            {scope === "upcoming" ? "Show past" : "Show upcoming"}
          </Button>
        }
      />
      <CardBody>
        <div className="rounded-xl bg-canvas/60 p-3.5 ring-1 ring-inset ring-line">
          <div className="grid gap-3 sm:grid-cols-[150px_minmax(0,1fr)] xl:grid-cols-1">
            <Field label="Date" required>
              {(id) => <Input id={id} type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} />}
            </Field>
            <Field label="Reason" required>
              {(id) => <Input id={id} value={reason} maxLength={200} placeholder="e.g. Diwali" onChange={(e) => setReason(e.target.value)} />}
            </Field>
          </div>
          {date && (booked.data ?? 0) > 0 && (
            <p className="mt-2.5 flex items-start gap-1.5 text-[12px] text-amber-800">
              <AlertTriangle size={13} className="mt-px shrink-0" />
              {pluralize(booked.data ?? 0, "appointment")} already booked that day. Marking it a holiday won't move them; reschedule them from Appointments.
            </p>
          )}
          <div className="mt-3 flex justify-end">
            <Button variant="primary" size="sm" icon={Plus} onClick={submit} disabled={!date || !reason.trim()} loading={add.isPending}>
              Add holiday
            </Button>
          </div>
        </div>

        <div className="mt-4">
          {list.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : list.isError ? (
            <p className="text-[13px] text-rose-600">{errorMessage(list.error)}</p>
          ) : !list.data?.length ? (
            <EmptyState compact icon={CalendarX2} title={scope === "upcoming" ? "No upcoming holidays" : "No past holidays"} description={scope === "upcoming" ? "Add festival and closure days ahead of time." : undefined} />
          ) : (
            <ul className="divide-y divide-line">
              {list.data.map((h) => (
                <li key={h.holiday_date} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-medium text-ink-900">{formatWeekday(h.holiday_date)}, {h.holiday_date.slice(0, 4)}</p>
                    <p className="truncate text-[12.5px] text-ink-500">{h.reason}</p>
                  </div>
                  {scope === "upcoming" && <Button variant="ghost" size="icon-sm" icon={Trash2} aria-label={`Remove holiday on ${h.holiday_date}`} onClick={() => setConfirm(h)} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardBody>
      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        danger
        title="Remove this holiday?"
        description={confirm ? `${formatWeekday(confirm.holiday_date)} (${confirm.reason}) becomes a normal working day and can be booked again.` : undefined}
        confirmLabel="Remove holiday"
        onConfirm={() =>
          confirm &&
          del.mutate(confirm.holiday_date, {
            onSuccess: () => toast({ title: "Holiday removed" }),
            onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
          })
        }
      />
    </Card>
  );
}
