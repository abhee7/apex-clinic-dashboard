import { useQuery } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { istToday } from "@/features/appointments/schedule";
import { useAuth } from "@/auth";
import { canOpen } from "@/lib/permissions";

/*
 * Small, cheap queries for the app shell (sidebar badges, attention list, global search).
 * Counts use `head: true` so no rows are transferred. RLS decides what each role can count.
 */

export interface ShellCounts {
  pendingRequests: number; // website/phone appointment requests awaiting review
  newLeads: number;
  followUpsDue: number; // leads with follow_up_date <= today and still open
  todayAppointments: number;
  outstandingInvoices: number;
  lowStock: number;
}

const OPEN_LEAD_STATUSES = ["new", "contacted", "interested", "appointment_requested"] as const;

async function count(q: PromiseLike<{ count: number | null; error: unknown }>) {
  const { count: c, error } = await q;
  if (error) throw error;
  return c ?? 0;
}

export function useShellCounts() {
  const { role } = useAuth();
  return useQuery({
    queryKey: ["shell", "counts", role],
    enabled: !!role,
    refetchInterval: 60_000,
    queryFn: async (): Promise<ShellCounts> => {
      const today = istToday(); // clinic date (Asia/Kolkata), not the browser's
      const s = db();
      const dayStart = new Date(`${today}T00:00:00+05:30`).toISOString();
      const dayEnd = new Date(`${today}T23:59:59.999+05:30`).toISOString();
      const [pendingRequests, newLeads, followUpsDue, todayAppointments, outstandingInvoices, lowStock] = await Promise.all([
        canOpen(role, "appointments") ? count(s.from("leads").select("id", { count: "exact", head: true }).eq("status", "appointment_requested")) : 0,
        canOpen(role, "leads") ? count(s.from("leads").select("id", { count: "exact", head: true }).eq("status", "new")) : 0,
        canOpen(role, "leads")
          ? count(s.from("leads").select("id", { count: "exact", head: true }).in("status", [...OPEN_LEAD_STATUSES]).lte("follow_up_date", today))
          : 0,
        canOpen(role, "appointments")
          ? count(
              s
                .from("appointments")
                .select("id", { count: "exact", head: true })
                .gte("starts_at", dayStart)
                .lte("starts_at", dayEnd)
                .in("status", ["confirmed", "checked_in", "in_consultation", "completed"]),
            )
          : 0,
        canOpen(role, "billing") ? count(s.from("invoices").select("id", { count: "exact", head: true }).in("status", ["issued", "partially_paid"])) : 0,
        canOpen(role, "inventory") ? count(s.from("inventory_low_stock").select("item_id", { count: "exact", head: true })) : 0,
      ]);
      return { pendingRequests, newLeads, followUpsDue, todayAppointments, outstandingInvoices, lowStock };
    },
  });
}

export interface SearchHit {
  kind: "patient" | "lead" | "appointment";
  id: string;
  title: string;
  subtitle: string;
  to: string;
}

/** Escape characters that have meaning inside a PostgREST or() / ilike filter. */
function safeTerm(q: string) {
  return q.replace(/[%_,().*\\]/g, " ").trim().slice(0, 60);
}

export function useGlobalSearch(query: string) {
  const { role } = useAuth();
  const term = safeTerm(query);
  return useQuery({
    queryKey: ["shell", "search", term, role],
    enabled: !!role && term.length >= 2,
    staleTime: 10_000,
    queryFn: async (): Promise<SearchHit[]> => {
      const s = db();
      const digits = term.replace(/\D/g, "");
      const phoneFilter = digits.length >= 4 ? `,phone_e164.ilike.%${digits.slice(-10)}%` : "";
      const like = `%${term}%`;
      const [patients, leads] = await Promise.all([
        canOpen(role, "patients")
          ? s
              .from("patients")
              .select("id, patient_no, full_name, phone_e164")
              .neq("status", "merged")
              .or(`full_name.ilike.${like},patient_no.ilike.${like},email.ilike.${like}${phoneFilter}`)
              .order("full_name")
              .limit(6)
          : Promise.resolve({ data: [], error: null }),
        canOpen(role, "leads")
          ? s
              .from("leads")
              .select("id, lead_no, full_name, phone_e164, status")
              .or(`full_name.ilike.${like},lead_no.ilike.${like},enquiry_ref.ilike.${like}${phoneFilter}`)
              .order("created_at", { ascending: false })
              .limit(5)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (patients.error) throw patients.error;
      if (leads.error) throw leads.error;
      return [
        ...(patients.data ?? []).map((p) => ({
          kind: "patient" as const,
          id: p.id,
          title: p.full_name,
          subtitle: [p.patient_no, p.phone_e164].filter(Boolean).join(" · "),
          to: `/patients?id=${p.id}`,
        })),
        ...(leads.data ?? []).map((l) => ({
          kind: "lead" as const,
          id: l.id,
          title: l.full_name,
          subtitle: [l.lead_no, l.phone_e164, l.status.replace(/_/g, " ")].filter(Boolean).join(" · "),
          to: `/leads?id=${l.id}`,
        })),
      ];
    },
  });
}
