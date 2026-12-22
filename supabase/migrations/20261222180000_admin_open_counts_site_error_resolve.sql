-- Admin nyitott teendők egységesítése és oldalhibák megoldott jelölése.
-- Adatot nem töröl: az oldalhiba sor megmarad, csak státuszt kap.
-- A lezárást csak tulajdonos/admin/moderátor végezheti, auditnaplóval.

begin;

-- ── Oldalhiba státusz ────────────────────────────────────────────────
alter table public.site_error_log
  add column if not exists status text not null default 'open',
  add column if not exists resolved_at timestamptz,
  add column if not exists resolved_by uuid references auth.users(id) on delete set null,
  add column if not exists resolution_note text;

alter table public.site_error_log
  drop constraint if exists site_error_log_status_check;
alter table public.site_error_log
  add constraint site_error_log_status_check
  check (status in ('open', 'resolved'));

alter table public.site_error_log
  drop constraint if exists site_error_log_resolution_note_check;
alter table public.site_error_log
  add constraint site_error_log_resolution_note_check
  check (resolution_note is null or char_length(resolution_note) <= 300);

update public.site_error_log
set status = 'open'
where status is null or status not in ('open', 'resolved');

create index if not exists site_error_log_status_created_idx
  on public.site_error_log (status, created_at desc);
create index if not exists site_error_log_open_group_idx
  on public.site_error_log (source, reason, error_code, operation, created_at desc)
  where status = 'open';

revoke all on public.site_error_log from anon, authenticated;
grant select (
  id, created_at, source, reason, error_code, message, path,
  is_authenticated, device, user_id, user_display, operation, detail,
  status, resolved_at, resolved_by, resolution_note
) on public.site_error_log to authenticated;
drop policy if exists site_error_log_admin_read on public.site_error_log;
create policy site_error_log_admin_read on public.site_error_log
  for select to authenticated using (public.is_moderator());

-- ── Moderátor napló: moderátor is láthatja a saját felületén ─────────
create table if not exists public.moderation_audit_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_id uuid,
  actor_role text,
  action text not null check (char_length(action) <= 60),
  target_table text not null check (char_length(target_table) <= 60),
  target_id uuid,
  detail text check (detail is null or char_length(detail) <= 300)
);
alter table public.moderation_audit_log enable row level security;
revoke all on public.moderation_audit_log from anon, authenticated;
grant select on public.moderation_audit_log to authenticated;
drop policy if exists moderation_audit_log_admin_read on public.moderation_audit_log;
create policy moderation_audit_log_admin_read on public.moderation_audit_log
  for select to authenticated using (public.is_moderator());

-- ── Oldalhibák lekérdezése státusszal ────────────────────────────────
drop function if exists public.get_site_errors(integer);
create function public.get_site_errors(p_limit integer default 200)
returns table (
  id uuid, created_at timestamptz, source text, reason text, error_code text,
  message text, path text, is_authenticated boolean, device text,
  user_id uuid, user_display text, operation text, detail text,
  status text, resolved_at timestamptz, resolved_by uuid,
  resolved_by_display text, resolution_note text
)
language sql stable security definer set search_path = public as $$
  select
    e.id, e.created_at, e.source, e.reason, e.error_code, e.message, e.path,
    e.is_authenticated, e.device, e.user_id, e.user_display, e.operation,
    e.detail, e.status, e.resolved_at, e.resolved_by,
    nullif(trim(coalesce(p.full_name, '') ||
      case when p.username is not null then ' (@' || p.username || ')' else '' end), ''),
    e.resolution_note
  from public.site_error_log e
  left join public.profiles p on p.id = e.resolved_by
  where public.is_moderator()
  order by e.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 200);
$$;
revoke all on function public.get_site_errors(integer) from public, anon;
grant execute on function public.get_site_errors(integer) to authenticated;

