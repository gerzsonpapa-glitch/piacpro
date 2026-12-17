-- PiacPro: hirdetés-elérhetőségek oszlopszintű védelme (2026-12-17).
--
-- Korábban anon/authenticated szerepkör táblaszintű SELECT jogot kapott a
-- listings táblára, ezért a phone/contact_email közvetlen API-lekérdezéssel
-- vendégként és lezárt hirdetésnél is olvasható volt, hiába rejtette a
-- felület. Ez a migráció:
--   1) csak explicit, biztonságos oszlopokra ad SELECT jogot;
--   2) az elérhetőséget SECURITY DEFINER RPC-ken keresztül adja vissza;
--   3) vendégnek aktív hirdetésnél csak a létezést jelzi (has_phone/has_email),
--      magát a telefonszámot/e-mailt nem;
--   4) bejelentkezett, nem tiltott felhasználónak aktív, moderált
--      hirdetésnél adja az értéket;
--   5) tulajdonosnak és adminnak lezárt hirdetésnél is adja az értéket;
--   6) admin tömeges és saját GDPR-export lekérdezést külön RPC véd.
--
-- A kliens minden listings select('*') lekérdezése explicit oszlopokra
-- cserélődött (src/lib/listingColumns.ts). Régi migrációt, amely
-- "grant select on public.listings" utasítást tartalmaz, ezután nem szabad
-- újrafuttatni, mert visszaadná a táblaszintű olvasást.
-- Idempotens, adatot nem töröl. Futtatás csak külön jóváhagyással.
-- Élő séma-javítás: a listings.contact_phone oszlop hiányozhat; a migráció
-- létrehozza, a meglévő phone értékkel szinkronban tartja, de SELECT jogot
-- erre az oszlopra sem ad.

begin;

-- A biztonságos oszloplista minden eleme garantált legyen régebbi élő
-- sémán is. A kapcsolati oszlopok szintén, de SELECT jogot nem kapnak.
alter table public.listings
  add column if not exists category_id uuid,
  add column if not exists description text not null default '',
  add column if not exists price numeric not null default 0,
  add column if not exists currency text not null default 'HUF',
  add column if not exists condition text not null default 'used',
  add column if not exists location text not null default '',
  add column if not exists settlement text,
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists phone text not null default '',
  add column if not exists contact_phone text not null default '',
  add column if not exists contact_email text not null default '',
  add column if not exists images text[] not null default '{}',
  add column if not exists video_url text not null default '',
  add column if not exists negotiable boolean not null default false,
  add column if not exists bumped_at timestamptz,
  add column if not exists is_featured boolean not null default false,
  add column if not exists views integer not null default 0,
  add column if not exists status text not null default 'active',
  add column if not exists listing_type text not null default 'regular',
  add column if not exists moderation_status text not null default 'active',
  add column if not exists trust_required integer not null default 0,
  add column if not exists delivery_options text[] not null default '{personal}',
  add column if not exists sold_at timestamptz,
  add column if not exists ended_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.listings enable row level security;

-- Régebbi élő sémán a contact_phone hiányozhatott, vagy nullable lehetett.
-- Csak üres értéket töltünk a másik oszlopból; eltérő, nem üres értékek
-- közül a kanonikus phone marad az RPC elsődleges forrása, adat nem vész el.
update public.listings
set phone = coalesce(phone, ''),
    contact_phone = coalesce(contact_phone, '')
where phone is null or contact_phone is null;
update public.listings
set phone = contact_phone,
    contact_phone = contact_phone
where btrim(coalesce(phone, '')) = ''
  and btrim(coalesce(contact_phone, '')) <> '';
update public.listings
set contact_phone = phone,
    phone = phone
where btrim(coalesce(contact_phone, '')) = ''
  and btrim(coalesce(phone, '')) <> '';
alter table public.listings
  alter column phone set default '',
  alter column phone set not null,
  alter column contact_phone set default '',
  alter column contact_phone set not null;

-- Régi kliens contact_phone-t, új kliens phone-t írhat. A trigger a két
-- mezőt egy értéken tartja; törlésnél (phone üresre állítása) a régi szám
-- nem támad fel a contact_phone másolatból.
create or replace function public.sync_listing_contact_phone()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.phone := coalesce(new.phone, '');
  new.contact_phone := coalesce(new.contact_phone, '');
  if tg_op = 'INSERT' then
    if btrim(new.phone) = '' and btrim(new.contact_phone) <> '' then
      new.phone := new.contact_phone;
    end if;
  elsif new.contact_phone is distinct from old.contact_phone
        and new.phone is not distinct from old.phone then
    new.phone := new.contact_phone;
  end if;
  new.contact_phone := new.phone;
  return new;
end;
$$;
revoke all on function public.sync_listing_contact_phone() from public, anon, authenticated;
drop trigger if exists piacpro_listings_contact_phone_sync on public.listings;
create trigger piacpro_listings_contact_phone_sync
  before insert or update of phone, contact_phone on public.listings
  for each row execute function public.sync_listing_contact_phone();

