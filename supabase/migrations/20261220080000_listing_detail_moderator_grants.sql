-- PiacPro hirdetés-részletező moderációs javítás (2026-12-20)
-- Hiba: vendég/új felhasználó függő (pending) hirdetése a nyilvános
-- listában megjelent, a részletezője viszont „nem található” volt.
-- Okok: (1) a kliens nyilvános szűrője nem nézte a moderation_status-t,
-- (2) a SELECT policy moderátort nem engedett a függő sorhoz, így
-- moderátor a részletezőt sem tudta megnyitni döntés előtt.
-- Ez a migráció: policy egységesítés (nyilvános / feladó / moderátor),
-- és a részletező/minimális oszlopok SELECT jogának biztosítása.
-- Idempotens, adatot nem módosít.
begin;

alter table public.listings enable row level security;

drop policy if exists piacpro_listings_select on public.listings;
create policy piacpro_listings_select on public.listings
  for select to anon, authenticated
  using (
    (
      status::text in ('active', 'sold', 'ended')
      and coalesce(moderation_status::text, 'active') = 'active'
    )
    or seller_id = (select auth.uid())
    or public.is_moderator()
  );

-- Részletező (full/core/minimal) és lista oszlopok joga vendégnek is.
-- Őrzött: csak ténylegesen létező oszlop kap jogot, kapcsolati oszlop
-- (phone/contact_email) szándékosan nincs a listában.
do $$
declare
  cols text;
begin
  select string_agg(quote_ident(column_name), ',')
    into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'listings'
     and column_name = any (string_to_array(
       'id,seller_id,category_id,title,description,price,currency,condition,'
       || 'location,settlement,lat,lng,images,video_url,negotiable,bumped_at,'
       || 'is_featured,featured_until,effective_at,views,status,listing_type,'
       || 'moderation_status,trust_required,delivery_options,sold_at,ended_at,'
       || 'community_resolution,community_resolved_at,event_starts_at,'
       || 'event_ends_at,event_place,help_urgency_requested,help_urgency_status,'
       || 'created_at,updated_at', ','))
     and column_name not in ('phone', 'contact_phone', 'contact_email');
  if cols is not null then
    execute format('grant select (%s) on public.listings to anon, authenticated', cols);
  end if;
end $$;

notify pgrst, 'reload schema';
commit;

-- Ellenőrzés: várt listing_detail_policy = 1 (moderátor-ág a policy-ban),
-- listing_detail_grants >= 20 (anon SELECT joggal rendelkező oszlopok).
select
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'listings'
      and policyname = 'piacpro_listings_select'
      and qual like '%is_moderator%') as listing_detail_policy,
  (select count(distinct column_name) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'listings'
      and grantee = 'anon' and privilege_type = 'SELECT') as listing_detail_grants;
