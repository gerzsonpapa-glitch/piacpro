-- PiacPro: olvasatlan jelvény + hirdetésközzététel keményítés (2026-12-17).
--
-- Tünetek (admin/developer fiók, mobil):
--   1) Jelvény 2, de a saját beszélgetéslista üres.
--      Ok: a conversations/messages SELECT policy adminnak minden sort
--      engedett, a régi számláló pedig minden látható olvasatlan üzenetet
--      számolt, miközben a lista csak a saját beszélgetéseket mutatta.
--      A kliens már mindenhol résztvevőre szűr (AuthContext,
--      NotificationContext, ChatWidget, MessagesPage); ez a migráció az
--      adatbázisban is megszünteti az admin-olvasást, így mások üzenete
--      realtime-on sem jut el az admin böngészőjébe. Moderáláshoz a
--      jelentések (reports) és az SQL Editor / service role marad.
--   2) Kanapé hirdetés közzététele sikertelen.
--      Ok-jelöltek közül itt az is_banned_user() null-kezelése javul:
--      létező profil null is_banned értékkel eddig tiltottnak számított,
--      ezért az INSERT policy minden hirdetést elutasított (42501).
--      Profil nélküli auth felhasználó továbbra is fail-closed tiltott.
--
-- Idempotens, adatot nem töröl. Futtatás csak külön jóváhagyással,
-- Élő séma-javítás: a public.notifications tábla hiányozhat; a migráció
-- létrehozza saját-sor RLS-sel, így régi trigger/kliens sem bukik el rajta.
-- Supabase SQL Editorban. A listings táblaszintű SELECT jogot szándékosan
-- NEM adja vissza (20261217220000 oszlopszintű kontaktvédelem).

begin;

-- ---------- hiányzó alapobjektumok élő sémán ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  is_banned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid references auth.users(id) on delete cascade,
  seller_id uuid references auth.users(id) on delete cascade,
  listing_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.conversations(id) on delete cascade,
  sender_id uuid references auth.users(id) on delete cascade,
  content text not null default '',
  is_read boolean not null default false,
  seen_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.conversations
  add column if not exists buyer_id uuid,
  add column if not exists seller_id uuid;
alter table public.messages
  add column if not exists conversation_id uuid,
  add column if not exists sender_id uuid,
  add column if not exists is_read boolean not null default false,
  add column if not exists seen_at timestamptz;

-- ---------- is_banned: null ne jelentsen tiltást létező profilnál ----------
alter table public.profiles
  add column if not exists is_banned boolean not null default false;
update public.profiles set is_banned = false where is_banned is null;
alter table public.profiles alter column is_banned set default false;
alter table public.profiles alter column is_banned set not null;

create or replace function public.is_banned_user()
returns boolean language sql stable security definer set search_path = public as $$
  -- Létező profil: csak kifejezetten true tilt. Hiányzó profil: tiltott.
  select coalesce(
    (select p.is_banned is true from public.profiles p
      where p.id = (select auth.uid())),
    true);
$$;
revoke all on function public.is_banned_user() from public;
grant execute on function public.is_banned_user() to anon, authenticated;

-- ---------- conversations / messages: csak résztvevők ----------
-- Minden régi policy törlődik (permissive policy-k OR-olódnak, egy régi
-- admin/engedékeny policy felülírná a szigorút), majd a kanonikus
-- résztvevő-only készlet jön létre.
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename in ('conversations', 'messages')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
grant select, insert, update on public.conversations to authenticated;
grant select, insert, update on public.messages to authenticated;

create policy piacpro_conversations_select on public.conversations
  for select to authenticated
  using (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()));
create policy piacpro_conversations_insert on public.conversations
  for insert to authenticated
  with check (buyer_id <> seller_id
    and (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()))
    and not public.is_banned_user());
create policy piacpro_conversations_update on public.conversations
  for update to authenticated
  using (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()))
  with check (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()));

create policy piacpro_messages_select on public.messages
  for select to authenticated
  using (exists (select 1 from public.conversations c
                  where c.id = conversation_id
                    and (c.buyer_id = (select auth.uid())
                         or c.seller_id = (select auth.uid()))));
