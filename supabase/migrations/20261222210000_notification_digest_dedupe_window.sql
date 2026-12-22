-- PiacPro 9. értesítési javítócsomag (2026-12-22), élő sémára javítva.
--
-- Élő séma: public.notification_outbox, dedupe_key oszloppal.
-- NEM használ public.notifications.dedupe_key oszlopot, és NEM használ
-- public.notification_deliveries táblát. Új táblát/oszlopot nem hoz létre,
-- adatot nem töröl, értesítést nem küld.
--
-- 1. Napi/heti e-mail összefoglaló valódi ütemezése az enqueue-ban:
--    daily = következő 08:00 Europe/Budapest, weekly = következő hétfő 08:00.
--    A küldő az egy futásban esedékes outbox sorokat egy levélbe vonja össze.
-- 2. Dedupe időablak: a dedupe kulcs dátumot kap (price/saved/pricealert),
--    így ugyanaz az áresés/találat egy másik napon újra jelezhet.
-- 3. Régi lezárt outbox sorok takarító függvénye (90 nap), ütemezés nélkül:
--    csak kézi/cron hívásra töröl, migráció önmagában nem töröl adatot.
-- 4. url_path védelem: fordított perjel és vezérlőkarakter tiltása.

begin;

-- Élő séma előellenőrzése: ha az outbox vagy a dedupe_key hiányzik, a
-- migráció érthető hibával áll meg, és nem hoz létre helyette új táblát.
do $$
declare
  v_missing text;
begin
  if to_regclass('public.notification_outbox') is null then
    raise exception 'notification_outbox tabla hianyzik az elo semabol';
  end if;

  select string_agg(required.column_name, ', ' order by required.column_name)
    into v_missing
  from (values
    ('user_id'), ('channel'), ('kind'), ('title'), ('body'), ('url_path'),
    ('payload'), ('dedupe_key'), ('status'), ('scheduled_for'),
    ('next_attempt_at'), ('created_at')
  ) as required(column_name)
  where not exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'notification_outbox'
      and c.column_name = required.column_name
  );

  if v_missing is not null then
    raise exception 'notification_outbox hianyzo oszlop(ok): %', v_missing;
  end if;
end $$;

-- Dedupe egyedi index csak akkor, ha nincs ütköző meglévő outbox sor.
-- Az enqueue index nélkül is védett (NOT EXISTS + unique_violation kezelés),
-- ezért duplikált régi sorok esetén sem bukik el a migráció.
do $$
begin
  if not exists (
    select 1
    from public.notification_outbox
    where dedupe_key is not null
    group by user_id, channel, dedupe_key
    having count(*) > 1
  ) then
    create unique index if not exists notification_outbox_dedupe_uidx
      on public.notification_outbox (user_id, channel, dedupe_key)
      where dedupe_key is not null;
  end if;
end $$;

create or replace function public.notification_digest_due(p_digest text)
returns timestamptz language sql stable as $$
  select case
    when p_digest = 'daily' then
      (case when (now() at time zone 'Europe/Budapest')::time < time '08:00'
        then date_trunc('day', now() at time zone 'Europe/Budapest') + interval '8 hours'
        else date_trunc('day', now() at time zone 'Europe/Budapest') + interval '1 day 8 hours'
      end) at time zone 'Europe/Budapest'
    when p_digest = 'weekly' then
      (date_trunc('week', now() at time zone 'Europe/Budapest')
        + interval '7 days 8 hours') at time zone 'Europe/Budapest'
    else now()
  end
$$;
revoke all on function public.notification_digest_due(text) from public, anon, authenticated;

