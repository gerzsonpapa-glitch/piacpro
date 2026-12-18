-- PiacPro szerepkörök 2026-12-18. CSAK jóváhagyással futtatandó.
-- Tulajdonos: gerzsonpapa@gmail.com, törölhetetlen, csak ő adhat jogot.
-- Szerepkörök: owner=PiacPro Tulajdonos, admin=PiacPro Admin,
-- moderator=PiacPro Moderátor, user=Felhasználó. Adatot nem töröl.

-- 1. DIAGNOSZTIKA
select id, username, is_admin, is_super_admin from public.profiles order by created_at;
select id, email from auth.users where lower(email)='gerzsonpapa@gmail.com';

-- 2. JAVÍTÁS
begin;
alter table public.profiles add column if not exists role text not null default 'user';
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('owner','admin','moderator','user'));
update public.profiles set role='admin' where is_admin and not is_super_admin and role='user';
update public.profiles p set role='owner', is_admin=true, is_super_admin=true, is_banned=false
  from auth.users u where u.id=p.id and lower(u.email)='gerzsonpapa@gmail.com';

create or replace function public.current_role() returns text language sql stable security definer set search_path=public as $$
  select coalesce((select role from public.profiles where id=(select auth.uid())),'user'); $$;
create or replace function public.is_owner() returns boolean language sql stable security definer set search_path=public as $$
  select public.current_role()='owner'; $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public as $$
  select public.current_role() in ('owner','admin'); $$;
create or replace function public.is_moderator() returns boolean language sql stable security definer set search_path=public as $$
  select public.current_role() in ('owner','admin','moderator'); $$;
revoke all on function public.current_role(), public.is_owner(), public.is_admin(), public.is_moderator() from public;
grant execute on function public.current_role(), public.is_owner(), public.is_admin(), public.is_moderator() to anon, authenticated;

-- Csak tulajdonos adhat/elvonhat szerepkört; tulajdonosi szerep nem adható át így.
create or replace function public.set_user_role(target_user_id uuid, new_role text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_owner() then raise exception 'Csak a PiacPro Tulajdonos adhat szerepkört'; end if;
  if new_role not in ('admin','moderator','user') then raise exception 'Érvénytelen szerepkör'; end if;
  if exists (select 1 from public.profiles where id=target_user_id and role='owner') then
    raise exception 'A Tulajdonos szerepköre nem módosítható'; end if;
  update public.profiles set role=new_role,
    is_admin=(new_role in ('admin')), is_super_admin=false
    where id=target_user_id;
  if not found then raise exception 'Felhasználó nem található'; end if;
end $$;
revoke all on function public.set_user_role(uuid,text) from public, anon;
grant execute on function public.set_user_role(uuid,text) to authenticated;

-- Tulajdonos védelem: törlés, lefokozás, tiltás tiltott (service_role/SQL editor kivételével is trigger véd).
create or replace function public.protect_owner_profile() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op='DELETE' and old.role='owner' then raise exception 'A PiacPro Tulajdonos fiókja törölhetetlen'; end if;
  if tg_op='UPDATE' and old.role='owner' and (new.role<>'owner' or new.is_banned or not new.is_admin or not new.is_super_admin) then
    raise exception 'A PiacPro Tulajdonos nem fokozható le és nem tiltható'; end if;
  if tg_op='UPDATE' and new.role='owner' and old.role<>'owner' then
    raise exception 'Tulajdonosi szerep nem adható át'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists piacpro_protect_owner on public.profiles;
create trigger piacpro_protect_owner before update or delete on public.profiles
  for each row execute function public.protect_owner_profile();

-- Auth felhasználó törlés elleni védelem.
create or replace function public.protect_owner_auth() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if lower(old.email)='gerzsonpapa@gmail.com' then raise exception 'A PiacPro Tulajdonos fiókja törölhetetlen'; end if;
  return old;
end $$;
drop trigger if exists piacpro_protect_owner_auth on auth.users;
create trigger piacpro_protect_owner_auth before delete on auth.users
  for each row execute function public.protect_owner_auth();

-- Moderátor policyk: bejelentés/moderálás olvasás+frissítés, admin minden.
do $$ declare t text; begin
  foreach t in array array['reports','bug_reports','jobs','job_seeker_ads'] loop
    if to_regclass('public.'||t) is null then continue; end if;
    execute format('drop policy if exists piacpro_moderator_all on public.%I', t);
    execute format('create policy piacpro_moderator_all on public.%I for all to authenticated using (public.is_moderator()) with check (public.is_moderator())', t);
  end loop;
end $$;
notify pgrst, 'reload schema';
commit;

-- 3. ELLENŐRZÉS
select p.username, p.role, p.is_admin, p.is_super_admin from public.profiles p
  join auth.users u on u.id=p.id where lower(u.email)='gerzsonpapa@gmail.com';
select role, count(*) from public.profiles group by role order by role;
