-- PiacPro audit-hardening (2026-12-31). Jóváhagyásra készült, élesben
-- NEM futott. Újra futtatható, adatot nem töröl, meglévő policy-t nem
-- töröl és nem módosít, a shops grantokat nem érinti.
--
-- Tartalom:
--   1) Push endpoint host allowlist + userenkénti aktív feliratkozás-korlát
--      (SSRF / végpont-flood védelem a notification-sender előtt).
--   2) Owner-alert globális óránkénti cap az outboxban (a
--      20261230231500_owner_phone_alerts.sql dedupe_key mintájára épül:
--      'owner-%'; a tesztjelzés 'owner-test:%' kivétel).
--   3) Üzenet- és hirdetésfeladás kemény rate limit, rangfüggetlenül,
--      24 óránál fiatalabb fiókra szigorúbban.
--
-- Sorrend: a 20261230231500 migráció UTÁN futtatandó. Ha azt később újra
-- lefuttatják, ezt a fájlt is újra kell futtatni utána (a triggerek
-- idempotensen újrakészülnek, adat nem vész el).
-- Meglévő push_subscriptions sorokat nem validál és nem töröl: a szabály
-- csak új/bővülő feliratkozásra vonatkozik, a régi sorok élő auditja
-- külön feladat.
begin;

-- ── 1) Push endpoint allowlist + darabszám-korlát ─────────────────────────
-- Engedett push-szolgáltatók (web-push végpontok):
--   FCM:     fcm.googleapis.com
--   Mozilla: *.push.services.mozilla.com (pl. updates.push.services.mozilla.com)
--   Apple:   web.push.apple.com
--   WNS:     *.notify.windows.com, *.wns.windows.com
-- Csak https, userinfo (@) és port nélküli authority engedett, így a
-- végpont nem irányítható belső/külső tetszőleges címre.
create or replace function public.guard_push_subscription()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_host text;
  v_active integer;
  v_max_active constant integer := 10;
begin
  -- Visszavonás (revoked_at beállítása) régi, allowlist előtti végponton
  -- is mindig sikerüljön: kikapcsolni sosem szabad blokkolni.
  if tg_op = 'UPDATE' and new.revoked_at is not null and old.revoked_at is null
     and new.endpoint = old.endpoint and new.user_id = old.user_id then
    return new;
  end if;
  if new.endpoint is null
     or new.endpoint !~ '^https://[^/@:?#]+(/|$)' then
    raise exception 'Érvénytelen push végpont.' using errcode = '22023';
  end if;
  v_host := lower(substring(new.endpoint from '^https://([^/:?#]+)'));
  if not (
    v_host = 'fcm.googleapis.com'
    or v_host = 'web.push.apple.com'
    or v_host like '%.push.services.mozilla.com'
    or v_host like '%.notify.windows.com'
    or v_host like '%.wns.windows.com'
  ) then
    raise exception 'Érvénytelen push végpont.' using errcode = '22023';
  end if;

  -- Darabszám csak aktív (nem visszavont) sorra vonatkozik. Ugyanannak a
  -- végpontnak az újramentése (upsert onConflict endpoint) nem számít
  -- új feliratkozásnak, ezért a saját végpont kimarad a számlálásból.
  if new.revoked_at is null then
    perform pg_advisory_xact_lock(hashtext('push_subscriptions:' || new.user_id::text));
    select count(*)::integer into v_active
    from public.push_subscriptions
    where user_id = new.user_id
      and revoked_at is null
      and endpoint <> new.endpoint;
    if v_active >= v_max_active then
      raise exception 'Túl sok aktív push feliratkozás ezen a fiókon. Kapcsold ki a pusht egy régi eszközön.'
        using errcode = '54000';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_push_subscription() from public, anon, authenticated;

do $$ begin
  if to_regclass('public.push_subscriptions') is not null then
    drop trigger if exists guard_push_subscription_trg on public.push_subscriptions;
    create trigger guard_push_subscription_trg
      before insert or update of endpoint, user_id, revoked_at
      on public.push_subscriptions
      for each row execute function public.guard_push_subscription();
  end if;
end $$;

-- ── 2) Owner-alert globális óránkénti cap ─────────────────────────────────
-- A 20261230231500 migráció notify_owner() függvénye minden eseményt
-- 'owner-%' dedupe_key-jel állít sorba (push + e-mail külön sor). Árvíz
-- esetén (pl. tömeges regisztráció/hirdetés) ez óránként legfeljebb
-- 120 outbox-sorra korlátozódik (kb. 60 esemény mindkét csatornán);
-- a felette érkező jelzés csendben kimarad, az esemény maga az adminban
-- továbbra is látszik. A kézi tesztjelzés ('owner-test:%') sosem blokkol.
-- A cap az enqueue_notification visszatérésében 'duplicate' okként
-- jelentkezik (nincs új sor), hibát nem dob, így az eseményt kiváltó
-- insert (regisztráció, hirdetés, üzenet) sosem bukik el miatta.
create or replace function public.guard_owner_alert_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recent integer;
  v_max_per_hour constant integer := 120;
begin
  if new.dedupe_key is null
     or new.dedupe_key not like 'owner-%'
     or new.dedupe_key like 'owner-test:%' then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('owner-alert-cap'));
  select count(*)::integer into v_recent
  from public.notification_outbox
  where dedupe_key like 'owner-%'
    and dedupe_key not like 'owner-test:%'
    and created_at >= now() - interval '1 hour';
  if v_recent >= v_max_per_hour then
    return null; -- sor kimarad, hiba nincs
  end if;
  return new;
