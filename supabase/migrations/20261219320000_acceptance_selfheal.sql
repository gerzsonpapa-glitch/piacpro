-- PiacPro elfogadás-mentés önjavítás (2026-12-19)
-- Gyökérok: a record_registration_acceptance RPC-t létrehozó
-- 20261219220000_registration_google_onboarding migráció még nem futott le,
-- ezért a Google-regisztráció elfogadás-mentése PGRST202 hibával elhalt.
-- Ez a migráció önmagában is teljes: oszlopok + RPC-k, idempotens,
-- a sorban álló registration migrációval együtt is biztonságos.
-- Plusz: hiányzó profil esetén az RPC pótolja a profilt (username-ütközés
-- esetén utótaggal), és a handle_new_user sem törheti el a regisztrációt.
-- Adatot nem töröl, titkos kulcsot nem tartalmaz.

begin;

alter table public.profiles
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists privacy_acknowledged_at timestamptz,
  add column if not exists age_confirmed_at timestamptz,
  add column if not exists welcome_email_queued_at timestamptz;

-- Profil-létrehozás ütközésbiztosan: username-ütközésnél utótag,
-- bármilyen hiba esetén sem blokkolja az auth regisztrációt.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_base text := coalesce(
    nullif(NEW.raw_user_meta_data->>'username', ''),
    split_part(coalesce(NEW.email, ''), '@', 1),
    'felhasznalo'
  );
  v_name text := v_base;
  v_try int := 0;
begin
  loop
    begin
      insert into public.profiles (id, username, full_name)
      values (
        NEW.id,
        v_name,
        coalesce(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')
      )
      on conflict (id) do nothing;
      return NEW;
    exception when unique_violation then
      v_try := v_try + 1;
      if v_try > 5 then
        return NEW;
      end if;
      v_name := v_base || '-' || substr(md5(NEW.id::text || v_try::text), 1, 6);
    end;
  end loop;
exception when others then
  return NEW;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

create or replace function public.queue_welcome_email()
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_queued timestamptz;
begin
  if v_user is null then
    return false;
  end if;
  select welcome_email_queued_at into v_queued
  from public.profiles where id = v_user;
  if v_queued is not null then
    return false;
  end if;
  if to_regprocedure('public.enqueue_notification(uuid,text,text,text,text,text,text,jsonb,timestamptz)') is not null then
    perform public.enqueue_notification(
      v_user,
      'email',
      'system',
      'Üdvözöl a PiacPro!',
      'Köszönjük, hogy csatlakoztál a reklámmentes magyar piactérhez. Első lépések: '
        || '1) egészítsd ki a profilodat településsel és képpel, '
        || '2) keresd meg, ami érdekel, vagy add fel az első hirdetésed, '
        || '3) üzenetben egyeztess, és személyesen vedd át, amit megbeszéltetek. '
        || 'Állást, termelőt és helyi vállalkozást is találsz egy helyen.',
      '/onboarding',
      'welcome:' || v_user::text
    );
  end if;
  update public.profiles
  set welcome_email_queued_at = now()
  where id = v_user and welcome_email_queued_at is null;
  return true;
exception when others then
  return false;
end $$;

revoke all on function public.queue_welcome_email() from public, anon;
grant execute on function public.queue_welcome_email() to authenticated;

-- Elfogadás rögzítése; hiányzó profilt pótol, nem hibázik miatta.
create or replace function public.record_registration_acceptance(
  p_terms boolean,
  p_privacy boolean,
  p_age_18 boolean
)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_full_name text;
  v_base text;
  v_name text;
  v_try int := 0;
begin
  if v_user is null then
    raise exception 'Bejelentkezés szükséges.';
  end if;
  if not coalesce(p_terms, false)
     or not coalesce(p_privacy, false)
     or not coalesce(p_age_18, false) then
    raise exception 'A szabályzat, az adatvédelmi tájékoztató és a 18 éves korhatár elfogadása kötelező.';
  end if;

  if not exists (select 1 from public.profiles where id = v_user) then
    select email,
           coalesce(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name', '')
      into v_email, v_full_name
      from auth.users where id = v_user;
    v_base := coalesce(nullif(split_part(coalesce(v_email, ''), '@', 1), ''), 'felhasznalo');
    v_name := v_base;
    loop
      begin
        insert into public.profiles (id, username, full_name)
        values (v_user, v_name, coalesce(v_full_name, ''))
        on conflict (id) do nothing;
        exit;
      exception when unique_violation then
        v_try := v_try + 1;
        if v_try > 5 then
          raise;
        end if;
        v_name := v_base || '-' || substr(md5(v_user::text || v_try::text), 1, 6);
      end;
    end loop;
  end if;

  update public.profiles
  set
    terms_accepted_at = coalesce(terms_accepted_at, now()),
    privacy_acknowledged_at = coalesce(privacy_acknowledged_at, now()),
    age_confirmed_at = coalesce(age_confirmed_at, now()),
    updated_at = now()
  where id = v_user;

  if not found then
    raise exception 'A profil még nem készült el, próbáld újra pár másodperc múlva.';
  end if;

  perform public.queue_welcome_email();
  return true;
end $$;

revoke all on function public.record_registration_acceptance(boolean, boolean, boolean)
  from public, anon;
grant execute on function public.record_registration_acceptance(boolean, boolean, boolean)
  to authenticated;

create or replace function public.get_registration_state()
returns table (
  terms_accepted_at timestamptz,
  privacy_acknowledged_at timestamptz,
  age_confirmed_at timestamptz,
  welcome_email_queued_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select p.terms_accepted_at, p.privacy_acknowledged_at,
         p.age_confirmed_at, p.welcome_email_queued_at
  from public.profiles p
  where p.id = auth.uid();
$$;

revoke all on function public.get_registration_state() from public, anon;
grant execute on function public.get_registration_state() to authenticated;

commit;

-- Ellenőrzés: várt eredmény acceptance_selfheal = 8
select
  (select count(*) from information_schema.columns
   where table_schema = 'public' and table_name = 'profiles'
     and column_name in (
       'terms_accepted_at', 'privacy_acknowledged_at',
       'age_confirmed_at', 'welcome_email_queued_at'))
  + (case when to_regprocedure('public.record_registration_acceptance(boolean,boolean,boolean)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.queue_welcome_email()') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.get_registration_state()') is not null then 1 else 0 end)
  + (case when exists (select 1 from pg_trigger where tgname = 'on_auth_user_created' and not tgisinternal) then 1 else 0 end)
  as acceptance_selfheal;