create policy piacpro_messages_insert on public.messages
  for insert to authenticated
  with check (sender_id = (select auth.uid()) and not public.is_banned_user()
    and exists (select 1 from public.conversations c
                 where c.id = conversation_id
                   and (c.buyer_id = (select auth.uid())
                        or c.seller_id = (select auth.uid()))));
-- Olvasott/seen jelölés: csak a másik résztvevő, saját üzeneten nem.
create policy piacpro_messages_update_read on public.messages
  for update to authenticated
  using (sender_id <> (select auth.uid())
    and exists (select 1 from public.conversations c
                 where c.id = conversation_id
                   and (c.buyer_id = (select auth.uid())
                        or c.seller_id = (select auth.uid()))))
  with check (sender_id <> (select auth.uid()));


-- ---------- notifications: hiányzó tábla létrehozása ----------
-- Kompatibilitási aliasok (recipient_id/sender_id, kind/type, message/body,
-- link/url_path, data/payload) azért vannak, mert régebbi élő trigger vagy
-- kliens eltérő mezőnévvel is írhatott volna; trigger tartja őket egyben.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  sender_id uuid references auth.users(id) on delete set null,
  type text not null default 'system',
  kind text,
  title text not null default '',
  body text not null default '',
  message text not null default '',
  url_path text,
  link text,
  payload jsonb not null default '{}'::jsonb,
  data jsonb not null default '{}'::jsonb,
  conversation_id uuid,
  listing_id uuid,
  entity_type text,
  entity_id uuid,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.notifications
  add column if not exists user_id uuid,
  add column if not exists recipient_id uuid,
  add column if not exists actor_id uuid,
  add column if not exists sender_id uuid,
  add column if not exists type text not null default 'system',
  add column if not exists kind text,
  add column if not exists title text not null default '',
  add column if not exists body text not null default '',
  add column if not exists message text not null default '',
  add column if not exists url_path text,
  add column if not exists link text,
  add column if not exists payload jsonb not null default '{}'::jsonb,
  add column if not exists data jsonb not null default '{}'::jsonb,
  add column if not exists conversation_id uuid,
  add column if not exists listing_id uuid,
  add column if not exists entity_type text,
  add column if not exists entity_id uuid,
  add column if not exists is_read boolean not null default false,
  add column if not exists read_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();
update public.notifications
set recipient_id = coalesce(recipient_id, user_id),
    user_id = coalesce(user_id, recipient_id),
    sender_id = coalesce(sender_id, actor_id),
    actor_id = coalesce(actor_id, sender_id),
    kind = coalesce(nullif(kind, ''), nullif(type, ''), 'system'),
    type = coalesce(nullif(type, ''), nullif(kind, ''), 'system'),
    message = case when coalesce(message, '') = '' then coalesce(body, '') else message end,
    body = case when coalesce(body, '') = '' then coalesce(message, '') else body end,
    link = coalesce(nullif(link, ''), url_path),
    url_path = coalesce(nullif(url_path, ''), link),
    data = case when coalesce(data, '{}'::jsonb) = '{}'::jsonb then coalesce(payload, '{}'::jsonb) else data end,
    payload = case when coalesce(payload, '{}'::jsonb) = '{}'::jsonb then coalesce(data, '{}'::jsonb) else payload end,
    is_read = coalesce(is_read, read_at is not null, false),
    created_at = coalesce(created_at, now()),
    updated_at = coalesce(updated_at, created_at, now())
where recipient_id is null or user_id is null or sender_id is distinct from actor_id
   or kind is null or kind = '' or type is null or type = ''
   or coalesce(message, '') = '' or coalesce(body, '') = ''
   or link is distinct from url_path or is_read is null
   or created_at is null or updated_at is null;

