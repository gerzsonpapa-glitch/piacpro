-- Településszintű koordináták távolság szerinti kereséshez.
-- Pontos lakcímet nem tárolunk. Újrafuttatható (idempotens).
alter table public.listings
  add column if not exists settlement text,
  add column if not exists lat double precision,
  add column if not exists lng double precision;

-- Értéktartományok: NOT VALID, hogy egy esetleges régi hibás sor ne
-- blokkolja a migrációt; új/frissített sorokra így is érvényes.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'listings_lat_range') then
    alter table public.listings
      add constraint listings_lat_range check (lat is null or (lat >= -90 and lat <= 90)) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'listings_lng_range') then
    alter table public.listings
      add constraint listings_lng_range check (lng is null or (lng >= -180 and lng <= 180)) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'listings_settlement_length') then
    alter table public.listings
      add constraint listings_settlement_length
      check (settlement is null or char_length(settlement) between 1 and 120) not valid;
  end if;
end $$;

create index if not exists listings_lat_lng_idx
  on public.listings (lat, lng)
  where lat is not null and lng is not null;

comment on column public.listings.settlement is 'Település neve távolságkereséshez';
comment on column public.listings.lat is 'Településközpont szélességi koordinátája';
comment on column public.listings.lng is 'Településközpont hosszúsági koordinátája';
