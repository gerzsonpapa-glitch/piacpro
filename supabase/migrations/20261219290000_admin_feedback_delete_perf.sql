-- PiacPro admin hibajelentés/visszajelzés törlés és gyors jelvények.
-- Csak tulajdonos/admin törölhet; moderátor bug_reports állapotot kezelhet.
-- Adatot önmagában nem töröl, csak függvényeket és policykat állít be.
begin;

alter table public.feedback enable row level security;
alter table public.bug_reports enable row level security;
grant select, update, delete on public.feedback to authenticated;
grant select, update, delete on public.bug_reports to authenticated;

drop policy if exists piacpro_feedback_admin_delete on public.feedback;
create policy piacpro_feedback_admin_delete on public.feedback
  for delete to authenticated using (public.is_admin());
drop policy if exists piacpro_feedback_admin_update on public.feedback;
create policy piacpro_feedback_admin_update on public.feedback
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists piacpro_bug_reports_admin_delete on public.bug_reports;
create policy piacpro_bug_reports_admin_delete on public.bug_reports
  for delete to authenticated using (public.is_admin());
drop policy if exists piacpro_bug_reports_moderator_update on public.bug_reports;
create policy piacpro_bug_reports_moderator_update on public.bug_reports
  for update to authenticated using (public.is_moderator()) with check (public.is_moderator());

create index if not exists feedback_admin_category_status_created_idx
  on public.feedback(category, status, created_at desc);
create index if not exists bug_reports_admin_status_created_idx
  on public.bug_reports(status, created_at desc);

