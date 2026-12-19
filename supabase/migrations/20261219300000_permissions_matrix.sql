-- PiacPro teljes jogosultság-mátrix (2026-12-19)
-- Futtatási sorrend: a 20261219290000_* admin/termelő migrációk UTÁN.
-- Adatot önmagában nem töröl. Újrafuttatható.
-- Tulajdonos/Admin: adminisztráció. Moderátor: csak moderálás.
-- Felhasználó/termelő/vállalkozás: csak saját. Privát üzenet/CV/értesítés
-- nem kap admin olvasási jogot.
begin;

-- ---------- szerepkör segédfüggvények ----------
alter table public.profiles add column if not exists role text not null default 'user';
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('owner','admin','moderator','user'));
update public.profiles set role='owner', is_admin=true, is_super_admin=true, is_banned=false
 where role='owner';
update public.profiles set is_admin=true where role='admin';
update public.profiles set is_admin=false, is_super_admin=false
 where role in ('moderator','user');

create or replace function public.current_role() returns text
language sql stable security definer set search_path=public as $$
  select coalesce((select role from public.profiles where id=(select auth.uid())),'user');
$$;
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path=public as $$
  select public.current_role()='owner';
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path=public as $$
  select public.current_role() in ('owner','admin');
$$;
create or replace function public.is_moderator() returns boolean
language sql stable security definer set search_path=public as $$
  select public.current_role() in ('owner','admin','moderator');
$$;
create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path=public as $$
  select public.is_owner();
$$;
revoke all on function public.current_role(), public.is_owner(), public.is_admin(),
  public.is_moderator(), public.is_super_admin() from public;
grant execute on function public.current_role(), public.is_owner(), public.is_admin(),
  public.is_moderator(), public.is_super_admin() to anon, authenticated;

