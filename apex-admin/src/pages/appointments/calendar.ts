/* Calendar view model: appointments → positioned events (clinic time). */
import type { AppointmentStatus } from "@/data/db";
import { apptPersonName, type AppointmentFull, type StaffDirRow } from "@/data/api/appointments";
import { APPOINTMENT_TYPE_LABEL, istParts, isInactiveStatus, minutesBetween, toneFor, type ToneClasses } from "@/features/appointments/schedule";

export interface CalEvent {
  id: string;
  a: AppointmentFull;
  date: string;
  start: number;
  end: number;
  duration: number;
  dermId: string | null;
  name: string;
  status: AppointmentStatus;
  label: string;
}

export function toEvent(a: AppointmentFull): CalEvent {
  const p = istParts(a.starts_at);
  const duration = Math.max(5, minutesBetween(a.starts_at, a.ends_at));
  return {
    id: a.id,
    a,
    date: p.date,
    start: p.minutes,
    end: p.minutes + duration,
    duration,
    dermId: a.dermatologist_id,
    name: apptPersonName(a),
    status: a.status,
    label: a.service?.name ?? APPOINTMENT_TYPE_LABEL[a.type],
  };
}

export function groupByDate(list: readonly CalEvent[]): Map<string, CalEvent[]> {
  const map = new Map<string, CalEvent[]>();
  for (const e of list) {
    const arr = map.get(e.date);
    if (arr) arr.push(e);
    else map.set(e.date, [e]);
  }
  for (const arr of map.values()) arr.sort((x, y) => x.start - y.start);
  return map;
}

export type StatusFilter = "all" | "active" | AppointmentStatus;

export function matchesStatus(status: AppointmentStatus, filter: StatusFilter): boolean {
  if (filter === "all") return true;
  if (filter === "active") return !isInactiveStatus(status);
  return status === filter;
}

/** Tone lookup for a dermatologist id using staff_directory.calendar_tone. */
export function makeToneOf(staff: readonly StaffDirRow[]): (id: string | null) => ToneClasses {
  const map = new Map(staff.map((s) => [s.id, s.calendar_tone]));
  return (id) => toneFor(id ? map.get(id) ?? null : null, id);
}

export function makeNameOf(staff: readonly StaffDirRow[]): (id: string | null) => string | null {
  const map = new Map(staff.map((s) => [s.id, s.full_name]));
  return (id) => (id ? map.get(id) ?? null : null);
}

/** Expected fee of non-cancelled visits. */
export function expectedFees(list: readonly CalEvent[]): number {
  return list.filter((e) => !isInactiveStatus(e.status)).reduce((s, e) => s + Number(e.a.fee ?? 0), 0);
}
