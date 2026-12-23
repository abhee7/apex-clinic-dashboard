/**
 * Database contract for the APEX clinic Supabase backend.
 *
 * Hand-written to mirror supabase/migrations/*.sql exactly, in the shape that
 * supabase-js expects for `createClient<Database>(url, anonKey)`.
 * Keep in sync with the migrations (owner: backend). Conventions:
 *   - uuid, date ("YYYY-MM-DD"), timestamptz (ISO string), daterange/tstzrange -> string
 *   - numeric -> number (PostgREST returns JSON numbers)
 *   - columns filled by triggers (numbers, refs, totals, stamps) are optional on Insert
 *     and any client value is ignored/overwritten by the database.
 *   - business-rule errors come back as PostgrestError with a stable machine
 *     code in `hint` (see DbErrorHint below).
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

/* ------------------------------------------------------------------ enums */

export type StaffRole = "owner" | "admin" | "dermatologist" | "receptionist" | "staff";
export type ServiceCategory = "skin" | "hair" | "cosmetic" | "laser";
export type Gender = "female" | "male" | "other" | "prefer_not_to_say";
export type LeadSource = "website" | "walk_in" | "phone" | "whatsapp" | "instagram" | "referral" | "manual";
export type LeadStatus =
  | "new"
  | "contacted"
  | "interested"
  | "appointment_requested"
  | "appointment_scheduled"
  | "converted"
  | "lost";
export type LeadActivityKind = "note" | "call" | "whatsapp" | "email" | "status_change" | "system";
export type PatientStatus = "active" | "inactive" | "merged";
export type DocumentCategory = "consent" | "lab_report" | "referral" | "id_proof" | "other";
export type AppointmentType =
  | "first_consultation"
  | "follow_up"
  | "skin_assessment"
  | "hair_consultation"
  | "cosmetic_procedure"
  | "laser_session"
  | "treatment_review";
export type AppointmentStatus =
  | "requested"
  | "confirmed"
  | "checked_in"
  | "in_consultation"
  | "completed"
  | "cancelled"
  | "rejected"
  | "no_show";
export type ConsultationStatus = "draft" | "final";
export type ConcernArea = "skin" | "hair" | "nails" | "other";
export type PrescriptionStatus = "draft" | "final" | "void";
export type MedicationRoute = "topical" | "oral" | "injection" | "other";
export type InvoiceStatus = "draft" | "issued" | "partially_paid" | "paid" | "void" | "refunded";
export type InvoiceItemKind = "service" | "package" | "product" | "other";
export type PaymentMethod = "upi" | "cash" | "card" | "net_banking";
export type PatientPackageStatus = "active" | "completed" | "expired" | "cancelled";
export type InventoryCategory = "medicine" | "consumable" | "retail_product" | "equipment_supply";
export type StockReason = "purchase" | "sale" | "consumption" | "adjustment" | "expired" | "return";
export type NotificationChannel = "whatsapp";
export type NotificationStatus =
  | "queued"
  | "sending"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "awaiting_configuration"
  | "sent_manually";
export type WhatsappStatus = "not_configured" | "configured" | "error";

/** leads.preferred_time_window (en dashes, U+2013). */
export type PreferredTimeWindow = "11 AM – 1 PM" | "1 PM – 4 PM" | "4 PM – 7 PM" | "7 PM – 9 PM" | "Any time";
export const PREFERRED_TIME_WINDOWS: readonly PreferredTimeWindow[] = [
  "11 AM – 1 PM",
  "1 PM – 4 PM",
  "4 PM – 7 PM",
  "7 PM – 9 PM",
  "Any time",
] as const;

/**
 * leads.enquiry_kind: what the enquirer asked for. 'appointment' = appointment request
 * (default, also for manual leads); 'question' = general contact-form question
 * (website status 'new', no service / preferred date / preferred time).
 */
export type EnquiryKind = "appointment" | "question";

/** Patient document categories the receptionist may upload/read (others are clinical). */
export const NON_CLINICAL_DOCUMENT_CATEGORIES: readonly DocumentCategory[] = ["consent", "id_proof"] as const;

/** weekly_hours: every day key present; each entry is ["HH:MM","HH:MM"]. */
export type WeekdayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type WeeklyHours = Record<WeekdayKey, [string, string][]>;

/** Machine codes returned in PostgrestError.hint by triggers/RPCs. */
export type DbErrorHint =
  | "invalid_phone"
  | "outside_clinic_hours"
  | "clinic_holiday"
  | "dermatologist_on_leave"
  | "dermatologist_unavailable"
  | "invalid_dermatologist"
  | "invalid_time_range"
  | "in_past"
  | "invalid_status_transition"
  | "not_reschedulable"
  | "reason_required"
  | "column_not_allowed"
  | "settings_missing"
  | "duplicate_phone"
  | "lead_not_pending"
  | "patient_not_found"
  | "patient_merged"
  | "use_merge_patients"
  | "not_found"
  | "forbidden"
  | "admin_only"
  | "owner_only"
  | "self_change"
  | "last_owner"
  | "owner_exists"
  | "user_not_found"
  | "appointment_not_checked_in"
  | "consultation_final"
  | "consultation_not_final"
  | "chief_complaint_required"
  | "prescription_final"
  | "prescription_void"
  | "prescription_empty"
  | "invalid_replacement"
  | "invoice_issued"
  | "invoice_void"
  | "invoice_empty"
  | "invoice_has_payments"
  | "invoice_not_payable"
  | "price_required"
  | "overpayment"
  | "refund_exceeds_payment"
  | "package_inactive"
  | "package_not_active"
  | "package_expired"
  | "package_exhausted"
  | "package_patient_mismatch"
  /** deleting a draft invoice / its package line when a session of the sold package was already used */
  | "package_in_use"
  | "stock_negative"
  /** issue_invoice: a product line cannot be covered by unexpired stock (item name in message; issue rolled back) */
  | "insufficient_stock"
  | "batch_required"
  | "template_not_found"
  | "no_phone"
  | "notification_locked"
  | "append_only"
  | "bad_storage_path"
  | "invalid_range"
  | "invalid_group_by"
  | "rate_limited"
  | "invalid_name"
  /** owner/admin/dermatologist session is not aal2 while clinic_settings.require_mfa is on */
  | "mfa_required"
  /** queue_notification: p_to_phone is not the patient's/lead's own number (non-admins) */
  | "recipient_not_allowed"
  /** queue_notification: p_variables keys must match ^[a-z_]{1,40}$ (object only) */
  | "invalid_variables"
  /** consultation insert: the appointment is booked with another dermatologist */
  | "not_your_appointment"
  /** record_payment: non-admins can only record payments dated today (clinic date) */
  | "payment_date_not_today"
  | "package_in_use";
/** PostgrestError.code values used for conflicts besides the hints. */
export const DB_ERROR_CODES = {
  /** exclusion constraint appointments_no_double_booking: the slot is taken */
  doubleBooking: "23P01",
  uniqueViolation: "23505",
  checkViolation: "23514",
  insufficientPrivilege: "42501",
  duplicatePhone: "AP409",
  rateLimited: "AP429",
} as const;

/* ------------------------------------------------------------ report types */