-- Csak tulajdonos adhat szerepkört; tulajdonos nem módosítható/törölhető/tiltható.
-- Élő DB-ben set_user_role visszatérési típusa eltér a repo-előzménytől
-- (42P13 cannot change return type), ezért RPC-ket create előtt eldobjuk.
-- CASCADE szándékosan nincs: függőség esetén tranzakció hibával visszaáll.
-- Segéd- (is_*/current_role) és triggerfüggvényt nem dobunk el: policy/trigger
-- függ tőlük, visszatérési típusuk (boolean/text/trigger) változatlan.
drop function if exists public.set_user_role(uuid, text);
create function public.set_user_role(target_user_id uuid, new_role text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_owner() then raise exception 'Csak a PiacPro Tulajdonos adhat szerepkört.'; end if;
  if new_role not in ('admin','moderator','user') then raise exception 'Érvénytelen szerepkör.'; end if;
  if exists (select 1 from public.profiles where id=target_user_id and role='owner') then
    raise exception 'A Tulajdonos szerepköre nem módosítható.';
  end if;
  update public.profiles
     set role=new_role, is_admin=(new_role='admin'), is_super_admin=false
   where id=target_user_id;
  if not found then raise exception 'A felhasználó nem található.'; end if;
end $$;
revoke all on function public.set_user_role(uuid,text) from public, anon;
grant execute on function public.set_user_role(uuid,text) to authenticated;

drop function if exists public.admin_set_banned(uuid, boolean);
create function public.admin_set_banned(target_user_id uuid, p_banned boolean)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_role text;
begin
  if not public.is_admin() then raise exception 'Csak tulajdonos vagy admin tilthat felhasználót.'; end if;
  select role into v_role from public.profiles where id=target_user_id for update;
  if not found then raise exception 'A felhasználó nem található.'; end if;
  if v_role='owner' then raise exception 'A PiacPro Tulajdonos nem tiltható.'; end if;
  update public.profiles set is_banned=p_banned where id=target_user_id;
  return p_banned;
end $$;
revoke all on function public.admin_set_banned(uuid,boolean) from public, anon;
grant execute on function public.admin_set_banned(uuid,boolean) to authenticated;

drop function if exists public.admin_list_profiles();
create function public.admin_list_profiles()
returns setof public.profiles language plpgsql stable security definer set search_path=public as $$
begin
  if not public.is_admin() then raise exception 'Csak tulajdonos vagy admin listázhat felhasználókat.'; end if;
  return query select * from public.profiles order by created_at desc limit 500;
end $$;
revoke all on function public.admin_list_profiles() from public, anon;
grant execute on function public.admin_list_profiles() to authenticated;

drop function if exists public.admin_stats();
create function public.admin_stats()
returns table(users bigint, listings bigint, auctions bigint, jobs bigint,
              seekers bigint, reports bigint, businesses bigint, producers bigint)
language plpgsql stable security definer set search_path=public as $$
begin
  if not public.is_admin() then raise exception 'Csak tulajdonos vagy admin kérhet statisztikát.'; end if;
  return query select
    (select count(*) from public.profiles),
    (select count(*) from public.listings where status<>'deleted'),
    (select count(*) from public.auctions where status='active'),
    (select count(*) from public.jobs where status<>'deleted'),
    (select count(*) from public.job_seeker_ads where status<>'deleted'),
    (select count(*) from public.reports where status='pending'),
    (select count(*) from public.local_businesses where is_active),
    (select count(*) from public.producers);
end $$;
revoke all on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;

-- Profil privilégiumok: felhasználó/moderátor nem hamisíthat jogot.
create or replace function public.protect_profile_privileges()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  if tg_op='INSERT' then
    new.role:='user'; new.is_admin:=false; new.is_super_admin:=false;
    new.ai_access:=false; new.is_banned:=false; new.verified:=false;
    new.is_shop_owner:=false; new.is_business_owner:=false;
    new.is_producer_approved:=false;
    new.is_business_approved:=false;
    new.trust_level:=1; new.level:=1; new.rank_level:=1;
    new.total_sales:=0; new.avg_rating:=0; new.total_reviews:=0;
  else
    new.id:=old.id; new.role:=old.role;
    new.is_admin:=old.is_admin; new.is_super_admin:=old.is_super_admin;
    new.ai_access:=old.ai_access; new.is_banned:=old.is_banned;
    new.verified:=old.verified; new.is_shop_owner:=old.is_shop_owner;
    new.is_business_owner:=old.is_business_owner;
    new.is_producer_approved:=old.is_producer_approved;
    new.is_business_approved:=old.is_business_approved;
    new.trust_level:=old.trust_level; new.level:=old.level;
    new.level_title:=old.level_title; new.rank_level:=old.rank_level;
    new.rank_title:=old.rank_title; new.total_sales:=old.total_sales;
    new.avg_rating:=old.avg_rating; new.total_reviews:=old.total_reviews;
    new.positive_ratio:=old.positive_ratio;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_profile_privileges on public.profiles;
create trigger trg_protect_profile_privileges
  before insert or update on public.profiles
  for each row execute function public.protect_profile_privileges();

-- ---------- admin policy + grant egységesítés ----------
-- SELECT grantot szándékosan nem adunk táblaszinten ott, ahol oszlopszintű
-- védelem van (listings contact, auctions winner/reserve, profiles jogok,
-- businesses contact, job seeker contact). UPDATE/DELETE grant + RLS kell
-- az admin felület közvetlen műveleteihez.
do $$
declare t text;
begin
  foreach t in array array[
    'listings','auctions','jobs','job_seeker_ads','producers','producer_products',
    'producer_applications','local_businesses','local_business_applications',
    'local_business_items','reports','feedback','bug_reports','categories',
    'site_customization','listing_risk_flags','job_risk_flags',
    'business_reviews','producer_reviews','job_reviews','auction_reviews',
    'job_applications','business_quote_requests','producer_orders'
  ] loop
    if to_regclass('public.'||t) is null then continue; end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists piacpro_admin_all on public.%I', t);
    execute format(
      'create policy piacpro_admin_all on public.%I for all to authenticated '
      'using (public.is_admin()) with check (public.is_admin())', t);
  end loop;

  -- Biztonságosan olvasható admin táblák.
  foreach t in array array[
    'producer_applications','local_business_applications','reports','bug_reports',
    'categories','site_customization','listing_risk_flags','job_risk_flags',
    'business_reviews','producer_reviews','job_reviews','auction_reviews'
  ] loop
    if to_regclass('public.'||t) is not null then
      execute format('grant select on public.%I to authenticated', t);
    end if;
  end loop;
end $$;

-- Kérelmek: saját olvasás/létrehozás, döntés csak admin (fenti policy).
do $$
declare t text;
begin
  foreach t in array array['producer_applications','local_business_applications'] loop
    if to_regclass('public.'||t) is null then continue; end if;
    execute format('drop policy if exists piacpro_application_own_select on public.%I', t);
    execute format('create policy piacpro_application_own_select on public.%I '
      'for select to authenticated using (user_id=(select auth.uid()))', t);
    execute format('drop policy if exists piacpro_application_own_insert on public.%I', t);
    execute format('create policy piacpro_application_own_insert on public.%I '
      'for insert to authenticated with check (user_id=(select auth.uid()) and status=''pending'')', t);
  end loop;
end $$;

-- ---------- moderátor: olvasás + moderálás, törlés nélkül ----------
do $$
declare t text;
begin
  foreach t in array array['reports','bug_reports','jobs','job_seeker_ads','listings'] loop
    if to_regclass('public.'||t) is null then continue; end if;
    execute format('drop policy if exists piacpro_moderator_all on public.%I', t);
    execute format('drop policy if exists piacpro_moderator_select on public.%I', t);
    execute format('create policy piacpro_moderator_select on public.%I '
      'for select to authenticated using (public.is_moderator())', t);
    execute format('drop policy if exists piacpro_moderator_update on public.%I', t);
    execute format('create policy piacpro_moderator_update on public.%I '
      'for update to authenticated using (public.is_moderator()) '
      'with check (public.is_moderator())', t);
    execute format('grant update on public.%I to authenticated', t);
  end loop;
  foreach t in array array['reports','bug_reports','listing_risk_flags','job_risk_flags'] loop
    if to_regclass('public.'||t) is null then continue; end if;
    execute format('grant select, update on public.%I to authenticated', t);
    execute format('drop policy if exists piacpro_moderator_select on public.%I', t);
    execute format('create policy piacpro_moderator_select on public.%I '
      'for select to authenticated using (public.is_moderator())', t);
    execute format('drop policy if exists piacpro_moderator_update on public.%I', t);
    execute format('create policy piacpro_moderator_update on public.%I '
      'for update to authenticated using (public.is_moderator()) '
      'with check (public.is_moderator())', t);
  end loop;
end $$;

-- Moderátor hirdetésen csak moderálási állapotot változtathat.
create or replace function public.guard_moderator_listing_update()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_old jsonb; v_new jsonb;
begin
  if (select auth.uid()) is null or public.is_admin()
     or old.seller_id=(select auth.uid()) then return new; end if;
  if not public.is_moderator() then return new; end if;
  v_old:=to_jsonb(old)-'moderation_status'-'updated_at'-'help_urgency_status';
  v_new:=to_jsonb(new)-'moderation_status'-'updated_at'-'help_urgency_status';
  if v_old<>v_new then
    raise exception 'Moderátor csak moderálási állapotot módosíthat.';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_moderator_listing_update on public.listings;
create trigger trg_guard_moderator_listing_update
  before update on public.listings
  for each row execute function public.guard_moderator_listing_update();

-- Állás/álláskereső moderálás moderátornak is, tartalomszerkesztés nélkül.
create or replace function public.protect_job_moderation()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_trust integer; v_old jsonb; v_new jsonb;
begin
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  if tg_op='UPDATE' and public.is_moderator()
     and coalesce(to_jsonb(old)->>'poster_id', to_jsonb(old)->>'user_id')
         <>(select auth.uid())::text then
    v_old:=to_jsonb(old)-'moderation_status'-'status'-'updated_at';
    v_new:=to_jsonb(new)-'moderation_status'-'status'-'updated_at';
    if v_old<>v_new then
      raise exception 'Moderátor csak moderálási állapotot módosíthat.';
    end if;
    return new;
  end if;
  select trust_level into v_trust from public.profiles where id=(select auth.uid());
  if tg_op='INSERT' then
    if coalesce(v_trust,1)<3 then new.moderation_status:='pending'; end if;
    if tg_table_name='jobs' then new.poster_trust_level:=coalesce(v_trust,1); end if;
  else
    new.moderation_status:=old.moderation_status;
    if tg_table_name='jobs' then
      new.poster_id:=old.poster_id; new.poster_trust_level:=old.poster_trust_level;
    else
      new.user_id:=old.user_id;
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

drop function if exists public.admin_moderate_job(uuid, text);
create function public.admin_moderate_job(job_id uuid, new_status text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_moderator() then raise exception 'Nincs moderátor jogosultságod.'; end if;
  if new_status not in ('active','rejected','hidden','pending') then
    raise exception 'Érvénytelen moderálási állapot.';
  end if;
  update public.jobs set moderation_status=new_status,
    status=case when new_status='active' then 'active' else status end,
    updated_at=now() where id=job_id;
  if not found then raise exception 'Az álláshirdetés nem található.'; end if;
end $$;
drop function if exists public.admin_moderate_seeker_ad(uuid, text);
create function public.admin_moderate_seeker_ad(seeker_ad_id uuid, new_status text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_moderator() then raise exception 'Nincs moderátor jogosultságod.'; end if;
  if new_status not in ('active','rejected','hidden','pending') then
    raise exception 'Érvénytelen moderálási állapot.';
  end if;
  update public.job_seeker_ads set moderation_status=new_status,
    status=case when new_status='active' then 'active' else status end,
    updated_at=now() where id=seeker_ad_id;
  if not found then raise exception 'Az álláskereső hirdetés nem található.'; end if;
end $$;
revoke all on function public.admin_moderate_job(uuid,text),
  public.admin_moderate_seeker_ad(uuid,text) from public, anon;
grant execute on function public.admin_moderate_job(uuid,text),
  public.admin_moderate_seeker_ad(uuid,text) to authenticated;

-- Vállalkozói értékelés: saját írás külön, admin frissítés/törlés külön.
do $$ begin
  if to_regclass('public.business_reviews') is not null then
    drop policy if exists business_reviews_write on public.business_reviews;
    drop policy if exists business_reviews_own_write on public.business_reviews;
    create policy business_reviews_own_write on public.business_reviews
      for all to authenticated
      using (reviewer_id=(select auth.uid()))
      with check (reviewer_id=(select auth.uid())
        and not exists (select 1 from public.local_businesses b
                        where b.id=business_id and b.owner_id=(select auth.uid())));
  end if;
end $$;

-- ---------- storage: nyilvános bucket admin, privát CV érintetlen ----------
do $$ begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists piacpro_public_storage_admin_write on storage.objects;
    create policy piacpro_public_storage_admin_write on storage.objects
      for all to authenticated
      using (bucket_id in ('avatars','business-images','category-images','forum-images',
                           'job-images','listing-images','listing-videos',
                           'producer-images','site-assets')
             and public.is_admin())
      with check (bucket_id in ('avatars','business-images','category-images','forum-images',
                                'job-images','listing-images','listing-videos',
                                'producer-images','site-assets')
                  and public.is_admin());
    drop policy if exists piacpro_public_storage_own_write on storage.objects;
    create policy piacpro_public_storage_own_write on storage.objects
      for all to authenticated
      using (bucket_id in ('avatars','business-images','forum-images','job-images',
                           'listing-images','listing-videos','producer-images')
             and (select auth.uid())::text=(storage.foldername(name))[1])
      with check (bucket_id in ('avatars','business-images','forum-images','job-images',
                                'listing-images','listing-videos','producer-images')
                  and (select auth.uid())::text=(storage.foldername(name))[1]);
  end if;
end $$;

-- ---------- RPC execute audit ----------
-- Security definer függvény anon/public execute nélkül, kivéve a publikus
-- olvasó/segéd függvényeket. Belső ellenőrzés minden admin RPC-ben marad.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef
      and p.proname not in (
        'current_role','is_owner','is_admin','is_moderator','is_super_admin',
        'is_banned_user','get_public_profile','get_public_success_timeline',
        'get_event_attendance','get_auction_bids','get_auction_state',
        'get_seller_response_stats','fold_hu','log_auth_failure',
        'log_auth_failure_v2','log_site_error','log_site_error_v2',
        'producer_is_publicly_visible','producer_owner_id')
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    -- Authenticated execute jogot nem adunk általánosan: belső trigger- és
    -- értesítésfüggvényt felhasználó közvetlenül nem hívhat. A kliens RPC-k
    -- saját migrációjukban kapnak execute jogot és belső szerepellenőrzést.
    execute format('alter function %s set search_path=public', r.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;

-- Ellenőrzés: várt permissions_matrix = 18
select
  (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in (
      'current_role','is_owner','is_admin','is_moderator','set_user_role',
      'admin_set_banned','admin_list_profiles','admin_stats',
      'admin_moderate_job','admin_moderate_seeker_ad')) -- 10
  + (select count(*) from pg_policies where schemaname='public'
       and policyname='piacpro_admin_all'
       and tablename in ('listings','auctions','jobs','job_seeker_ads',
                         'producers','local_businesses','reports','feedback')) -- 8
  as permissions_matrix;
