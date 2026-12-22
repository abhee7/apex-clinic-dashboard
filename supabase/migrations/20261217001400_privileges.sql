-- =============================================================================
-- APEX: 1400 function privileges (keep this migration LAST)
-- Postgres grants EXECUTE on new functions to PUBLIC, and Supabase additionally
-- grants it to anon/authenticated. Everything is revoked here and granted back
-- from an explicit allow-list. anon can execute nothing in public.
-- =============================================================================

revoke execute on all functions in schema public from public, anon, authenticated;

-- Helpers evaluated inside RLS policies, constraints, views and invoker code.
grant execute on function
  public.auth_role(),
  public.mfa_ok(),
  public.is_staff(),
  public.is_admin(),
  public.is_clinical(),
  public.is_front_desk(),
  public.has_role(public.staff_role[]),
  public.require_role(public.staff_role[]),
  public.is_privileged_context(),
  public.clinic_today(),
  public.financial_year(date),
  public.normalize_phone_in(text),
  public.is_valid_weekly_hours(jsonb),
  public.is_clinical_document_category(public.document_category),
  public.can_access_patient_document(text),
  public.is_orphan_patient_document(text),
  public.format_human_no(text, bigint),
  public.appointment_transition_allowed(public.appointment_status, public.appointment_status),
  public.assert_bookable(uuid, timestamptz, timestamptz),
  public.staff_directory_rows(),
  public.render_template(text, jsonb),
  public.pct_change(numeric, numeric),
  public.safe_ratio_pct(numeric, numeric),
  public.kpi_json(numeric, numeric),
  public.assert_report_range(date, date)
to authenticated;

-- RPCs used by the admin app (each enforces roles itself and/or through RLS).
grant execute on function
  public.log_lead_event(uuid, text),
  public.lead_resolve_patient(uuid, uuid, boolean),
  public.convert_lead(uuid, uuid, boolean),
  public.confirm_appointment_request(uuid, uuid, timestamptz, timestamptz, public.appointment_type, uuid, numeric, uuid, boolean, text),
  public.propose_appointment_time(uuid, timestamptz, uuid, text),
  public.reject_appointment_request(uuid, text),
  public.set_appointment_status(uuid, public.appointment_status, text),
  public.reschedule_appointment(uuid, timestamptz, timestamptz, uuid, text),
  public.available_slots(date, uuid, integer),
  public.patient_duplicate_candidates(),
  public.merge_patients(uuid, uuid),
  public.finalise_consultation(uuid),
  public.finalise_prescription(uuid),
  public.void_prescription(uuid, text, boolean),
  public.log_access(text, uuid, text),
  public.issue_invoice(uuid),
  public.void_invoice(uuid, text),
  public.record_payment(uuid, numeric, public.payment_method, text, timestamptz),
  public.refund_payment(uuid, numeric, text, public.payment_method),
  public.sell_package(uuid, uuid, uuid),
  public.record_stock_movement(uuid, numeric, public.stock_reason, uuid, text, uuid, uuid),
  public.receive_stock(uuid, text, numeric, numeric, date, uuid, date, text),
  public.queue_notification(text, uuid, uuid, uuid, jsonb, text),
  public.update_my_profile(text, text),
  public.staff_auth_status(),
  public.open_consultation(uuid, text),
  public.open_prescription(uuid, text),
  public.list_consultation_index(uuid, text, date, date, integer, integer),
  public.list_prescription_index(uuid, text, date, date, integer, integer),
  public.log_export(text, integer, jsonb),
  public.erase_lead(uuid),
  public.delete_patient_document(uuid),
  public.report_overview(date, date),
  public.report_revenue(date, date, text),
  public.report_collections(date),
  public.report_appointments(date, date),
  public.report_leads(date, date),
  public.report_packages(date, date),
  public.report_inventory(date, date),
  public.report_outstanding(date),
  public.report_staff_activity(date, date)
to authenticated;

-- Edge Functions run as service_role.
grant execute on all functions in schema public to service_role;

-- Never callable through the API by staff (SQL editor / cron / service role only):
--   bootstrap_owner, create_website_enquiry, enqueue_notification_internal,
--   appointment_message_vars, next_invoice_no, generate_enquiry_ref,
--   enter_system_context, leave_system_context, queue_appointment_reminders,
--   purge_stale_enquiries, run_daily_maintenance, write_access_log,
--   erase_leads_internal, require_mfa_ok.
revoke execute on function public.bootstrap_owner(text, text) from service_role;
