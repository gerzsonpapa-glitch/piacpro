-- PiacPro 9. értesítési javítócsomag (2026-12-22)
-- 1. Napi/heti e-mail összefoglaló valódi ütemezése az enqueue-ban:
--    daily = következő 08:00 Europe/Budapest, weekly = következő hétfő 08:00.
--    A küldő az egy futásban esedékes sorokat egy levélbe vonja össze.
-- 2. Dedupe időablak: a dedupe kulcs dátumot kap (price/saved/pricealert),
--    így ugyanaz az áresés/találat egy másik napon újra jelezhet.
-- 3. Régi lezárt outbox sorok takarító függvénye (90 nap), ütemezés nélkül:
--    csak kézi/cron hívásra töröl, migráció önmagában nem töröl adatot.
-- 4. url_path védelem: fordított perjel és vezérlőkarakter tiltása.
-- Adatot nem töröl, értesítést nem küld.

begin;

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

-- enqueue újraírása: e-mailnél a digest ütemezés felülírja az azonnali
-- időpontot, kivéve ha a hívó kifejezetten későbbi időpontot adott
-- (mentett keresés daily: másnap 08:00). Push változatlanul azonnali,
-- illetve a hívó által adott időpontban megy.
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
  prefs public.notification_preferences%rowtype;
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
begin
  select * into prefs
  from public.notification_preferences
  where user_id = p_user_id;

  if p_channel = 'email' then
    if not found or coalesce(prefs.email_digest, 'off') = 'off'
       or prefs.email_consent_at is null then
      return jsonb_build_object('enqueued', false, 'reason', 'no_email_consent');
    end if;
    v_when := greatest(v_when, public.notification_digest_due(prefs.email_digest));
    v_payload := v_payload || jsonb_build_object(
      'digest', prefs.email_digest,
      'digest_group', prefs.email_digest || ':' ||
        to_char(v_when at time zone 'Europe/Budapest', 'YYYY-MM-DD'));
  elsif p_channel = 'push' then
    if not found or not coalesce(prefs.push_enabled, false)
       or prefs.push_consent_at is null then
      return jsonb_build_object('enqueued', false, 'reason', 'no_push_consent');
    end if;
    if not exists (
      select 1 from public.push_subscriptions
      where user_id = p_user_id and revoked_at is null
    ) then
      return jsonb_build_object('enqueued', false, 'reason', 'no_push_subscription');
    end if;
  else
    return jsonb_build_object('enqueued', false, 'reason', 'unsupported_channel');
  end if;

  if found and (
    (p_kind = 'saved_search' and not prefs.saved_search)
    or (p_kind = 'price_drop' and not prefs.price_drop)
    or (p_kind = 'message' and not prefs.messages)
    or (p_kind = 'community' and not prefs.community)
  ) then
    return jsonb_build_object('enqueued', false, 'reason', 'category_off');
  end if;

  insert into public.notification_outbox (
    user_id, channel, kind, title, body, url_path, payload,
    dedupe_key, status, scheduled_for, next_attempt_at
  ) values (
    p_user_id, p_channel, p_kind, v_title, v_body, v_url,
    v_payload || jsonb_build_object(
      'title', v_title, 'body', v_body, 'url_path', v_url),
    p_dedupe_key, 'queued', v_when, v_when
  )
  on conflict (user_id, channel, dedupe_key) where dedupe_key is not null
  do nothing
  returning id into new_id;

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

-- Dedupe időablak a triggerekben: napi kulcs, így másnap ugyanaz az
-- áresés/találat újra jelezhet, egy napon belül viszont nem dupláz.
create or replace function public.notify_on_price_drop()
returns trigger language plpgsql security definer set search_path = public as $$
declare fav record;
begin
  if new.price is null or old.price is null or new.price >= old.price then
    return new;
  end if;
  for fav in
    select user_id from public.favorites where listing_id = new.id
  loop
    if fav.user_id <> new.user_id then
      perform public.enqueue_notification_both(
        fav.user_id, 'price_drop',
        'Árcsökkenés: ' || left(coalesce(new.title, 'hirdetés'), 80),
        'Új ár: ' || new.price::text || ' Ft (volt: ' || old.price::text || ' Ft)',
        '/listing/' || new.id::text,
        'price:' || new.id::text || ':' || new.price::text || ':' ||
          to_char(now() at time zone 'Europe/Budapest', 'YYYY-MM-DD')
      );
    end if;
  end loop;
  return new;
exception when others then
  return new;
end $$;

-- Mentett keresés / árfigyelő trigger: csak a dedupe kulcs kap dátumot,
-- a többi logika változatlan (20261219220000 alapján).
-- A függvény teljes újraírása helyett a kulcsokat a meglévő definíció
-- cseréjével frissítjük, ha a függvény létezik.
do $$
declare
  v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'notify_saved_search_and_price_alert';
  if v_def is not null and position('YYYY-MM-DD' in v_def) = 0 then
    v_def := replace(v_def,
      '''saved:'' || s.id::text || '':'' || new.id::text',
      '''saved:'' || s.id::text || '':'' || new.id::text || '':'' || to_char(now() at time zone ''Europe/Budapest'', ''YYYY-MM-DD'')');
    v_def := replace(v_def,
      '''pricealert:'' || a.id::text || '':'' || new.id::text || '':'' || new.price::text',
      '''pricealert:'' || a.id::text || '':'' || new.id::text || '':'' || new.price::text || '':'' || to_char(now() at time zone ''Europe/Budapest'', ''YYYY-MM-DD'')');
    execute v_def;
  end if;
end $$;

-- Régi lezárt sorok takarítása: csak hívásra fut, 90 napnál régebbi
-- sent/skipped/failed sorokat töröl, hogy a dedupe ne blokkoljon örökre
-- és az outbox ne nőjön korlátlanul. Ütemezése külön jóváhagyás kérdése.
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

select
  (select count(*) from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname in ('notification_digest_due', 'cleanup_notification_outbox')) as digest_cleanup_rpc,
  (select count(*) from pg_indexes
    where schemaname = 'public'
      and indexname = 'notification_outbox_dedupe_uidx') as dedupe_index;