-- Táblaszintű SELECT megszüntetése, majd csak biztonságos oszlopok.
-- Az INSERT/UPDATE jog megmarad, hogy a tulajdonos továbbra is megadhassa
-- és módosíthassa az elérhetőségét; RETURNING csak biztonságos oszlopot
-- kérhet vissza, mert ahhoz SELECT jog is kell.
revoke select on table public.listings from public, anon, authenticated;
grant select (
  id,
  seller_id,
  category_id,
  title,
  description,
  price,
  currency,
  condition,
  location,
  settlement,
  lat,
  lng,
  images,
  video_url,
  negotiable,
  bumped_at,
  is_featured,
  views,
  status,
  listing_type,
  moderation_status,
  trust_required,
  delivery_options,
  sold_at,
  ended_at,
  created_at,
  updated_at
) on table public.listings to anon, authenticated;
grant insert, update, delete on table public.listings to authenticated;

-- Olvasási policy: aktív, illetve moderált elkelt/lezárult hirdetés
-- nyilvánosan; minden más csak tulajdonosnak/adminnak.
drop policy if exists piacpro_listings_select on public.listings;
create policy piacpro_listings_select on public.listings for select to anon, authenticated
  using (
    status = 'active'
    or (
      status in ('sold', 'ended')
      and coalesce(moderation_status, 'active') = 'active'
    )
    or seller_id = (select auth.uid())
    or public.is_admin()
  );

create or replace function public.get_listing_contact(p_listing_id uuid)
returns table (
  phone text,
  contact_email text,
  has_phone boolean,
  has_email boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_seller_id uuid;
  v_status text;
  v_moderation_status text;
  v_phone text;
  v_contact_email text;
  v_is_owner boolean;
  v_is_admin boolean;
  v_can_see_value boolean;
  v_can_see_existence boolean;
begin
  if p_listing_id is null then
    return query select ''::text, ''::text, false, false;
    return;
  end if;

  select l.seller_id, l.status, coalesce(l.moderation_status, 'active'),
         coalesce(nullif(btrim(l.phone), ''), nullif(btrim(l.contact_phone), ''), ''), coalesce(l.contact_email, '')
    into v_seller_id, v_status, v_moderation_status, v_phone, v_contact_email
  from public.listings l
  where l.id = p_listing_id;

  if not found then
    return query select ''::text, ''::text, false, false;
    return;
  end if;

  v_is_owner := (select auth.uid()) is not null
    and (select auth.uid()) = v_seller_id;
  v_is_admin := public.is_admin();
  v_can_see_value := (select auth.uid()) is not null
    and not public.is_banned_user()
    and (
      v_is_owner
      or v_is_admin
      or (v_status = 'active' and v_moderation_status = 'active')
    );
  -- Létezést vendég is láthat aktív hirdetésnél, hogy a felület
  -- bejelentkezésre kérhessen. Lezártnál csak tulajdonos/admin.
  v_can_see_existence := v_can_see_value
    or (v_status = 'active' and v_moderation_status = 'active');

  return query select
    case when v_can_see_value then v_phone else ''::text end,
    case when v_can_see_value then v_contact_email else ''::text end,
    v_can_see_existence and v_phone <> '',
    v_can_see_existence and v_contact_email <> '';
end;
$$;

create or replace function public.admin_list_listing_contacts(
  p_listing_ids uuid[]
)
returns table (
  id uuid,
  phone text,
  contact_email text,
  has_phone boolean,
  has_email boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    l.id,
    coalesce(nullif(btrim(l.phone), ''), nullif(btrim(l.contact_phone), ''), ''),
    coalesce(l.contact_email, ''),
    coalesce(nullif(btrim(l.phone), ''), nullif(btrim(l.contact_phone), ''), '') <> '',
    coalesce(l.contact_email, '') <> ''
  from public.listings l
  where public.is_admin()
    and not public.is_banned_user()
    and p_listing_ids is not null
    and cardinality(p_listing_ids) <= 500
    and l.id = any(p_listing_ids);
$$;

create or replace function public.get_my_listing_contacts()
returns table (
  id uuid,
  phone text,
  contact_email text,
  has_phone boolean,
  has_email boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    l.id,
    coalesce(nullif(btrim(l.phone), ''), nullif(btrim(l.contact_phone), ''), ''),
    coalesce(l.contact_email, ''),
    coalesce(nullif(btrim(l.phone), ''), nullif(btrim(l.contact_phone), ''), '') <> '',
    coalesce(l.contact_email, '') <> ''
  from public.listings l
  where (select auth.uid()) is not null
    and l.seller_id = (select auth.uid());
$$;

revoke all on function public.get_listing_contact(uuid) from public;
revoke all on function public.admin_list_listing_contacts(uuid[]) from public;
revoke all on function public.get_my_listing_contacts() from public;
grant execute on function public.get_listing_contact(uuid)
  to anon, authenticated;
grant execute on function public.admin_list_listing_contacts(uuid[])
  to authenticated;
grant execute on function public.get_my_listing_contacts()
  to authenticated;

-- Realtime: ha a listings tábla kézzel bekerült a supabase_realtime
-- publikációba, a teljes sor helyett csak biztonságos oszlopok menjenek ki.
-- (A repó migrációi nem teszik be; ilyenkor ez a blokk nem csinál semmit.)
do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'listings'
  ) then
    alter publication supabase_realtime drop table public.listings;
    alter table public.listings replica identity default;
    alter publication supabase_realtime add table public.listings (
      id, seller_id, category_id, title, description, price, currency,
      condition, location, settlement, lat, lng, images, video_url,
      negotiable, bumped_at, is_featured, views, status, listing_type,
      moderation_status, trust_required, delivery_options, sold_at,
      ended_at, created_at, updated_at
    );
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