end $$;
revoke all on function public.guard_owner_alert_cap() from public, anon, authenticated;

do $$ begin
  if to_regclass('public.notification_outbox') is not null then
    drop trigger if exists guard_owner_alert_cap_trg on public.notification_outbox;
    create trigger guard_owner_alert_cap_trg
      before insert on public.notification_outbox
      for each row execute function public.guard_owner_alert_cap();
    create index if not exists notification_outbox_owner_alert_cap_idx
      on public.notification_outbox (created_at desc)
      where dedupe_key like 'owner-%';
  end if;
end $$;

-- ── 3) Üzenet / hirdetés kemény rate limit ────────────────────────────────
-- Rangfüggetlen alapértékek (a rangrendszer nem befolyásolja):
--   üzenet:   60 / óra és 300 / nap küldőnként
--   hirdetés: 20 / nap és 50 / 7 nap eladónként
-- 24 óránál fiatalabb fiók (auth.users.created_at alapján, profil
-- created_at nem hamisítható irányadó) szigorúbban:
--   üzenet:   20 / óra és 60 / nap
--   hirdetés: 3 / nap és 10 / 7 nap
-- Owner/admin kivétel (üzemeltetés, tesztelés), service_role szintén
-- (auth.uid() null, pl. import/seed). Kliensoldali insertnél a
-- created_at szerveridőre áll, így visszadátumozással nem kerülhető meg
-- az ablak. Törölt sor felszabadítja a keretet (kemény törlésnél).
create or replace function public.rate_limit_account_age_hours(p_user_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select extract(epoch from (now() - coalesce(
    (select u.created_at from auth.users u where u.id = p_user_id),
    (select p.created_at from public.profiles p where p.id = p_user_id),
    now()
  ))) / 3600.0;
$$;
revoke all on function public.rate_limit_account_age_hours(uuid) from public, anon, authenticated;

create or replace function public.guard_message_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hour integer;
  v_day integer;
  v_max_hour integer;
  v_max_day integer;
begin
  if (select auth.uid()) is null or new.sender_id is null then
    return new;
  end if;
  if exists (select 1 from public.profiles
             where id = new.sender_id
               and (role in ('owner', 'admin') or is_admin or is_super_admin)) then
    return new;
  end if;
  new.created_at := now();
  perform pg_advisory_xact_lock(hashtext('rate-limit:messages:' || new.sender_id::text));
  if public.rate_limit_account_age_hours(new.sender_id) < 24 then
    v_max_hour := 20; v_max_day := 60;
  else
    v_max_hour := 60; v_max_day := 300;
  end if;
  select
    count(*) filter (where created_at >= now() - interval '1 hour')::integer,
    count(*)::integer
  into v_hour, v_day
  from public.messages
  where sender_id = new.sender_id
    and created_at >= now() - interval '1 day';
  if v_hour >= v_max_hour or v_day >= v_max_day then
    raise exception 'Túl sok üzenet rövid idő alatt. Próbáld újra később.'
      using errcode = '54000';
  end if;
  return new;
end $$;
revoke all on function public.guard_message_rate_limit() from public, anon, authenticated;

create or replace function public.guard_listing_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day integer;
  v_week integer;
  v_max_day integer;
  v_max_week integer;
begin
  if (select auth.uid()) is null or new.seller_id is null then
    return new;
  end if;
  if exists (select 1 from public.profiles
             where id = new.seller_id
               and (role in ('owner', 'admin') or is_admin or is_super_admin)) then
    return new;
  end if;
  new.created_at := now();
  perform pg_advisory_xact_lock(hashtext('rate-limit:listings:' || new.seller_id::text));
  if public.rate_limit_account_age_hours(new.seller_id) < 24 then
    v_max_day := 3; v_max_week := 10;
  else
    v_max_day := 20; v_max_week := 50;
  end if;
  select
    count(*) filter (where created_at >= now() - interval '1 day')::integer,
    count(*)::integer
  into v_day, v_week
  from public.listings
  where seller_id = new.seller_id
    and created_at >= now() - interval '7 days';
  if v_day >= v_max_day or v_week >= v_max_week then
    raise exception 'Túl sok hirdetés rövid idő alatt. Próbáld újra később.'
      using errcode = '54000';
  end if;
  return new;
end $$;
revoke all on function public.guard_listing_rate_limit() from public, anon, authenticated;

do $$ begin
  if to_regclass('public.messages') is not null then
    drop trigger if exists guard_message_rate_limit_trg on public.messages;
    create trigger guard_message_rate_limit_trg
      before insert on public.messages
      for each row execute function public.guard_message_rate_limit();
    create index if not exists messages_sender_created_rate_idx
      on public.messages (sender_id, created_at desc);
  end if;
  if to_regclass('public.listings') is not null then
    drop trigger if exists guard_listing_rate_limit_trg on public.listings;
    create trigger guard_listing_rate_limit_trg
      before insert on public.listings
      for each row execute function public.guard_listing_rate_limit();
    create index if not exists listings_seller_created_rate_idx
      on public.listings (seller_id, created_at desc);
  end if;
end $$;

commit;

-- Ellenőrzés futtatás után: várt audit_hardening = 4 trigger
-- (push guard, owner cap, üzenet rate limit, hirdetés rate limit).
select count(*) as audit_hardening
from pg_trigger
where not tgisinternal
  and tgname in (
    'guard_push_subscription_trg',
    'guard_owner_alert_cap_trg',
    'guard_message_rate_limit_trg',
    'guard_listing_rate_limit_trg'
  );
