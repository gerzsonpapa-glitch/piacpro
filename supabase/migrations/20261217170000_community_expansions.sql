-- Közösségi bővítések: mentett keresés, árfigyelés, értesítési beállítások,
-- közösségi hirdetéstípusok. Újrafuttatható (idempotens).
-- FIGYELEM: ez a fájl csak előkészítés — futtatni külön jóváhagyással szabad.
-- A kliens addig localStorage-ban tárol, a szinkron csendben kimarad.

-- ── Településszintű koordináták (ha a korábbi migráció még nem futott) ──────
alter table public.listings
  add column if not exists settlement text,
  add column if not exists lat double precision,
  add column if not exists lng double precision;

-- ── listing_type értékkészlet bővítése közösségi típusokkal ─────────────────
-- A régi check constraint(ek) eldobása, majd egységes, nevesített check.
-- NOT VALID: egy esetleges régi, ismeretlen típusú sor nem blokkolja a
-- migrációt, de minden új/frissített sorra érvényes a szabály.
do $$
declare
  con record;
begin
  for con in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'listings'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%listing_type%'
      and c.conname <> 'listings_listing_type_community_check'
      and c.conname <> 'listings_free_price_check'
  loop
    execute format('alter table public.listings drop constraint if exists %I', con.conname);
  end loop;

  if not exists (select 1 from pg_constraint where conname = 'listings_listing_type_community_check') then
    alter table public.listings
      add constraint listings_listing_type_community_check
      check (listing_type in (
        'regular', 'auction', 'job', 'donation', 'shop', 'producer', 'service',
        'free', 'swap', 'help', 'lost', 'event', 'wanted'
      )) not valid;
  end if;

  -- Ingyen elvihető hirdetés ára mindig 0 Ft.
  if not exists (select 1 from pg_constraint where conname = 'listings_free_price_check') then
    alter table public.listings
      add constraint listings_free_price_check
      check (listing_type <> 'free' or price = 0) not valid;
  end if;
end $$;

create index if not exists listings_type_status_created_idx
  on public.listings (listing_type, status, created_at desc);

-- ── Mentett keresések ────────────────────────────────────────────────────────
create table if not exists public.saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  query text not null default '' check (char_length(query) <= 200),
  category_slug text check (category_slug is null or char_length(category_slug) <= 120),
  location text check (location is null or char_length(location) <= 160),
  near_settlement text check (near_settlement is null or char_length(near_settlement) <= 120),
  radius_km integer not null default 25 check (radius_km between 1 and 200),
  min_price numeric check (min_price is null or min_price >= 0),
  max_price numeric check (max_price is null or max_price >= 0),
  listing_type text check (
    listing_type is null or listing_type in (
      'regular', 'community', 'free', 'swap', 'help', 'lost', 'event', 'wanted'
    )
  ),
  notify boolean not null default true,
  last_notified_at timestamptz,
  created_at timestamptz not null default now(),
  check (min_price is null or max_price is null or min_price <= max_price)
);

alter table public.saved_searches enable row level security;

create index if not exists saved_searches_user_created_idx
  on public.saved_searches (user_id, created_at desc);

drop policy if exists "saved_searches_own" on public.saved_searches;
create policy "saved_searches_own" on public.saved_searches
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.saved_searches from anon;
grant select, insert, update, delete on public.saved_searches to authenticated;

-- ── Árfigyelések ─────────────────────────────────────────────────────────────
create table if not exists public.price_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  query text check (query is null or char_length(query) <= 200),
  target_price numeric not null check (target_price >= 0),
  last_seen_price numeric check (last_seen_price is null or last_seen_price >= 0),
  active boolean not null default true,
  last_notified_at timestamptz,
  created_at timestamptz not null default now(),
  -- Vagy konkrét hirdetésre, vagy keresőszóra figyelünk.
  check (listing_id is not null or (query is not null and char_length(btrim(query)) > 0))
);

alter table public.price_alerts enable row level security;

create index if not exists price_alerts_user_active_idx
  on public.price_alerts (user_id, active, created_at desc);
create index if not exists price_alerts_listing_idx
  on public.price_alerts (listing_id) where listing_id is not null;

drop policy if exists "price_alerts_own" on public.price_alerts;
create policy "price_alerts_own" on public.price_alerts
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.price_alerts from anon;
grant select, insert, update, delete on public.price_alerts to authenticated;

-- ── Értesítési beállítások ───────────────────────────────────────────────────
-- E-mail csak kifejezett bekapcsolással (email_digest <> 'off').
create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  saved_search boolean not null default true,
  price_drop boolean not null default true,
  messages boolean not null default true,
  community boolean not null default false,
  email_digest text not null default 'off' check (email_digest in ('off', 'daily', 'weekly')),
  updated_at timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;

drop policy if exists "notification_preferences_own" on public.notification_preferences;
create policy "notification_preferences_own" on public.notification_preferences
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.notification_preferences from anon;
grant select, insert, update, delete on public.notification_preferences to authenticated;

comment on table public.saved_searches is 'Mentett keresések; kliens localStorage-ból szinkronizál';
comment on table public.price_alerts is 'Árfigyelések konkrét hirdetésre vagy keresőszóra';
comment on table public.notification_preferences is 'Értesítési beállítások; e-mail csak hozzájárulással';
