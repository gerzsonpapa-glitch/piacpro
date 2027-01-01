-- PiacPro értesítés-javítás (2027-01-01).
--
-- Élő ellenőrzés (anon RPC-próba) bizonyította:
--   * public.send_my_message_test_alert() NINCS az élő sémában (PGRST202),
--     pedig a 20261231100000 migráció létrehozta volna -> az a migráció
--     élesben nem futott le teljesen (vagy a séma-cache nem frissült).
--   * public.get_my_auction_outcomes() NINCS az élő sémában (PGRST202),
--     pedig az Értesítések oldal és a globális figyelő is hívja ->
--     bejelentkezve az oldal betöltési hibát mutat.
--   * owner_alert_status / send_owner_test_alert létezik (anon: 42501),
--     de a tesztjelzés hibát ad: az enqueue élő változata a régi,
--     ON CONFLICT (user_id, channel, dedupe_key) ágra támaszkodhat,
--     ami egyedi index nélkül futásidőben 42P10 hibát dob.
--
-- Ez a migráció újra futtatható, adatot nem töröl, értesítést nem küld.
-- Csak hiányzó oszlopot/függvényt pótol, a címzett-logika változatlan:
-- jelzést az kap, akinek írtak; a tulajdonos mások beszélgetéséről nem.
begin;

-- 1. Hiányzó oszlopok pótlása (csak additív).
alter table public.notification_preferences
  add column if not exists owner_alerts boolean not null default true,
  add column if not exists saved_search boolean not null default true,
  add column if not exists price_drop boolean not null default true,
  add column if not exists messages boolean not null default true,
  add column if not exists community boolean not null default true,
  add column if not exists email_digest text not null default 'off',
  add column if not exists push_enabled boolean not null default false,
  add column if not exists email_consent_at timestamptz,
  add column if not exists push_consent_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

alter table public.push_subscriptions
  add column if not exists revoked_at timestamptz;

alter table public.auctions
  add column if not exists winner_id uuid,
  add column if not exists fulfillment_status text,
  add column if not exists ended_at timestamptz;

-- 2. Enqueue: élő sémára igazított, index-független változat.
--    Preferenciát jsonb-ként olvas (hiányzó oszlop nem dob 42703-at),
--    dedupe NOT EXISTS + unique_violation kezeléssel (nincs ON CONFLICT
--    index-függés), státusz 'queued', tartalom oszlopban és payloadban is.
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
  execute 'select to_jsonb(np) from public.notification_preferences np where np.user_id = $1'
    into prefs using p_user_id;

  if p_channel = 'email' then
    v_digest := coalesce(prefs ->> 'email_digest', 'off');
    if prefs is null or v_digest = 'off'
       or nullif(prefs ->> 'email_consent_at', '') is null then
      return jsonb_build_object('enqueued', false, 'reason', 'no_email_consent');
    end if;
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
    select exists (
      select 1 from public.push_subscriptions
      where user_id = p_user_id and revoked_at is null
    ) into v_has_push_subscription;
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
         select 1 from public.notification_outbox existing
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

