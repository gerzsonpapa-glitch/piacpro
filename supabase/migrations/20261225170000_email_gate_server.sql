-- PiacPro szerveroldali e-mail kapu (2026-12-25).
--
-- Eddig csak kliensoldali kapu volt (src/lib/emailGate.ts
-- needsEmailConfirmation, CreateListingPage + MessagesPage): közvetlen
-- PostgREST-hívással megkerülhető volt. Ez a migráció BEFORE INSERT
-- triggerrel zárja a két kapuzott műveletet:
--   public.listings (seller_id) és public.messages (sender_id).
-- Oszlopnevek a meglévő sémából: 20260512061139_create_marketplace_schema.sql
-- (listings.seller_id, messages.sender_id, mindkettő profiles(id) FK).
--
-- FONTOS, őszintén: a Supabase Auth "Confirm email" jelenleg KI van
-- kapcsolva (azonnali belépés), ezért e-mail providerrel regisztrált
-- felhasználónál az auth.users.email_confirmed_at jellemzően már
-- regisztrációkor kitöltött lehet. Amíg ez így marad, ez a trigger
-- gyakorlatilag csak azokat fogja meg, akiknél az email_confirmed_at
-- tényleg üres (pl. Confirm email bekapcsolása után regisztrálók, vagy
-- kézzel létrehozott/megerősítetlen fiókok) — a valódi kapuhoz a
-- Supabase beállításban a Confirm email bekapcsolása is kell, külön
-- döntéssel (a regisztrációs élményt változtatja: levéllink nélkül
-- nincs belépés). A trigger önmagában nem küld levelet és nem módosít
-- meglévő adatot.
--
-- Kivételek (kizárás ellen):
--   * Google/OAuth provider (raw_app_meta_data.provider nem 'email',
--     vagy a providers listában van nem-'email' elem): az e-mailt a
--     szolgáltató már igazolta.
--   * owner/admin/moderator profil (public.profiles.role, lásd
--     20261219300000_permissions_matrix.sql): a stáb sosem zárható ki
--     a saját oldaláról egy megerősítetlen e-mail miatt. Admin akkor
--     is beszúrhat más nevében (moderálás/segítség), ha a sor
--     tulajdonosa megerősítetlen.
--   * service_role / auth.uid() IS NULL (SQL editor, belső szerveroldali
--     munka, service kulcs): nincs bejelentkezett aktor, akit kapuzni
--     kellene. Anon beszúrást továbbra is az RLS + grant zár ki, nem
--     ez a trigger.
--
-- Hibakód: P0001 (raise_exception), NEM 42501. A 42501-et a kliens
-- (src/lib/conversations.ts isRpcFallbackError) séma-/jogosultsági
-- hibaként kezeli és direkt úttal újrapróbálná, a listingPublish pedig
-- generikus jogosultsági üzenetre fordítja — a kapu üzenete elveszne.
-- A gépileg felismerhető jel az üzenet EMAIL_NOT_CONFIRMED: előtagja;
-- a kliens erre (és nem önmagában a P0001 kódra) figyel, mert más
-- raise exception is P0001-et ad.
--
-- Adatot nem módosít (csak a profiles.role oszlop meglétét biztosítja,
-- mint a jelvény-migrációk). Újrafuttatható: create or replace +
-- drop trigger if exists. Futtatás: Supabase SQL editor, postgres
-- szerepkörrel (a security definer függvények tulajdonosa így postgres,
-- ezért tudnak auth.users-t olvasni).

begin;

-- Előfeltétel-oszlop az élő sémára (20261219300000 alapján).
alter table public.profiles
  add column if not exists role text not null default 'user';

