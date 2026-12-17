import type { Activity } from "@/types";

/** Deep link for an activity's record ("/leads?id=LD-1042"), or null when it has none. */
export function activityTarget(a: Pick<Activity, "kind" | "refId">): string | null {
  if (!a.refId) return null;
  switch (a.kind) {
    case "lead":
      return `/leads?id=${a.refId}`;
    case "patient":
      return `/patients?id=${a.refId}`;
    case "appointment":
      return `/appointments?id=${a.refId}`;
    case "payment":
      return `/payments?id=${a.refId}`;
    default:
      return null;
  }
}