create or replace function public.enqueue_notification_both(
  p_user_id uuid, p_kind text, p_title text, p_body text,
  p_url_path text, p_dedupe_key text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.enqueue_notification(p_user_id, 'email', p_kind, p_title, p_body, p_url_path, p_dedupe_key);
  perform public.enqueue_notification(p_user_id, 'push', p_kind, p_title, p_body, p_url_path, p_dedupe_key);
end $$;
revoke all on function public.enqueue_notification_both(uuid, text, text, text, text, text)
  from public, anon, authenticated;

-- Digest időpont (ha a 20261222210000 migráció sem futott volna le).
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

-- 3. Címzettnek szóló üzenetjelzés (20261231100000 tartalma, változatlan
--    logikával): csak a másik résztvevő kap jelet, tartalom nélkül,
--    beszélgetésenként csak az első olvasatlan üzenet csipog.
do $$
begin
  if to_regclass('public.messages') is not null then
    drop trigger if exists notify_owner_event_trg on public.messages;
  end if;
end $$;

create or replace function public.notify_on_message()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  conv record;
  recipient uuid;
  sender_name text;
  is_order boolean;
begin
  if coalesce(new.is_read, false) then return new; end if;
  select buyer_id, seller_id into conv
  from public.conversations where id = new.conversation_id;
  if not found then return new; end if;
  if new.sender_id is distinct from conv.buyer_id
     and new.sender_id is distinct from conv.seller_id then
    return new;
  end if;
  recipient := case when conv.buyer_id = new.sender_id
                    then conv.seller_id else conv.buyer_id end;
  if recipient is null or recipient = new.sender_id then return new; end if;
  if exists (
    select 1 from public.messages m
    where m.conversation_id = new.conversation_id
      and m.id <> new.id
      and m.sender_id = new.sender_id
      and coalesce(m.is_read, false) = false
  ) then
    return new;
  end if;
  select coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.username), ''))
    into sender_name
  from public.profiles p where p.id = new.sender_id;
  is_order := new.content like 'Rendelés%'
           or new.content like '%rendelés%elfogadtam%';
  perform public.enqueue_notification_both(
    recipient,
    case when is_order then 'order' else 'message' end,
    case when is_order then 'Rendelés a PiacPrón'
         else 'Új üzeneted érkezett a PiacPrón' end,
    case when sender_name is not null
         then sender_name || ' írt neked. Kattints a beszélgetés megnyitásához.'
         else 'Valaki írt neked. Kattints a beszélgetés megnyitásához.' end,
    '/chat/' || new.conversation_id::text,
    'msg:' || new.id::text
  );
  return new;
exception when others then
  return new;
end $$;
revoke all on function public.notify_on_message() from public, anon, authenticated;

do $$
begin
  if to_regclass('public.messages') is not null then
    drop trigger if exists notify_on_message_trg on public.messages;
    create trigger notify_on_message_trg
      after insert on public.messages
      for each row execute function public.notify_on_message();
  end if;
end $$;

-- 4. Saját tesztjelzés minden bejelentkezett felhasználónak.
create or replace function public.send_my_message_test_alert()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := (select auth.uid());
  v_push jsonb;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  v_push := public.enqueue_notification(
    v_uid, 'push', 'message',
    'PiacPro tesztjelzés',
    'Ha ezt látod a telefonodon, csipogni fog, ha írnak neked a PiacPrón.',
    '/notifications',
    'my-message-test:' || to_char(date_trunc('minute', now()), 'YYYY-MM-DD-HH24-MI')
  );
  return jsonb_build_object('push', v_push);
end $$;
revoke all on function public.send_my_message_test_alert() from public, anon;
grant execute on function public.send_my_message_test_alert() to authenticated;

-- 5. Aukcióeredmény az Értesítések oldalnak (20261219240000 tartalma).
create or replace function public.get_my_auction_outcomes()
returns table (
  auction_id uuid, listing_id uuid, title text, current_price numeric,
  is_winner boolean, is_seller boolean, fulfillment_status text, ended_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select a.id, a.listing_id, l.title, a.current_price,
         a.winner_id = (select auth.uid()),
         a.seller_id = (select auth.uid()),
         a.fulfillment_status, a.ended_at
    from public.auctions a
    join public.listings l on l.id = a.listing_id
   where (select auth.uid()) is not null
     and a.status in ('ended', 'sold')
     and a.ended_at >= now() - interval '7 days'
     and (a.winner_id = (select auth.uid()) or a.seller_id = (select auth.uid()))
   order by a.ended_at desc
   limit 20;
$$;
revoke all on function public.get_my_auction_outcomes() from public, anon;
grant execute on function public.get_my_auction_outcomes() to authenticated;

commit;

-- PostgREST séma-cache frissítés, hogy az új RPC-k azonnal látszódjanak.
notify pgrst, 'reload schema';

-- Várt ellenőrzés: mindhárom 1, owner_message_trigger_must_be_0 = 0.
select
  (to_regprocedure('public.send_my_message_test_alert()') is not null)::int as my_test_rpc,
  (to_regprocedure('public.get_my_auction_outcomes()') is not null)::int as auction_outcomes_rpc,
  (select count(*) from pg_trigger where tgname = 'notify_on_message_trg') as recipient_message_trigger,
  (select count(*) from pg_trigger
    where tgname = 'notify_owner_event_trg'
      and tgrelid = 'public.messages'::regclass) as owner_message_trigger_must_be_0;
