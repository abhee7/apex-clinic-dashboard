-- =============================================================================
-- APEX: 1200 storage: private bucket for patient documents
--   path:  patients/<patient_id>/<category>/<uuid>-<filename>
--   size:  max 10 MB per file
--   types: application/pdf, image/jpeg, image/png, image/webp, image/heic
--   access (storage.objects):
--     upload (INSERT): owner/admin, dermatologist: all categories;
--                      receptionist: consent and id_proof only; staff/anon: none
--     download: NOT directly. Everyone (except the owner, see below) downloads
--       through the Edge Function `document-url`, which checks the caller's
--       access to the patient_documents row under RLS, writes the access log
--       server-side and returns a 60-second signed URL (security review M2a).
--     read/delete by the clinic OWNER: allowed (hard delete is owner-only).
--     any uploader: may read/delete their OWN object within 24 h while no
--       patient_documents row references it (orphan from a failed metadata insert).
--     MFA: owner/admin/dermatologist need an aal2 session (restrictive policy).
--   Objects cannot be overwritten (no UPDATE policy).
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'patient-documents',
  'patient-documents',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Validates an object name against the path convention and the caller's role.
-- SECURITY DEFINER to check that the patient exists; returns false (never
-- raises) for anything malformed.
create or replace function public.can_access_patient_document(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  parts text[];
  v_category public.document_category;
  v_role public.staff_role := public.auth_role();
begin
  if v_role is null or p_name is null then
    return false;
  end if;
  if p_name !~ '^patients/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(consent|lab_report|referral|id_proof|other)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[^/]{1,200}$' then
    return false;
  end if;
  parts := storage.foldername(p_name);
  if coalesce(array_length(parts, 1), 0) <> 3 or parts[1] <> 'patients' then
    return false;
  end if;
  v_category := parts[3]::public.document_category;
  if not exists (select 1 from public.patients p where p.id = parts[2]::uuid) then
    return false;
  end if;
  if v_role in ('owner', 'admin', 'dermatologist') then
    return true;
  end if;
  if v_role = 'receptionist' then
    return not public.is_clinical_document_category(v_category);
  end if;
  return false;
end;
$$;

-- True when no patient_documents row references the object path (checked
-- regardless of the caller's RLS visibility).
create or replace function public.is_orphan_patient_document(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from public.patient_documents d where d.storage_path = p_name);
$$;

drop policy if exists apex_patient_documents_delete_own_orphan on storage.objects;
drop policy if exists apex_patient_documents_select_own_orphan on storage.objects;
drop policy if exists apex_patient_documents_select on storage.objects;
drop policy if exists apex_patient_documents_insert on storage.objects;
drop policy if exists apex_patient_documents_delete on storage.objects;
drop policy if exists apex_patient_documents_require_mfa on storage.objects;

-- Direct reads: clinic owner only (everyone else uses the document-url function).
create policy apex_patient_documents_select on storage.objects for select to authenticated
  using (bucket_id = 'patient-documents' and public.has_role('owner') and public.can_access_patient_document(name));

create policy apex_patient_documents_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'patient-documents' and public.can_access_patient_document(name));

-- Hard delete: clinic owner only (others soft-delete with delete_patient_document()).
create policy apex_patient_documents_delete on storage.objects for delete to authenticated
  using (bucket_id = 'patient-documents' and public.has_role('owner') and public.can_access_patient_document(name));

-- Clean-up of a failed upload: the uploader may see and delete their own object
-- within 24 hours if no patient_documents row references it.
create policy apex_patient_documents_select_own_orphan on storage.objects for select to authenticated
  using (
    bucket_id = 'patient-documents'
    and public.is_staff()
    and (owner = auth.uid() or owner_id = auth.uid()::text)
    and created_at > now() - interval '24 hours'
    and public.is_orphan_patient_document(name)
  );
create policy apex_patient_documents_delete_own_orphan on storage.objects for delete to authenticated
  using (
    bucket_id = 'patient-documents'
    and public.is_staff()
    and (owner = auth.uid() or owner_id = auth.uid()::text)
    and created_at > now() - interval '24 hours'
    and public.is_orphan_patient_document(name)
  );

-- MFA gate for this bucket (other buckets unaffected).
create policy apex_patient_documents_require_mfa on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'patient-documents' or public.mfa_ok())
  with check (bucket_id <> 'patient-documents' or public.mfa_ok());
