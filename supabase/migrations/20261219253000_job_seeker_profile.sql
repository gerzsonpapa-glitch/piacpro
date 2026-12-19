-- PiacPro álláskereső profil (2026-12-19, Vörös jóváhagyásával)
-- Készségek, nyelvek, bizonyítványok, jogosítvány/saját autó, kezdés,
-- utazási távolság/települések, munkát találtam sikerjelölés.
-- Nyilvánosan csak keresztnév + település; kapcsolat csak üzenetben:
-- telefon/e-mail nem olvasható és mentéskor törlődik.
-- Munkaadó mentett álláskereső-keresése outbox értesítést kap.
-- Lejárat előtti emlékeztető függvény napi ütemezéshez.
begin;

alter table public.job_seeker_ads
  add column if not exists skill_tags text[] not null default '{}',
  add column if not exists languages text[] not null default '{}',
  add column if not exists certificates text[] not null default '{}',
  add column if not exists has_driving_licence boolean not null default false,
  add column if not exists has_own_car boolean not null default false,
  add column if not exists available_immediately boolean not null default false,
  add column if not exists available_from date,
  add column if not exists travel_radius_km integer,
  add column if not exists preferred_settlements text[] not null default '{}',
  add column if not exists found_job_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'job_seeker_ads_travel_radius_check') then
    alter table public.job_seeker_ads add constraint job_seeker_ads_travel_radius_check
      check (travel_radius_km is null or travel_radius_km between 0 and 200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'job_seeker_ads_skill_tags_check') then
    alter table public.job_seeker_ads add constraint job_seeker_ads_skill_tags_check
      check (cardinality(skill_tags) <= 20 and cardinality(languages) <= 12
        and cardinality(certificates) <= 12 and cardinality(preferred_settlements) <= 12);
  end if;
end $$;

create index if not exists job_seeker_ads_skill_tags_idx
  on public.job_seeker_ads using gin (skill_tags);
create index if not exists job_seeker_ads_available_idx
  on public.job_seeker_ads (available_immediately, available_from)
  where status = 'active';

-- Kapcsolati adat nem maradhat és nem olvasható álláskeresőnél.
update public.job_seeker_ads
set contact_email = '', contact_phone = ''
where coalesce(contact_email, '') <> '' or coalesce(contact_phone, '') <> '';

create or replace function public.clear_job_seeker_contact()
returns trigger language plpgsql as $$
begin
  new.contact_email := '';
  new.contact_phone := '';
  if new.available_immediately then
    new.available_from := null;
  end if;
  if new.status = 'found_job' and new.found_job_at is null then
    new.found_job_at := now();
  end if;
  if new.status = 'active' then
    new.found_job_at := null;
  end if;
  return new;
end $$;

drop trigger if exists clear_job_seeker_contact_trg on public.job_seeker_ads;
create trigger clear_job_seeker_contact_trg
  before insert or update on public.job_seeker_ads
  for each row execute function public.clear_job_seeker_contact();

revoke select (contact_email, contact_phone)
  on public.job_seeker_ads from public, anon, authenticated;
grant select (
  skill_tags, languages, certificates, has_driving_licence, has_own_car,
  available_immediately, available_from, travel_radius_km,
  preferred_settlements, found_job_at
) on public.job_seeker_ads to anon, authenticated;

-- Sikerjelölés közvetlen linken látható marad, lista továbbra is aktívakat mutat.
drop policy if exists piacpro_seekers_select on public.job_seeker_ads;
create policy piacpro_seekers_select on public.job_seeker_ads
  for select to anon, authenticated
  using (
    (status in ('active', 'found_job') and moderation_status = 'active')
    or user_id = (select auth.uid())
    or public.is_admin()
  );

-- Mentett keresés típusa álláskeresőre is.
alter table public.saved_searches
  drop constraint if exists saved_searches_listing_type_check;
alter table public.saved_searches
  add constraint saved_searches_listing_type_check
  check (
    listing_type is null or listing_type in (
      'regular', 'community', 'free', 'swap', 'help', 'lost', 'event', 'wanted',
      'job_seeker'
    )
  );

create or replace function public.notify_saved_job_seeker_search()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s record;
  v_text text;