create or replace function public.admin_delete_feedback_items(
  p_feedback_ids uuid[] default '{}',
  p_bug_report_ids uuid[] default '{}'
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_feedback integer := 0;
  v_bugs integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Csak tulajdonos vagy admin törölhet hibajelentést és visszajelzést.';
  end if;
  if coalesce(cardinality(p_feedback_ids), 0) + coalesce(cardinality(p_bug_report_ids), 0) = 0 then
    raise exception 'Nincs törlendő bejegyzés.';
  end if;
  if coalesce(cardinality(p_feedback_ids), 0) > 200
     or coalesce(cardinality(p_bug_report_ids), 0) > 200 then
    raise exception 'Egyszerre legfeljebb 200 bejegyzés törölhető forrásonként.';
  end if;
  delete from public.feedback where id = any(coalesce(p_feedback_ids, '{}'));
  get diagnostics v_feedback = row_count;
  delete from public.bug_reports where id = any(coalesce(p_bug_report_ids, '{}'));
  get diagnostics v_bugs = row_count;
  if v_feedback <> coalesce(cardinality(p_feedback_ids), 0)
     or v_bugs <> coalesce(cardinality(p_bug_report_ids), 0) then
    raise exception 'A törlés nem minden bejegyzésre sikerült; semmi sem törlődött.';
  end if;
  return v_feedback + v_bugs;
end $$;
revoke all on function public.admin_delete_feedback_items(uuid[], uuid[]) from public, anon;
grant execute on function public.admin_delete_feedback_items(uuid[], uuid[]) to authenticated;

create or replace function public.admin_set_feedback_group_status(
  p_feedback_ids uuid[] default '{}',
  p_bug_report_ids uuid[] default '{}',
  p_status text default 'pending'
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_feedback_status text;
  v_bug_status text;
  v_feedback integer := 0;
  v_bugs integer := 0;
begin
  if p_status not in ('pending', 'progress', 'done', 'closed') then
    raise exception 'Érvénytelen állapot.';
  end if;
  if coalesce(cardinality(p_feedback_ids), 0) > 0 and not public.is_admin() then
    raise exception 'Visszajelzés állapotát csak tulajdonos vagy admin módosíthatja.';
  end if;
  if coalesce(cardinality(p_bug_report_ids), 0) > 0 and not public.is_moderator() then
    raise exception 'Hibajelentés állapotát csak moderátor, admin vagy tulajdonos módosíthatja.';
  end if;
  v_feedback_status := case p_status
    when 'pending' then 'new' when 'progress' then 'reviewed'
    when 'done' then 'done' else 'rejected' end;
  v_bug_status := case p_status
    when 'pending' then 'open' when 'progress' then 'in_progress'
    when 'done' then 'resolved' else 'closed' end;
  update public.feedback set status = v_feedback_status, updated_at = now()
   where id = any(coalesce(p_feedback_ids, '{}'));
  get diagnostics v_feedback = row_count;
  update public.bug_reports set status = v_bug_status, updated_at = now()
   where id = any(coalesce(p_bug_report_ids, '{}'));
  get diagnostics v_bugs = row_count;
  if v_feedback <> coalesce(cardinality(p_feedback_ids), 0)
     or v_bugs <> coalesce(cardinality(p_bug_report_ids), 0) then
    raise exception 'Az állapot nem minden bejegyzésre módosult; semmi sem változott.';
  end if;
  return v_feedback + v_bugs;
end $$;
revoke all on function public.admin_set_feedback_group_status(uuid[], uuid[], text) from public, anon;
grant execute on function public.admin_set_feedback_group_status(uuid[], uuid[], text) to authenticated;

-- Visszafelé kompatibilis egyedi állapot RPC.
-- Élesben korábbi, eltérő visszatérési típusú változat létezhet (42P13),
-- ezért create előtt el kell dobni. CASCADE szándékosan nincs: függőség
-- esetén a tranzakció hibával visszaáll, nem töröl csendben mást.
drop function if exists public.admin_set_feedback_status(uuid, text);
create function public.admin_set_feedback_status(
  p_feedback_id uuid,
  p_status text
) returns integer
language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  if not public.is_admin() then raise exception 'Csak tulajdonos vagy admin módosíthatja.'; end if;
  if p_status not in ('new','reviewed','reviewing','planned','done','rejected') then
    raise exception 'Érvénytelen állapot.';
  end if;
  update public.feedback set status = p_status, updated_at = now() where id = p_feedback_id;
  get diagnostics v_count = row_count;
  if v_count <> 1 then raise exception 'A visszajelzés nem található.'; end if;
  return v_count;
end $$;
revoke all on function public.admin_set_feedback_status(uuid, text) from public, anon;
grant execute on function public.admin_set_feedback_status(uuid, text) to authenticated;

create or replace function public.admin_badge_counts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today timestamptz := date_trunc('day', now() at time zone 'Europe/Budapest') at time zone 'Europe/Budapest';
begin
  if not public.is_moderator() then raise exception 'Nincs moderátor jogosultságod.'; end if;
  return jsonb_build_object(
    'reports', (select count(*) from public.reports where status = 'pending'),
    'pending_listings', (select count(*) from public.listings where moderation_status = 'pending' and status <> 'deleted'),
    'pending_jobs', (select count(*) from public.jobs where moderation_status = 'pending'),
    'pending_seekers', (select count(*) from public.job_seeker_ads where moderation_status = 'pending'),
    'pending_urgency', (select count(*) from public.listings where listing_type = 'help' and help_urgency_status = 'pending' and status = 'active'),
    'producer_apps', (select count(*) from public.producer_applications where status = 'pending'),
    'business_apps', (select count(*) from public.local_business_applications where status = 'pending'),
    'bugs', (select count(*) from public.bug_reports where status in ('open','in_progress'))
      + (select count(*) from public.feedback where coalesce(category, type) = 'bug' and status = 'new'),
    'feedback', (select count(*) from public.feedback where coalesce(category, type, 'idea') <> 'bug' and status = 'new' and merged_into_id is null),
    'auth_today', (select count(*) from public.auth_failure_log where created_at >= v_today),
    'site_today', (select count(*) from public.site_error_log where created_at >= v_today),
    'banned_users', (select count(*) from public.profiles where is_banned)
  );
end $$;
revoke all on function public.admin_badge_counts() from public, anon;
grant execute on function public.admin_badge_counts() to authenticated;

notify pgrst, 'reload schema';
commit;

select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'admin_delete_feedback_items','admin_set_feedback_group_status',
      'admin_set_feedback_status','admin_badge_counts')) +
  (select count(*) from pg_policies
    where schemaname = 'public' and policyname in (
      'piacpro_feedback_admin_delete','piacpro_bug_reports_admin_delete'))
  as admin_feedback_delete_perf;
