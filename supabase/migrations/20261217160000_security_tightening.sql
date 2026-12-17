-- PiacPro security tightening. Idempotent; run BEFORE deploying the matching
-- frontend. Removes old permissive policies (permissive policies are OR-ed,
-- so one leftover "true" policy defeats every stricter policy beside it).

begin;

-- ---------- helpers ----------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p
                 where p.id = (select auth.uid()) and (p.is_admin or p.is_super_admin));
$$;
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p
                 where p.id = (select auth.uid()) and p.is_super_admin);
$$;
create or replace function public.is_banned_user()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.is_banned from public.profiles p where p.id = (select auth.uid())), true);
$$;
revoke all on function public.is_admin(), public.is_super_admin(), public.is_banned_user() from public;
grant execute on function public.is_admin(), public.is_super_admin(), public.is_banned_user() to anon, authenticated;

-- Own full profile / admin profile list (profiles table itself only exposes
-- public columns to anon/authenticated after this migration).
create or replace function public.get_my_profile()
returns setof public.profiles language sql stable security definer set search_path = public as $$
  select * from public.profiles where id = (select auth.uid());
$$;
create or replace function public.admin_list_profiles()
returns setof public.profiles language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Unauthorized'; end if;
  return query select * from public.profiles order by created_at desc limit 200;
end $$;
revoke all on function public.get_my_profile(), public.admin_list_profiles() from public, anon;
grant execute on function public.get_my_profile(), public.admin_list_profiles() to authenticated;

-- ---------- drop old permissive policies ----------
do $$
declare r record;
begin
  for r in
    select schemaname, tablename, policyname, cmd, qual, with_check
    from pg_policies
    where schemaname in ('public','storage')
      and (
        -- any write policy that allows everyone
        (cmd in ('INSERT','UPDATE','DELETE','ALL')
         and (coalesce(qual,'') in ('true','(true)') or coalesce(with_check,'') in ('true','(true)')))
        -- public read of sensitive tables (recreated strictly below)
        or (cmd = 'SELECT' and coalesce(qual,'') in ('true','(true)')
            and tablename in ('profiles','feedback','jobs','job_seeker_ads','listings',
                              'local_businesses','producers','donation_contributions',
                              'favorites','conversations','messages','reports','bug_reports'))
      )
  loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- Enable RLS everywhere in public (seller_badges had RLS but no policy).
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;
end $$;

-- ---------- profiles: public columns only + privileged-field trigger ----------
revoke all on public.profiles from anon, authenticated;
grant select (id, username, full_name, avatar_url, bio, location, verified,
  is_business_owner, is_producer_approved, response_speed, level, level_title,
  badge_color, last_seen, total_sales, avg_rating, total_reviews, positive_ratio,
  rank_level, rank_title, trust_level, created_at, updated_at)
  on public.profiles to anon, authenticated;
grant insert, update, delete on public.profiles to authenticated;