begin
  if new.status <> 'active' or coalesce(new.moderation_status, 'pending') <> 'active' then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.status = 'active'
     and coalesce(old.moderation_status, 'pending') = 'active' then
    return new;
  end if;
  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is null then
    return new;
  end if;

  v_text := lower(
    coalesce(new.title, '') || ' ' || coalesce(new.description, '') || ' ' ||
    coalesce(new.category, '') || ' ' || coalesce(new.location, '') || ' ' ||
    array_to_string(coalesce(new.skill_tags, '{}'), ' ') || ' ' ||
    array_to_string(coalesce(new.languages, '{}'), ' ') || ' ' ||
    array_to_string(coalesce(new.certificates, '{}'), ' ')
  );

  for s in
    select * from public.saved_searches
    where listing_type = 'job_seeker'
      and notify
      and user_id <> new.user_id
      and (not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'saved_searches'
          and column_name = 'paused'
      ) or coalesce(to_jsonb(saved_searches) ->> 'paused', 'false') <> 'true')
  loop
    if s.category_slug is not null and s.category_slug <> ''
       and lower(s.category_slug) <> lower(new.category) then
      continue;
    end if;
    if s.location is not null and s.location <> ''
       and position(lower(s.location) in lower(coalesce(new.location, ''))) = 0
       and not exists (
         select 1 from unnest(coalesce(new.preferred_settlements, '{}')) settlement
         where lower(settlement) = lower(s.location)
       ) then
      continue;
    end if;
    if coalesce(s.query, '') <> '' and exists (
      select 1 from regexp_split_to_table(lower(s.query), '\s+') word
      where word <> '' and position(word in v_text) = 0
    ) then
      continue;
    end if;
    perform public.enqueue_notification_both(
      s.user_id, 'saved_search', 'Új álláskereső a mentett keresésedre',
      left(new.title, 160), '/jobs/seeker/' || new.id::text,
      'seeker-saved:' || s.id::text || ':' || new.id::text
    );
    update public.saved_searches set last_notified_at = now() where id = s.id;
  end loop;
  return new;
exception when others then
  return new;
end $$;

drop trigger if exists notify_saved_job_seeker_search_trg on public.job_seeker_ads;
create trigger notify_saved_job_seeker_search_trg
  after insert or update of status, moderation_status on public.job_seeker_ads
  for each row execute function public.notify_saved_job_seeker_search();

-- Napi ütemezésből hívandó: 3 napon belül lejáró aktív álláskereső emlékeztetője.
-- Dedupe kulcs lejárati dátumhoz kötött, frissítés után új emlékeztető járhat.
create or replace function public.enqueue_job_seeker_expiry_reminders()
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_count integer := 0;
begin
  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is null then
    return 0;
  end if;
  for r in
    select id, user_id, title, expires_at
    from public.job_seeker_ads
    where status = 'active'
      and moderation_status = 'active'
      and expires_at > now()
      and expires_at <= now() + interval '3 days'
  loop
    perform public.enqueue_notification_both(
      r.user_id, 'system', 'Álláskereső hirdetésed hamarosan lejár',
      left(r.title, 120) || ' — frissítsd, ha még munkát keresel.',
      '/jobs?tab=seekers',
      'seeker-expiry:' || r.id::text || ':' || to_char(r.expires_at, 'YYYYMMDD')
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
exception when others then
  return v_count;
end $$;

revoke all on function public.enqueue_job_seeker_expiry_reminders()
  from public, anon, authenticated;

commit;

select
  (select count(*) from information_schema.columns
   where table_schema = 'public' and table_name = 'job_seeker_ads'
     and column_name in (
       'skill_tags', 'languages', 'certificates', 'has_driving_licence',
       'has_own_car', 'available_immediately', 'available_from',
       'travel_radius_km', 'preferred_settlements', 'found_job_at'))
  + (select count(*) from pg_trigger
     where tgname in ('clear_job_seeker_contact_trg', 'notify_saved_job_seeker_search_trg'))
  + (select count(*) from pg_proc
     where proname in ('clear_job_seeker_contact', 'notify_saved_job_seeker_search',
       'enqueue_job_seeker_expiry_reminders'))
  + (case when exists (
      select 1 from pg_constraint
      where conname = 'saved_searches_listing_type_check'
        and pg_get_constraintdef(oid) like '%job_seeker%'
    ) then 1 else 0 end)
  as job_seeker_profile;
