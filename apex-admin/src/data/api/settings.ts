import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { db } from "@/lib/supabase";
import { istToday } from "@/features/appointments/schedule";
import { istDayRange } from "./common";
import type { ServiceCategory, Tables, TablesInsert, TablesUpdate } from "@/data/db";

/*
 * Clinic settings data layer: clinic profile (single row), weekly hours, holidays, services
 * catalogue, message templates, the signed-in user's own staff row and password, and the
 * configuration export. Reads are open to every staff member (RLS); writes are owner/admin only.
 */

export type ClinicSettingsRow = Tables<"clinic_settings">;
export type HolidayRow = Tables<"clinic_holidays">;
export type ServiceRow = Tables<"services">;
export type TemplateRow = Tables<"message_templates">;

/** Escape characters that have meaning inside a PostgREST or()/ilike filter. */
function safeTerm(q: string) {
  return q.replace(/[%_,().*\\]/g, " ").trim().slice(0, 60);
}

const NO_PERMISSION = "You don't have permission to change clinic settings. Ask an owner or administrator.";

/* ------------------------------------------------------------------ clinic settings */

export function useClinicSettings() {
  return useQuery({
    queryKey: ["settings", "clinic"],
    queryFn: async () => {
      const { data, error } = await db().from("clinic_settings").select("*").maybeSingle();
      if (error) throw error;
      return (data as ClinicSettingsRow | null) ?? null;
    },
  });
}

export function useUpdateClinicSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: TablesUpdate<"clinic_settings">) => {
      const { data, error } = await db().from("clinic_settings").update(patch).eq("id", true).select("*").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error(NO_PERMISSION);
      return data as ClinicSettingsRow;
    },
    onSuccess: (row) => {
      qc.setQueryData(["settings", "clinic"], row);
      void qc.invalidateQueries({ queryKey: ["settings"] });
    },
  });
}

/* ------------------------------------------------------------------ holidays */

export function useHolidays(scope: "upcoming" | "past") {
  return useQuery({
    queryKey: ["settings", "holidays", scope],
    queryFn: async () => {
      const today = istToday();
      const base = db().from("clinic_holidays").select("*");
      const { data, error } =
        scope === "upcoming"
          ? await base.gte("holiday_date", today).order("holiday_date").limit(200)
          : await base.lt("holiday_date", today).order("holiday_date", { ascending: false }).limit(100);
      if (error) throw error;
      return (data ?? []) as HolidayRow[];
    },
  });
}

export function useAddHoliday() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { holiday_date: string; reason: string }) => {
      const { error } = await db().from("clinic_holidays").insert({ holiday_date: input.holiday_date, reason: input.reason.trim() });
      if (error) {
        if ((error as { code?: string }).code === "23505") throw new Error("That date is already marked as a holiday.");
        throw error;
      }
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["settings", "holidays"] }),
  });
}

export function useDeleteHoliday() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (date: string) => {
      const { data, error } = await db().from("clinic_holidays").delete().eq("holiday_date", date).select("holiday_date");
      if (error) throw error;
      if (!data?.length) throw new Error(NO_PERMISSION);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["settings", "holidays"] }),
  });
}

/** Booked (requested/confirmed/in progress) appointments on a clinic date, to warn before closing that day. */
export function useBookedOnDate(date: string) {
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);
  return useQuery({
    queryKey: ["settings", "booked-on", date],
    enabled: valid,
    queryFn: async () => {
      const r = istDayRange(date);
      const { count, error } = await db()
        .from("appointments")
        .select("id", { count: "exact", head: true })
        .in("status", ["requested", "confirmed", "checked_in", "in_consultation"])
        .gte("starts_at", r.from)
        .lte("starts_at", r.to);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

/* ------------------------------------------------------------------ services */

export const SERVICES_PAGE_SIZE = 20;

export interface ServiceFilters {
  search: string;
  category: ServiceCategory | "all";
  status: "active" | "inactive" | "all";
  page: number;
}

export function useServicesList(f: ServiceFilters) {
  return useQuery({
    queryKey: ["settings", "services", f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = db().from("services").select("*", { count: "exact" });
      const term = safeTerm(f.search);
      if (term) q = q.or(`name.ilike.%${term}%,description.ilike.%${term}%`);
      if (f.category !== "all") q = q.eq("category", f.category);
      if (f.status !== "all") q = q.eq("is_active", f.status === "active");
      const from = (f.page - 1) * SERVICES_PAGE_SIZE;
      const { data, count, error } = await q.order("category").order("name").range(from, from + SERVICES_PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as ServiceRow[], total: count ?? 0 };
    },
  });
}

function serviceError(error: { code?: string; message?: string }) {
  if (error.code === "23505") return new Error("A service with this name already exists.");
  if (error.code === "23503") return new Error("This service is used by existing appointments, leads or invoices. Mark it inactive instead.");
  return error;
}

export function useSaveService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: TablesInsert<"services"> }) => {
      const s = db();
      const res = id ? await s.from("services").update(values).eq("id", id).select("id").maybeSingle() : await s.from("services").insert(values).select("id").maybeSingle();
      if (res.error) throw serviceError(res.error);
      if (!res.data) throw new Error(NO_PERMISSION);
    },
    onSuccess: () => void qc.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).includes("services") }),
  });
}

