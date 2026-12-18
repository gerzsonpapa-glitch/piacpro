-- PiacPro helyi vállalkozások vendégjavítás — JAVASLAT, külön jóváhagyással futtatandó.
-- Nem futott le ebben a körben. Adatot nem töröl.
--
-- Élő tünet (2026-12-18 vendégteszt): fejléc 2 vállalkozást mutatott
-- (id-only head count), a lista viszont betöltési hibát adott.
-- Kódoldali gyökérok: a kliens settlement oszlopot kért, de a
-- local_businesses létrehozó migrációjában nincs ilyen oszlop, ezért az
-- egész PostgREST lekérdezés 42703 hibával elhasalt. A kliens ezt már
-- resilient fallbackkal kezeli; ez az SQL a backend oldalt teszi rendbe:
-- 1) settlement oszlop pótlása (településnév, pontos cím nem),
-- 2) anon SELECT grant csak nyilvános oszlopokra, kontakt anonnak nem,
-- 3) SELECT policy profiles közvetlen olvasása nélkül (a listings
--    42501-es hibájának mintájára: policy ne olvasson olyan táblát,
--    amelyre anonnak nincs joga).
begin;

alter table public.local_businesses
  add column if not exists settlement text;

do $$
declare
  cols text;
  contact_cols text;
begin
  if to_regclass('public.local_businesses') is null then
    return;
  end if;
  alter table public.local_businesses enable row level security;
  revoke select on public.local_businesses from public, anon, authenticated;

  select string_agg(quote_ident(column_name), ',')
    into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'local_businesses'
     and column_name = any (string_to_array(
       'id,owner_id,name,slug,tagline,description,business_type,logo_url,cover_url,location,settlement,lat,lng,categories,website,is_active,is_verified,is_local_favorite,is_available_today,avg_rating,review_count,created_at,updated_at',
       ','))
     and column_name not in ('contact_phone', 'contact_email', 'phone');
  if cols is not null then
    execute format('grant select (%s) on public.local_businesses to anon, authenticated', cols);
  end if;

  select string_agg(quote_ident(column_name), ',')
    into contact_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'local_businesses'
     and column_name in ('contact_email', 'contact_phone');
  if contact_cols is not null then
    execute format('grant select (%s) on public.local_businesses to authenticated', contact_cols);
  end if;
end $$;

-- Régi, profiles-t közvetlenül olvasó SELECT policy-k eltávolítása
-- (pl. "Admins can manage all businesses"), helyette egy policy,
-- amely csak saját oszlopokra és SECURITY DEFINER is_admin()-ra épül.
do $$
declare pol record;
begin
  for pol in
    select policyname
      from pg_policies
     where schemaname = 'public'
       and tablename = 'local_businesses'
       and cmd = 'SELECT'
       and coalesce(qual, '') ilike '%profiles%'
  loop
    execute format('drop policy if exists %I on public.local_businesses', pol.policyname);
  end loop;
end $$;

drop policy if exists piacpro_businesses_select on public.local_businesses;
create policy piacpro_businesses_select on public.local_businesses
  for select to anon, authenticated
  using (is_active = true or owner_id = (select auth.uid()) or public.is_admin());

notify pgrst, 'reload schema';
commit;

-- Ellenőrzés futtatás után (külön, anon szimulációval):
-- set local role anon;
-- select id, name, business_type, location from public.local_businesses
--  where is_active = true limit 5;
-- select has_column_privilege('anon', 'public.local_businesses', 'contact_phone', 'select');
--   -- elvárt: false
