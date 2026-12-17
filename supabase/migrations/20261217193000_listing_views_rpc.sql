-- PiacPro hirdetés-megtekintésszámláló RPC (2026-12-17).
--
-- Miért kell: a listings UPDATE policy csak a tulajdonosnak (vagy
-- adminnak) enged módosítást, ezért a részletező oldal korábbi
-- közvetlen `update({ views: views + 1 })` hívása más látogatónál
-- némán 0 sort módosított — a megtekintések gyakorlatilag sosem
-- számolódtak, a "Népszerű" rendezés és a kártyákon lévő szem-ikon
-- ezért mindig 0-t mutatott. Ez az RPC atomikusan növeli a számlálót
-- (nincs read-modify-write versenyhelyzet sem).
--
-- Biztonsági szabályok:
-- * SECURITY DEFINER, rögzített search_path; a hívó csak ezt az egy
--   számlálót tudja +1-gyel növelni, más oszlopot nem érinthet.
-- * Csak 'active' státuszú hirdetés számolódik, és a tulajdonos saját
--   megtekintése nem (auth.uid() = seller_id esetén nincs növelés).
--   Anon látogató is számolódik (a hirdetések nyilvánosan böngészhetők).
-- * Ismeretlen / nem aktív / saját hirdetésnél null a visszatérés,
--   hiba nem keletkezik — a felület tűz-és-felejtsd módon hívhatja.
-- * Ismert korlát: anon hívással a számláló mesterségesen növelhető
--   (rate-limit/dedup tábla nélkül ez nem zárható ki teljesen). A
--   views tájékoztató jellegű mutató, nem elszámolási alap.
--
-- Idempotens, adatot nem töröl. Futtatás csak külön jóváhagyással;
-- a frontend a migráció futtatása előtt is működik (az RPC hibáját
-- csendben elnyeli, a megtekintés ilyenkor egyszerűen nem számolódik).

begin;

-- A views oszlop megléte és tisztasága régebbi élő sémán is garantált.
alter table public.listings
  add column if not exists views integer not null default 0;

update public.listings
set views = 0
where views is null or views < 0;

alter table public.listings
  alter column views set default 0,
  alter column views set not null;

create or replace function public.increment_listing_views(p_listing_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_views integer;
begin
  if p_listing_id is null then
    return null;
  end if;

  update public.listings
  set views = coalesce(views, 0) + 1
  where id = p_listing_id
    and status = 'active'
    and ((select auth.uid()) is null or seller_id <> (select auth.uid()))
  returning views into v_views;

  return v_views;
end;
$$;

revoke all on function public.increment_listing_views(uuid) from public;
grant execute on function public.increment_listing_views(uuid) to anon, authenticated;

commit;
