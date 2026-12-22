-- =============================================================================
-- APEX: 0900 row level security and table privileges (design §4)
--
--   Data                    owner/admin   dermatologist            receptionist                 staff
--   Leads, lead activity    full          read                     full                         read, add notes
--   Appointments            full          read all, upd own st/nt  full                         read
--   Patients                full          read, update             full                         read
--   Consultations           read          full (own)               none                         none
--   Prescriptions           read          full (own)               read finalised               none
--   Patient documents       full          full                     upload/read non-clinical     none
--   Invoices, payments      full          read                     full (no void/refund)        read
--   Packages                full          read                     full                         read
--   Inventory               full          read, record consumption read, record sale           read, record consumption
--   Staff, settings         full          read self                read self                    read self
--   Audit log               read          none                     none                         none
--   anon                    nothing at all (public enquiries go through an Edge Function)
--
-- Interpretations (see supabase/README.md "Security model"):
--   * "read self" on settings: every staff member can read clinic configuration
--     (hours, holidays, services, templates, availability) because scheduling and
--     printing need it; only admins change it. Staff rows: own row, or all for
--     admins; names for everyone via the staff_directory view.
--   * dermatologists read all consultations/prescriptions (continuity of care)
--     but write only their own.
--   * hard deletes are limited to drafts and admin clean-up; financial rows,
--     movements, history and addenda are append-only.
--
-- Supabase grants ALL on new public tables to anon/authenticated by default, so
-- everything is revoked first and then granted back table by table.
-- =============================================================================

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- Future objects created by the migration role must not be exposed to anon.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon;
-- (PUBLIC's built-in EXECUTE on functions is revoked explicitly per function in
--  the final privileges migration, 20261217001400_privileges.sql.)

do $$
declare
  t text;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Foundation
-- ---------------------------------------------------------------------------
grant select, insert, update on public.clinic_settings to authenticated;
create policy clinic_settings_select on public.clinic_settings for select to authenticated
  using ((select public.is_staff()));
create policy clinic_settings_insert on public.clinic_settings for insert to authenticated
  with check ((select public.is_admin()));
create policy clinic_settings_update on public.clinic_settings for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

grant select, insert, update, delete on public.clinic_holidays to authenticated;
create policy clinic_holidays_select on public.clinic_holidays for select to authenticated
  using ((select public.is_staff()));
create policy clinic_holidays_write on public.clinic_holidays for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

grant select, insert, update on public.staff to authenticated;
create policy staff_select on public.staff for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy staff_insert on public.staff for insert to authenticated
  with check ((select public.is_admin()));
create policy staff_update on public.staff for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

grant select, insert, update, delete on public.staff_availability to authenticated;
create policy staff_availability_select on public.staff_availability for select to authenticated
  using ((select public.is_staff()));
create policy staff_availability_write on public.staff_availability for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

grant select, insert, update, delete on public.staff_leave to authenticated;
create policy staff_leave_select on public.staff_leave for select to authenticated
  using ((select public.is_staff()));
create policy staff_leave_write on public.staff_leave for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

grant select, insert, update, delete on public.services to authenticated;
create policy services_select on public.services for select to authenticated
  using ((select public.is_staff()));
create policy services_write on public.services for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

grant select on public.audit_log to authenticated;
create policy audit_log_select on public.audit_log for select to authenticated
  using ((select public.is_admin()));

grant select on public.staff_directory to authenticated;

-- ---------------------------------------------------------------------------
-- Patients and documents
-- ---------------------------------------------------------------------------
grant select, insert, update on public.patients to authenticated;
create policy patients_select on public.patients for select to authenticated
  using ((select public.is_staff()));
create policy patients_insert on public.patients for insert to authenticated
  with check ((select public.has_role('owner', 'admin', 'receptionist')));
create policy patients_update on public.patients for update to authenticated
  using ((select public.has_role('owner', 'admin', 'receptionist', 'dermatologist')))
  with check ((select public.has_role('owner', 'admin', 'receptionist', 'dermatologist')));

