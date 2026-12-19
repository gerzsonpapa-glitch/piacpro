-- PiacPro regisztráció csomag (2026-12-19, Vörös jóváhagyásával)
-- Google belépés első alkalommal: szabályzat + adatvédelem + 18+
-- elfogadás időpontja, üdvözlő e-mail outboxba dedupe-pal.
-- Adatot nem töröl, titkos kulcsot nem tartalmaz. A Google provider
-- bekapcsolása külön Supabase/Google Cloud beállítás (lépéslista).

begin;

alter table public.profiles
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists privacy_acknowledged_at timestamptz,
  add column if not exists age_confirmed_at timestamptz,
  add column if not exists welcome_email_queued_at timestamptz;

-- Üdvözlő e-mail sorba állítása egyszer, hozzájárulás-ellenőrzéssel.
-- A küldő élesítéséig az outboxban vár; hiba nem töri a regisztrációt.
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

-- Elfogadás rögzítése csak saját profilra, csak egyszer írja felül
-- a hiányzó időpontokat, utána üdvözlő e-mailt állít sorba.
create or replace function public.record_registration_acceptance(
  p_terms boolean,
  p_privacy boolean,
  p_age_18 boolean
)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Bejelentkezés szükséges.';
  end if;
  if not coalesce(p_terms, false)
     or not coalesce(p_privacy, false)
     or not coalesce(p_age_18, false) then
    raise exception 'A szabályzat, az adatvédelmi tájékoztató és a 18 éves korhatár elfogadása kötelező.';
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

-- Saját regisztrációs állapot: elfogadás megvolt-e.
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

-- Ellenőrzés: várt eredmény registration_google_onboarding = 7
select
  (select count(*) from information_schema.columns
   where table_schema = 'public' and table_name = 'profiles'
     and column_name in (
       'terms_accepted_at', 'privacy_acknowledged_at',
       'age_confirmed_at', 'welcome_email_queued_at'))
  + (case when to_regprocedure('public.record_registration_acceptance(boolean,boolean,boolean)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.queue_welcome_email()') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.get_registration_state()') is not null then 1 else 0 end)
  as registration_google_onboarding;
