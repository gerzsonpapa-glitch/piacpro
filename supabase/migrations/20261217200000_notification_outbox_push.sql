-- Értesítési backend előkészítés: outbox + web-push feliratkozások +
-- hozzájárulás-időbélyegek a meglévő notification_preferences táblán.
-- Újrafuttatható (idempotens). FIGYELEM: csak előkészítés — futtatni külön
-- jóváhagyással szabad, friss mentés után (docs/operations.md 3. pont).
--
-- Tervezési elvek:
--  * E-mail/push csak kifejezett hozzájárulással: a meglévő kliens az
--    email_digest bekapcsolásával ad hozzájárulást; a trigger bélyegzi az
--    időpontot, kikapcsoláskor törli. Push alapból ki van kapcsolva.
--  * Az outboxba csak szerveroldal (service_role) írhat; a felhasználó a
--    saját sorait olvashatja (átláthatóság), módosítani nem tudja.
--  * Címzett e-mail-címet NEM tárolunk az outboxban: a küldő Edge Function
--    küldéskor kéri le az auth admin API-ról, így címváltozás/törlés után
--    nem marad elavult másolat.
--  * dedupe_key: ugyanaz az esemény ugyanannak a felhasználónak egyszer
--    kerülhet sorba (pl. 'price_drop:<alert_id>:<listing_id>:<ár>').

-- ── Hozzájárulás-oszlopok a meglévő beállításokon ────────────────────────────
alter table public.notification_preferences
  add column if not exists push_enabled boolean not null default false,
  add column if not exists email_consent_at timestamptz,
  add column if not exists push_consent_at timestamptz,
  add column if not exists consent_version text;

comment on column public.notification_preferences.push_enabled is
  'Web-push csak kifejezett bekapcsolással; alapértelmezés: kikapcsolva';
comment on column public.notification_preferences.email_consent_at is
  'Az e-mail összefoglaló bekapcsolásának időpontja (trigger bélyegzi)';
comment on column public.notification_preferences.push_consent_at is
  'A web-push bekapcsolásának időpontja (trigger bélyegzi)';
comment on column public.notification_preferences.consent_version is
  'A hozzájáruláskor érvényes tájékoztató verziója, ha a kliens küldi';

-- A meglévő kliens csak az email_digest mezőt küldi; a hozzájárulás
-- időbélyegét ezért trigger tartja karban, nem a kliens. Így a régi
-- upsert sem törik el, és az időbélyeg nem hamisítható kliensoldalról
-- (insert/update esetén a trigger felülírja a beküldött értéket).
create or replace function public.stamp_notification_consent()
returns trigger
language plpgsql
as $$
begin
  if new.email_digest <> 'off' then
    if tg_op = 'INSERT' or old.email_digest = 'off' or new.email_consent_at is null then
      new.email_consent_at := now();
    end if;
  else
    new.email_consent_at := null;
  end if;

  if new.push_enabled then
    if tg_op = 'INSERT' or not old.push_enabled or new.push_consent_at is null then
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

-- ── Értesítési outbox ────────────────────────────────────────────────────────
create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  channel text not null check (channel in ('email', 'push', 'in_app')),
  kind text not null check (kind in (
    'saved_search', 'price_drop', 'message', 'community', 'system'
  )),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  body text not null default '' check (char_length(body) <= 2000),
  -- Csak belső útvonal: külső URL-t értesítésbe tenni tilos (phishing-védelem).
  url_path text check (
    url_path is null
    or (url_path like '/%' and url_path not like '//%' and char_length(url_path) <= 500)
  ),
  payload jsonb not null default '{}'::jsonb,
  dedupe_key text check (dedupe_key is null or char_length(dedupe_key) <= 300),
  status text not null default 'pending' check (status in (
    'pending', 'sending', 'sent', 'failed', 'skipped'
  )),
  attempts integer not null default 0 check (attempts >= 0),
  -- Digest esetén a tervezett küldési idő; azonnali értesítésnél now().
  scheduled_for timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  last_error text check (last_error is null or char_length(last_error) <= 1000),
  provider_message_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

alter table public.notification_outbox enable row level security;

create unique index if not exists notification_outbox_dedupe_uidx
  on public.notification_outbox (user_id, channel, dedupe_key)
  where dedupe_key is not null;

create index if not exists notification_outbox_due_idx
  on public.notification_outbox (channel, next_attempt_at)
  where status = 'pending';

create index if not exists notification_outbox_user_created_idx
  on public.notification_outbox (user_id, created_at desc);

-- A felhasználó csak olvashatja a saját sorait; írás kizárólag
-- service_role-lal (az RLS-t megkerülve, az Edge Functionből).
drop policy if exists "notification_outbox_own_select" on public.notification_outbox;
create policy "notification_outbox_own_select" on public.notification_outbox
  for select to authenticated
  using (user_id = auth.uid());