-- ── Egyedi / kijelölt oldalhibák megoldva jelölése ───────────────────
create or replace function public.resolve_site_error_ids(
  p_ids uuid[],
  p_note text default null
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer := 0;
  v_detail text;
begin
  if not public.is_moderator() then
    raise exception 'Csak tulajdonos, admin vagy moderátor zárhat le oldalhibát.';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then
    return 0;
  end if;
  if cardinality(p_ids) > 1000 then
    raise exception 'Egyszerre legfeljebb 1000 oldalhiba zárható le.';
  end if;

  with updated as (
    update public.site_error_log
    set status = 'resolved',
        resolved_at = now(),
        resolved_by = (select auth.uid()),
        resolution_note = nullif(left(trim(coalesce(p_note, '')), 300), '')
    where id = any(p_ids)
      and status = 'open'
    returning id, error_code, operation
  )
  select count(*)::integer,
         left(string_agg(distinct coalesce(operation, 'oldalhiba') ||
           case when error_code is not null then ' · ' || error_code else '' end, ', '), 220)
    into v_count, v_detail
  from updated;

  if v_count > 0 then
    insert into public.moderation_audit_log
      (actor_id, actor_role, action, target_table, target_id, detail)
    values (
      (select auth.uid()), public.current_role(), 'site_errors_resolved',
      'site_error_log', null,
      left(v_count || ' oldalhiba megoldva' ||
        case when v_detail is not null then ': ' || v_detail else '' end, 300)
    );
  end if;
  return v_count;
end $$;
revoke all on function public.resolve_site_error_ids(uuid[], text) from public, anon;
grant execute on function public.resolve_site_error_ids(uuid[], text) to authenticated;

-- ── Azonos típusú nyitott hibák csoportos megoldva jelölése ──────────
-- Csak a p_before időpontig keletkezett sorok záródnak, így a csoport
-- átnézése után érkező új hiba nem tűnik el csendben a nyitott listáról.
create or replace function public.resolve_site_error_group(
  p_source text,
  p_reason text,
  p_error_code text default null,
  p_operation text default null,
  p_before timestamptz default now(),
  p_note text default null
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer := 0;
begin
  if not public.is_moderator() then
    raise exception 'Csak tulajdonos, admin vagy moderátor zárhat le oldalhibát.';
  end if;
  if p_source is null or p_reason is null then
    raise exception 'A hibacsoport forrása és oka kötelező.';
  end if;

  with updated as (
    update public.site_error_log
    set status = 'resolved',
        resolved_at = now(),
        resolved_by = (select auth.uid()),
        resolution_note = nullif(left(trim(coalesce(p_note, '')), 300), '')
    where status = 'open'
      and source = p_source
      and reason = p_reason
      and error_code is not distinct from nullif(p_error_code, '')
      and operation is not distinct from nullif(p_operation, '')
      and created_at <= coalesce(p_before, now())
    returning id
  )
  select count(*)::integer into v_count from updated;

  if v_count > 0 then
    insert into public.moderation_audit_log
      (actor_id, actor_role, action, target_table, target_id, detail)
    values (
      (select auth.uid()), public.current_role(), 'site_errors_resolved',
      'site_error_log', null,
      left(v_count || ' oldalhiba csoportosan megoldva: ' ||
        coalesce(nullif(p_operation, ''), p_source) ||
        case when nullif(p_error_code, '') is not null
          then ' · ' || p_error_code else '' end, 300)
    );
  end if;
  return v_count;
end $$;
revoke all on function public.resolve_site_error_group(text, text, text, text, timestamptz, text) from public, anon;
grant execute on function public.resolve_site_error_group(text, text, text, text, timestamptz, text) to authenticated;

-- ── Admin statisztika: nyitott bejelentés minden élő státusszal ──────
create or replace function public.admin_stats()
returns table(users bigint, listings bigint, auctions bigint, jobs bigint,
              seekers bigint, reports bigint, businesses bigint, producers bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Csak tulajdonos vagy admin kérhet statisztikát.';
  end if;
  return query select
    (select count(*) from public.profiles),
    (select count(*) from public.listings where status <> 'deleted'),
    (select count(*) from public.auctions a
       join public.listings l on l.id = a.listing_id
       where a.status = 'active'
         and (not a.timer_started or a.ends_at > now())
         and l.status = 'active'
         and coalesce(l.moderation_status, 'active') = 'active'),
    (select count(*) from public.jobs
       where status = 'active' and moderation_status = 'active' and expires_at > now()),
    (select count(*) from public.job_seeker_ads where status <> 'deleted'),
    (select count(*) from public.reports
       where status in ('pending', 'new', 'in_progress')),
    (select count(*) from public.local_businesses where is_active and is_approved),
    (select count(*) from public.producers where is_active);
end $$;
revoke all on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;

commit;

-- Ellenőrzés: várt admin_open_counts_site_error_resolve = 8
select
  (select count(*) from information_schema.columns
   where table_schema = 'public' and table_name = 'site_error_log'
     and column_name in ('status', 'resolved_at', 'resolved_by', 'resolution_note'))
  + (case when to_regprocedure('public.get_site_errors(integer)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.resolve_site_error_ids(uuid[],text)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.resolve_site_error_group(text,text,text,text,timestamptz,text)') is not null then 1 else 0 end)
  + (case when pg_get_functiondef('public.admin_stats()'::regprocedure)
        like '%status in (''pending'', ''new'', ''in_progress'')%' then 1 else 0 end)
  as admin_open_counts_site_error_resolve;