grant select, insert, update, delete on public.patient_documents to authenticated;
-- Soft-deleted documents (deleted_at set) are visible to owner/admin only.
-- Hard delete of the metadata row: owner only.
create policy patient_documents_select on public.patient_documents for select to authenticated
  using (
    (
      (select public.has_role('owner', 'admin', 'dermatologist'))
      or ((select public.is_front_desk()) and not public.is_clinical_document_category(category))
    )
    and (deleted_at is null or (select public.is_admin()))
  );
create policy patient_documents_insert on public.patient_documents for insert to authenticated
  with check (
    (select public.has_role('owner', 'admin', 'dermatologist'))
    or ((select public.is_front_desk()) and not public.is_clinical_document_category(category))
  );
create policy patient_documents_update on public.patient_documents for update to authenticated
  using (
    (
      (select public.has_role('owner', 'admin', 'dermatologist'))
      or ((select public.is_front_desk()) and not public.is_clinical_document_category(category))
    )
    and deleted_at is null
  )
  with check (
    (select public.has_role('owner', 'admin', 'dermatologist'))
    or ((select public.is_front_desk()) and not public.is_clinical_document_category(category))
  );
create policy patient_documents_delete on public.patient_documents for delete to authenticated
  using ((select public.has_role('owner')));

-- ---------------------------------------------------------------------------
-- Leads
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.leads to authenticated;
create policy leads_select on public.leads for select to authenticated
  using ((select public.is_staff()));
create policy leads_insert on public.leads for insert to authenticated
  with check ((select public.has_role('owner', 'admin', 'receptionist')) and source <> 'website');
create policy leads_update on public.leads for update to authenticated
  using ((select public.has_role('owner', 'admin', 'receptionist')))
  with check ((select public.has_role('owner', 'admin', 'receptionist')));
create policy leads_delete on public.leads for delete to authenticated
  using ((select public.is_admin()));

grant select, insert, update, delete on public.lead_activities to authenticated;
create policy lead_activities_select on public.lead_activities for select to authenticated
  using ((select public.is_staff()));
create policy lead_activities_insert on public.lead_activities for insert to authenticated
  with check (
    kind not in ('status_change', 'system')
    and (
      (select public.has_role('owner', 'admin', 'receptionist'))
      or ((select public.has_role('staff')) and kind = 'note')
    )
  );
create policy lead_activities_update on public.lead_activities for update to authenticated
  using ((select public.has_role('owner', 'admin', 'receptionist')) and kind not in ('status_change', 'system'))
  with check ((select public.has_role('owner', 'admin', 'receptionist')) and kind not in ('status_change', 'system'));
create policy lead_activities_delete on public.lead_activities for delete to authenticated
  using ((select public.has_role('owner', 'admin', 'receptionist')) and kind not in ('status_change', 'system'));

-- enquiry_rate_limits: RLS on, no policies, no grants (service role only).

-- ---------------------------------------------------------------------------
-- Appointments
-- ---------------------------------------------------------------------------
grant select, insert, update on public.appointments to authenticated;
create policy appointments_select on public.appointments for select to authenticated
  using ((select public.is_staff()));
create policy appointments_insert on public.appointments for insert to authenticated
  with check ((select public.has_role('owner', 'admin', 'receptionist')));
create policy appointments_update_front on public.appointments for update to authenticated
  using ((select public.has_role('owner', 'admin', 'receptionist')))
  with check ((select public.has_role('owner', 'admin', 'receptionist')));
-- column restriction (status/notes only) is enforced by appointments_before_write()
create policy appointments_update_own_derm on public.appointments for update to authenticated
  using ((select public.is_clinical()) and dermatologist_id = (select auth.uid()))
  with check ((select public.is_clinical()) and dermatologist_id = (select auth.uid()));

grant select on public.appointment_status_history to authenticated;
create policy appointment_status_history_select on public.appointment_status_history for select to authenticated
  using ((select public.is_staff()));

-- ---------------------------------------------------------------------------
-- Clinical
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.consultations to authenticated;
-- Owner/admin read clinical records only through open_consultation() /
-- open_prescription(), which write the access log first (security review M2b).
create policy consultations_select on public.consultations for select to authenticated
  using ((select public.is_clinical()));
create policy consultations_insert on public.consultations for insert to authenticated
  with check ((select public.is_clinical()) and dermatologist_id = (select auth.uid()));
create policy consultations_update on public.consultations for update to authenticated
  using ((select public.is_clinical()) and dermatologist_id = (select auth.uid()))
  with check ((select public.is_clinical()) and dermatologist_id = (select auth.uid()));