revoke all on public.notification_outbox from anon, authenticated;
grant select on public.notification_outbox to authenticated;

comment on table public.notification_outbox is
  'Értesítési sor (e-mail/push/in-app); csak service_role írja, a küldő az notification-sender Edge Function';

-- ── Web-push feliratkozások ──────────────────────────────────────────────────
-- Egy sor = egy böngésző/eszköz PushSubscription. A p256dh/auth kulcsok a
-- böngésző által adott titkosítási kulcsok; önmagukban nem azonosítanak
-- személyt, de felhasználóhoz kötve személyes adatnak számítanak.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (
    endpoint like 'https://%' and char_length(endpoint) <= 2000
  ),
  p256dh text not null check (char_length(p256dh) between 1 and 500),
  auth text not null check (char_length(auth) between 1 and 500),
  user_agent text check (user_agent is null or char_length(user_agent) <= 500),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz
);

alter table public.push_subscriptions enable row level security;

create index if not exists push_subscriptions_user_active_idx
  on public.push_subscriptions (user_id)
  where revoked_at is null;

drop policy if exists "push_subscriptions_own" on public.push_subscriptions;
create policy "push_subscriptions_own" on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

comment on table public.push_subscriptions is
  'Web-push feliratkozások eszközönként; 404/410 válasz esetén a küldő revoked_at-et állít';

-- ── Sorba állítás hozzájárulás-ellenőrzéssel ─────────────────────────────────
-- Egyetlen belépési pont az outboxba: itt dől el, hogy a felhasználó
-- beállításai alapján egyáltalán küldhető-e az értesítés. Csak
-- service_role hívhatja (pl. jövőbeli digest-/illesztő job, vagy
-- szerveroldali eseménykezelő). Kliens közvetlenül nem állíthat sorba.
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
begin
  select * into prefs
  from public.notification_preferences
  where user_id = p_user_id;

  -- Nincs beállítás-sor = nincs hozzájárulás e-mailre/pushra.
  if p_channel = 'email' then
    if not found or prefs.email_digest = 'off' or prefs.email_consent_at is null then
      return jsonb_build_object('enqueued', false, 'reason', 'no_email_consent');
    end if;
  elsif p_channel = 'push' then
    if not found or not prefs.push_enabled or prefs.push_consent_at is null then
      return jsonb_build_object('enqueued', false, 'reason', 'no_push_consent');
    end if;
    if not exists (
      select 1 from public.push_subscriptions
      where user_id = p_user_id and revoked_at is null
    ) then
      return jsonb_build_object('enqueued', false, 'reason', 'no_push_subscription');
    end if;
  end if;

  -- Kategória-kapcsolók (a 'system' mindig átmegy, de csatorna-hozzájárulás
  -- arra is kell a fenti ellenőrzés szerint).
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
    dedupe_key, scheduled_for, next_attempt_at
  ) values (
    p_user_id, p_channel, p_kind, p_title, coalesce(p_body, ''),
    p_url_path, coalesce(p_payload, '{}'::jsonb),
    p_dedupe_key, coalesce(p_scheduled_for, now()),
    coalesce(p_scheduled_for, now())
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

-- ── Sorok lefoglalása a küldőnek ─────────────────────────────────────────────
-- FOR UPDATE SKIP LOCKED: párhuzamos küldő-futások nem kapják ugyanazt a
-- sort. A 15 percnél régebbi 'sending' sorok (összeomlott futás) újra
-- lefoglalhatók. Csak a konfigurált csatornák sorait foglalja le, így a
-- még be nem állított csatorna (pl. push VAPID nélkül) sorai nem vesznek
-- el 'skipped' státuszban, hanem várnak a beállításra.
create or replace function public.claim_notification_outbox(
  p_channels text[],
  p_limit integer default 20,
  p_worker text default 'notification-sender'
)
returns setof public.notification_outbox
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  update public.notification_outbox o
  set status = 'sending',
      attempts = o.attempts + 1,
      locked_at = now(),
      locked_by = p_worker
  where o.id in (
    select id
    from public.notification_outbox
    where channel = any (p_channels)
      and scheduled_for <= now()
      and (
        (status = 'pending' and next_attempt_at <= now())
        or (status = 'sending' and locked_at < now() - interval '15 minutes')
      )
    order by next_attempt_at, created_at
    limit greatest(1, least(coalesce(p_limit, 20), 50))
    for update skip locked
  )
  returning o.*;
end;
$$;

revoke all on function public.claim_notification_outbox(text[], integer, text)
  from public, anon, authenticated;
grant execute on function public.claim_notification_outbox(text[], integer, text)
  to service_role;
