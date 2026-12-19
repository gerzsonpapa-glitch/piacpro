-- Kategória olvasási hiba javítása 2026-12-19
-- parent_id oszlop utólag került a táblába, oszlopszintű SELECT jog nélkül
-- a PostgREST 42501 hibát ad anon/authenticated szerepkörnek.
begin;
grant select on public.categories to anon, authenticated;
alter table public.categories enable row level security;
drop policy if exists "Anyone can view categories" on public.categories;
drop policy if exists "Anyone can view categories anon" on public.categories;
drop policy if exists "categories_public_read" on public.categories;
create policy "categories_public_read" on public.categories
  for select to anon, authenticated using (true);
commit;
select count(*) filter (where parent_id is null) as fo_kategoria,
       count(*) filter (where parent_id is not null) as alkategoria,
       count(*) as osszes
from public.categories;
