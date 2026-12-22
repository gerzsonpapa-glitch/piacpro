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
-- alkalmanként takarít); régi sorokat az új kulcsokra tölt ki, duplikált
-- új kulcsot összevon, oldalnézés-darabszámot összead, sort nem vesz el.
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
  view_count integer not null default 1 check (view_count >= 1),
  updated_at timestamptz not null default now(),
  primary key (viewed_on, visitor_key, path_group)
);

-- Részben lefutott korábbi kísérlet és régi séma javítása.
-- Élőben előfordulhatott régi tábla is:
--   site_visitor_days(day, visitor_id, ...) PK(day, visitor_id)
--   site_pageview_days(day, path_group, ...) PK(day, path_group)
-- Az új oszlopok ilyenkor üresen kerültek melléjük, ezért az RPC
-- ON CONFLICT (visited_on, visitor_key), illetve
-- ON CONFLICT (viewed_on, visitor_key, path_group) része 42P10 hibát
-- adott: nem volt az új oszlopokra unique constraint. Régi sorokat
-- kitöltünk, külön UNIQUE constraintet teszünk az új kulcsokra, és csak
-- ezután dobjuk el a régi PK-t: az régi (day, path_group) kulcs ugyanis
-- második látogatónál ugyanazon a napon és oldalcsoporton 23505
-- duplicate key hibát adna, amit az új ON CONFLICT nem kezel. Sor nem
-- vész el: duplikált új kulcsnál a látogató egy sorba olvad,
-- oldalnézésnél a darabszám összeadódik.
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

