-- PiacPro profil: település + láthatósági kapcsoló (2026-12-17).
--
-- Adatvédelmi szabályok:
-- * A profilban kizárólag településnév tárolható, pontos cím (utca,
--   házszám, irányítószám, emelet/ajtó) soha — ezt trigger és check
--   constraint is kikényszeríti, nem csak a felület.
-- * A település alapból rejtett (settlement_visible = false). A
--   settlement / settlement_visible oszlopokra anon/authenticated nem kap
--   SELECT jogot, így rejtett település közvetlen API-lekérdezéssel sem
--   szivárog ki.
-- * Nyilvános profil a get_public_profile RPC-n érkezik: a települést csak
--   látható beállításnál adja vissza, egyébként null-t.
-- * Saját profil a get_my_profile RPC-n érkezik (minden mezővel).
-- * A profiles.location továbbra is a megyét tartalmazza (nyilvános).
--
-- Idempotens, adatot nem töröl. Futtatás csak külön jóváhagyással,
-- a hozzá tartozó frontend élesítése előtt.

begin;

-- ---------- oszlopok ----------
alter table public.profiles
  add column if not exists settlement text,
  add column if not exists settlement_visible boolean not null default false;

-- A nyilvános RPC által visszaadott oszlopok megléte (régebbi élő sémán
-- hiányozhattak; hiányuk az egész profil-lekérdezést eldobta).
alter table public.profiles
  add column if not exists bio text,
  add column if not exists location text,
  add column if not exists verified boolean not null default false,
  add column if not exists is_business_owner boolean not null default false,
  add column if not exists is_producer_approved boolean not null default false,
  add column if not exists response_speed text not null default 'unknown',
  add column if not exists level integer not null default 1,
  add column if not exists level_title text,
  add column if not exists badge_color text,
  add column if not exists last_seen timestamptz,
  add column if not exists total_sales integer not null default 0,
  add column if not exists avg_rating numeric(3,2) not null default 0,
  add column if not exists total_reviews integer not null default 0,
  add column if not exists positive_ratio integer not null default 0,
  add column if not exists rank_level integer not null default 1,
  add column if not exists rank_title text not null default 'Újonc',
  add column if not exists trust_level integer not null default 1,
  add column if not exists is_admin boolean not null default false,
  add column if not exists is_super_admin boolean not null default false;

-- Esetleg kézzel előre létrehozott oszlopban lévő, pontos címnek látszó
-- érték nem maradhat: az ilyen települést kiürítjük és rejtjük.
update public.profiles
set settlement = null,
    settlement_visible = false
where settlement is not null
  and (
    settlement ~ '[0-9]'
    or settlement ~ '[,/#]'
    or lower(settlement) ~ '(^|[[:space:]-])(utca|u\.|út|köz|sor|tér|körút|sétány|dűlő|házszám|hrsz|emelet|ajtó|lépcsőház|irányítószám)([[:space:]-]|$)'
  );

-- Üres / csak szóköz település = nincs megadva, láthatóság kikapcsolva.
update public.profiles
set settlement = nullif(regexp_replace(btrim(settlement), '[[:space:]]+', ' ', 'g'), ''),
    settlement_visible = case
      when nullif(btrim(coalesce(settlement, '')), '') is null then false
      else settlement_visible
    end
where settlement is not null;

update public.profiles
set settlement_visible = false
where settlement_visible is null;

alter table public.profiles
  alter column settlement_visible set default false,
  alter column settlement_visible set not null;

-- ---------- pontos cím kizárása triggerrel ----------
create or replace function public.normalize_profile_settlement()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.settlement := nullif(
    regexp_replace(btrim(coalesce(new.settlement, '')), '[[:space:]]+', ' ', 'g'),
    ''
  );
  if new.settlement is null then
    new.settlement_visible := false;
    return new;
  end if;
  if char_length(new.settlement) < 2
     or char_length(new.settlement) > 80
     or new.settlement ~ '[0-9]'
     or new.settlement ~ '[,/#]'
     or lower(new.settlement) ~ '(^|[[:space:]-])(utca|u\.|út|köz|sor|tér|körút|sétány|dűlő|házszám|hrsz|emelet|ajtó|lépcsőház|irányítószám)([[:space:]-]|$)'
  then
    raise exception 'Csak a település neve adható meg, pontos cím nem.'
      using errcode = 'check_violation';
  end if;
  new.settlement_visible := coalesce(new.settlement_visible, false);
  return new;
end $$;

