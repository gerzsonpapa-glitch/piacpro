-- PiacPro push tesztjelzés javítás (2027-01-01 23:30).
-- Tény: Vörösnél a felület bekapcsoltat mutat, a tesztgomb mégis
-- általános hibát ad, telefon nem csipog. Ez a migráció újra
-- futtatható, adatot nem töröl, értesítést nem küld:
--  1) pótolja az outbox esetleg hiányzó tartalom-oszlopait,
--  2) enqueue minden elutasítást külön reason kóddal ad vissza,
--  3) send_my_message_test_alert a prefs + aktív feliratkozás
--     állapotát is visszaadja diagnosztikához,
--  4) záró select: consent, aktív feliratkozások, friss outbox
--     státuszok -- ebből látszik, hol akad el a lánc.
begin;

alter table public.notification_preferences
  add column if not exists push_enabled boolean not null default false,
  add column if not exists push_consent_at timestamptz,
  add column if not exists messages boolean not null default true,
  add column if not exists email_digest text not null default 'off',
  add column if not exists email_consent_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

alter table public.push_subscriptions
  add column if not exists revoked_at timestamptz;

alter table public.notification_outbox
  add column if not exists title text,
  add column if not exists body text,
  add column if not exists url_path text,
  add column if not exists scheduled_for timestamptz,
  add column if not exists dedupe_key text,
  add column if not exists payload jsonb not null default '{}'::jsonb,
  add column if not exists next_attempt_at timestamptz;

create or replace function public.enqueue_notification(
  p_user_id uuid, p_channel text, p_kind text, p_title text,
  p_body text default '', p_url_path text default null,
  p_dedupe_key text default null, p_payload jsonb default '{}'::jsonb,
  p_scheduled_for timestamptz default now()
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  prefs jsonb; new_id uuid;
  v_title text := left(coalesce(nullif(btrim(p_title), ''), 'PiacPro értesítés'), 200);
  v_body text := left(coalesce(p_body, ''), 2000);
  v_url text := case when p_url_path like '/%' and p_url_path not like '//%'
    and char_length(p_url_path) <= 500 then p_url_path else null end;
  v_when timestamptz := coalesce(p_scheduled_for, now());
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
begin
  select to_jsonb(np) into prefs from public.notification_preferences np
   where np.user_id = p_user_id;
  if p_channel = 'push' then
    if prefs is null then
      return jsonb_build_object('enqueued', false, 'reason', 'no_preferences');
    end if;
    if not coalesce((prefs ->> 'push_enabled')::boolean, false) then
      return jsonb_build_object('enqueued', false, 'reason', 'no_push_enabled');
    end if;
    if nullif(prefs ->> 'push_consent_at', '') is null then
      return jsonb_build_object('enqueued', false, 'reason', 'no_push_consent');
    end if;
    if not exists (select 1 from public.push_subscriptions
                    where user_id = p_user_id and revoked_at is null) then
      return jsonb_build_object('enqueued', false, 'reason', 'no_push_subscription');
    end if;
  elsif p_channel = 'email' then
    if prefs is null or coalesce(prefs ->> 'email_digest', 'off') = 'off'
       or nullif(prefs ->> 'email_consent_at', '') is null then
      return jsonb_build_object('enqueued', false, 'reason', 'no_email_consent');
    end if;
    v_when := greatest(v_when, public.notification_digest_due(prefs ->> 'email_digest'));
  else
    return jsonb_build_object('enqueued', false, 'reason', 'unsupported_channel');
  end if;
  if prefs is not null and (
       (p_kind = 'saved_search' and not coalesce((prefs ->> 'saved_search')::boolean, true))
    or (p_kind = 'price_drop' and not coalesce((prefs ->> 'price_drop')::boolean, true))
    or (p_kind = 'message' and not coalesce((prefs ->> 'messages')::boolean, true))
    or (p_kind = 'community' and not coalesce((prefs ->> 'community')::boolean, true))) then
    return jsonb_build_object('enqueued', false, 'reason', 'category_off');
  end if;
  begin
    insert into public.notification_outbox (
      user_id, channel, kind, title, body, url_path, payload,
      dedupe_key, status, scheduled_for, next_attempt_at)
    select p_user_id, p_channel, p_kind, v_title, v_body, v_url,
      v_payload || jsonb_build_object('title', v_title, 'body', v_body, 'url_path', v_url),
      p_dedupe_key, 'queued', v_when, v_when
    where p_dedupe_key is null or not exists (
      select 1 from public.notification_outbox e
       where e.user_id = p_user_id and e.channel = p_channel
         and e.dedupe_key = p_dedupe_key)
    returning id into new_id;
  exception when unique_violation then
    return jsonb_build_object('enqueued', false, 'reason', 'duplicate');
  end;
  if new_id is null then
    return jsonb_build_object('enqueued', false, 'reason', 'duplicate');
  end if;
  return jsonb_build_object('enqueued', true, 'id', new_id);
end $$;

revoke all on function public.enqueue_notification(uuid,text,text,text,text,text,text,jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.enqueue_notification(uuid,text,text,text,text,text,text,jsonb,timestamptz) to service_role;

-- Élő diagnosztika (2027-01-02): 42P13 cannot change return type --
-- az élő send_my_message_test_alert más visszatérési típussal létezik,
-- create or replace nem elég, előbb el kell dobni. Adatot nem érint,
-- a függvényt azonnal újra létrehozzuk jsonb visszatéréssel.
drop function if exists public.send_my_message_test_alert();

create function public.send_my_message_test_alert()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := (select auth.uid()); v_push jsonb; v_prefs jsonb; v_subs int;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select to_jsonb(np) into v_prefs from public.notification_preferences np where np.user_id = v_uid;
  select count(*) into v_subs from public.push_subscriptions
   where user_id = v_uid and revoked_at is null;
  v_push := public.enqueue_notification(v_uid, 'push', 'message',
    'PiacPro tesztjelzés',
    'Ha ezt látod a telefonodon, csipogni fog, ha írnak neked a PiacPrón.',
    '/notifications',
    'my-message-test:' || to_char(date_trunc('minute', now()), 'YYYY-MM-DD-HH24-MI'));
  return jsonb_build_object('push', v_push,
    'push_enabled', coalesce((v_prefs ->> 'push_enabled')::boolean, false),
    'push_consent', nullif(v_prefs ->> 'push_consent_at', '') is not null,
    'messages', coalesce((v_prefs ->> 'messages')::boolean, true),
    'active_subscriptions', v_subs);
end $$;

revoke all on function public.send_my_message_test_alert() from public, anon;
grant execute on function public.send_my_message_test_alert() to authenticated;

commit;
notify pgrst, 'reload schema';

select
  (to_regprocedure('public.send_my_message_test_alert()') is not null)::int as test_rpc,
  (select count(*) from public.notification_preferences
    where push_enabled = true and push_consent_at is null) as enabled_without_consent_must_be_0,
  (select count(*) from public.push_subscriptions where revoked_at is null) as active_subscriptions,
  (select count(distinct user_id) from public.push_subscriptions where revoked_at is null) as users_with_subscription,
  (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (
     select status, count(*) n from public.notification_outbox
      where channel = 'push' and created_at > now() - interval '6 hours'
      group by status) s) as push_outbox_last_6h;