-- Átmegy-e a felhasználó az e-mail kapun?
-- Csak belső használatra (trigger + saját RPC): authenticated NEM kap
-- execute jogot, különben bárki lekérdezhetné más uid-jéről, hogy
-- megerősített-e az e-mailje.
create or replace function public.piacpro_email_confirmed(uid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_provider text;
  v_providers jsonb;
  v_email_confirmed_at timestamptz;
  v_deleted_at timestamptz;
begin
  -- Nincs aktor (belső/szerveroldali hívás): nem kapuzunk.
  if uid is null then
    return true;
  end if;

  -- Stáb-kivétel a kizárás ellen, auth-sor állapotától függetlenül.
  if exists (
    select 1 from public.profiles p
    where p.id = uid and p.role in ('owner', 'admin', 'moderator')
  ) then
    return true;
  end if;

  select
    coalesce(nullif(u.raw_app_meta_data ->> 'provider', ''), 'email'),
    u.raw_app_meta_data -> 'providers',
    u.email_confirmed_at,
    u.deleted_at
  into v_provider, v_providers, v_email_confirmed_at, v_deleted_at
  from auth.users u
  where u.id = uid;

  -- Nincs auth-sor (vagy törölt fiók): fail-closed. A profiles FK miatt
  -- ez normál úton nem fordulhat elő; stáb fent már kivételt kapott.
  if not found or v_deleted_at is not null then
    return false;
  end if;

  -- Google/OAuth: az e-mailt a szolgáltató igazolta. A providers lista
  -- az összekötött identitásokat is tartalmazhatja (pl. e-mail mellé
  -- később kötött Google), ezért azt is nézzük, típusvédelemmel.
  if v_provider <> 'email' then
    return true;
  end if;
  if v_providers is not null and jsonb_typeof(v_providers) = 'array' and exists (
    select 1 from jsonb_array_elements_text(v_providers) as pr(name)
    where pr.name <> 'email'
  ) then
    return true;
  end if;

  return v_email_confirmed_at is not null;
end;
$$;
revoke all on function public.piacpro_email_confirmed(uuid)
  from public, anon, authenticated;
grant execute on function public.piacpro_email_confirmed(uuid)
  to service_role;

-- Közös BEFORE INSERT őr a listings/messages táblára.
-- A sor tulajdonosát (seller_id/sender_id) kapuzza, nem csak az aktort:
-- security definer RPC-n keresztül is csak megerősített feladó/eladó
-- sora jöhet létre (az RPC-kben auth.uid() a JWT-ből továbbra is az
-- aktor, a sender_id pedig minden meglévő üzenet-RPC-ben auth.uid()).
create or replace function public.piacpro_email_gate_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := (select auth.uid());
  v_owner uuid;
  v_claims text;
  v_claim_role text;
begin
  -- service_role / SQL editor / belső munka: nincs kapuzandó aktor.
  -- (Anon beszúrást az RLS zár ki, nem ez a trigger.)
  if v_actor is null then
    return new;
  end if;
  v_claims := current_setting('request.jwt.claims', true);
  if v_claims is not null and v_claims like '{%' then
    begin
      v_claim_role := (v_claims::jsonb) ->> 'role';
    exception when others then
      v_claim_role := null;
    end;
  end if;
  if v_claim_role = 'service_role'
     or coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' then
    return new;
  end if;

  if tg_table_name = 'listings' then
    v_owner := new.seller_id;
  elsif tg_table_name = 'messages' then
    v_owner := new.sender_id;
  else
    return new;
  end if;

  if public.piacpro_email_confirmed(v_owner) then
    return new;
  end if;

  -- Stáb aktor más nevében is beszúrhat (a sor tulajdonosa ilyenkor
  -- lehet megerősítetlen); sima megerősített aktor nem kerülheti meg
  -- így a kaput más nevében.
  if exists (
    select 1 from public.profiles p
    where p.id = v_actor and p.role in ('owner', 'admin', 'moderator')
  ) then
    return new;
  end if;

  raise exception 'EMAIL_NOT_CONFIRMED: Az első hirdetés vagy üzenet előtt erősítsd meg az e-mail-címedet.'
    using errcode = 'P0001';
end;
$$;
revoke all on function public.piacpro_email_gate_guard()
  from public, anon, authenticated;

drop trigger if exists piacpro_email_gate_listings_trg on public.listings;
create trigger piacpro_email_gate_listings_trg
  before insert on public.listings
  for each row execute function public.piacpro_email_gate_guard();

drop trigger if exists piacpro_email_gate_messages_trg on public.messages;
create trigger piacpro_email_gate_messages_trg
  before insert on public.messages
  for each row execute function public.piacpro_email_gate_guard();

-- Saját kapuállapot a kliensnek: {confirmed, provider}.
-- A confirmed itt azt jelenti: "átmegy a kapun" (megerősített e-mail,
-- OAuth provider vagy stáb-kivétel) — a triggerrel egyezően.
-- Csak a saját állapot kérhető le, más uid nem adható meg.
create or replace function public.piacpro_my_email_gate()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_provider text;
begin
  if v_uid is null then
    return jsonb_build_object('confirmed', false, 'provider', null);
  end if;
  select coalesce(nullif(u.raw_app_meta_data ->> 'provider', ''), 'email')
  into v_provider
  from auth.users u
  where u.id = v_uid;
  return jsonb_build_object(
    'confirmed', public.piacpro_email_confirmed(v_uid),
    'provider', v_provider
  );
end;
$$;
revoke all on function public.piacpro_my_email_gate()
  from public, anon;
grant execute on function public.piacpro_my_email_gate()
  to authenticated;

notify pgrst, 'reload schema';

commit;

-- Ellenőrzés: várt email_gate_server = 5
-- (3 függvény + 2 trigger)
select
  (case when to_regprocedure('public.piacpro_email_confirmed(uuid)') is not null then 1 else 0 end)
+ (case when to_regprocedure('public.piacpro_email_gate_guard()') is not null then 1 else 0 end)
+ (case when to_regprocedure('public.piacpro_my_email_gate()') is not null then 1 else 0 end)
+ (select count(*) from pg_trigger
   where tgname in ('piacpro_email_gate_listings_trg', 'piacpro_email_gate_messages_trg')
     and not tgisinternal)
  as email_gate_server;
