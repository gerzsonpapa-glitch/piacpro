-- PiacPro: saját, adatvédelem-barát látogatószám adminnak (2026-12-22).
--
-- Külső követőkód (Google Analytics, Meta-pixel) nincs. A kliens csak
-- oldalcsoportot (pl. 'hirdetesek') és a meglévő véletlen anon
-- böngésző-tokent küld; IP-cím, user-agent, hivatkozó, keresőszó és
-- teljes URL nem tárolódik. A szerver a tokenből naponta változó
-- lenyomatot képez (md5(token || nap)), ezért ugyanaz a böngésző
-- napok között nem köthető össze. Egy böngésző egy napon egyszer
-- számít látogatónak; a 7/30 napos érték a napi egyedi böngészők
-- összege, nem időszakon át deduplikált személyszám.
--
-- Az admin felület külön 'admin' oldalcsoportként mérődik. A táblákhoz anon/authenticated
-- szerepkörnek nincs közvetlen hozzáférése: írni csak a
-- record_site_visit, olvasni csak tulajdonos/admin a
-- get_site_visitor_stats SECURITY DEFINER RPC-n keresztül tud.
-- A nyers eseménysorok legfeljebb 400 napig maradnak (a rögzítő RPC
-- alkalmanként takarít); adatot ez a migráció nem töröl és nem módosít.
-- Idempotens. Futtatás csak külön jóváhagyással.

begin;

create table if not exists public.site_visitor_days (
  visited_on date not null,
  visitor_key text not null,
  first_path_group text not null,
  created_at timestamptz not null default now(),
  primary key (visited_on, visitor_key)
);

create table if not exists public.site_pageview_days (
  viewed_on date not null,
  visitor_key text not null,
  path_group text not null,
  view_count integer not null default 1 check (view_count between 1 and 200),
  updated_at timestamptz not null default now(),
  primary key (viewed_on, visitor_key, path_group)
);

-- Részben lefutott korábbi kísérlet javítása: ha a tábla már létezett
-- hiányos oszlopokkal, pótoljuk őket adat törlése nélkül.
alter table public.site_visitor_days
  add column if not exists visited_on date,
  add column if not exists visitor_key text,
  add column if not exists first_path_group text,
  add column if not exists created_at timestamptz default now();
alter table public.site_pageview_days
  add column if not exists viewed_on date,
  add column if not exists visitor_key text,
  add column if not exists path_group text,
  add column if not exists view_count integer default 1,
  add column if not exists updated_at timestamptz default now();
update public.site_visitor_days set created_at = now() where created_at is null;
update public.site_pageview_days
set view_count = 1 where view_count is null;
update public.site_pageview_days set updated_at = now() where updated_at is null;
alter table public.site_visitor_days
  alter column visited_on set not null,
  alter column visitor_key set not null,
  alter column first_path_group set not null,
  alter column created_at set default now(),
  alter column created_at set not null;
alter table public.site_pageview_days
  alter column viewed_on set not null,
  alter column visitor_key set not null,
  alter column path_group set not null,
  alter column view_count set default 1,
  alter column view_count set not null,
  alter column updated_at set default now(),
  alter column updated_at set not null;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.site_visitor_days'::regclass and contype = 'p'
  ) then
    alter table public.site_visitor_days
      add primary key (visited_on, visitor_key);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.site_pageview_days'::regclass and contype = 'p'
  ) then
    alter table public.site_pageview_days
      add primary key (viewed_on, visitor_key, path_group);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.site_pageview_days'::regclass
      and conname = 'site_pageview_days_view_count_check'
  ) then
    alter table public.site_pageview_days
      add constraint site_pageview_days_view_count_check
      check (view_count between 1 and 200);
  end if;
end $$;


create index if not exists site_visitor_days_visited_on_idx
  on public.site_visitor_days (visited_on);
create index if not exists site_pageview_days_viewed_on_idx
  on public.site_pageview_days (viewed_on);

alter table public.site_visitor_days enable row level security;
alter table public.site_pageview_days enable row level security;
revoke all on table public.site_visitor_days from public, anon, authenticated;
revoke all on table public.site_pageview_days from public, anon, authenticated;