export interface Kpi {
  value: number | null;
  /** null when the prior period has no data (or for snapshot KPIs) */
  previous: number | null;
  /** % change vs previous; null when previous is null or 0 */
  change_pct: number | null;
}

export interface ReportOverview {
  from: string;
  to: string;
  previous_from: string;
  previous_to: string;
  total_patients: Kpi;
  new_patients: Kpi;
  new_enquiries: Kpi;
  pending_requests: Kpi;
  todays_appointments: Kpi;
  appointments: Kpi;
  upcoming_appointments: Kpi;
  completed_consultations: Kpi;
  revenue_collected: Kpi;
  outstanding_balance: Kpi;
  /** value/previous are percentages (0–100) or null when there were no leads */
  lead_conversion_rate: Kpi;
  /** appointments in the range with status cancelled (vs previous period) */
  cancelled_appointments: Kpi;
  /** net collections today (clinic date) vs yesterday; previous null when nothing was collected yesterday */
  todays_revenue: Kpi;
  /** one point per day of [from, to]; zeros are real zeros */
  series: {
    /** net collections (payments - refunds) */
    revenue: SeriesPoint[];
    /** appointments completed (by appointment date) */
    completed: SeriesPoint[];
    /** patients registered */
    new_patients: SeriesPoint[];
  };
}

export interface SeriesPoint {
  /** YYYY-MM-DD clinic date */
  date: string;
  value: number;
}

export type RevenueGroupBy = "day" | "month" | "service" | "dermatologist" | "payment_method";

export interface ReportRevenueRow {
  bucket: string;
  label: string;
  /** null for payment_method grouping */
  invoiced: number | null;
  /** null for service/dermatologist grouping (payments are not attributable to lines) */
  collected: number | null;
  refunded: number | null;
  net: number | null;
  txn_count: number;
}

export interface ReportCollections {
  date: string;
  collected: number;
  refunded: number;
  net: number;
  payments_count: number;
  refunds_count: number;
  by_method: { method: PaymentMethod; collected: number; refunded: number; count: number }[];
}

export interface ReportAppointments {
  from: string;
  to: string;
  total: number;
  booked: number;
  completed: number;
  cancelled: number;
  no_show: number;
  no_show_rate: number | null;
  cancellation_rate: number | null;
  by_status: Partial<Record<AppointmentStatus, number>>;
  by_type: Partial<Record<AppointmentType, number>>;
  by_category: { category: ServiceCategory | "unspecified"; count: number }[];
  by_dermatologist: { dermatologist_id: string | null; name: string | null; booked: number; completed: number; no_show: number }[];
  by_day: { date: string; booked: number; completed: number; cancelled: number; no_show: number }[];
  new_patients_seen: number;
  returning_patients_seen: number;
}

export interface ReportLeads {
  from: string;
  to: string;
  total: number;
  converted: number;
  lost: number;
  conversion_rate: number | null;
  by_source: { source: LeadSource; total: number; converted: number; conversion_rate: number | null }[];
  by_status: Partial<Record<LeadStatus, number>>;
  lost_reasons: { reason: string | null; count: number }[];
  by_day: { date: string; total: number; converted: number }[];
}

export interface ReportPackages {
  from: string;
  to: string;
  sold_count: number;
  sold_value: number;
  sessions_used_in_range: number;
  active_count: number;
  active_sessions_total: number;
  active_sessions_used: number;
  utilisation_pct: number | null;
  expiring_soon: {
    patient_package_id: string;
    patient_id: string;
    patient_name: string;
    package_name: string;
    expires_on: string;
    sessions_remaining: number;
  }[];
  unused: { patient_package_id: string; patient_id: string; patient_name: string; package_name: string; purchased_on: string }[];
  by_package: { package_id: string; name: string; sold: number; sessions_total: number; sessions_used: number }[];
}

export interface ReportInventory {
  from: string;
  to: string;
  valuation: number;
  items_in_stock: number;
  expired_value: number;
  low_stock: { item_id: string; name: string; on_hand: number; reorder_level: number }[];
  near_expiry: {
    item_id: string;
    name: string;
    batch_id: string;
    batch_no: string;
    expiry_date: string;
    qty_on_hand: number;
    expired: boolean;
  }[];
  movements: { item_id: string; name: string; purchased: number; sold: number; consumed: number; written_off: number; adjusted: number }[];
}

export interface ReportOutstandingRow {
  invoice_id: string;
  invoice_no: string;
  patient_id: string;
  patient_no: string;
  patient_name: string;
  issue_date: string;
  total: number;
  paid: number;
  balance: number;
  age_days: number;
  bucket: "0-30" | "31-60" | "61-90" | "90+";
}

export interface ReportStaffActivityRow {
  actor_id: string;
  actor_name: string | null;
  actor_role: string | null;
  action_count: number;
  records_viewed: number;
  last_action_at: string;
}

/* ------------------------------------------------------------ table types */

