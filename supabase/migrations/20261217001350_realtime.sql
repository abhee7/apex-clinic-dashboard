-- =============================================================================
-- APEX: 1350 realtime
-- Adds the operational tables to Supabase's `supabase_realtime` publication so
-- the admin app can refresh lists live. Realtime (postgres_changes) evaluates
-- RLS for every subscriber, so each user only receives rows they could select.
-- No-op when the publication does not exist (e.g. local test databases) and
-- safe to re-run when a table is already a member.
-- =============================================================================

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'Publication supabase_realtime not found; realtime not enabled.';
    return;
  end if;
  foreach t in array array['leads', 'appointments', 'lead_activities', 'invoices', 'payments', 'notifications'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
