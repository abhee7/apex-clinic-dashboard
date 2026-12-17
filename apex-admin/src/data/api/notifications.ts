import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { istDayRange } from "./common";
import type { NotificationStatus, Tables } from "@/data/db";

/*
 * WhatsApp message log (notifications). Rows are created server-side (queue_notification RPC and
 * triggers); staff can only send a queued message through the whatsapp-send Edge Function, or record
 * a manual wa.me send ('sent_manually'); sending/retrying lives in features/notifications/useSendMessage.
 */

export type NotificationRow = Tables<"notifications">;
export interface NotificationLogRow extends NotificationRow {
  patient: { full_name: string; patient_no: string } | null;
  lead: { full_name: string; lead_no: string } | null;
}

export const NOTIFICATIONS_PAGE_SIZE = 25;

export interface NotificationFilters {
  status: NotificationStatus | "attention" | "all";
  template: string | "all";
  from: string; // YYYY-MM-DD or ""
  to: string; // YYYY-MM-DD or ""
  phone: string;
  page: number;
}

const SELECT = "*, patient:patients(full_name, patient_no), lead:leads(full_name, lead_no)";

export function useNotificationsLog(f: NotificationFilters) {
  return useQuery({
    queryKey: ["notifications", "log", f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = db().from("notifications").select(SELECT, { count: "exact" });
      if (f.status === "attention") q = q.in("status", ["awaiting_configuration", "failed", "queued"]);
      else if (f.status !== "all") q = q.eq("status", f.status);
      if (f.template !== "all") q = q.eq("template_key", f.template);
      if (f.from) q = q.gte("created_at", istDayRange(f.from).from);
      if (f.to) q = q.lte("created_at", istDayRange(f.to).to);
      const digits = f.phone.replace(/\D/g, "").slice(-10);
      if (digits.length >= 3) q = q.ilike("to_phone", `%${digits}%`);
      const from = (f.page - 1) * NOTIFICATIONS_PAGE_SIZE;
      const { data, count, error } = await q.order("created_at", { ascending: false }).range(from, from + NOTIFICATIONS_PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as NotificationLogRow[], total: count ?? 0 };
    },
  });
}

export function useNotification(id: string | null) {
  return useQuery({
    queryKey: ["notifications", "one", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await db().from("notifications").select(SELECT).eq("id", id!).maybeSingle();
      if (error) throw error;
      return (data as unknown as NotificationLogRow | null) ?? null;
    },
  });
}

/** Messages that need someone's attention. */
export function useNotificationAttention(enabled = true) {
  return useQuery({
    queryKey: ["notifications", "attention"],
    enabled,
    refetchInterval: 60_000,
    queryFn: async () => {
      const s = db();
      const head = { count: "exact" as const, head: true };
      const [awaiting, failed, queued] = await Promise.all([
        s.from("notifications").select("id", head).eq("status", "awaiting_configuration"),
        s.from("notifications").select("id", head).eq("status", "failed"),
        s.from("notifications").select("id", head).eq("status", "queued"),
      ]);
      for (const r of [awaiting, failed, queued]) if (r.error) throw r.error;
      return { awaiting: awaiting.count ?? 0, failed: failed.count ?? 0, queued: queued.count ?? 0 };
    },
  });
}
