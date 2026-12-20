-- PiacPro állásszámláló/lista/admin egységesítés (2026-12-20).
-- Valós nyilvános kritérium: jobs/job_seeker_ads status='active' AND
-- moderation_status='active' AND (expires_at IS NULL OR expires_at > now()).
-- A frontend tartalék lekérdezése korábban tágított ezen, ezért függő
-- moderációjú sor nyilvános listában látszott 0-s számláló mellett; admin
-- minimális fokozaton pedig csak id/title jött vissza.
-- Ez a migráció biztosítja, hogy minden megjelenített állásmező létezzen
-- és SELECT joga legyen, így a teljes/core lekérdezés ne essen vissza
-- oszlopjog-hiba miatt. Adatot nem töröl, moderációt nem hagy jóvá.
begin;

alter table public.jobs
  add column if not exists poster_id uuid,
  add column if not exists title text not null default '',
  add column if not exists company text not null default '',
  add column if not exists description text not null default '',
  add column if not exists category text not null default 'Egyéb',
  add column if not exists type text not null default 'teljes',
  add column if not exists location text not null default '',
  add column if not exists salary_min integer,
  add column if not exists salary_max integer,
  add column if not exists salary_currency text not null default 'HUF',
  add column if not exists logo_url text,
  add column if not exists cover_url text,
  add column if not exists remote boolean not null default false,
  add column if not exists status text not null default 'active',
  add column if not exists moderation_status text not null default 'pending',
  add column if not exists poster_trust_level integer not null default 1,
  add column if not exists applications_count integer not null default 0,
  add column if not exists successful_applicants_count integer not null default 0,
  add column if not exists job_rating_avg numeric(3,2) not null default 0,
  add column if not exists job_rating_count integer not null default 0,
  add column if not exists shift text,
  add column if not exists work_hours text,
  add column if not exists suitable_for_student boolean not null default false,
  add column if not exists suitable_for_retired boolean not null default false,
  add column if not exists expires_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.job_seeker_ads
  add column if not exists user_id uuid,
  add column if not exists title text not null default '',
  add column if not exists description text not null default '',
  add column if not exists category text not null default 'Egyéb',
  add column if not exists type text not null default 'teljes',
  add column if not exists location text not null default '',
  add column if not exists remote boolean not null default false,
  add column if not exists expected_salary_min integer,
  add column if not exists expected_salary_max integer,
  add column if not exists salary_currency text not null default 'HUF',
  add column if not exists experience text,
  add column if not exists photo_url text,
  add column if not exists cover_url text,
  add column if not exists status text not null default 'active',
  add column if not exists moderation_status text not null default 'pending',
  add column if not exists shift text,
  add column if not exists work_hours text,
  add column if not exists suitable_for_student boolean not null default false,
  add column if not exists suitable_for_retired boolean not null default false,
  add column if not exists skill_tags text[] not null default '{}',
  add column if not exists languages text[] not null default '{}',
  add column if not exists certificates text[] not null default '{}',
  add column if not exists has_driving_licence boolean not null default false,
  add column if not exists has_own_car boolean not null default false,
  add column if not exists available_immediately boolean not null default false,
  add column if not exists available_from date,
  add column if not exists travel_radius_km integer,
  add column if not exists preferred_settlements text[] not null default '{}',
  add column if not exists found_job_at timestamptz,
  add column if not exists expires_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

-- Üres/NULL státusz normalizálása jóváhagyás nélkül: üres moderáció
-- függő marad, nem válik automatikusan nyilvánossá.
update public.jobs
   set status = 'active'
 where status is null or btrim(status) = '';
update public.jobs
   set moderation_status = 'pending'
 where moderation_status is null or btrim(moderation_status) = '';
update public.job_seeker_ads
   set status = 'active'
 where status is null or btrim(status) = '';
update public.job_seeker_ads
   set moderation_status = 'pending'
 where moderation_status is null or btrim(moderation_status) = '';

grant select (
  id, poster_id, title, company, description, category, type, location,
  salary_min, salary_max, salary_currency, logo_url, cover_url, remote,
  status, moderation_status, poster_trust_level, applications_count,
  successful_applicants_count, job_rating_avg, job_rating_count, shift,
  work_hours, suitable_for_student, suitable_for_retired, expires_at,
  created_at, updated_at
) on public.jobs to anon, authenticated;

grant select (
  id, user_id, title, description, category, type, location, remote,
  expected_salary_min, expected_salary_max, salary_currency, experience,
  photo_url, cover_url, status, moderation_status, shift, work_hours,
  suitable_for_student, suitable_for_retired, skill_tags, languages,
  certificates, has_driving_licence, has_own_car, available_immediately,
  available_from, travel_radius_km, preferred_settlements, found_job_at,
  expires_at, created_at, updated_at
) on public.job_seeker_ads to anon, authenticated;

create index if not exists jobs_public_criteria_idx
  on public.jobs (status, moderation_status, expires_at, created_at desc);
create index if not exists job_seeker_ads_public_criteria_idx
  on public.job_seeker_ads (status, moderation_status, expires_at, created_at desc);

notify pgrst, 'reload schema';
commit;

select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'jobs'
      and column_name in ('poster_id','company','category','location','status','moderation_status','expires_at','created_at','shift','work_hours')) as jobs_public_columns,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'job_seeker_ads'
      and column_name in ('user_id','category','location','status','moderation_status','expires_at','created_at','shift','work_hours')) as seekers_public_columns;
-- Várt ellenőrző érték: jobs_public_columns = 10, seekers_public_columns = 9