export type Database = {
  public: {
    Tables: {
      clinic_settings: {
        Row: {
          id: boolean;
          name: string;
          legal_name: string | null;
          address: string | null;
          phone: string | null;
          email: string | null;
          gstin: string | null;
          invoice_prefix: string;
          slot_minutes: number;
          weekly_hours: WeeklyHours;
          default_consultation_fee: number;
          timezone: string;
          whatsapp_status: WhatsappStatus;
          enquiry_retention_days: number;
          idle_timeout_minutes: number;
          /** owner/admin/dermatologist need an aal2 (TOTP) session to touch patient data */
          require_mfa: boolean;
          /** clinic-wide cap on website enquiries per rolling hour */
          enquiry_hourly_cap: number;
          prescription_footer: string | null;
          invoice_footer: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: boolean;
          name?: string;
          legal_name?: string | null;
          address?: string | null;
          phone?: string | null;
          email?: string | null;
          gstin?: string | null;
          invoice_prefix?: string;
          slot_minutes?: number;
          weekly_hours?: WeeklyHours;
          default_consultation_fee?: number;
          timezone?: string;
          whatsapp_status?: WhatsappStatus;
          enquiry_retention_days?: number;
          idle_timeout_minutes?: number;
          require_mfa?: boolean;
          enquiry_hourly_cap?: number;
          prescription_footer?: string | null;
          invoice_footer?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["clinic_settings"]["Insert"]>;
        Relationships: [];
      };
      clinic_holidays: {
        Row: { holiday_date: string; reason: string; created_at: string };
        Insert: { holiday_date: string; reason: string; created_at?: string };
        Update: { holiday_date?: string; reason?: string; created_at?: string };
        Relationships: [];
      };
      staff: {
        Row: {
          id: string;
          full_name: string;
          role: StaffRole;
          email: string;
          phone: string | null;
          registration_no: string | null;
          calendar_tone: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name: string;
          role?: StaffRole;
          email: string;
          phone?: string | null;
          registration_no?: string | null;
          calendar_tone?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["staff"]["Insert"]>;
        Relationships: [];
      };
      staff_availability: {
        Row: { id: string; staff_id: string; weekday: number; start_time: string; end_time: string; created_at: string };
        Insert: { id?: string; staff_id: string; weekday: number; start_time: string; end_time: string; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["staff_availability"]["Insert"]>;
        Relationships: [
          { foreignKeyName: "staff_availability_staff_id_fkey"; columns: ["staff_id"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
        ];
      };
      staff_leave: {
        Row: { id: string; staff_id: string; period: string; reason: string | null; created_by: string | null; created_at: string };
        /** period is a Postgres daterange literal, e.g. "[2026-12-24,2026-12-27)" (upper bound exclusive) */
        Insert: { id?: string; staff_id: string; period: string; reason?: string | null; created_by?: string | null; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["staff_leave"]["Insert"]>;
        Relationships: [
          { foreignKeyName: "staff_leave_staff_id_fkey"; columns: ["staff_id"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
        ];
      };
      services: {
        Row: {
          id: string;
          name: string;
          category: ServiceCategory;
          default_duration_min: number;
          /** null = not set by the clinic */
          default_price: number | null;
          description: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          category: ServiceCategory;
          default_duration_min?: number;
          default_price?: number | null;
          description?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["services"]["Insert"]>;
        Relationships: [];
      };
      audit_log: {
        Row: {
          id: number;
          at: string;
          actor_id: string | null;
          actor_role: string | null;
          table_name: string;
          row_id: string | null;
          /** INSERT | UPDATE | DELETE | ACCESS | MERGE | PURGE */
          action: string;
          changed_columns: string[];
          changed: Json | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      patients: {
        Row: {
          id: string;
          patient_no: string;
          full_name: string;
          phone_e164: string;
          alt_phone: string | null;
          email: string | null;
          date_of_birth: string | null;
          age_years: number | null;
          gender: Gender | null;
          address_city: string | null;
          status: PatientStatus;
          merged_into: string | null;
          source: LeadSource;
          admin_notes: string | null;
          /** data-processing consent: when, notice version, channel (e.g. 'website', 'walk_in') */
          consent_at: string | null;
          consent_version: string | null;
          consent_channel: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          patient_no?: string;
          consent_at?: string | null;
          consent_version?: string | null;
          /** ^[a-z_]{1,40}$ */
          consent_channel?: string | null;
          full_name: string;
          /** any Indian mobile format; normalised to +91XXXXXXXXXX */
          phone_e164: string;
          alt_phone?: string | null;
          email?: string | null;
          date_of_birth?: string | null;
          age_years?: number | null;
          gender?: Gender | null;
          address_city?: string | null;
          status?: PatientStatus;
          merged_into?: string | null;
          source?: LeadSource;
          admin_notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["patients"]["Insert"]>;
        Relationships: [
          { foreignKeyName: "patients_merged_into_fkey"; columns: ["merged_into"]; isOneToOne: false; referencedRelation: "patients"; referencedColumns: ["id"] },
          { foreignKeyName: "patients_created_by_fkey"; columns: ["created_by"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
        ];
      };
      patient_documents: {
        Row: {
          id: string;
          patient_id: string;
          category: DocumentCategory;
          /** patients/<patient_id>/<category>/<uuid>-<filename> in bucket patient-documents */
          storage_path: string;
          file_name: string;
          mime: string;
          size_bytes: number;
          notes: string | null;
          uploaded_by: string | null;
          uploaded_at: string;
          /** soft delete via rpc('delete_patient_document'); such rows are visible to owner/admin only */
          deleted_at: string | null;
          deleted_by: string | null;
        };
        Insert: {
          id?: string;
          patient_id: string;
          category: DocumentCategory;
          storage_path: string;
          file_name: string;
          mime: string;
          size_bytes: number;
          notes?: string | null;
          uploaded_by?: string | null;
          uploaded_at?: string;
        };
        Update: { notes?: string | null };
        Relationships: [
          { foreignKeyName: "patient_documents_patient_id_fkey"; columns: ["patient_id"]; isOneToOne: false; referencedRelation: "patients"; referencedColumns: ["id"] },
          { foreignKeyName: "patient_documents_uploaded_by_fkey"; columns: ["uploaded_by"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
        ];
      };
      leads: {
        Row: {
          id: string;
          lead_no: string;
          enquiry_ref: string;
          full_name: string;
          phone_e164: string;
          email: string | null;
          date_of_birth: string | null;
          age_years: number | null;
          gender: Gender | null;
          concern: string | null;
          service_id: string | null;
          preferred_date: string | null;
          preferred_time_window: PreferredTimeWindow | null;
          message: string | null;
          heard_via: string | null;
          source_page: string | null;
          source: LeadSource;
          status: LeadStatus;
          enquiry_kind: EnquiryKind;
          lost_reason: string | null;
          proposed_starts_at: string | null;
          assigned_to: string | null;
          follow_up_date: string | null;
          patient_id: string | null;
          consent_at: string | null;
          consent_version: string | null;
          archived_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          lead_no?: string;
          enquiry_ref?: string;
          full_name: string;
          phone_e164: string;
          email?: string | null;
          date_of_birth?: string | null;
          age_years?: number | null;
          gender?: Gender | null;
          concern?: string | null;
          service_id?: string | null;
          preferred_date?: string | null;
          preferred_time_window?: PreferredTimeWindow | null;
          message?: string | null;
          heard_via?: string | null;
          source_page?: string | null;
          /** 'website' is reserved for the public endpoint */
          source?: LeadSource;
          status?: LeadStatus;
          /** default 'appointment'; website questions are created by the public endpoint */
          enquiry_kind?: EnquiryKind;
          lost_reason?: string | null;
          proposed_starts_at?: string | null;
          assigned_to?: string | null;
          follow_up_date?: string | null;
          patient_id?: string | null;
          consent_at?: string | null;
          archived_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["leads"]["Insert"]>;
        Relationships: [
          { foreignKeyName: "leads_service_id_fkey"; columns: ["service_id"]; isOneToOne: false; referencedRelation: "services"; referencedColumns: ["id"] },
          { foreignKeyName: "leads_assigned_to_fkey"; columns: ["assigned_to"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
          { foreignKeyName: "leads_patient_id_fkey"; columns: ["patient_id"]; isOneToOne: false; referencedRelation: "patients"; referencedColumns: ["id"] },
          { foreignKeyName: "leads_created_by_fkey"; columns: ["created_by"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
        ];
      };
      lead_activities: {
        Row: { id: string; lead_id: string; kind: LeadActivityKind; body: string; created_by: string | null; created_at: string };
        /** users may insert kinds note|call|whatsapp|email (staff role: note only) */
        Insert: { id?: string; lead_id: string; kind?: LeadActivityKind; body: string; created_by?: string | null; created_at?: string };
        Update: { body?: string; kind?: LeadActivityKind };
        Relationships: [
          { foreignKeyName: "lead_activities_lead_id_fkey"; columns: ["lead_id"]; isOneToOne: false; referencedRelation: "leads"; referencedColumns: ["id"] },
          { foreignKeyName: "lead_activities_created_by_fkey"; columns: ["created_by"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
        ];
      };
      appointments: {
        Row: {
          id: string;
          appt_no: string;
          patient_id: string | null;
          lead_id: string | null;
          dermatologist_id: string | null;
          type: AppointmentType;
          service_id: string | null;
          starts_at: string;
          ends_at: string;
          slot: string;
          fee: number | null;
          status: AppointmentStatus;
          status_reason: string | null;
          notes: string | null;
          patient_package_id: string | null;
          created_by: string | null;
          confirmed_by: string | null;
          confirmed_at: string | null;
          checked_in_at: string | null;
          completed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          appt_no?: string;
          patient_id?: string | null;
          lead_id?: string | null;
          dermatologist_id?: string | null;
          type?: AppointmentType;
          service_id?: string | null;
          starts_at: string;
          ends_at: string;
          slot?: never;
          /** defaults to the service price, else clinic default consultation fee */
          fee?: number | null;
          /** only 'requested' or 'confirmed' on insert */
          status?: AppointmentStatus;
          status_reason?: string | null;
          notes?: string | null;
          patient_package_id?: string | null;
          created_by?: string | null;
          confirmed_by?: string | null;
          confirmed_at?: string | null;
          checked_in_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["appointments"]["Insert"], "slot">> & { slot?: never };
        Relationships: [
          { foreignKeyName: "appointments_patient_id_fkey"; columns: ["patient_id"]; isOneToOne: false; referencedRelation: "patients"; referencedColumns: ["id"] },
          { foreignKeyName: "appointments_lead_id_fkey"; columns: ["lead_id"]; isOneToOne: false; referencedRelation: "leads"; referencedColumns: ["id"] },
          { foreignKeyName: "appointments_dermatologist_id_fkey"; columns: ["dermatologist_id"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
          { foreignKeyName: "appointments_service_id_fkey"; columns: ["service_id"]; isOneToOne: false; referencedRelation: "services"; referencedColumns: ["id"] },
          { foreignKeyName: "appointments_patient_package_id_fkey"; columns: ["patient_package_id"]; isOneToOne: false; referencedRelation: "patient_packages"; referencedColumns: ["id"] },
          { foreignKeyName: "appointments_created_by_fkey"; columns: ["created_by"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
          { foreignKeyName: "appointments_confirmed_by_fkey"; columns: ["confirmed_by"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
        ];
      };
      appointment_status_history: {
        Row: {
          id: number;
          appointment_id: string;
          from_status: AppointmentStatus | null;
          to_status: AppointmentStatus;
          reason: string | null;
          changed_by: string | null;
          changed_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          { foreignKeyName: "appointment_status_history_appointment_id_fkey"; columns: ["appointment_id"]; isOneToOne: false; referencedRelation: "appointments"; referencedColumns: ["id"] },
        ];
      };
      consultations: {
        Row: {
          id: string;
          appointment_id: string;
          patient_id: string;
          dermatologist_id: string;
          status: ConsultationStatus;
          chief_complaint: string | null;
          duration_of_concern: string | null;
          concern_area: ConcernArea | null;
          medical_history: string | null;
          allergies: string | null;
          examination: string | null;
          diagnosis: string | null;
          treatment_plan: string | null;
          follow_up_advice: string | null;
          follow_up_date: string | null;
          clinical_notes: string | null;
          consulted_at: string;
          finalised_at: string | null;
          finalised_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          appointment_id: string;
          /** derived from the appointment */
          patient_id?: string;
          /** forced to the signed-in dermatologist */
          dermatologist_id?: string;
          status?: "draft";
          chief_complaint?: string | null;
          duration_of_concern?: string | null;
          concern_area?: ConcernArea | null;
          medical_history?: string | null;
          allergies?: string | null;
          examination?: string | null;
          diagnosis?: string | null;
          treatment_plan?: string | null;
          follow_up_advice?: string | null;
          follow_up_date?: string | null;
          clinical_notes?: string | null;
          consulted_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["consultations"]["Insert"], "status">> & { status?: ConsultationStatus };
        Relationships: [
          { foreignKeyName: "consultations_appointment_id_fkey"; columns: ["appointment_id"]; isOneToOne: true; referencedRelation: "appointments"; referencedColumns: ["id"] },
          { foreignKeyName: "consultations_patient_id_fkey"; columns: ["patient_id"]; isOneToOne: false; referencedRelation: "patients"; referencedColumns: ["id"] },
          { foreignKeyName: "consultations_dermatologist_id_fkey"; columns: ["dermatologist_id"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
        ];
      };
      consultation_addenda: {
        Row: { id: string; consultation_id: string; body: string; created_by: string | null; created_at: string };
        Insert: { id?: string; consultation_id: string; body: string; created_by?: string | null; created_at?: string };
        Update: never;
        Relationships: [
          { foreignKeyName: "consultation_addenda_consultation_id_fkey"; columns: ["consultation_id"]; isOneToOne: false; referencedRelation: "consultations"; referencedColumns: ["id"] },
        ];
      };
      prescriptions: {
        Row: {
          id: string;
          rx_no: string | null;
          patient_id: string;
          consultation_id: string | null;
          dermatologist_id: string;
          status: PrescriptionStatus;
          diagnosis: string | null;
          general_instructions: string | null;
          follow_up_advice: string | null;
          follow_up_date: string | null;
          replaces_id: string | null;
          finalised_at: string | null;
          voided_at: string | null;
          voided_by: string | null;
          voided_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          rx_no?: string | null;
          /** derived from consultation_id when given */
          patient_id: string;
          consultation_id?: string | null;
          dermatologist_id?: string;
          status?: "draft";
          diagnosis?: string | null;
          general_instructions?: string | null;
          follow_up_advice?: string | null;
          follow_up_date?: string | null;
          replaces_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          diagnosis?: string | null;
          general_instructions?: string | null;
          follow_up_advice?: string | null;
          follow_up_date?: string | null;
          status?: PrescriptionStatus;
          voided_reason?: string | null;
        };
        Relationships: [
          { foreignKeyName: "prescriptions_patient_id_fkey"; columns: ["patient_id"]; isOneToOne: false; referencedRelation: "patients"; referencedColumns: ["id"] },
          { foreignKeyName: "prescriptions_consultation_id_fkey"; columns: ["consultation_id"]; isOneToOne: false; referencedRelation: "consultations"; referencedColumns: ["id"] },
          { foreignKeyName: "prescriptions_dermatologist_id_fkey"; columns: ["dermatologist_id"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
          { foreignKeyName: "prescriptions_replaces_id_fkey"; columns: ["replaces_id"]; isOneToOne: true; referencedRelation: "prescriptions"; referencedColumns: ["id"] },
        ];
      };
      prescription_items: {
        Row: {
          id: string;
          prescription_id: string;
          position: number;
          medication_name: string;
          strength: string | null;
          dosage: string | null;
          frequency: string | null;
          duration: string | null;
          route: MedicationRoute;
          instructions: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          prescription_id: string;
          position?: number;
          medication_name: string;
          strength?: string | null;
          dosage?: string | null;
          frequency?: string | null;
          duration?: string | null;
          route?: MedicationRoute;
          instructions?: string | null;
          created_at?: string;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["prescription_items"]["Insert"], "prescription_id">>;
        Relationships: [
          { foreignKeyName: "prescription_items_prescription_id_fkey"; columns: ["prescription_id"]; isOneToOne: false; referencedRelation: "prescriptions"; referencedColumns: ["id"] },
        ];
      };
      medication_favourites: {
        Row: {
          id: string;
          dermatologist_id: string;
          medication_name: string;
          strength: string | null;
          dosage: string | null;
          frequency: string | null;
          duration: string | null;
          route: MedicationRoute;
          instructions: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          dermatologist_id?: string;
          medication_name: string;
          strength?: string | null;
          dosage?: string | null;
          frequency?: string | null;
          duration?: string | null;
          route?: MedicationRoute;
          instructions?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["medication_favourites"]["Insert"]>;
        Relationships: [
          { foreignKeyName: "medication_favourites_dermatologist_id_fkey"; columns: ["dermatologist_id"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
        ];
      };
      invoices: {
        Row: {
          id: string;
          /** e.g. APX/2026-27/0001, assigned on issue */
          invoice_no: string | null;
          patient_id: string;
          appointment_id: string | null;
          status: InvoiceStatus;
          issue_date: string | null;
          subtotal: number;
          discount: number;
          tax_total: number;
          total: number;
          amount_paid: number;
          amount_refunded: number;
          notes: string | null;
          created_by: string | null;
          issued_at: string | null;
          issued_by: string | null;
          voided_at: string | null;
          voided_by: string | null;
          void_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          appointment_id?: string | null;
          status?: "draft";
          notes?: string | null;
        };
        /** drafts: patient_id/appointment_id/notes; issue via issue_invoice(); void via void_invoice() */
        Update: {
          patient_id?: string;
          appointment_id?: string | null;
          notes?: string | null;
        };
        Relationships: [
          { foreignKeyName: "invoices_patient_id_fkey"; columns: ["patient_id"]; isOneToOne: false; referencedRelation: "patients"; referencedColumns: ["id"] },
          { foreignKeyName: "invoices_appointment_id_fkey"; columns: ["appointment_id"]; isOneToOne: false; referencedRelation: "appointments"; referencedColumns: ["id"] },
          { foreignKeyName: "invoices_created_by_fkey"; columns: ["created_by"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
        ];
      };
      invoice_items: {
        Row: {
          id: string;
          invoice_id: string;
          kind: InvoiceItemKind;
          service_id: string | null;
          package_id: string | null;
          inventory_item_id: string | null;
          description: string;
          qty: number;
          /** GST-exclusive */
          unit_price: number;
          discount: number;
          gst_rate: number;
          /** qty * unit_price - discount (pre-tax) */
          line_total: number;
          tax_amount: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          invoice_id: string;
          kind?: InvoiceItemKind;
          service_id?: string | null;
          package_id?: string | null;
          inventory_item_id?: string | null;
          description?: string;
          qty?: number;
          /** omit to use the service/package/product catalogue price (error hint 'price_required' if none) */
          unit_price?: number;
          discount?: number;
          /** 0 | 5 | 12 | 18 | 28 */
          gst_rate?: number;
          created_at?: string;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["invoice_items"]["Insert"], "invoice_id">>;
        Relationships: [
          { foreignKeyName: "invoice_items_invoice_id_fkey"; columns: ["invoice_id"]; isOneToOne: false; referencedRelation: "invoices"; referencedColumns: ["id"] },
          { foreignKeyName: "invoice_items_service_id_fkey"; columns: ["service_id"]; isOneToOne: false; referencedRelation: "services"; referencedColumns: ["id"] },
          { foreignKeyName: "invoice_items_package_id_fkey"; columns: ["package_id"]; isOneToOne: false; referencedRelation: "packages"; referencedColumns: ["id"] },
          { foreignKeyName: "invoice_items_inventory_item_id_fkey"; columns: ["inventory_item_id"]; isOneToOne: false; referencedRelation: "inventory_items"; referencedColumns: ["id"] },
        ];
      };
      payments: {
        Row: {
          id: string;
          invoice_id: string;
          amount: number;
          method: PaymentMethod;
          reference: string | null;
          received_at: string;
          received_by: string | null;
          created_at: string;
        };
        Insert: { id?: string; invoice_id: string; amount: number; method: PaymentMethod; reference?: string | null; received_at?: string };
        Update: never;
        Relationships: [
          { foreignKeyName: "payments_invoice_id_fkey"; columns: ["invoice_id"]; isOneToOne: false; referencedRelation: "invoices"; referencedColumns: ["id"] },
          { foreignKeyName: "payments_received_by_fkey"; columns: ["received_by"]; isOneToOne: false; referencedRelation: "staff"; referencedColumns: ["id"] },
        ];
      };
      refunds: {
        Row: {
          id: string;
          invoice_id: string;
          payment_id: string;
          amount: number;
          method: PaymentMethod;
          reason: string;
          approved_by: string | null;
          created_at: string;
        };
        Insert: { id?: string; invoice_id?: string; payment_id: string; amount: number; method: PaymentMethod; reason: string };
        Update: never;
        Relationships: [
          { foreignKeyName: "refunds_invoice_id_fkey"; columns: ["invoice_id"]; isOneToOne: false; referencedRelation: "invoices"; referencedColumns: ["id"] },
          { foreignKeyName: "refunds_payment_id_fkey"; columns: ["payment_id"]; isOneToOne: false; referencedRelation: "payments"; referencedColumns: ["id"] },
        ];
      };
      packages: {
        Row: {
          id: string;
          name: string;
          service_id: string | null;
          sessions_count: number;
          price: number;
          validity_days: number | null;
          gst_rate: number;
          description: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          service_id?: string | null;
          sessions_count: number;
          price: number;
          validity_days?: number | null;
          gst_rate?: number;
          description?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["packages"]["Insert"]>;
        Relationships: [
          { foreignKeyName: "packages_service_id_fkey"; columns: ["service_id"]; isOneToOne: false; referencedRelation: "services"; referencedColumns: ["id"] },
        ];
      };
      patient_packages: {
        Row: {
          id: string;
          patient_id: string;
          package_id: string;
          invoice_id: string | null;
          sessions_total: number;
          /** derived from package_sessions */
          sessions_used: number;
          purchased_on: string;
          expires_on: string | null;
          status: PatientPackageStatus;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          package_id: string;
          invoice_id?: string | null;
          sessions_total?: number;
          purchased_on?: string;
          expires_on?: string | null;
          notes?: string | null;
        };
        /** sessions_total / expires_on / cancel: owner/admin only */
        Update: {
          invoice_id?: string | null;
          sessions_total?: number;
          expires_on?: string | null;
          status?: PatientPackageStatus;
          notes?: string | null;
        };
        Relationships: [
          { foreignKeyName: "patient_packages_patient_id_fkey"; columns: ["patient_id"]; isOneToOne: false; referencedRelation: "patients"; referencedColumns: ["id"] },
          { foreignKeyName: "patient_packages_package_id_fkey"; columns: ["package_id"]; isOneToOne: false; referencedRelation: "packages"; referencedColumns: ["id"] },
          { foreignKeyName: "patient_packages_invoice_id_fkey"; columns: ["invoice_id"]; isOneToOne: false; referencedRelation: "invoices"; referencedColumns: ["id"] },
        ];
      };
      package_sessions: {
        Row: {
          id: string;
          patient_package_id: string;
          appointment_id: string | null;
          used_on: string;
          notes: string | null;
          recorded_by: string | null;
          created_at: string;
        };
        Insert: { id?: string; patient_package_id: string; appointment_id?: string | null; used_on?: string; notes?: string | null };
        Update: { notes?: string | null };
        Relationships: [
          { foreignKeyName: "package_sessions_patient_package_id_fkey"; columns: ["patient_package_id"]; isOneToOne: false; referencedRelation: "patient_packages"; referencedColumns: ["id"] },
          { foreignKeyName: "package_sessions_appointment_id_fkey"; columns: ["appointment_id"]; isOneToOne: true; referencedRelation: "appointments"; referencedColumns: ["id"] },
        ];
      };
      suppliers: {
        Row: {
          id: string;
          name: string;
          phone: string | null;
          email: string | null;
          gstin: string | null;
          notes: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          phone?: string | null;
          email?: string | null;
          gstin?: string | null;
          notes?: string | null;
          is_active?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["suppliers"]["Insert"]>;
        Relationships: [];
      };
      inventory_items: {
        Row: {
          id: string;
          sku: string;
          name: string;
          category: InventoryCategory;
          unit: string;
          reorder_level: number;
          sale_price: number | null;
          gst_rate: number;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          sku: string;
          name: string;
          category: InventoryCategory;
          unit?: string;
          reorder_level?: number;
          sale_price?: number | null;
          gst_rate?: number;
          is_active?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["inventory_items"]["Insert"]>;
        Relationships: [];
      };
      stock_batches: {
        Row: {
          id: string;
          item_id: string;
          batch_no: string;
          expiry_date: string | null;
          supplier_id: string | null;
          unit_cost: number;
          received_on: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          item_id: string;
          batch_no: string;
          expiry_date?: string | null;
          supplier_id?: string | null;
          unit_cost?: number;
          received_on?: string;
        };
        Update: Partial<Database["public"]["Tables"]["stock_batches"]["Insert"]>;
        Relationships: [
          { foreignKeyName: "stock_batches_item_id_fkey"; columns: ["item_id"]; isOneToOne: false; referencedRelation: "inventory_items"; referencedColumns: ["id"] },
          { foreignKeyName: "stock_batches_supplier_id_fkey"; columns: ["supplier_id"]; isOneToOne: false; referencedRelation: "suppliers"; referencedColumns: ["id"] },
        ];
      };
      stock_movements: {
        Row: {
          id: string;
          item_id: string;
          batch_id: string;
          /** + in / - out */
          qty: number;
          reason: StockReason;
          invoice_item_id: string | null;
          appointment_id: string | null;
          note: string | null;
          moved_by: string | null;
          moved_at: string;
        };
        Insert: {
          id?: string;
          item_id?: string;
          batch_id: string;
          qty: number;
          reason: StockReason;
          invoice_item_id?: string | null;
          appointment_id?: string | null;
          note?: string | null;
        };
        Update: never;
        Relationships: [
          { foreignKeyName: "stock_movements_item_id_fkey"; columns: ["item_id"]; isOneToOne: false; referencedRelation: "inventory_items"; referencedColumns: ["id"] },
          { foreignKeyName: "stock_movements_batch_id_fkey"; columns: ["batch_id"]; isOneToOne: false; referencedRelation: "stock_batches"; referencedColumns: ["id"] },
          { foreignKeyName: "stock_movements_invoice_item_id_fkey"; columns: ["invoice_item_id"]; isOneToOne: false; referencedRelation: "invoice_items"; referencedColumns: ["id"] },
          { foreignKeyName: "stock_movements_appointment_id_fkey"; columns: ["appointment_id"]; isOneToOne: false; referencedRelation: "appointments"; referencedColumns: ["id"] },
        ];
      };
      message_templates: {
        Row: {
          key: string;
          name: string;
          body: string;
          wa_template_name: string | null;
          wa_variables: string[];
          language: string;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          key: string;
          name: string;
          body: string;
          wa_template_name?: string | null;
          wa_variables?: string[];
          language?: string;
          is_active?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["message_templates"]["Insert"]>;
        Relationships: [];
      };
      notifications: {
        Row: {
          id: string;
          channel: NotificationChannel;
          to_phone: string;
          template_key: string | null;
          variables: Json;
          rendered_body: string;
          status: NotificationStatus;
          provider_message_id: string | null;
          error: string | null;
          appointment_id: string | null;
          lead_id: string | null;
          patient_id: string | null;
          created_by: string | null;
          created_at: string;
          sent_at: string | null;
          status_updated_at: string;
          /** Cloud API send attempts; a failed message is retried in place via whatsapp-send */
          attempts: number;
          last_attempt_at: string | null;
          /** 'system' = queued by a trigger/job; 'manual' = queued by staff (60/hour/user) */
          origin: "system" | "manual";
        };
        /** create through rpc('queue_notification') */
        Insert: never;
        /** staff may only set status 'sent_manually' (after opening wa.me) */
        Update: { status?: "sent_manually" };
        Relationships: [
          { foreignKeyName: "notifications_template_key_fkey"; columns: ["template_key"]; isOneToOne: false; referencedRelation: "message_templates"; referencedColumns: ["key"] },
          { foreignKeyName: "notifications_appointment_id_fkey"; columns: ["appointment_id"]; isOneToOne: false; referencedRelation: "appointments"; referencedColumns: ["id"] },
          { foreignKeyName: "notifications_lead_id_fkey"; columns: ["lead_id"]; isOneToOne: false; referencedRelation: "leads"; referencedColumns: ["id"] },
          { foreignKeyName: "notifications_patient_id_fkey"; columns: ["patient_id"]; isOneToOne: false; referencedRelation: "patients"; referencedColumns: ["id"] },
        ];
      };
    };
    Views: {
      /** names/roles/tones of all staff, readable by every active staff member */
      staff_directory: {
        Row: {
          id: string;
          full_name: string;
          role: StaffRole;
          calendar_tone: string | null;
          is_active: boolean;
          registration_no: string | null;
        };
        Relationships: [];
      };
      stock_on_hand: {
        Row: {
          item_id: string;
          sku: string;
          item_name: string;
          category: InventoryCategory;
          unit: string;
          batch_id: string;
          batch_no: string;
          expiry_date: string | null;
          unit_cost: number;
          qty_on_hand: number;
        };
        Relationships: [];
      };
      inventory_low_stock: {
        Row: {
          item_id: string;
          sku: string;
          name: string;
          category: InventoryCategory;
          unit: string;
          on_hand: number;
          reorder_level: number;
        };
        Relationships: [];
      };
    };
    Functions: {
      auth_role: { Args: Record<PropertyKey, never>; Returns: StaffRole | null };
      is_staff: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_clinical: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_front_desk: { Args: Record<PropertyKey, never>; Returns: boolean };
      clinic_today: { Args: Record<PropertyKey, never>; Returns: string };

      /* leads & requests */
      log_lead_event: { Args: { p_lead_id: string; p_body: string }; Returns: undefined };
      /** errors: hint 'duplicate_phone' (code AP409) when the phone belongs to a differently-named patient */
      convert_lead: {
        Args: { p_lead_id: string; p_patient_id?: string | null; p_create_new?: boolean };
        Returns: string;
      };
      /** returns the appointment id */
      confirm_appointment_request: {
        Args: {
          p_lead_id: string;
          p_dermatologist_id: string;
          p_starts_at: string;
          p_ends_at?: string | null;
          p_type?: AppointmentType;
          p_service_id?: string | null;
          p_fee?: number | null;
          p_patient_id?: string | null;
          p_create_new_patient?: boolean;
          p_notes?: string | null;
        };
        Returns: string;
      };
      propose_appointment_time: {
        Args: { p_lead_id: string; p_starts_at: string; p_dermatologist_id?: string | null; p_message?: string | null };
        Returns: undefined;
      };
      reject_appointment_request: { Args: { p_lead_id: string; p_reason: string }; Returns: undefined };

      /* appointments */
      set_appointment_status: {
        Args: { p_appointment_id: string; p_status: AppointmentStatus; p_reason?: string | null };
        Returns: Database["public"]["Tables"]["appointments"]["Row"];
      };
      reschedule_appointment: {
        Args: {
          p_appointment_id: string;
          p_starts_at: string;
          p_ends_at?: string | null;
          p_dermatologist_id?: string | null;
          p_reason?: string | null;
        };
        Returns: Database["public"]["Tables"]["appointments"]["Row"];
      };
      available_slots: {
        Args: { p_date: string; p_dermatologist_id: string; p_duration_min?: number | null };
        Returns: { starts_at: string; ends_at: string }[];
      };

      /* patients */
      patient_duplicate_candidates: {
        Args: Record<PropertyKey, never>;
        Returns: { phone_e164: string; patient_ids: string[]; full_names: string[]; patient_count: number }[];
      };
      merge_patients: { Args: { p_keep_id: string; p_merge_id: string }; Returns: undefined };
      log_access: {
        Args: {
          p_table: "consultations" | "prescriptions" | "patient_documents" | "patients" | "consultation_addenda";
          p_row_id: string;
          p_purpose?: string | null;
        };
        Returns: undefined;
      };

      /* clinical */
      finalise_consultation: {
        Args: { p_consultation_id: string };
        Returns: Database["public"]["Tables"]["consultations"]["Row"];
      };
      finalise_prescription: {
        Args: { p_prescription_id: string };
        Returns: Database["public"]["Tables"]["prescriptions"]["Row"];
      };
      /** returns the id of the new draft replacement, or null */
      void_prescription: {
        Args: { p_prescription_id: string; p_reason: string; p_create_replacement?: boolean };
        Returns: string | null;
      };

      /* billing */
      issue_invoice: { Args: { p_invoice_id: string }; Returns: Database["public"]["Tables"]["invoices"]["Row"] };
      void_invoice: { Args: { p_invoice_id: string; p_reason: string }; Returns: Database["public"]["Tables"]["invoices"]["Row"] };
      record_payment: {
        Args: {
          p_invoice_id: string;
          p_amount: number;
          p_method: PaymentMethod;
          p_reference?: string | null;
          p_received_at?: string | null;
        };
        Returns: Database["public"]["Tables"]["payments"]["Row"];
      };
      refund_payment: {
        Args: { p_payment_id: string; p_amount: number; p_reason: string; p_method?: PaymentMethod | null };
        Returns: Database["public"]["Tables"]["refunds"]["Row"];
      };

      /* packages */
      sell_package: {
        Args: { p_patient_id: string; p_package_id: string; p_invoice_id?: string | null };
        Returns: { patient_package_id: string; invoice_id: string }[];
      };

      /* inventory */
      record_stock_movement: {
        Args: {
          p_item_id: string;
          p_qty: number;
          p_reason: StockReason;
          p_batch_id?: string | null;
          p_note?: string | null;
          p_appointment_id?: string | null;
          p_invoice_item_id?: string | null;
        };
        Returns: Database["public"]["Tables"]["stock_movements"]["Row"][];
      };
      /** returns the batch id */
      receive_stock: {
        Args: {
          p_item_id: string;
          p_batch_no: string;
          p_qty: number;
          p_unit_cost?: number;
          p_expiry_date?: string | null;
          p_supplier_id?: string | null;
          p_received_on?: string | null;
          p_note?: string | null;
        };
        Returns: string;
      };

      /* notifications */
      /** returns the notification id (status 'queued' or 'awaiting_configuration') */
      queue_notification: {
        Args: {
          p_template_key: string;
          p_patient_id?: string | null;
          p_lead_id?: string | null;
          p_appointment_id?: string | null;
          p_variables?: Json;
          p_to_phone?: string | null;
        };
        Returns: string | null;
      };

      /* staff self-service / admin */
      /** any active staff member: own name and phone only (phone normalised to +91…, null clears it) */
      update_my_profile: {
        Args: { p_full_name: string; p_phone?: string | null };
        Returns: Database["public"]["Tables"]["staff"]["Row"];
      };
      /** owner/admin only (hint 'admin_only' otherwise); pending invite = invited_at set and last_sign_in_at null */
      staff_auth_status: {
        Args: Record<PropertyKey, never>;
        Returns: { staff_id: string; invited_at: string | null; email_confirmed_at: string | null; last_sign_in_at: string | null }[];
      };
      /** true when this session satisfies the MFA rule (use to route to enrolment / step-up) */
      mfa_ok: { Args: Record<PropertyKey, never>; Returns: boolean };

      /* audited clinical reads (owner/admin have no direct SELECT on clinical tables) */
      /** owner/admin/dermatologist; logs ACCESS first; hint 'mfa_required' at aal1 */
      open_consultation: {
        Args: { p_id: string; p_purpose?: string | null };
        Returns: OpenConsultationResult;
      };
      /** owner/admin/dermatologist, or receptionist for finalised prescriptions; logs ACCESS first */
      open_prescription: {
        Args: { p_id: string; p_purpose?: string | null };
        Returns: OpenPrescriptionResult;
      };

      /** PHI-minimised list (no clinical text); owner/admin/dermatologist with MFA; p_limit max 200 */
      list_consultation_index: {
        Args: ClinicalIndexArgs & { p_status?: ConsultationStatus | null };
        Returns: ConsultationIndexRow[];
      };
      /** PHI-minimised list (no medicines/diagnosis); owner/admin/dermatologist with MFA; p_limit max 200 */
      list_prescription_index: {
        Args: ClinicalIndexArgs & { p_status?: PrescriptionStatus | null };
        Returns: PrescriptionIndexRow[];
      };

      /* privacy / data governance */
      /** owner/admin: record a CSV/print export (only filter KEYS are stored) */
      log_export: { Args: { p_kind: string; p_rows: number; p_filters?: Json }; Returns: undefined };
      /** owner/admin (aal2): permanently erase an enquiry + its activities, patient-less messages and audit copies */
      erase_lead: { Args: { p_lead_id: string }; Returns: undefined };
      /** soft-delete a document (owner/admin/dermatologist; receptionist: consent/id_proof only) */
      delete_patient_document: { Args: { p_id: string }; Returns: undefined };

      /* reports (all dates are clinic dates YYYY-MM-DD, inclusive) */
      report_overview: { Args: { p_from: string; p_to: string }; Returns: ReportOverview };
      report_revenue: { Args: { p_from: string; p_to: string; p_group_by?: RevenueGroupBy }; Returns: ReportRevenueRow[] };
      report_collections: { Args: { p_date: string }; Returns: ReportCollections };
      report_appointments: { Args: { p_from: string; p_to: string }; Returns: ReportAppointments };
      report_leads: { Args: { p_from: string; p_to: string }; Returns: ReportLeads };
      report_packages: { Args: { p_from: string; p_to: string }; Returns: ReportPackages };
      report_inventory: { Args: { p_from: string; p_to: string }; Returns: ReportInventory };
      report_outstanding: { Args: { p_as_of?: string | null }; Returns: ReportOutstandingRow[] };
      report_staff_activity: { Args: { p_from: string; p_to: string }; Returns: ReportStaffActivityRow[] };
    };
    Enums: {
      staff_role: StaffRole;
      service_category: ServiceCategory;
      gender: Gender;
      lead_source: LeadSource;
      lead_status: LeadStatus;
      lead_activity_kind: LeadActivityKind;
      patient_status: PatientStatus;
      document_category: DocumentCategory;
      appointment_type: AppointmentType;
      appointment_status: AppointmentStatus;
      consultation_status: ConsultationStatus;
      concern_area: ConcernArea;
      prescription_status: PrescriptionStatus;
      medication_route: MedicationRoute;
      invoice_status: InvoiceStatus;
      invoice_item_kind: InvoiceItemKind;
      payment_method: PaymentMethod;
      patient_package_status: PatientPackageStatus;
      inventory_category: InventoryCategory;
      stock_reason: StockReason;
      notification_channel: NotificationChannel;
      notification_status: NotificationStatus;
      whatsapp_status: WhatsappStatus;
    };
    CompositeTypes: { [_ in never]: never };
  };
};

/* ------------------------------------------------------------ helpers */

type PublicSchema = Database["public"];
export type TableName = keyof PublicSchema["Tables"];
export type ViewName = keyof PublicSchema["Views"];
export type Tables<T extends TableName> = PublicSchema["Tables"][T]["Row"];
export type TablesInsert<T extends TableName> = PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends TableName> = PublicSchema["Tables"][T]["Update"];
export type Views<T extends ViewName> = PublicSchema["Views"][T]["Row"];
export type Enums<T extends keyof PublicSchema["Enums"]> = PublicSchema["Enums"][T];
export type FunctionName = keyof PublicSchema["Functions"];
export type RpcArgs<F extends FunctionName> = PublicSchema["Functions"][F]["Args"];
export type RpcReturns<F extends FunctionName> = PublicSchema["Functions"][F]["Returns"];

export type StaffRow = Tables<"staff">;
export type PatientRow = Tables<"patients">;
export type LeadRow = Tables<"leads">;
export type AppointmentRow = Tables<"appointments">;
export type ConsultationRow = Tables<"consultations">;
export type PrescriptionRow = Tables<"prescriptions">;
export type InvoiceRow = Tables<"invoices">;
export type PaymentRow = Tables<"payments">;
export type NotificationRow = Tables<"notifications">;

/** Storage bucket and path convention for patient documents. */
export const PATIENT_DOCUMENTS_BUCKET = "patient-documents";
export const PATIENT_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const PATIENT_DOCUMENT_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"] as const;
export function patientDocumentPath(patientId: string, category: DocumentCategory, objectUuid: string, fileName: string): string {
  const safe = fileName.replace(/[\\/]/g, "_").slice(0, 200);
  return `patients/${patientId}/${category}/${objectUuid}-${safe}`;
}

/**
 * Shared filters of list_consultation_index / list_prescription_index (dates = clinic dates YYYY-MM-DD).
 * NOTE: must stay a `type` alias (not an interface): supabase-js requires RPC Args to be
 * assignable to Record<string, unknown>, which interfaces are not.
 */
export type ClinicalIndexArgs = {
  p_patient_id?: string | null;
  p_from?: string | null;
  p_to?: string | null;
  p_limit?: number;
  p_offset?: number;
};
/** list_consultation_index() row: metadata only. */
export interface ConsultationIndexRow {
  id: string;
  appointment_id: string;
  patient_id: string;
  patient_name: string;
  patient_no: string;
  dermatologist_id: string;
  status: ConsultationStatus;
  consulted_at: string;
  finalised_at: string | null;
  has_addenda: boolean;
  /** total rows matching the filters (for paging) */
  total_count: number;
}
/** list_prescription_index() row: metadata only. */
export interface PrescriptionIndexRow {
  id: string;
  rx_no: string | null;
  patient_id: string;
  patient_name: string;
  patient_no: string;
  consultation_id: string | null;
  dermatologist_id: string;
  status: PrescriptionStatus;
  created_at: string;
  finalised_at: string | null;
  item_count: number;
  total_count: number;
}

/** open_consultation() result. */
export interface OpenConsultationResult {
  consultation: Database["public"]["Tables"]["consultations"]["Row"];
  addenda: Database["public"]["Tables"]["consultation_addenda"]["Row"][];
}
/** open_prescription() result. */
export interface OpenPrescriptionResult {
  prescription: Database["public"]["Tables"]["prescriptions"]["Row"];
  items: Database["public"]["Tables"]["prescription_items"]["Row"][];
}

/** Edge Function names (supabase.functions.invoke). */
export const EDGE_FUNCTIONS = {
  publicEnquiry: "public-enquiry",
  staffAdmin: "staff-admin",
  whatsappSend: "whatsapp-send",
  /** the only download path for patient documents */
  documentUrl: "document-url",
} as const;

/**
 * document-url: POST { document_id, purpose? } with the user's session.
 * Checks access under RLS, logs ACCESS server-side, returns a 60-second signed URL.
 * Errors: 401 not signed in, 404 not found / not visible (incl. soft-deleted or MFA not met).
 */
export type DocumentUrlRequest = { document_id: string; purpose?: string };
export type DocumentUrlResponse = { url: string; expires_in: 60; file_name: string; mime: string } | { error: string };

/** staff-admin request bodies. */
export type StaffAdminRequest =
  | { action: "invite"; email: string; full_name: string; role: StaffRole; phone?: string | null; registration_no?: string | null; redirect_to: string }
  | { action: "set_role"; staff_id: string; role: StaffRole }
  | { action: "deactivate"; staff_id: string }
  | { action: "reactivate"; staff_id: string };
/** staff-admin: owner/admin with an aal2 session; granting owner/admin is owner-only (code 'mfa_required' when MFA is missing). */
export type StaffAdminResponse = { ok: true; staff_id: string } | { ok: false; error: string; code?: "mfa_required" };

/** whatsapp-send request/response. */
export type WhatsappSendRequest = { notification_id: string } | { action: "status" };
/** response to { action: "status" } (no secrets) */
export type WhatsappStatusResponse = { configured: boolean };
export type WhatsappSendResponse = {
  notification_id: string;
  status: NotificationStatus;
  provider_message_id?: string | null;
  error?: string | null;
};