export function useSetServiceActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { data, error } = await db().from("services").update({ is_active: active }).eq("id", id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error(NO_PERMISSION);
    },
    onSuccess: () => void qc.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).includes("services") }),
  });
}

export function useDeleteService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await db().from("services").delete().eq("id", id).select("id");
      if (error) throw serviceError(error);
      if (!data?.length) throw new Error(NO_PERMISSION);
    },
    onSuccess: () => void qc.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).includes("services") }),
  });
}

/* ------------------------------------------------------------------ message templates */

export function useMessageTemplates() {
  return useQuery({
    queryKey: ["settings", "templates"],
    queryFn: async () => {
      const { data, error } = await db().from("message_templates").select("*").order("name");
      if (error) throw error;
      return (data ?? []) as TemplateRow[];
    },
  });
}

export function useUpdateTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ key, patch }: { key: string; patch: TablesUpdate<"message_templates"> }) => {
      const { data, error } = await db().from("message_templates").update(patch).eq("key", key).select("*").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error(NO_PERMISSION);
      return data as TemplateRow;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["settings", "templates"] }),
  });
}

/* ------------------------------------------------------------------ my profile */

export function useMyStaffRow(userId: string | null | undefined) {
  return useQuery({
    queryKey: ["settings", "me", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await db().from("staff").select("*").eq("id", userId!).maybeSingle();
      if (error) throw error;
      return (data as Tables<"staff"> | null) ?? null;
    },
  });
}

export function useUpdateMyProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ full_name, phone }: { full_name: string; phone: string | null }) => {
      // update_my_profile: any active staff member may change their own name and phone (nothing else).
      const { data, error } = await db().rpc("update_my_profile", { p_full_name: full_name, p_phone: phone });
      if (error) {
        const hint = (error as { hint?: string }).hint;
        if (hint === "invalid_phone") throw new Error("Enter a valid 10-digit Indian mobile number.");
        if (hint === "invalid_name") throw new Error("Enter your full name (1–120 characters).");
        if (hint === "forbidden") throw new Error("Your account isn't active. Ask an owner or administrator.");
        throw error;
      }
      return data;
    },
    onSuccess: () => void qc.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).toLowerCase().includes("staff") || q.queryKey[0] === "settings" }),
  });
}

/** Verify the current password, then set a new one. */
export function useChangePassword() {
  return useMutation({
    mutationFn: async ({ email, current, next }: { email: string; current: string; next: string }) => {
      const auth = db().auth;
      const check = await auth.signInWithPassword({ email, password: current });
      if (check.error) {
        if (/invalid login credentials/i.test(check.error.message)) throw new Error("Your current password is incorrect.");
        throw check.error;
      }
      const { error } = await auth.updateUser({ password: next });
      if (error) {
        if (/same.*password|different from the old/i.test(error.message)) throw new Error("Choose a password you haven't used for this account.");
        if (/weak|short|length|characters/i.test(error.message)) throw new Error("Choose a stronger password (at least 10 characters, with letters and numbers).");
        if (/reauthenticat/i.test(error.message)) throw new Error("For security, sign out and sign in again, then change your password.");
        throw error;
      }
    },
  });
}

/* ------------------------------------------------------------------ export */

/** Clinic configuration only (no patients, leads, appointments, money or staff contact details). */
export async function fetchClinicConfiguration() {
  const s = db();
  const [settings, holidays, services, templates, directory, availability, packages] = await Promise.all([
    s.from("clinic_settings").select("*").maybeSingle(),
    s.from("clinic_holidays").select("holiday_date, reason").order("holiday_date"),
    s.from("services").select("name, category, default_duration_min, default_price, description, is_active").order("name"),
    s.from("message_templates").select("key, name, body, wa_template_name, wa_variables, language, is_active").order("key"),
    s.from("staff_directory").select("id, full_name, role, calendar_tone, is_active").order("full_name"),
    s.from("staff_availability").select("staff_id, weekday, start_time, end_time").order("staff_id").order("weekday"),
    s.from("packages").select("name, sessions_count, price, validity_days, gst_rate, description, is_active").order("name"),
  ]);
  for (const r of [settings, holidays, services, templates, directory, availability, packages]) if (r.error) throw r.error;
  return {
    exported_at: new Date().toISOString(),
    kind: "apex-clinic-configuration",
    note: "Clinic configuration only. Contains no patient, lead, appointment, clinical or payment records.",
    clinic_settings: settings.data,
    clinic_holidays: holidays.data,
    services: services.data,
    packages: packages.data,
    message_templates: templates.data,
    staff: directory.data,
    staff_availability: availability.data,
  };
}
