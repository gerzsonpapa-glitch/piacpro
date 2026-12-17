-- PiacPro hirdetésközzététel javítás (2026-12-17).
-- Tünet: képekkel, Otthon kategóriával, Kesztölc helyszínnel a közzététel
-- generikus „Nem sikerült közzétenni" hibával elhasalt, 0 hirdetés jött létre.
-- Az élő séma eltérhet a repótól (kézzel készült latitude/longitude oszlopok,
-- NOT NULL DEFAULT '' elérhetőségi oszlopok, hiányzó grantok). Ez a migráció
-- a felület által küldött minden oszlopot, grantot és policy-t garantál.
-- Idempotens, adatot nem töröl. Futtatás: Supabase SQL Editor, jóváhagyás után.

begin;

-- ---------- listings: a közzététel által küldött oszlopok ----------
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
  add column if not exists contact_email text not null default '',
  add column if not exists images text[] not null default '{}',
  add column if not exists video_url text not null default '',
  add column if not exists negotiable boolean not null default false,
  add column if not exists delivery_options text[] not null default '{personal}',
  add column if not exists listing_type text not null default 'regular',
  add column if not exists status text not null default 'active',
  add column if not exists moderation_status text not null default 'active',
  add column if not exists views integer not null default 0,
  add column if not exists sold_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

-- Kézzel készült latitude/longitude esetén a lat/lng töltődjön belőle,
-- hogy a távolságkeresés a régi sorokon is működjön.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'listings'
               and column_name = 'latitude') then
    update public.listings set lat = latitude where lat is null and latitude is not null;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'listings'
               and column_name = 'longitude') then
    update public.listings set lng = longitude where lng is null and longitude is not null;
  end if;
end $$;

-- NULL-ok rendezése, hogy a NOT NULL/default szabályok ne ütközzenek.
update public.listings set
  description = coalesce(description, ''),
  currency = coalesce(nullif(currency, ''), 'HUF'),
  condition = coalesce(nullif(condition, ''), 'used'),
  location = coalesce(location, ''),
  phone = coalesce(phone, ''),
  contact_email = coalesce(contact_email, ''),
  images = coalesce(images, '{}'),
  video_url = coalesce(video_url, ''),
  negotiable = coalesce(negotiable, false),
  delivery_options = coalesce(delivery_options, '{personal}'),
  listing_type = coalesce(nullif(listing_type, ''), 'regular'),
  status = coalesce(nullif(status, ''), 'active'),
  moderation_status = coalesce(nullif(moderation_status, ''), 'active'),
  views = coalesce(views, 0)
where description is null or currency is null or currency = ''
   or condition is null or condition = '' or location is null
   or phone is null or contact_email is null or images is null
   or video_url is null or negotiable is null or delivery_options is null
   or listing_type is null or listing_type = ''
   or status is null or status = ''
   or moderation_status is null or moderation_status = '' or views is null;

-- Alapértelmezések rögzítése (a kliens üres szöveget küld null helyett).
alter table public.listings
  alter column description set default '',
  alter column currency set default 'HUF',
  alter column condition set default 'used',
  alter column location set default '',
  alter column phone set default '',
  alter column contact_email set default '',
  alter column images set default '{}',
  alter column video_url set default '',
  alter column negotiable set default false,
  alter column delivery_options set default '{personal}',
  alter column listing_type set default 'regular',
  alter column status set default 'active',
  alter column moderation_status set default 'active';

-- listing_type értékkészlet: sima + aukció + közösségi típusok.
do $$
declare r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public' and t.relname = 'listings'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%listing_type%'
      and c.conname <> 'listings_listing_type_publish_check'
  loop
    execute format('alter table public.listings drop constraint if exists %I', r.conname);
  end loop;
  if not exists (select 1 from pg_constraint where conname = 'listings_listing_type_publish_check') then
    alter table public.listings
      add constraint listings_listing_type_publish_check
      check (listing_type in (
        'regular', 'auction', 'job', 'donation', 'shop', 'producer', 'service',
        'free', 'swap', 'help', 'lost', 'event', 'wanted'
      )) not valid;
  end if;
end $$;

-- ---------- grantok + RLS: saját hirdetés feladható, olvasható ----------
grant select on public.listings to anon, authenticated;
grant insert, update, delete on public.listings to authenticated;

alter table public.listings enable row level security;
drop policy if exists piacpro_listings_select on public.listings;
create policy piacpro_listings_select on public.listings for select to anon, authenticated
  using (status = 'active' or seller_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_listings_insert on public.listings;
create policy piacpro_listings_insert on public.listings for insert to authenticated
  with check (seller_id = (select auth.uid()) and not public.is_banned_user());
drop policy if exists piacpro_listings_update on public.listings;
create policy piacpro_listings_update on public.listings for update to authenticated
  using (seller_id = (select auth.uid()) or public.is_admin())
  with check (seller_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_listings_delete on public.listings;
create policy piacpro_listings_delete on public.listings for delete to authenticated
  using (seller_id = (select auth.uid()) or public.is_admin());

-- ---------- storage: listing-images bucket + saját mappa feltöltés ----------
insert into storage.buckets (id, name, public)
values ('listing-images', 'listing-images', true)
on conflict (id) do update set public = true;

drop policy if exists piacpro_listing_images_select on storage.objects;
create policy piacpro_listing_images_select on storage.objects for select to anon, authenticated
  using (bucket_id = 'listing-images');
drop policy if exists piacpro_listing_images_insert on storage.objects;
create policy piacpro_listing_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'listing-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists piacpro_listing_images_update on storage.objects;
create policy piacpro_listing_images_update on storage.objects for update to authenticated
  using (bucket_id = 'listing-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'listing-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists piacpro_listing_images_delete on storage.objects;
create policy piacpro_listing_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'listing-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
