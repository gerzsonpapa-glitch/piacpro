-- Településszintű koordináták távolság szerinti kereséshez.
-- Pontos lakcímet nem tárolunk.
alter table public.listings
  add column if not exists settlement text,
  add column if not exists lat double precision,
  add column if not exists lng double precision;

create index if not exists listings_lat_lng_idx
  on public.listings (lat, lng)
  where lat is not null and lng is not null;

comment on column public.listings.settlement is 'Település neve távolságkereséshez';
comment on column public.listings.lat is 'Településközpont szélességi koordinátája';
comment on column public.listings.lng is 'Településközpont hosszúsági koordinátája';
