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
-- Supabase SQL Editorban. A listings táblaszintű SELECT jogot szándékosan
-- NEM adja vissza (20261217220000 oszlopszintű kontaktvédelem).

begin;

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

-- ---------- listings: saját hirdetés feladható ----------
-- Csak írásjog + insert policy; SELECT marad oszlopszintű (kontaktvédelem).
grant insert, update, delete on public.listings to authenticated;
alter table public.listings enable row level security;
drop policy if exists piacpro_listings_insert on public.listings;
create policy piacpro_listings_insert on public.listings
  for insert to authenticated
  with check (seller_id = (select auth.uid()) and not public.is_banned_user());

commit;