-- Régi oszlopokból töltjük az újakat, ha a régi oszlopok léteznek.
-- Dinamikus SQL kell, mert friss telepítésnél day/visitor_id nincs.
do $$
declare
  c record;
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_visitor_days'
      and column_name = 'day'
  ) then
    execute 'update public.site_visitor_days
             set visited_on = coalesce(visited_on, day::date)
             where visited_on is null and day is not null';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_visitor_days'
      and column_name = 'visitor_id'
  ) then
    execute 'update public.site_visitor_days
             set visitor_key = nullif(btrim(visitor_id::text), '''')
             where (visitor_key is null or btrim(visitor_key) = '''')
               and visitor_id is not null';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_visitor_days'
      and column_name = 'path_group'
  ) then
    execute 'update public.site_visitor_days
             set first_path_group = nullif(btrim(path_group::text), '''')
             where (first_path_group is null or btrim(first_path_group) = '''')
               and path_group is not null';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_pageview_days'
      and column_name = 'day'
  ) then
    execute 'update public.site_pageview_days
             set viewed_on = coalesce(viewed_on, day::date)
             where viewed_on is null and day is not null';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_pageview_days'
      and column_name = 'visitor_id'
  ) then
    execute 'update public.site_pageview_days
             set visitor_key = nullif(btrim(visitor_id::text), '''')
             where (visitor_key is null or btrim(visitor_key) = '''')
               and visitor_id is not null';
  end if;

  -- Régi összesített oldalnézés darabszáma különböző neveken lehetett.
  -- Az újonnan hozzáadott view_count alapértéke 1, ezért csak nagyobb
  -- régi értéket veszünk át; újrafuttatáskor így nem írjuk visszafelé
  -- a már növekedett új darabszámot.
  for c in
    select column_name
    from information_schema.columns
    where table_schema = 'public' and table_name = 'site_pageview_days'
      and column_name in ('views', 'pageviews', 'count')
  loop
    execute format(
      'update public.site_pageview_days
       set view_count = greatest(coalesce(%I::integer, 1), 1)
       where coalesce(%I::integer, 1) > coalesce(view_count, 1)',
      c.column_name, c.column_name
    );
  end loop;

  -- A régi kötelező oszlopok nem akadályozhatják az új RPC beszúrását,
  -- amely már csak az új oszlopokat tölti. A régi PK eldobásáig
  -- típustól függő alapértéket adunk minden olyan régi kötelező
  -- oszlopnak, amelynek még nincs alapértéke; a régi kulcsoszlopok
  -- NOT NULL-ját és alapértékét a PK eldobása után vesszük le.
  for c in
    select table_name, column_name, data_type, udt_name
    from information_schema.columns
    where table_schema = 'public'
      and table_name in ('site_visitor_days', 'site_pageview_days')
      and is_nullable = 'NO'
      and column_default is null
      and column_name not in (
        'visited_on', 'viewed_on', 'visitor_key', 'first_path_group',
        'path_group', 'view_count', 'created_at', 'updated_at'
      )
  loop
    execute format(
      'alter table public.%I alter column %I set default %s',
      c.table_name,
      c.column_name,
      case
        when c.column_name = 'visitor_id' and c.data_type = 'uuid'
          then 'md5(random()::text || clock_timestamp()::text)::uuid'
        when c.column_name = 'visitor_id'
             and c.data_type in ('smallint', 'integer', 'bigint')
          then 'floor(random() * 9000000000000000000)::bigint'
        when c.column_name = 'visitor_id'
          then 'md5(random()::text || clock_timestamp()::text)'
        when c.data_type = 'date'
          then '(now() at time zone ''Europe/Budapest'')::date'
        when c.data_type like 'timestamp%'
          then 'now()'
        when c.data_type = 'uuid'
          then 'md5(random()::text || clock_timestamp()::text)::uuid'
        when c.data_type in ('smallint', 'integer', 'bigint', 'numeric',
                             'real', 'double precision')
          then '1'
        when c.data_type = 'boolean' then 'false'
        when c.data_type = 'jsonb' then '''{}''::jsonb'
        when c.data_type = 'json' then '''{}''::json'
        else '''egyeb'''
      end
    );
  end loop;
end $$;

-- Ami régi oszlopból sem tölthető, azt nem töröljük: dátumnak a sor
-- időbélyege vagy a mai nap, látogatónak soronként egyedi legacy kulcs,
-- összesített oldalnézésnek közös legacy kulcs kerül.
update public.site_visitor_days
set visited_on = coalesce(
      (created_at at time zone 'Europe/Budapest')::date,
      (now() at time zone 'Europe/Budapest')::date
    )
where visited_on is null;
update public.site_visitor_days
set visitor_key = 'legacy-' || md5(ctid::text || ':' || visited_on::text)
where visitor_key is null or btrim(visitor_key) = '';
update public.site_visitor_days
set first_path_group = 'egyeb'
where first_path_group is null
   or first_path_group not in (
     'fooldal', 'hirdetesek', 'hirdetes', 'aukciok', 'allasok',
     'termelok', 'vallalkozasok', 'otletfal', 'profil', 'uzenetek',
     'kedvencek', 'hirdetes-feladas', 'belepes', 'utmutato', 'admin', 'egyeb'
   );
update public.site_visitor_days
set created_at = visited_on::timestamp at time zone 'Europe/Budapest'
where created_at is null;

update public.site_pageview_days
set viewed_on = coalesce(
      (updated_at at time zone 'Europe/Budapest')::date,
      (now() at time zone 'Europe/Budapest')::date
    )
where viewed_on is null;
update public.site_pageview_days
set visitor_key = 'legacy-aggregate'
where visitor_key is null or btrim(visitor_key) = '';
update public.site_pageview_days
set path_group = 'egyeb'
where path_group is null
   or path_group not in (
     'fooldal', 'hirdetesek', 'hirdetes', 'aukciok', 'allasok',
     'termelok', 'vallalkozasok', 'otletfal', 'profil', 'uzenetek',
     'kedvencek', 'hirdetes-feladas', 'belepes', 'utmutato', 'admin', 'egyeb'
   );
update public.site_pageview_days
set view_count = greatest(coalesce(view_count, 1), 1);
update public.site_pageview_days
set updated_at = viewed_on::timestamp at time zone 'Europe/Budapest'
where updated_at is null;

-- A régi összesített sor darabszáma 200 fölött is lehet; az új
-- látogatónkénti korlátot az RPC tartja, a séma csak pozitív értéket kér.
alter table public.site_pageview_days
  drop constraint if exists site_pageview_days_view_count_check;
alter table public.site_pageview_days
  add constraint site_pageview_days_view_count_check
  check (view_count >= 1);

-- Duplikált új kulcsok összevonása UNIQUE létrehozása előtt.
with ranked as (
  select ctid,
         row_number() over (
           partition by visited_on, visitor_key
           order by created_at, ctid
         ) as rn,
         first_value(ctid) over (
           partition by visited_on, visitor_key
           order by created_at, ctid
         ) as keep_ctid,
         first_path_group
  from public.site_visitor_days
), merged as (
  select keep_ctid,
         (array_agg(first_path_group order by rn)
            filter (where first_path_group <> 'egyeb'))[1] as path_group
  from ranked
  group by keep_ctid
), updated as (
  update public.site_visitor_days v
  set first_path_group = coalesce(m.path_group, v.first_path_group)
  from merged m
  where v.ctid = m.keep_ctid and v.first_path_group = 'egyeb'
  returning v.ctid
)
delete from public.site_visitor_days v
using ranked r
where v.ctid = r.ctid and r.rn > 1;

with ranked as (
  select ctid,
         row_number() over (
           partition by viewed_on, visitor_key, path_group
           order by updated_at, ctid
         ) as rn,
         first_value(ctid) over (
           partition by viewed_on, visitor_key, path_group
           order by updated_at, ctid
         ) as keep_ctid,
         view_count,
         updated_at
  from public.site_pageview_days
), merged as (
  select keep_ctid, sum(view_count) as total_count, max(updated_at) as latest_at
  from ranked
  group by keep_ctid
  having count(*) > 1
), updated as (
  update public.site_pageview_days p
  set view_count = m.total_count,
      updated_at = greatest(p.updated_at, m.latest_at)
  from merged m
  where p.ctid = m.keep_ctid
  returning p.ctid
)
delete from public.site_pageview_days p
using ranked r
where p.ctid = r.ctid and r.rn > 1;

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

-- Friss táblán PK, régi táblán külön UNIQUE adja az ON CONFLICT
-- célját. Név alapján idempotens. Az új UNIQUE létrejötte után a régi
-- PK-t eldobjuk, különben az továbbra is ütközne az új beszúrásokkal.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.site_visitor_days'::regclass
      and conname = 'site_visitor_days_visited_visitor_key_key'
  ) then
    alter table public.site_visitor_days
      add constraint site_visitor_days_visited_visitor_key_key
      unique (visited_on, visitor_key);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.site_pageview_days'::regclass
      and conname = 'site_pageview_days_viewed_visitor_path_key'
  ) then
    alter table public.site_pageview_days
      add constraint site_pageview_days_viewed_visitor_path_key
      unique (viewed_on, visitor_key, path_group);
  end if;
