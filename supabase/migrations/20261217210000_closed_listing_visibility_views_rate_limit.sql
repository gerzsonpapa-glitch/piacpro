-- PiacPro: elkelt/lezárult hirdetések láthatósága + megtekintés rate-limit
-- (2026-12-17).
--
-- 1) Láthatóság: eddig a listings SELECT policy csak 'active' hirdetést
--    engedett nem-tulajdonosnak, ezért az elkelt/lezárult hirdetés (és a
--    lezárult aukció) linkje üres „Hirdetés nem található” oldalt adott,
--    a Keresés Elkelt/Lezárult szűrője, a profil Eladott füle, a
--    Kedvencek és az Aukciók Lezárult füle pedig üres volt látogatónak.
--    Mostantól a 'sold'/'ended' hirdetés is nyilvánosan olvasható, de
--    csak aktív moderálással: törölt, rejtett (hidden), elutasított
--    (rejected) vagy függő (pending) moderálású hirdetés továbbra sem
--    nyilvános. A Keresés alapértelmezése változatlanul csak aktív.
--
--    Oszlopszintű korlátozás (telefon/e-mail elrejtése lezárt
--    hirdetésnél) RLS-sel nem lehetséges, oszlop-granttal pedig minden
--    meglévő select('*') lekérdezés elhasalna. Ezért a felület rejti el
--    az elérhetőséget lezárt hirdetésnél (src/lib/listingVisibility.ts),
--    és tiltja az üzenet/vásárlás/licit/kedvenc akciókat. Ismert maradék
--    korlát: a phone/contact_email oszlop közvetlen API-lekérdezéssel
--    lezárt hirdetésnél is olvasható — ugyanúgy, ahogy aktívnál eddig is
--    az volt (anon szerepkörrel is, a felületi bejelentkezés-kapu
--    ellenére). Ennek megszüntetése külön kör: minden select('*')
--    explicit oszlopokra cserélése + oszlop-grantok, vagy az
--    elérhetőségek külön táblába mozgatása.
--
-- 2) Megtekintés rate-limit: az increment_listing_views eddig korlátlanul
--    hívható volt, a számláló mesterségesen felfújható volt. Mostantól
--    nézőnként és naponta (Europe/Budapest) egyszer számol:
--    * bejelentkezve az auth uid a kulcs;
--    * anon látogatónál a kliens véletlen böngésző-tokent küld
--      (p_viewer_token), amelynek csak az md5 hash-e tárolódik;
--    * token nélküli anon hívás közös, hirdetésenként napi 1-es
--      keretbe esik, így a régi kliens / kézi RPC-hívás sem fújhatja fel;
--    * hirdetésenként napi 1000 számolt megtekintés a felső korlát
--      (token-rotáció ellen; párhuzamos hívásoknál közelítő).
--    IP-címet és nyers tokent nem tárolunk. A listing_view_events
--    táblához anon/authenticated szerepkörnek nincs hozzáférése, csak a
--    SECURITY DEFINER RPC írja. A régi események takarítása külön,
--    jóváhagyott kör feladata (ez a migráció adatot nem töröl).
--    Visszafelé kompatibilis: a p_viewer_token alapértelmezett null,
--    ezért a csak p_listing_id-t küldő régi hívás is működik; az új
--    kliens a migráció előtt token nélküli hívásra esik vissza.
--
-- Idempotens, adatot nem töröl. Futtatás csak külön jóváhagyással.

begin;

-- ---------- 1) sold/ended nyilvános olvasás ----------

-- A policy hivatkozik rá; régebbi élő sémán is garantált legyen.
alter table public.listings
  add column if not exists moderation_status text not null default 'active';

grant select on public.listings to anon, authenticated;

alter table public.listings enable row level security;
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

-- ---------- 2) megtekintés dedupe / rate-limit ----------

alter table public.listings
  add column if not exists views integer not null default 0;

create table if not exists public.listing_view_events (
  listing_id uuid not null references public.listings(id) on delete cascade,
  viewer_key text not null,
  viewed_on date not null,
  created_at timestamptz not null default now(),
  primary key (listing_id, viewer_key, viewed_on)
);

-- Jövőbeli, külön jóváhagyott takarításhoz.
create index if not exists listing_view_events_viewed_on_idx
  on public.listing_view_events (viewed_on);

alter table public.listing_view_events enable row level security;
revoke all on table public.listing_view_events from public, anon, authenticated;

-- A régi, korlátlan egyparaméteres változat megszűnik; az új függvény
-- alapértelmezett paramétere miatt a régi hívási forma továbbra is él.
drop function if exists public.increment_listing_views(uuid);

create or replace function public.increment_listing_views(
  p_listing_id uuid,
  p_viewer_token text default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_seller_id uuid;
  v_status text;
  v_viewer_key text;
  v_day date := (now() at time zone 'Europe/Budapest')::date;
  v_today_count integer;
  v_inserted integer;
  v_views integer;
begin
  if p_listing_id is null then
    return null;
  end if;

  select seller_id, status into v_seller_id, v_status
  from public.listings
  where id = p_listing_id;

  -- Csak aktív hirdetés számolódik, a tulajdonos saját nézete nem.
  if not found or v_status <> 'active'
     or v_seller_id = (select auth.uid()) then
    return null;
  end if;

  if (select auth.uid()) is not null then
    v_viewer_key := 'u:' || (select auth.uid())::text;
  elsif p_viewer_token is not null
        and p_viewer_token ~ '^[A-Za-z0-9_-]{16,128}$' then
    -- Csak a token hash-e tárolódik, a nyers token nem.
    v_viewer_key := 'a:' || md5(p_viewer_token);
  else
    -- Token nélküli anon hívás: közös napi keret hirdetésenként.
    v_viewer_key := 'a:tokenless';
  end if;

  -- Hirdetésenkénti napi felső korlát token-rotáció ellen.
  select count(*) into v_today_count
  from public.listing_view_events
  where listing_id = p_listing_id and viewed_on = v_day;
  if v_today_count >= 1000 then
    return null;
  end if;

  insert into public.listing_view_events (listing_id, viewer_key, viewed_on)
  values (p_listing_id, v_viewer_key, v_day)
  on conflict (listing_id, viewer_key, viewed_on) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    -- Ez a néző ma már számolódott ennél a hirdetésnél.
    return null;
  end if;

  update public.listings
  set views = coalesce(views, 0) + 1
  where id = p_listing_id and status = 'active'
  returning views into v_views;

  return v_views;
end;
$$;

revoke all on function public.increment_listing_views(uuid, text) from public;
grant execute on function public.increment_listing_views(uuid, text)
  to anon, authenticated;

commit;
