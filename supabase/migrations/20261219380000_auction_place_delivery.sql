-- PiacPro aukció: kötelező település + szállítási mód (2026-12-19)
-- A licitáló lássa, hol van a termék és hogyan jut el hozzá:
-- csak személyes átvétel, Magyar Posta, GLS, futár vagy csomagautomata.
-- Új/aktívvá váló aukciónál szerveroldalon is kötelező; régi aukciót
-- önmagában nem módosít és nem zár le. Futtatás: 20261219370000 után.
-- Újrafuttatható.
begin;

alter table public.listings
  add column if not exists settlement text,
  add column if not exists delivery_options text[] not null default '{personal}';

create or replace function public.require_auction_place_delivery()
returns trigger
language plpgsql set search_path = public as $$
begin
  if new.listing_type = 'auction' and new.status = 'active' then
    if coalesce(trim(new.settlement), '') = '' then
      raise exception 'Aukciónál kötelező megadni a települést, ahol a termék van.';
    end if;
    if coalesce(array_length(new.delivery_options, 1), 0) = 0 then
      raise exception 'Aukciónál kötelező szállítási módot választani (személyes átvétel, Posta, GLS, futár vagy csomagautomata).';
    end if;
    if exists (
      select 1 from unnest(new.delivery_options) as opt
      where opt not in ('personal', 'magyar-posta', 'gls', 'courier', 'parcel-locker')
    ) then
      raise exception 'Ismeretlen szállítási mód az aukciónál.';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.require_auction_place_delivery() from public, anon, authenticated;

drop trigger if exists listings_auction_place_delivery on public.listings;
create trigger listings_auction_place_delivery
  before insert or update of settlement, delivery_options, listing_type, status
  on public.listings
  for each row execute function public.require_auction_place_delivery();

create index if not exists listings_settlement_idx
  on public.listings (settlement);
create index if not exists listings_delivery_options_idx
  on public.listings using gin (delivery_options);

notify pgrst, 'reload schema';
commit;

-- Ellenőrzés: várt auction_place_delivery = 4
select
  (case when to_regprocedure('public.require_auction_place_delivery()') is not null then 1 else 0 end)
+ (case when exists (select 1 from pg_trigger where tgname = 'listings_auction_place_delivery' and not tgisinternal) then 1 else 0 end)
+ (case when to_regclass('public.listings_settlement_idx') is not null then 1 else 0 end)
+ (case when to_regclass('public.listings_delivery_options_idx') is not null then 1 else 0 end)
  as auction_place_delivery;
