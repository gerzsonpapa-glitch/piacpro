-- PiacPro notification séma-összehangolás (2026-12-21)
--
-- Élő állapot, amihez igazodunk:
--   notification_outbox státusza 'queued', a tartalom payload jsonb-ben van,
--   claim_notification_outbox RPC hiányzik, a sender viszont 'pending'
--   státuszt és title/body/url_path/locked_by/provider_message_id
--   oszlopokat feltételezett -> cron 502, értesítés nem ment ki.
--
-- Ez a migráció idempotens és mindkét sémán lefut:
--   * kanonikus várakozó státusz: 'queued' (a régi 'pending' sorokat
--     átnevezi, claim mindkettőt elfogadja átmenetileg);
--   * title/body/url_path/scheduled_for/locked_by/provider_message_id
--     oszlopok pótlása, payloadból backfill;
--   * státusz/kind/channel check constraint bővítése (auction kind is);
--   * enqueue_notification + enqueue_notification_both újraírása úgy, hogy
--     oszlopba ÉS payloadba is írjon, státusz 'queued';
--   * claim_notification_outbox létrehozása: SKIP LOCKED, csak lejárt
--     next_attempt_at/scheduled_for, stale lock (15 perc) újra-foglalható,
--     title/body/url_path payloadból is normalizálva;
--   * notification_preferences / push_subscriptions hiányzó oszlopainak
--     pótlása (a sender ezeket olvassa).
-- Adatot nem töröl, értesítést nem küld. Futtatás után a cron csak akkor
-- aktiválható, ha a sender új verziója is deployolva van.

begin;

-- ── Outbox oszlopok pótlása ─────────────────────────────────────────────────
alter table public.notification_outbox
  add column if not exists title text,
  add column if not exists body text,
  add column if not exists url_path text,
  add column if not exists payload jsonb,
  add column if not exists dedupe_key text,
  add column if not exists scheduled_for timestamptz,
  add column if not exists next_attempt_at timestamptz,
  add column if not exists locked_at timestamptz,
  add column if not exists locked_by text,
  add column if not exists last_error text,
  add column if not exists provider_message_id text,
  add column if not exists sent_at timestamptz;

update public.notification_outbox
set payload = coalesce(payload, '{}'::jsonb),
    title = coalesce(nullif(btrim(title), ''),
                     nullif(btrim(payload ->> 'title'), ''),
                     'PiacPro értesítés'),
    body = coalesce(body, payload ->> 'body', ''),
    url_path = coalesce(url_path,
                        payload ->> 'url_path',
                        payload ->> 'url',
                        payload ->> 'link'),
    scheduled_for = coalesce(scheduled_for, next_attempt_at, created_at, now()),
    next_attempt_at = coalesce(next_attempt_at, scheduled_for, created_at, now()),
    status = case when status = 'pending' then 'queued' else status end;

-- Csak belső útvonal maradhat; külső URL-t nullázunk (phishing-védelem).
update public.notification_outbox
set url_path = null
where url_path is not null
  and (url_path not like '/%' or url_path like '//%' or char_length(url_path) > 500);

alter table public.notification_outbox
  alter column payload set default '{}'::jsonb,
  alter column status set default 'queued',
  alter column scheduled_for set default now(),
  alter column next_attempt_at set default now();