-- Enqueue újraírása kizárólag notification_outbox-ra.
-- A preferenciákat jsonb-ként olvassuk, így egy hiányzó opcionális
-- preferenciaoszlop nem okoz 42703 hibát; hiányzó érték = nincs hozzájárulás,
-- illetve kategóriánál az eddigi alapértelmezett engedélyezett állapot.
create or replace function public.enqueue_notification(
  p_user_id uuid,
  p_channel text,
  p_kind text,
  p_title text,
  p_body text default '',
  p_url_path text default null,
  p_dedupe_key text default null,
  p_payload jsonb default '{}'::jsonb,
  p_scheduled_for timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  prefs jsonb;
  new_id uuid;
  v_title text := left(coalesce(nullif(btrim(p_title), ''), 'PiacPro értesítés'), 200);
  v_body text := left(coalesce(p_body, ''), 2000);
  v_url text := case
    when p_url_path like '/%' and p_url_path not like '//%'
         and position('\' in p_url_path) = 0
         and p_url_path !~ '[\x00-\x1f\x7f]'
         and char_length(p_url_path) <= 500 then p_url_path
    else null end;
  v_when timestamptz := coalesce(p_scheduled_for, now());
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_digest text;
  v_has_push_subscription boolean := false;
begin
  if to_regclass('public.notification_preferences') is not null then
    execute 'select to_jsonb(np) from public.notification_preferences np where np.user_id = $1'
      into prefs
      using p_user_id;
  end if;

  if p_channel = 'email' then
    v_digest := coalesce(prefs ->> 'email_digest', 'off');
    if prefs is null or v_digest = 'off'
       or nullif(prefs ->> 'email_consent_at', '') is null then
      return jsonb_build_object('enqueued', false, 'reason', 'no_email_consent');
    end if;
    -- Digest ütemezés felülírja az azonnali időpontot, kivéve ha a hívó
    -- kifejezetten későbbi időpontot adott (mentett keresés daily).
    v_when := greatest(v_when, public.notification_digest_due(v_digest));
    v_payload := v_payload || jsonb_build_object(
      'digest', v_digest,
      'digest_group', v_digest || ':' ||
        to_char(v_when at time zone 'Europe/Budapest', 'YYYY-MM-DD'));
  elsif p_channel = 'push' then
    if prefs is null
       or not coalesce((prefs ->> 'push_enabled')::boolean, false)
       or nullif(prefs ->> 'push_consent_at', '') is null then
      return jsonb_build_object('enqueued', false, 'reason', 'no_push_consent');
    end if;

    if to_regclass('public.push_subscriptions') is not null then
      if exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'push_subscriptions'
          and column_name = 'revoked_at'
      ) then
        execute 'select exists (select 1 from public.push_subscriptions where user_id = $1 and revoked_at is null)'
          into v_has_push_subscription
          using p_user_id;
      else
        execute 'select exists (select 1 from public.push_subscriptions where user_id = $1)'
          into v_has_push_subscription
          using p_user_id;
      end if;
    end if;

    if not v_has_push_subscription then
      return jsonb_build_object('enqueued', false, 'reason', 'no_push_subscription');
    end if;
  else
    return jsonb_build_object('enqueued', false, 'reason', 'unsupported_channel');
  end if;

  if prefs is not null and (
    (p_kind = 'saved_search' and not coalesce((prefs ->> 'saved_search')::boolean, true))
    or (p_kind = 'price_drop' and not coalesce((prefs ->> 'price_drop')::boolean, true))
    or (p_kind = 'message' and not coalesce((prefs ->> 'messages')::boolean, true))
    or (p_kind = 'community' and not coalesce((prefs ->> 'community')::boolean, true))
  ) then
    return jsonb_build_object('enqueued', false, 'reason', 'category_off');
  end if;

  begin
    insert into public.notification_outbox (
      user_id, channel, kind, title, body, url_path, payload,
      dedupe_key, status, scheduled_for, next_attempt_at
    )
    select
      p_user_id, p_channel, p_kind, v_title, v_body, v_url,
      v_payload || jsonb_build_object(
        'title', v_title, 'body', v_body, 'url_path', v_url),
      p_dedupe_key, 'queued', v_when, v_when
    where p_dedupe_key is null
       or not exists (
         select 1
         from public.notification_outbox existing
         where existing.user_id = p_user_id
           and existing.channel = p_channel
           and existing.dedupe_key = p_dedupe_key
       )
    returning id into new_id;
  exception when unique_violation then
    return jsonb_build_object('enqueued', false, 'reason', 'duplicate');
  end;

  if new_id is null then
    return jsonb_build_object('enqueued', false, 'reason', 'duplicate');
  end if;
  return jsonb_build_object('enqueued', true, 'id', new_id);
end;
$$;
revoke all on function public.enqueue_notification(
  uuid, text, text, text, text, text, text, jsonb, timestamptz
) from public, anon, authenticated;
grant execute on function public.enqueue_notification(
  uuid, text, text, text, text, text, text, jsonb, timestamptz
) to service_role;

-- Dedupe időablak az árcsökkenés-triggerben: napi kulcs, így másnap
-- ugyanaz az áresés újra jelezhet, egy napon belül viszont nem dupláz.
-- A kedvencek és az árfigyelők eddigi logikája megmarad, seller_id-val.
create or replace function public.notify_on_price_drop()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  fav record;
  alert record;
  v_day text := to_char(now() at time zone 'Europe/Budapest', 'YYYY-MM-DD');
begin
  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is null then
    return new;
  end if;
  if new.price is null or old.price is null or new.price >= old.price then
    return new;
  end if;

  if to_regclass('public.favorites') is not null then
    for fav in
      select user_id from public.favorites where listing_id = new.id
    loop
      if fav.user_id <> new.seller_id then
        perform public.enqueue_notification_both(
          fav.user_id, 'price_drop',
          'Árcsökkenés: ' || left(coalesce(new.title, 'hirdetés'), 80),
          'Új ár: ' || new.price::text || ' Ft (volt: ' || old.price::text || ' Ft)',
          '/listing/' || new.id::text,
          'price:' || new.id::text || ':' || new.price::text || ':' || v_day
        );
      end if;
    end loop;
  end if;

  if to_regclass('public.price_alerts') is not null then
    for alert in
      select * from public.price_alerts
      where active = true
        and user_id <> new.seller_id
        and new.price <= target_price
        and old.price > target_price
        and (
          listing_id = new.id
          or (listing_id is null and query is not null and query <> ''
              and public.fold_hu(new.title || ' ' || coalesce(new.description, ''))
                  like '%' || public.fold_hu(query) || '%')
        )
    loop
      perform public.enqueue_notification_both(
        alert.user_id, 'price_drop',
        'Elérte a céláradat: ' || left(coalesce(new.title, 'hirdetés'), 80),
        'Új ár: ' || new.price::text || ' Ft (célár: ' || alert.target_price::text || ' Ft)',
        '/listing/' || new.id::text,
        'price_alert:' || alert.id::text || ':' || new.id::text || ':' ||
          new.price::text || ':' || v_day
      );
      update public.price_alerts
        set last_notified_at = now(), last_seen_price = new.price
        where id = alert.id;
    end loop;
  end if;

  return new;
exception when others then
  return new;
end $$;

-- Mentett keresés / árfigyelő trigger: csak a dedupe kulcs kap dátumot,
-- a többi logika változatlan. A meglévő definíciót cseréljük, ha létezik.
do $$
declare
  v_def text;
  v_updated text;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'notify_saved_search_and_price_alert';

  if v_def is not null and position('YYYY-MM-DD' in v_def) = 0 then
    v_updated := replace(v_def,
      '''saved:'' || s.id::text || '':'' || new.id::text',
      '''saved:'' || s.id::text || '':'' || new.id::text || '':'' || to_char(now() at time zone ''Europe/Budapest'', ''YYYY-MM-DD'')');
    v_updated := replace(v_updated,
      '''pricealert:'' || a.id::text || '':'' || new.id::text || '':'' || new.price::text',
      '''pricealert:'' || a.id::text || '':'' || new.id::text || '':'' || new.price::text || '':'' || to_char(now() at time zone ''Europe/Budapest'', ''YYYY-MM-DD'')');
    if v_updated <> v_def then
      execute v_updated;
    end if;
  end if;
end $$;

-- Régi lezárt outbox sorok takarítása: csak hívásra fut, 90 napnál régebbi
-- sent/skipped/failed sorokat töröl. Ütemezése külön jóváhagyás kérdése.
create or replace function public.cleanup_notification_outbox(p_days integer default 90)
returns integer language plpgsql security definer set search_path = public as $$
declare v_deleted integer;
begin
  delete from public.notification_outbox
  where status in ('sent', 'skipped', 'failed')
    and created_at < now() - make_interval(days => greatest(30, coalesce(p_days, 90)));
  get diagnostics v_deleted = row_count;
  return v_deleted;
end $$;
revoke all on function public.cleanup_notification_outbox(integer)
  from public, anon, authenticated;
grant execute on function public.cleanup_notification_outbox(integer) to service_role;

commit;

-- Várt ellenőrzés futtatás után:
--   outbox_dedupe_column = 1
--   digest_cleanup_rpc = 2
--   enqueue_rpc = 1
--   dedupe_index = 1 (0 csak akkor, ha régi duplikált outbox sorok vannak)
select
  (select count(*) from information_schema.columns
    where table_schema = 'public'
      and table_name = 'notification_outbox'
      and column_name = 'dedupe_key') as outbox_dedupe_column,
  (select count(*) from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname in ('notification_digest_due', 'cleanup_notification_outbox')) as digest_cleanup_rpc,
  (select count(*) from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname = 'enqueue_notification') as enqueue_rpc,
  (select count(*) from pg_indexes
    where schemaname = 'public'
      and indexname = 'notification_outbox_dedupe_uidx') as dedupe_index;