drop function if exists public.record_site_visit(text, text);
create function public.record_site_visit(
  p_visitor_token text,
  p_path_group text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_day date := (now() at time zone 'Europe/Budapest')::date;
  v_visitor_key text;
  v_today_visitors integer;
begin
  if p_visitor_token is null
     or p_visitor_token !~ '^[A-Za-z0-9_-]{16,128}$'
     or p_path_group not in (
       'fooldal', 'hirdetesek', 'hirdetes', 'aukciok', 'allasok',
       'termelok', 'vallalkozasok', 'otletfal', 'profil', 'uzenetek',
       'kedvencek', 'hirdetes-feladas', 'belepes', 'utmutato', 'admin', 'egyeb'
     ) then
    return false;
  end if;

  -- Naponta változó lenyomat: a nyers token és a napok közötti
  -- összekötéshez szükséges állandó azonosító nem tárolódik.
  v_visitor_key := md5(p_visitor_token || ':' || v_day::text);

  -- Token-rotációs felfújás ellen napi felső korlát. A jelenlegi
  -- forgalomhoz képest bőven magas, de scriptelt áradatot megállít.
  select count(*) into v_today_visitors
  from public.site_visitor_days
  where visited_on = v_day;
  if v_today_visitors >= 50000
     and not exists (
       select 1 from public.site_visitor_days
       where visited_on = v_day and visitor_key = v_visitor_key
     ) then
    return false;
  end if;

  insert into public.site_visitor_days (visited_on, visitor_key, first_path_group)
  values (v_day, v_visitor_key, p_path_group)
  on conflict (visited_on, visitor_key) do nothing;

  insert into public.site_pageview_days (viewed_on, visitor_key, path_group, view_count)
  values (v_day, v_visitor_key, p_path_group, 1)
  on conflict (viewed_on, visitor_key, path_group) do update
    set view_count = least(public.site_pageview_days.view_count + 1, 200),
        updated_at = now();

  -- Megőrzési korlát: nyers napi sorok legfeljebb 400 napig.
  -- Alkalmankénti takarítás, hogy ne minden hívás fizesse meg.
  if random() < 0.01 then
    delete from public.site_visitor_days where visited_on < v_day - 400;
    delete from public.site_pageview_days where viewed_on < v_day - 400;
  end if;

  return true;
end;
$$;

revoke all on function public.record_site_visit(text, text) from public;
grant execute on function public.record_site_visit(text, text)
  to anon, authenticated;

drop function if exists public.get_site_visitor_stats();
create function public.get_site_visitor_stats()
returns table (
  today_visitors bigint,
  yesterday_visitors bigint,
  last_7_days_visitors bigint,
  last_30_days_visitors bigint,
  today_pageviews bigint,
  yesterday_pageviews bigint,
  last_7_days_pageviews bigint,
  last_30_days_pageviews bigint,
  measurement_started_on date,
  daily jsonb,
  top_pages jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with bounds as (
    select (now() at time zone 'Europe/Budapest')::date as today
  ),
  visitor_counts as (
    select
      count(*) filter (where visited_on = (select today from bounds)) as today_v,
      count(*) filter (where visited_on = (select today from bounds) - 1) as yesterday_v,
      count(*) filter (where visited_on > (select today from bounds) - 7) as last7_v,
      count(*) filter (where visited_on > (select today from bounds) - 30) as last30_v,
      min(visited_on) as started_on
    from public.site_visitor_days
  ),
  pageview_counts as (
    select
      coalesce(sum(view_count) filter (where viewed_on = (select today from bounds)), 0) as today_p,
      coalesce(sum(view_count) filter (where viewed_on = (select today from bounds) - 1), 0) as yesterday_p,
      coalesce(sum(view_count) filter (where viewed_on > (select today from bounds) - 7), 0) as last7_p,
      coalesce(sum(view_count) filter (where viewed_on > (select today from bounds) - 30), 0) as last30_p
    from public.site_pageview_days
  ),
  days as (
    select generate_series(
      (select today from bounds) - 13,
      (select today from bounds),
      interval '1 day'
    )::date as day
  ),
  daily_rows as (
    select
      d.day,
      (select count(*) from public.site_visitor_days v where v.visited_on = d.day) as visitors,
      (select coalesce(sum(p.view_count), 0) from public.site_pageview_days p where p.viewed_on = d.day) as pageviews
    from days d
  ),
  top_rows as (
    select
      p.path_group,
      count(distinct p.visitor_key) as visitors,
      sum(p.view_count) as pageviews
    from public.site_pageview_days p, bounds b
    where p.viewed_on > b.today - 30
    group by p.path_group
    order by pageviews desc, visitors desc
    limit 8
  )
  select
    vc.today_v,
    vc.yesterday_v,
    vc.last7_v,
    vc.last30_v,
    pc.today_p,
    pc.yesterday_p,
    pc.last7_p,
    pc.last30_p,
    vc.started_on,
    coalesce((
      select jsonb_agg(
        jsonb_build_object('day', day, 'visitors', visitors, 'pageviews', pageviews)
        order by day
      ) from daily_rows
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(
        jsonb_build_object('path_group', path_group, 'visitors', visitors, 'pageviews', pageviews)
        order by pageviews desc, visitors desc
      ) from top_rows
    ), '[]'::jsonb)
  from visitor_counts vc, pageview_counts pc
  where public.is_admin();
$$;

revoke all on function public.get_site_visitor_stats() from public, anon;
grant execute on function public.get_site_visitor_stats() to authenticated;

commit;

-- PostgREST schema cache frissítése, különben az új RPC paraméterei
-- „Could not find the function ... in the schema cache” hibát adhatnak.
notify pgrst, 'reload schema';

-- Ellenőrzés: várt site_visitor_stats_rpc = 2
select
  to_regclass('public.site_visitor_days') as site_visitor_days,
  to_regclass('public.site_pageview_days') as site_pageview_days,
  (
    (case when to_regprocedure('public.record_site_visit(text,text)') is not null then 1 else 0 end)
    + (case when to_regprocedure('public.get_site_visitor_stats()') is not null then 1 else 0 end)
  ) as site_visitor_stats_rpc,
  coalesce((
    select pg_get_functiondef(p.oid) like '%''admin''%'
    from pg_proc p
    where p.oid = to_regprocedure('public.record_site_visit(text,text)')
  ), false) as has_admin_group;
