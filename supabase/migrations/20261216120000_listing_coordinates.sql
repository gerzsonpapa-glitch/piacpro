-- Településszintű koordináták távolság szerinti kereséshez.
-- Pontos lakcímet nem tárolunk.
alter table public.listings
  add column if not exists settlement text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;

create index if not exists listings_lat_lng_idx
  on public.listings (latitude, longitude)
  where latitude is not null and longitude is not null;

comment on column public.listings.settlement is 'Település neve távolságkereséshez';
comment on column public.listings.latitude is 'Településközpont szélességi koordinátája';
comment on column public.listings.longitude is 'Településközpont hosszúsági koordinátája';