-- ── Check constraintok bővítése (ismeretlen nevű élő constraintok is) ──────
do $$
declare c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.notification_outbox'::regclass
      and contype = 'c'
      and (conname ilike '%status%' or conname ilike '%kind%' or conname ilike '%channel%')
  loop
    execute format('alter table public.notification_outbox drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.notification_outbox
  add constraint notification_outbox_status_check check (status in (
    'queued', 'pending', 'sending', 'sent', 'failed', 'skipped'
  )),
  add constraint notification_outbox_channel_check check (channel in (
    'email', 'push', 'in_app'
  )),
  add constraint notification_outbox_kind_check check (kind in (
    'saved_search', 'price_drop', 'message', 'order',
    'community', 'system', 'auction'
  ));

create index if not exists notification_outbox_due_idx
  on public.notification_outbox (channel, next_attempt_at)
  where status in ('queued', 'pending');

-- Dedupe egyedi index csak akkor, ha nincs ütköző meglévő sor.
do $$
begin
  if not exists (
    select 1 from public.notification_outbox
    where dedupe_key is not null
    group by user_id, channel, dedupe_key
    having count(*) > 1
  ) then
    create unique index if not exists notification_outbox_dedupe_uidx
      on public.notification_outbox (user_id, channel, dedupe_key)
      where dedupe_key is not null;
  end if;
end $$;

-- ── Preferencia / push-feliratkozás oszlopok (sender ezeket olvassa) ───────
alter table public.notification_preferences
  add column if not exists saved_search boolean not null default true,
  add column if not exists price_drop boolean not null default true,
  add column if not exists messages boolean not null default true,
  add column if not exists community boolean not null default true,
  add column if not exists email_digest text not null default 'off',
  add column if not exists push_enabled boolean not null default false,
  add column if not exists email_consent_at timestamptz,
  add column if not exists push_consent_at timestamptz,
  add column if not exists consent_version text,
  add column if not exists updated_at timestamptz not null default now();

alter table public.push_subscriptions
  add column if not exists user_agent text,
  add column if not exists last_seen_at timestamptz not null default now(),
  add column if not exists revoked_at timestamptz;

create or replace function public.stamp_notification_consent()
returns trigger
language plpgsql
as $$
begin
  if coalesce(new.email_digest, 'off') <> 'off' then
    if tg_op = 'INSERT' or coalesce(old.email_digest, 'off') = 'off'
       or new.email_consent_at is null then
      new.email_consent_at := now();
    end if;
  else
    new.email_consent_at := null;
  end if;

  if new.push_enabled then
    if tg_op = 'INSERT' or not coalesce(old.push_enabled, false)
       or new.push_consent_at is null then
      new.push_consent_at := now();
    end if;
  else
    new.push_consent_at := null;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists notification_preferences_consent_stamp
  on public.notification_preferences;
create trigger notification_preferences_consent_stamp
  before insert or update on public.notification_preferences
  for each row execute function public.stamp_notification_consent();

-- ── Sorba állítás: oszlop + payload, státusz 'queued' ──────────────────────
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
         and char_length(p_url_path) <= 500 then p_url_path
    else null end;
  v_when timestamptz := coalesce(p_scheduled_for, now());
begin
  select * into prefs
  from public.notification_preferences
  where user_id = p_user_id;

  if p_channel = 'email' then
    if not found or coalesce(prefs.email_digest, 'off') = 'off'
       or prefs.email_consent_at is null then
      return jsonb_build_object('enqueued', false, 'reason', 'no_email_consent');
    end if;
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
    coalesce(p_payload, '{}'::jsonb) || jsonb_build_object(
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

-- ── Claim: a hiányzó RPC, élő sémához igazítva ─────────────────────────────
-- Státusz foglaláskor is 'queued' marad (locked_at jelzi a foglalást),
-- így a régi státusz-check sem törik; a sender sent/skipped/failed
-- státuszt ír, retry esetén vissza 'queued'-ra.
drop function if exists public.claim_notification_outbox(text[], integer, text);

create function public.claim_notification_outbox(
  p_channels text[],
  p_limit integer default 20,
  p_worker text default 'notification-sender'
)
returns table (
  id uuid,
  user_id uuid,
  channel text,
  kind text,
  title text,
  body text,
  url_path text,
  payload jsonb,
  attempts integer
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with picked as (
    select o.id
    from public.notification_outbox o
    where o.channel = any (p_channels)
      and o.status in ('queued', 'pending')
      and coalesce(o.scheduled_for, o.next_attempt_at, o.created_at) <= now()
      and coalesce(o.next_attempt_at, o.scheduled_for, o.created_at) <= now()
      and (o.locked_at is null or o.locked_at < now() - interval '15 minutes')
    order by coalesce(o.next_attempt_at, o.created_at), o.created_at
    limit greatest(1, least(coalesce(p_limit, 20), 50))
    for update skip locked
  ),
  claimed as (
    update public.notification_outbox o
    set status = 'queued',
        attempts = o.attempts + 1,
        locked_at = now(),
        locked_by = p_worker
    from picked
    where o.id = picked.id
    returning o.*
  )
  select
    c.id,
    c.user_id,
    c.channel,
    c.kind,
    coalesce(nullif(btrim(c.title), ''),
             nullif(btrim(c.payload ->> 'title'), ''),
             'PiacPro értesítés'),
    coalesce(c.body, c.payload ->> 'body', ''),
    case
      when coalesce(c.url_path, c.payload ->> 'url_path') like '/%'
       and coalesce(c.url_path, c.payload ->> 'url_path') not like '//%'
      then coalesce(c.url_path, c.payload ->> 'url_path')
      else null
    end,
    coalesce(c.payload, '{}'::jsonb),
    c.attempts
  from claimed c;
end;
$$;

revoke all on function public.claim_notification_outbox(text[], integer, text)
  from public, anon, authenticated;
grant execute on function public.claim_notification_outbox(text[], integer, text)
  to service_role;

commit;

-- Ellenőrző lekérdezés eredménye (futtatás után ezt kell látni):
select
  (select count(*) from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname = 'claim_notification_outbox') as claim_rpc,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'notification_outbox'
      and column_name in ('title','body','url_path','payload','locked_by',
                          'provider_message_id','scheduled_for')) as outbox_columns,
  (select count(*) from public.notification_outbox where status = 'pending') as pending_left,
  (select count(*) from public.notification_outbox where status = 'queued') as queued_rows;
