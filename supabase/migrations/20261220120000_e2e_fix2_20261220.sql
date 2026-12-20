-- PiacPro második E2E javítás (2026-12-20)
-- 1. Strukturált árajánlat/átvételi idő: a függvények léteznek
--    (price_offer_rpcs=2 igazolta), a frontend mégis PGRST202-t kapott
--    („még nem éles az adatbázisban”). Ez PostgREST schema-cache /
--    grant eltérés: újra-grant + schema reload, ellenőrző értékekkel.
-- 2. Saját függő aukció/közösségi hirdetés részletező: listings és
--    auctions SELECT policy + oszlopgrantok újra-rögzítése, hogy a
--    feladó (seller_id = auth.uid()) és moderátor ága bizonyítottan éljen.
-- Adatot nem módosít, idempotens.
begin;

do $$
begin
  if to_regprocedure('public.create_price_offer(uuid,bigint,text)') is not null then
    revoke all on function public.create_price_offer(uuid, bigint, text) from public, anon;
    grant execute on function public.create_price_offer(uuid, bigint, text) to authenticated;
  end if;
  if to_regprocedure('public.decide_price_offer(uuid,boolean)') is not null then
    revoke all on function public.decide_price_offer(uuid, boolean) from public, anon;
    grant execute on function public.decide_price_offer(uuid, boolean) to authenticated;
  end if;
  if to_regprocedure('public.create_pickup_proposal(uuid,text,timestamptz,text)') is not null then
    revoke all on function public.create_pickup_proposal(uuid, text, timestamptz, text) from public, anon;
    grant execute on function public.create_pickup_proposal(uuid, text, timestamptz, text) to authenticated;
  end if;
  if to_regprocedure('public.decide_pickup_proposal(uuid,boolean)') is not null then
    revoke all on function public.decide_pickup_proposal(uuid, boolean) from public, anon;
    grant execute on function public.decide_pickup_proposal(uuid, boolean) to authenticated;
  end if;
end $$;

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

alter table public.auctions enable row level security;
drop policy if exists piacpro_auctions_select on public.auctions;
create policy piacpro_auctions_select on public.auctions
  for select to anon, authenticated
  using (
    seller_id = (select auth.uid())
    or public.is_moderator()
    or exists (
      select 1 from public.listings l
      where l.id = listing_id
        and l.status::text in ('active', 'sold', 'ended')
        and coalesce(l.moderation_status::text, 'active') = 'active'
    )
  );

do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ',') into cols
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

  select string_agg(quote_ident(column_name), ',') into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'auctions'
    and column_name = any (string_to_array(
      'id,listing_id,seller_id,starting_price,current_price,min_bid_increment,'
      || 'duration_hours,ends_at,timer_started,timer_started_at,extension_count,'
      || 'status,bid_count,has_reserve,reserve_met,fulfillment_status,ended_at,'
      || 'created_at,updated_at', ','));
  if cols is not null then
    execute format('grant select (%s) on public.auctions to anon, authenticated', cols);
  end if;
end $$;

notify pgrst, 'reload schema';
commit;

-- Ellenőrző értékek, elvárt: price_offer_fn=2, price_offer_grants=2,
-- pickup_fn=2, listings_seller_policy=1, auctions_seller_policy=1
select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('create_price_offer', 'decide_price_offer')) as price_offer_fn,
  (select count(*) from (values
      ('public.create_price_offer(uuid,bigint,text)'),
      ('public.decide_price_offer(uuid,boolean)')) v(sig)
    where has_function_privilege('authenticated', v.sig, 'execute')) as price_offer_grants,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('create_pickup_proposal', 'decide_pickup_proposal')) as pickup_fn,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'listings'
      and policyname = 'piacpro_listings_select' and qual like '%seller_id%') as listings_seller_policy,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'auctions'
      and policyname = 'piacpro_auctions_select' and qual like '%seller_id%') as auctions_seller_policy;