end $$;

-- Régi PK/UNIQUE eldobása csak az új UNIQUE védelme után, egy
-- tranzakcióban, adat törlése nélkül. Csak a pontos régi kulcsokat
-- dobjuk el: site_visitor_days(day, visitor_id) és
-- site_pageview_days(day, path_group), bármilyen constraint-névvel és
-- oszlopsorrenddel. Friss séma új PK-ja ezért megmarad. Ha külső kulcs
-- hivatkozna a régi kulcsra, nem cascade-elünk: hiba és visszagördülés
-- történik, hogy függőség véletlenül se vesszen el.
do $$
declare
  c record;
  idx record;
begin
  for c in
    select con.conname,
           con.conrelid,
           rel.relname as table_name,
           array(
             select a.attname
             from unnest(con.conkey) with ordinality as k(attnum, ord)
             join pg_attribute a
               on a.attrelid = con.conrelid and a.attnum = k.attnum
             order by k.ord
           ) as cols
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    where con.connamespace = 'public'::regnamespace
      and con.contype in ('p', 'u')
      and rel.relname in ('site_visitor_days', 'site_pageview_days')
  loop
    if (c.table_name = 'site_visitor_days'
        and cardinality(c.cols) = 2
        and c.cols @> array['day', 'visitor_id']::name[])
       or (c.table_name = 'site_pageview_days'
        and cardinality(c.cols) = 2
        and c.cols @> array['day', 'path_group']::name[]) then
      if exists (
        select 1
        from pg_constraint fk
        where fk.contype = 'f'
          and fk.confrelid = c.conrelid
          and fk.confkey && (
            select array_agg(a.attnum)
            from pg_attribute a
            where a.attrelid = c.conrelid
              and a.attname = any(c.cols)
          )
      ) then
        raise exception 'Régi látogatószám-kulcs nem dobható el, külső kulcs hivatkozik rá: %.%', c.table_name, c.conname;
      end if;
      execute format('alter table public.%I drop constraint %I',
                     c.table_name, c.conname);
    end if;
  end loop;

  -- Constraint nélküli régi unique index ugyanezt a 23505 ütközést
  -- adná, ezért a pontos régi oszlopokra készült unique indexet is
  -- eldobjuk. Index eldobása adatot nem töröl.
  for idx in
    select i.indexrelid::regclass::text as index_name,
           rel.relname as table_name,
           array(
             select a.attname
             from unnest(i.indkey) with ordinality as k(attnum, ord)
             join pg_attribute a
               on a.attrelid = i.indrelid and a.attnum = k.attnum
             where k.attnum <> 0
             order by k.ord
           ) as cols
    from pg_index i
    join pg_class rel on rel.oid = i.indrelid
    where rel.relnamespace = 'public'::regnamespace
      and rel.relname in ('site_visitor_days', 'site_pageview_days')
      and i.indisunique
      and not exists (
        select 1 from pg_constraint con where con.conindid = i.indexrelid
      )
  loop
    if (idx.table_name = 'site_visitor_days'
        and cardinality(idx.cols) = 2
        and idx.cols @> array['day', 'visitor_id']::name[])
       or (idx.table_name = 'site_pageview_days'
        and cardinality(idx.cols) = 2
        and idx.cols @> array['day', 'path_group']::name[]) then
      execute format('drop index if exists %s', idx.index_name);
    end if;
  end loop;

  -- A régi kulcsoszlopok ezután nem kötelezők és alapértéket sem
  -- kapnak: az új RPC csak az új oszlopokat tölti, így a régi oszlopok
  -- üresen maradnak és nem okozhatnak ütközést. A path_group közös
  -- oszlop, azt nem tesszük nullázhatóvá.
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_visitor_days'
      and column_name = 'day'
  ) then
    alter table public.site_visitor_days
      alter column day drop not null,
      alter column day drop default;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_visitor_days'
      and column_name = 'visitor_id'
  ) then
    alter table public.site_visitor_days
      alter column visitor_id drop not null,
      alter column visitor_id drop default;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_pageview_days'
      and column_name = 'day'
  ) then
    alter table public.site_pageview_days
      alter column day drop not null,
      alter column day drop default;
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
    set view_count = case when public.site_pageview_days.view_count < 200
                         then public.site_pageview_days.view_count + 1
                         else public.site_pageview_days.view_count end,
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
  ), false) as has_admin_group,
  exists (
    select 1 from pg_constraint
    where conrelid = 'public.site_visitor_days'::regclass
      and conname = 'site_visitor_days_visited_visitor_key_key'
      and contype = 'u'
  ) as has_visitor_unique,
  exists (
    select 1 from pg_constraint
    where conrelid = 'public.site_pageview_days'::regclass
      and conname = 'site_pageview_days_viewed_visitor_path_key'
      and contype = 'u'
  ) as has_pageview_unique,
  (select count(*) from public.site_visitor_days
   where visited_on is null or visitor_key is null) as visitor_null_keys,
  (select count(*) from public.site_pageview_days
   where viewed_on is null or visitor_key is null or path_group is null)
    as pageview_null_keys,
  not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    where con.connamespace = 'public'::regnamespace
      and con.contype in ('p', 'u')
      and (
        (rel.relname = 'site_visitor_days' and cardinality(con.conkey) = 2
         and exists (select 1 from pg_attribute a where a.attrelid = con.conrelid and a.attnum = any(con.conkey) and a.attname = 'day')
         and exists (select 1 from pg_attribute a where a.attrelid = con.conrelid and a.attnum = any(con.conkey) and a.attname = 'visitor_id'))
        or
        (rel.relname = 'site_pageview_days' and cardinality(con.conkey) = 2
         and exists (select 1 from pg_attribute a where a.attrelid = con.conrelid and a.attnum = any(con.conkey) and a.attname = 'day')
         and exists (select 1 from pg_attribute a where a.attrelid = con.conrelid and a.attnum = any(con.conkey) and a.attname = 'path_group'))
      )
  ) as old_pk_removed;