create policy consultations_delete on public.consultations for delete to authenticated
  using ((select public.is_clinical()) and dermatologist_id = (select auth.uid()) and status = 'draft');

grant select, insert on public.consultation_addenda to authenticated;
create policy consultation_addenda_select on public.consultation_addenda for select to authenticated
  using ((select public.is_clinical()));
create policy consultation_addenda_insert on public.consultation_addenda for insert to authenticated
  with check ((select public.is_clinical()));

grant select, insert, update, delete on public.prescriptions to authenticated;
create policy prescriptions_select on public.prescriptions for select to authenticated
  using (
    (select public.is_clinical())
    or ((select public.is_front_desk()) and status = 'final')
  );
create policy prescriptions_insert on public.prescriptions for insert to authenticated
  with check ((select public.is_clinical()) and dermatologist_id = (select auth.uid()));
create policy prescriptions_update on public.prescriptions for update to authenticated
  using ((select public.is_clinical()) and dermatologist_id = (select auth.uid()))
  with check ((select public.is_clinical()) and dermatologist_id = (select auth.uid()));
create policy prescriptions_delete on public.prescriptions for delete to authenticated
  using ((select public.is_clinical()) and dermatologist_id = (select auth.uid()) and status = 'draft');

grant select, insert, update, delete on public.prescription_items to authenticated;
create policy prescription_items_select on public.prescription_items for select to authenticated
  using (
    (select public.is_clinical())
    or (
      (select public.is_front_desk())
      and exists (select 1 from public.prescriptions p where p.id = prescription_id and p.status = 'final')
    )
  );
create policy prescription_items_write on public.prescription_items for all to authenticated
  using (
    (select public.is_clinical())
    and exists (select 1 from public.prescriptions p where p.id = prescription_id and p.dermatologist_id = (select auth.uid()))
  )
  with check (
    (select public.is_clinical())
    and exists (select 1 from public.prescriptions p where p.id = prescription_id and p.dermatologist_id = (select auth.uid()))
  );