drop trigger if exists trg_normalize_profile_settlement on public.profiles;
create trigger trg_normalize_profile_settlement
  before insert or update of settlement, settlement_visible on public.profiles
  for each row execute function public.normalize_profile_settlement();

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_settlement_name_only_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_settlement_name_only_check
      check (
        settlement is null
        or (
          char_length(btrim(settlement)) between 2 and 80
          and settlement !~ '[0-9]'
          and settlement !~ '[,/#]'
        )
      ) not valid;
  end if;
end $$;

-- ---------- jogosultságok: település nem lekérdezhető közvetlenül ----------
alter table public.profiles enable row level security;

-- Az RLS-szabályokhoz használt segédfüggvény megléte (a 20261217160000
-- migrációval azonos definíció; újrafuttatva sem változtat rajta).
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and (p.is_admin or p.is_super_admin)
  );
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Táblaszintű SELECT visszavonása, majd csak a nyilvános oszlopok visszaadása.
-- A settlement, settlement_visible, phone, contact_email és a jogosultsági
-- mezők így sem anon, sem authenticated szerepkörrel nem olvashatók közvetlenül.
revoke all on public.profiles from anon, authenticated;
grant select (
  id, username, full_name, avatar_url, bio, location, verified,
  is_business_owner, is_producer_approved, response_speed, level, level_title,
  badge_color, last_seen, total_sales, avg_rating, total_reviews,
  positive_ratio, rank_level, rank_title, trust_level, created_at, updated_at
) on public.profiles to anon, authenticated;
grant insert, update, delete on public.profiles to authenticated;

drop policy if exists piacpro_profiles_select on public.profiles;
create policy piacpro_profiles_select on public.profiles
  for select to anon, authenticated
  using (true);

drop policy if exists piacpro_profiles_insert on public.profiles;
create policy piacpro_profiles_insert on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()));

drop policy if exists piacpro_profiles_update on public.profiles;
create policy piacpro_profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or public.is_admin())
  with check (id = (select auth.uid()) or public.is_admin());

drop policy if exists piacpro_profiles_delete on public.profiles;
create policy piacpro_profiles_delete on public.profiles
  for delete to authenticated
  using (public.is_admin());

-- ---------- RPC-k ----------
-- Saját profil: minden mező, a rejtett településbeállítással együtt.
create or replace function public.get_my_profile()
returns setof public.profiles
language sql
stable
security definer
set search_path = public
as $$
  select * from public.profiles where id = (select auth.uid());
$$;

-- Nyilvános profil: település csak látható beállításnál, pontos cím soha.
create or replace function public.get_public_profile(p_profile_id uuid)
returns table (
  id uuid,
  username text,
  full_name text,
  avatar_url text,
  bio text,
  location text,
  settlement text,
  verified boolean,
  is_business_owner boolean,
  is_producer_approved boolean,
  response_speed text,
  level integer,
  level_title text,
  badge_color text,
  last_seen timestamptz,
  total_sales integer,
  avg_rating numeric,
  total_reviews integer,
  positive_ratio integer,
  rank_level integer,
  rank_title text,
  trust_level integer,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    p.username::text,
    p.full_name::text,
    p.avatar_url::text,
    p.bio::text,
    p.location::text,
    case when p.settlement_visible then p.settlement::text else null end,
    coalesce(p.verified, false),
    coalesce(p.is_business_owner, false),
    coalesce(p.is_producer_approved, false),
    coalesce(p.response_speed, 'unknown')::text,
    coalesce(p.level, 1)::integer,
    p.level_title::text,
    p.badge_color::text,
    p.last_seen,
    coalesce(p.total_sales, 0)::integer,
    coalesce(p.avg_rating, 0)::numeric,
    coalesce(p.total_reviews, 0)::integer,
    coalesce(p.positive_ratio, 0)::integer,
    coalesce(p.rank_level, 1)::integer,
    coalesce(p.rank_title, 'Újonc')::text,
    coalesce(p.trust_level, 1)::integer,
    p.created_at,
    p.updated_at
  from public.profiles p
  where p.id = p_profile_id;
$$;

revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;

revoke all on function public.get_public_profile(uuid) from public;
grant execute on function public.get_public_profile(uuid) to anon, authenticated;

-- Látható települések gyors kereséséhez (közeli eladók későbbi funkciójához).
create index if not exists profiles_visible_settlement_idx
  on public.profiles (settlement)
  where settlement_visible and settlement is not null;

comment on column public.profiles.settlement is
  'Településnév kizárólag; pontos cím nem tárolható. Csak settlement_visible esetén nyilvános, a get_public_profile RPC-n keresztül.';
comment on column public.profiles.settlement_visible is
  'A településnév nyilvános láthatósága. Alapértelmezés: false (rejtett).';
comment on function public.get_public_profile(uuid) is
  'Nyilvános profil; a települést csak látható beállításnál adja vissza, pontos címet soha.';

commit;

notify pgrst, 'reload schema';