create or replace function public.sync_notification_aliases()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and (select auth.uid()) is not null then
    -- Kliens csak olvasott állapotot módosíthat; címzett/küldő/tartalom nem.
    new.user_id := old.user_id;
    new.recipient_id := old.recipient_id;
    new.actor_id := old.actor_id;
    new.sender_id := old.sender_id;
    new.type := old.type;
    new.kind := old.kind;
    new.title := old.title;
    new.body := old.body;
    new.message := old.message;
    new.url_path := old.url_path;
    new.link := old.link;
    new.payload := old.payload;
    new.data := old.data;
    new.conversation_id := old.conversation_id;
    new.listing_id := old.listing_id;
    new.entity_type := old.entity_type;
    new.entity_id := old.entity_id;
    new.created_at := old.created_at;
  end if;
  new.user_id := coalesce(new.user_id, new.recipient_id);
  new.recipient_id := coalesce(new.recipient_id, new.user_id);
  new.actor_id := coalesce(new.actor_id, new.sender_id);
  new.sender_id := coalesce(new.sender_id, new.actor_id);
  new.kind := coalesce(nullif(new.kind, ''), nullif(new.type, ''), 'system');
  new.type := coalesce(nullif(new.type, ''), new.kind, 'system');
  if coalesce(new.message, '') = '' then new.message := coalesce(new.body, ''); end if;
  if coalesce(new.body, '') = '' then new.body := coalesce(new.message, ''); end if;
  new.url_path := coalesce(nullif(new.url_path, ''), new.link);
  new.link := coalesce(nullif(new.link, ''), new.url_path);
  if coalesce(new.payload, '{}'::jsonb) = '{}'::jsonb then
    new.payload := coalesce(new.data, '{}'::jsonb);
  end if;
  if coalesce(new.data, '{}'::jsonb) = '{}'::jsonb then
    new.data := coalesce(new.payload, '{}'::jsonb);
  end if;
  new.title := coalesce(new.title, '');
  new.body := coalesce(new.body, '');
  new.message := coalesce(new.message, '');
  new.is_read := coalesce(new.is_read, new.read_at is not null, false);
  if new.is_read and new.read_at is null then new.read_at := now(); end if;
  if not new.is_read then new.read_at := null; end if;
  new.created_at := coalesce(new.created_at, now());
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.sync_notification_aliases() from public, anon, authenticated;
drop trigger if exists piacpro_notifications_sync on public.notifications;
create trigger piacpro_notifications_sync
  before insert or update on public.notifications
  for each row execute function public.sync_notification_aliases();

alter table public.notifications enable row level security;
create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
create index if not exists notifications_recipient_created_idx
  on public.notifications (recipient_id, created_at desc);
create index if not exists notifications_user_unread_idx
  on public.notifications (user_id, created_at desc) where is_read = false;
revoke all on table public.notifications from public, anon;
grant select, insert, update, delete on table public.notifications to authenticated;
drop policy if exists piacpro_notifications_select on public.notifications;
create policy piacpro_notifications_select on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()) or recipient_id = (select auth.uid()));
drop policy if exists piacpro_notifications_insert on public.notifications;
create policy piacpro_notifications_insert on public.notifications
  for insert to authenticated
  with check (
    not public.is_banned_user()
    and (
      coalesce(actor_id, sender_id) = (select auth.uid())
      or coalesce(user_id, recipient_id) = (select auth.uid())
    )
  );
drop policy if exists piacpro_notifications_update on public.notifications;
create policy piacpro_notifications_update on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()) or recipient_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) or recipient_id = (select auth.uid()));
drop policy if exists piacpro_notifications_delete on public.notifications;
create policy piacpro_notifications_delete on public.notifications
  for delete to authenticated
  using (user_id = (select auth.uid()) or recipient_id = (select auth.uid()));

-- Realtime csak akkor, ha a publikáció létezik és a tábla még nincs benne.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public' and tablename = 'notifications'
     ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- ---------- listings: saját hirdetés feladható ----------
-- Csak írásjog + insert policy; SELECT marad oszlopszintű (kontaktvédelem).
alter table public.listings
  add column if not exists phone text not null default '',
  add column if not exists contact_phone text not null default '';
grant insert, update, delete on public.listings to authenticated;
alter table public.listings enable row level security;
drop policy if exists piacpro_listings_insert on public.listings;
create policy piacpro_listings_insert on public.listings
  for insert to authenticated
  with check (seller_id = (select auth.uid()) and not public.is_banned_user());

notify pgrst, 'reload schema';

commit;