grant select, insert, update, delete on public.medication_favourites to authenticated;
create policy medication_favourites_own on public.medication_favourites for all to authenticated
  using ((select public.is_clinical()) and dermatologist_id = (select auth.uid()))
  with check ((select public.is_clinical()) and dermatologist_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Billing
-- ---------------------------------------------------------------------------
-- invoice_counters: RLS on, no policies, no grants (used by SECURITY DEFINER code only).

grant select, insert, update, delete on public.invoices to authenticated;
create policy invoices_select on public.invoices for select to authenticated
  using ((select public.is_staff()));
create policy invoices_insert on public.invoices for insert to authenticated
  with check ((select public.has_role('owner', 'admin', 'receptionist')));
create policy invoices_update on public.invoices for update to authenticated
  using ((select public.has_role('owner', 'admin', 'receptionist')))
  with check ((select public.has_role('owner', 'admin', 'receptionist')));
create policy invoices_delete on public.invoices for delete to authenticated
  using ((select public.has_role('owner', 'admin', 'receptionist')) and status = 'draft');

grant select, insert, update, delete on public.invoice_items to authenticated;
create policy invoice_items_select on public.invoice_items for select to authenticated
  using ((select public.is_staff()));
create policy invoice_items_write on public.invoice_items for all to authenticated
  using ((select public.has_role('owner', 'admin', 'receptionist')))
  with check ((select public.has_role('owner', 'admin', 'receptionist')));

grant select, insert on public.payments to authenticated;
create policy payments_select on public.payments for select to authenticated
  using ((select public.is_staff()));
create policy payments_insert on public.payments for insert to authenticated
  with check ((select public.has_role('owner', 'admin', 'receptionist')));

grant select, insert on public.refunds to authenticated;
create policy refunds_select on public.refunds for select to authenticated
  using ((select public.is_staff()));
create policy refunds_insert on public.refunds for insert to authenticated
  with check ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Packages
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.packages to authenticated;
create policy packages_select on public.packages for select to authenticated
  using ((select public.is_staff()));
create policy packages_write on public.packages for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

grant select, insert, update on public.patient_packages to authenticated;
create policy patient_packages_select on public.patient_packages for select to authenticated
  using ((select public.is_staff()));
-- Packages are sold through sell_package() (creates the package and its invoice
-- line together); only owner/admin may insert directly.
create policy patient_packages_insert on public.patient_packages for insert to authenticated
  with check ((select public.is_admin()));
create policy patient_packages_update on public.patient_packages for update to authenticated
  using ((select public.has_role('owner', 'admin', 'receptionist')))
  with check ((select public.has_role('owner', 'admin', 'receptionist')));

grant select, insert, delete on public.package_sessions to authenticated;
create policy package_sessions_select on public.package_sessions for select to authenticated
  using ((select public.is_staff()));
create policy package_sessions_insert on public.package_sessions for insert to authenticated
  with check ((select public.has_role('owner', 'admin', 'receptionist')));
create policy package_sessions_delete on public.package_sessions for delete to authenticated
  using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Inventory
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.suppliers to authenticated;
create policy suppliers_select on public.suppliers for select to authenticated
  using ((select public.is_staff()));
create policy suppliers_write on public.suppliers for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

grant select, insert, update on public.inventory_items to authenticated;
create policy inventory_items_select on public.inventory_items for select to authenticated
  using ((select public.is_staff()));
create policy inventory_items_insert on public.inventory_items for insert to authenticated
  with check ((select public.is_admin()));
create policy inventory_items_update on public.inventory_items for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

grant select, insert, update on public.stock_batches to authenticated;
create policy stock_batches_select on public.stock_batches for select to authenticated
  using ((select public.is_staff()));
create policy stock_batches_insert on public.stock_batches for insert to authenticated
  with check ((select public.is_admin()));
create policy stock_batches_update on public.stock_batches for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

grant select, insert on public.stock_movements to authenticated;
create policy stock_movements_select on public.stock_movements for select to authenticated
  using ((select public.is_staff()));
create policy stock_movements_insert on public.stock_movements for insert to authenticated
  with check (
    (select public.is_admin())
    or (reason = 'consumption' and (select public.has_role('dermatologist', 'staff')))
    or (reason = 'sale' and (select public.is_front_desk()))
  );

grant select on public.stock_on_hand to authenticated;
grant select on public.inventory_low_stock to authenticated;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
grant select, insert, update on public.message_templates to authenticated;
create policy message_templates_select on public.message_templates for select to authenticated
  using ((select public.is_staff()));
create policy message_templates_insert on public.message_templates for insert to authenticated
  with check ((select public.is_admin()));
create policy message_templates_update on public.message_templates for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Rows are created through queue_notification() / triggers; staff can only
-- mark a message 'sent_manually' (enforced by notifications_before_write()).
grant select, update on public.notifications to authenticated;
create policy notifications_select on public.notifications for select to authenticated
  using ((select public.has_role('owner', 'admin', 'receptionist', 'dermatologist')));
create policy notifications_update on public.notifications for update to authenticated
  using ((select public.has_role('owner', 'admin', 'receptionist', 'dermatologist')))
  with check ((select public.has_role('owner', 'admin', 'receptionist', 'dermatologist')));

-- ---------------------------------------------------------------------------
-- MFA (security review M5): RESTRICTIVE policies on every PHI table. A
-- restrictive policy is AND-ed with the permissive ones above, so owner/admin/
-- dermatologist sessions see and change nothing here until their JWT is aal2
-- (unless clinic_settings.require_mfa is off). staff, staff_directory and
-- clinic_settings stay readable at aal1 so the app can route to enrolment.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'patients', 'leads', 'lead_activities', 'appointments', 'appointment_status_history',
    'consultations', 'consultation_addenda', 'prescriptions', 'prescription_items',
    'patient_documents', 'invoices', 'invoice_items', 'payments', 'refunds',
    'patient_packages', 'package_sessions', 'notifications', 'audit_log'
  ] loop
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using ((select public.mfa_ok())) with check ((select public.mfa_ok()))',
      t || '_require_mfa', t
    );
  end loop;
end;
$$;

-- service_role (Edge Functions only; bypasses RLS) keeps full access, except
-- that nobody may rewrite or truncate the audit log.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
revoke update, delete, truncate on public.audit_log from service_role;
revoke truncate on all tables in schema public from authenticated, anon;
