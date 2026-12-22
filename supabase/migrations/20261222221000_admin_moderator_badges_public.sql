-- PiacPro Admin / Moderátor jelvény nyilvánosan (2026-12-22).
-- Csak jelvény-szerepkör nyilvános (owner/admin/moderator vagy null),
-- belső jogosultsági mezők továbbra sem. Szerepkört csak tulajdonos adhat
-- (set_user_role RPC), rangponttal jelvény nem szerezhető. Adatot nem töröl.
begin;

-- Előfeltétel-oszlopok az élő sémára (20261217190000 alapján): ha valamelyik
-- hiányzik, a get_public_profile RPC 42703 hibával állna le. A település
-- oszlopa location/settlement. Tulajdonos azonosítása kizárólag
-- szerepkör alapján (role = 'owner'), beégetett UUID nélkül.
alter table public.profiles
  add column if not exists role text not null default 'user',
  add column if not exists bio text,
  add column if not exists location text,
  add column if not exists settlement text,
  add column if not exists settlement_visible boolean not null default false,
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
  add column if not exists trust_level integer not null default 1;


-- Ha a jelvényoszlop korábbi próbából nem generáltként létezik, származtatott
-- oszlopként újra létrehozzuk, hogy mindig a role-t kövesse.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name = 'is_piacpro_owner' and is_generated = 'NEVER'
  ) then
    alter table public.profiles drop column is_piacpro_owner;
  end if;
end $$;

alter table public.profiles
  add column if not exists is_piacpro_owner boolean
  generated always as (role = 'owner') stored;

grant select (is_piacpro_owner) on public.profiles to anon, authenticated;

-- Ha a jelvényoszlop korábbi próbából nem generáltként létezik, származtatott
-- oszlopként újra létrehozzuk, hogy mindig a role-t kövesse.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name = 'public_badge_role' and is_generated = 'NEVER'
  ) then
    alter table public.profiles drop column public_badge_role;
  end if;
end $$;

alter table public.profiles
  add column if not exists public_badge_role text
  generated always as (
    case when role in ('owner','admin','moderator') then role else null end
  ) stored;

grant select (public_badge_role) on public.profiles to anon, authenticated;

drop function if exists public.get_public_profile(uuid);
create function public.get_public_profile(p_profile_id uuid)
returns table (
  id uuid, username text, full_name text, avatar_url text, bio text,
  location text, settlement text, verified boolean,
  is_business_owner boolean, is_producer_approved boolean,
  response_speed text, level integer, level_title text, badge_color text,
  last_seen timestamptz, total_sales integer, avg_rating numeric,
  total_reviews integer, positive_ratio integer, rank_level integer,
  rank_title text, trust_level integer, is_piacpro_owner boolean,
  public_badge_role text, created_at timestamptz, updated_at timestamptz
)
language sql stable security definer set search_path = public
as $$
  select p.id, p.username::text, p.full_name::text, p.avatar_url::text,
    p.bio::text, p.location::text,
    case when p.settlement_visible then p.settlement::text else null end,
    coalesce(p.verified,false), coalesce(p.is_business_owner,false),
    coalesce(p.is_producer_approved,false),
    coalesce(p.response_speed,'unknown')::text, coalesce(p.level,1)::integer,
    p.level_title::text, p.badge_color::text, p.last_seen,
    coalesce(p.total_sales,0)::integer, coalesce(p.avg_rating,0)::numeric,
    coalesce(p.total_reviews,0)::integer, coalesce(p.positive_ratio,0)::integer,
    coalesce(p.rank_level,1)::integer, coalesce(p.rank_title,'Újonc')::text,
    coalesce(p.trust_level,1)::integer, coalesce(p.is_piacpro_owner,false),
    p.public_badge_role::text, p.created_at, p.updated_at
  from public.profiles p where p.id = p_profile_id;
$$;
revoke all on function public.get_public_profile(uuid) from public;
grant execute on function public.get_public_profile(uuid) to anon, authenticated;

commit;

notify pgrst, 'reload schema';

select
  (select count(*) from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='public_badge_role') as badge_role_column,
  (select count(*) from public.profiles where public_badge_role='owner') as owner_badges,
  (select count(*) from public.profiles where public_badge_role='admin') as admin_badges,
  (select count(*) from public.profiles where public_badge_role='moderator') as moderator_badges,
  (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='get_public_profile') as public_profile_rpc,
  (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='set_user_role') as set_user_role_rpc;