drop policy if exists piacpro_profiles_select on public.profiles;
create policy piacpro_profiles_select on public.profiles for select to anon, authenticated using (true);
drop policy if exists piacpro_profiles_insert on public.profiles;
create policy piacpro_profiles_insert on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
drop policy if exists piacpro_profiles_update on public.profiles;
create policy piacpro_profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) or public.is_admin())
  with check (id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_profiles_delete on public.profiles;
create policy piacpro_profiles_delete on public.profiles for delete to authenticated
  using (public.is_admin());

create or replace function public.protect_profile_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Service role / SQL editor (no auth user) and admins may set anything.
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.is_admin := false; new.is_super_admin := false; new.ai_access := false;
    new.is_banned := false; new.verified := false; new.is_shop_owner := false;
    new.is_business_owner := false; new.is_producer_approved := false;
    new.trust_level := 1; new.level := 1; new.rank_level := 1;
    new.total_sales := 0; new.avg_rating := 0; new.total_reviews := 0;
  else
    new.id := old.id;
    new.is_admin := old.is_admin; new.is_super_admin := old.is_super_admin;
    new.ai_access := old.ai_access; new.is_banned := old.is_banned;
    new.verified := old.verified; new.is_shop_owner := old.is_shop_owner;
    new.is_business_owner := old.is_business_owner;
    new.is_producer_approved := old.is_producer_approved;
    new.trust_level := old.trust_level; new.level := old.level;
    new.level_title := old.level_title; new.rank_level := old.rank_level;
    new.rank_title := old.rank_title; new.total_sales := old.total_sales;
    new.avg_rating := old.avg_rating; new.total_reviews := old.total_reviews;
    new.positive_ratio := old.positive_ratio;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_profile_privileges on public.profiles;
create trigger trg_protect_profile_privileges
  before insert or update on public.profiles
  for each row execute function public.protect_profile_privileges();

-- ---------- feedback / idea wall ----------
alter table public.feedback
  add column if not exists category text default 'idea',
  add column if not exists title text,
  add column if not exists page_url text,
  add column if not exists admin_notes text,
  add column if not exists updated_at timestamptz not null default now();
revoke all on public.feedback from anon, authenticated;
grant insert on public.feedback to anon, authenticated;
grant select (id, category, title, message, status, votes, created_at) on public.feedback to anon;
grant select (id, user_id, category, title, message, status, votes, page_url, admin_notes, created_at, updated_at),
      update, delete on public.feedback to authenticated;
drop policy if exists piacpro_feedback_insert on public.feedback;
create policy piacpro_feedback_insert on public.feedback for insert to anon, authenticated
  with check ((user_id is null or user_id = (select auth.uid()))
    and status = 'new' and votes = 0 and category in ('bug','idea','question')
    and char_length(message) between 3 and 2000);
drop policy if exists piacpro_feedback_select on public.feedback;
create policy piacpro_feedback_select on public.feedback for select to anon, authenticated
  using ((category = 'idea' and status in ('reviewed','planned','done'))
    or user_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_feedback_admin_update on public.feedback;
create policy piacpro_feedback_admin_update on public.feedback for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists piacpro_feedback_admin_delete on public.feedback;
create policy piacpro_feedback_admin_delete on public.feedback for delete to authenticated
  using (public.is_admin());

-- ---------- listings / auctions ----------
drop policy if exists piacpro_listings_select on public.listings;
create policy piacpro_listings_select on public.listings for select to anon, authenticated
  using (status = 'active' or seller_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_listings_insert on public.listings;
create policy piacpro_listings_insert on public.listings for insert to authenticated
  with check (seller_id = (select auth.uid()) and not public.is_banned_user());
drop policy if exists piacpro_listings_update on public.listings;
create policy piacpro_listings_update on public.listings for update to authenticated
  using (seller_id = (select auth.uid()) or public.is_admin())
  with check (seller_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_listings_delete on public.listings;
create policy piacpro_listings_delete on public.listings for delete to authenticated
  using (seller_id = (select auth.uid()) or public.is_admin());

-- Auctions: bidding goes through place_bid RPC; direct price updates by
-- arbitrary authenticated users must not be possible.
do $$
declare r record;
begin
  for r in select policyname from pg_policies
           where schemaname='public' and tablename='auctions' and cmd in ('UPDATE','ALL')
             and policyname ilike '%bidder%'
  loop execute format('drop policy if exists %I on public.auctions', r.policyname); end loop;
end $$;

-- ---------- jobs / seekers: moderation cannot be self-approved ----------
alter table public.jobs add column if not exists moderation_status text not null default 'pending';
alter table public.jobs add column if not exists poster_trust_level integer not null default 1;
alter table public.job_seeker_ads add column if not exists moderation_status text not null default 'pending';

create or replace function public.protect_job_moderation()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_trust integer;
begin
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  select trust_level into v_trust from public.profiles where id = (select auth.uid());
  if tg_op = 'INSERT' then
    if coalesce(v_trust,1) < 3 then new.moderation_status := 'pending'; end if;
    if tg_table_name = 'jobs' then new.poster_trust_level := coalesce(v_trust,1); end if;
  else
    new.moderation_status := old.moderation_status;
    if tg_table_name = 'jobs' then
      new.poster_id := old.poster_id; new.poster_trust_level := old.poster_trust_level;
    else
      new.user_id := old.user_id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_job_moderation on public.jobs;
create trigger trg_protect_job_moderation before insert or update on public.jobs
  for each row execute function public.protect_job_moderation();
drop trigger if exists trg_protect_seeker_moderation on public.job_seeker_ads;
create trigger trg_protect_seeker_moderation before insert or update on public.job_seeker_ads
  for each row execute function public.protect_job_moderation();

drop policy if exists piacpro_jobs_select on public.jobs;
create policy piacpro_jobs_select on public.jobs for select to anon, authenticated
  using ((status = 'active' and moderation_status = 'active')
    or poster_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_jobs_insert on public.jobs;
create policy piacpro_jobs_insert on public.jobs for insert to authenticated
  with check (poster_id = (select auth.uid()) and not public.is_banned_user());
drop policy if exists piacpro_jobs_update on public.jobs;
create policy piacpro_jobs_update on public.jobs for update to authenticated
  using (poster_id = (select auth.uid()) or public.is_admin())
  with check (poster_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_jobs_delete on public.jobs;
create policy piacpro_jobs_delete on public.jobs for delete to authenticated
  using (poster_id = (select auth.uid()) or public.is_admin());

drop policy if exists piacpro_seekers_select on public.job_seeker_ads;
create policy piacpro_seekers_select on public.job_seeker_ads for select to anon, authenticated
  using ((status = 'active' and moderation_status = 'active')
    or user_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_seekers_insert on public.job_seeker_ads;
create policy piacpro_seekers_insert on public.job_seeker_ads for insert to authenticated
  with check (user_id = (select auth.uid()) and not public.is_banned_user());
drop policy if exists piacpro_seekers_update on public.job_seeker_ads;
create policy piacpro_seekers_update on public.job_seeker_ads for update to authenticated
  using (user_id = (select auth.uid()) or public.is_admin())
  with check (user_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_seekers_delete on public.job_seeker_ads;
create policy piacpro_seekers_delete on public.job_seeker_ads for delete to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

-- ---------- producers / businesses: owner-only, no self-verification ----------
create or replace function public.protect_verified_flags()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.is_verified := false; new.is_local_favorite := false;
    new.avg_rating := 0; new.review_count := 0;
  else
    new.is_verified := old.is_verified; new.is_local_favorite := old.is_local_favorite;
    new.avg_rating := old.avg_rating; new.review_count := old.review_count;
    if tg_table_name = 'producers' then new.user_id := old.user_id;
    else new.owner_id := old.owner_id; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_producer_flags on public.producers;
create trigger trg_protect_producer_flags before insert or update on public.producers
  for each row execute function public.protect_verified_flags();
drop trigger if exists trg_protect_business_flags on public.local_businesses;
create trigger trg_protect_business_flags before insert or update on public.local_businesses
  for each row execute function public.protect_verified_flags();

drop policy if exists piacpro_producers_select on public.producers;
create policy piacpro_producers_select on public.producers for select to anon, authenticated using (true);
drop policy if exists piacpro_producers_insert on public.producers;
create policy piacpro_producers_insert on public.producers for insert to authenticated
  with check (user_id = (select auth.uid()) and not public.is_banned_user()
    and (public.is_admin()
      or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_producer_approved)
      or exists (select 1 from public.producer_applications a
                 where a.user_id = (select auth.uid()) and a.status = 'approved')));
drop policy if exists piacpro_producers_update on public.producers;
create policy piacpro_producers_update on public.producers for update to authenticated
  using (user_id = (select auth.uid()) or public.is_admin())
  with check (user_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_producers_delete on public.producers;
create policy piacpro_producers_delete on public.producers for delete to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

drop policy if exists piacpro_businesses_select on public.local_businesses;
create policy piacpro_businesses_select on public.local_businesses for select to anon, authenticated
  using (is_active = true or owner_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_businesses_insert on public.local_businesses;
create policy piacpro_businesses_insert on public.local_businesses for insert to authenticated
  with check (owner_id = (select auth.uid()) and not public.is_banned_user());
drop policy if exists piacpro_businesses_update on public.local_businesses;
create policy piacpro_businesses_update on public.local_businesses for update to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin())
  with check (owner_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_businesses_delete on public.local_businesses;
create policy piacpro_businesses_delete on public.local_businesses for delete to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin());

-- Applications: own insert/read, admin decides (status cannot self-approve).
create or replace function public.protect_application_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then new.status := 'pending'; new.user_id := (select auth.uid());
  else new.status := old.status; new.user_id := old.user_id; end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['producer_applications','local_business_applications'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists trg_protect_application_status on public.%I', t);
      execute format('create trigger trg_protect_application_status before insert or update on public.%I for each row execute function public.protect_application_status()', t);
    end if;
  end loop;
end $$;

-- seller_badges: public read (was RLS with no policy = unreachable).
do $$ begin
  if to_regclass('public.seller_badges') is not null then
    drop policy if exists piacpro_seller_badges_select on public.seller_badges;
    create policy piacpro_seller_badges_select on public.seller_badges
      for select to anon, authenticated using (true);
  end if;
end $$;

-- ---------- functions: no public/anon EXECUTE on security definers ----------
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and p.proname not in ('is_admin','is_super_admin','is_banned_user')
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('alter function %s set search_path = public', r.sig);
  end loop;
end $$;

commit;
