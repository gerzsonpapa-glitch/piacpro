-- PiacPro P0/P1 hardening (Task B). Idempotent; NOT run automatically.
-- Prerequisite: 20261217160000_security_tightening.sql (is_admin()).
-- Run in Supabase SQL Editor / migration pipeline after review, then retest:
-- guest + other-user on admin/create/edit flows, first bid at starting price,
-- feedback/report spam limits, GDPR export + account deletion.

begin;

-- ---------- storage: server-side mime/size limits (client validation is UX) --
do $$
begin
  if to_regclass('storage.buckets') is not null then
    update storage.buckets
       set file_size_limit = 10485760, -- 10 MB
           allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','image/avif']
     where id in ('listing-images','producer-images','business-images','job-images','site-assets');
    update storage.buckets
       set file_size_limit = 2097152, -- 2 MB
           allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','image/avif']
     where id = 'avatars';
    update storage.buckets
       set file_size_limit = 104857600, -- 100 MB
           allowed_mime_types = array['video/mp4','video/quicktime','video/webm','video/ogg']
     where id = 'listing-videos';
  end if;
end $$;

-- ---------- feedback / idea wall anti-spam ----------------------------------
create or replace function public.protect_feedback_spam()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_recent integer;
begin
  if public.is_admin() then return new; end if;
  new.message := btrim(new.message);
  if char_length(new.message) < 3 or char_length(new.message) > 2000 then
    raise exception 'Az üzenet 3–2000 karakter legyen.';
  end if;
  new.status := 'new';
  new.votes := 0;
  if new.user_id is not null then
    if new.user_id <> (select auth.uid()) then
      raise exception 'Csak a saját nevedben küldhetsz visszajelzést.';
    end if;
    select count(*) into v_recent from public.feedback
     where user_id = new.user_id and created_at > now() - interval '1 hour';
    if v_recent >= 5 then
      raise exception 'Túl sok beküldés rövid idő alatt. Várj egy kicsit, majd próbáld újra.';
    end if;
    if exists (select 1 from public.feedback
                where user_id = new.user_id and message = new.message
                  and created_at > now() - interval '24 hours') then
      raise exception 'Ezt az üzenetet már elküldted.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_feedback_spam on public.feedback;
create trigger trg_protect_feedback_spam
  before insert on public.feedback
  for each row execute function public.protect_feedback_spam();

-- ---------- reports: no self-report, no duplicate pending, rate limit -------
do $$
begin
  if to_regclass('public.reports') is not null then
    begin
      alter table public.reports add constraint reports_target_required
        check (reported_listing_id is not null or reported_user_id is not null);
    exception when duplicate_object then null; end;
    begin
      alter table public.reports add constraint reports_no_self
        check (reported_user_id is null or reported_user_id <> reporter_id);
    exception when duplicate_object then null; end;
    begin
      alter table public.reports add constraint reports_description_length
        check (description is null or char_length(description) <= 1000);
    exception when duplicate_object then null; end;
  end if;
end $$;

create unique index if not exists reports_one_pending_per_target_idx
  on public.reports (
    reporter_id,
    coalesce(reported_listing_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(reported_user_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  where status = 'pending';

create or replace function public.protect_report_spam()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_recent integer;
begin
  if public.is_admin() then return new; end if;
  new.reporter_id := (select auth.uid());
  new.status := 'pending';
  select count(*) into v_recent from public.reports
   where reporter_id = new.reporter_id and created_at > now() - interval '1 day';
  if v_recent >= 20 then
    raise exception 'Túl sok bejelentés egy nap alatt. Várj egy kicsit, majd próbáld újra.';
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_report_spam on public.reports;
create trigger trg_protect_report_spam
  before insert on public.reports
  for each row execute function public.protect_report_spam();

drop policy if exists piacpro_reports_insert on public.reports;
create policy piacpro_reports_insert on public.reports
  for insert to authenticated
  with check (reporter_id = (select auth.uid()) and not public.is_banned_user());
drop policy if exists piacpro_reports_select on public.reports;
create policy piacpro_reports_select on public.reports
  for select to authenticated
  using (reporter_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_reports_admin_update on public.reports;
create policy piacpro_reports_admin_update on public.reports
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- favorites: own rows only, no duplicates --------------------------
create unique index if not exists favorites_user_listing_uidx
  on public.favorites (user_id, listing_id);
alter table public.favorites enable row level security;
drop policy if exists piacpro_favorites_select on public.favorites;
create policy piacpro_favorites_select on public.favorites
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists piacpro_favorites_insert on public.favorites;
create policy piacpro_favorites_insert on public.favorites
  for insert to authenticated
  with check (user_id = (select auth.uid()) and not public.is_banned_user()
    and not exists (select 1 from public.listings l
                     where l.id = listing_id and l.seller_id = (select auth.uid())));
drop policy if exists piacpro_favorites_delete on public.favorites;
create policy piacpro_favorites_delete on public.favorites
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------- conversations / messages: participants only ----------------------
alter table public.conversations enable row level security;
alter table public.messages enable row level security;

drop policy if exists piacpro_conversations_select on public.conversations;
create policy piacpro_conversations_select on public.conversations
  for select to authenticated
  using (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_conversations_insert on public.conversations;
create policy piacpro_conversations_insert on public.conversations
  for insert to authenticated
  with check (buyer_id <> seller_id
    and (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()))
    and not public.is_banned_user());
drop policy if exists piacpro_conversations_update on public.conversations;
create policy piacpro_conversations_update on public.conversations
  for update to authenticated
  using (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()))
  with check (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()));

-- Conversation participants are immutable for non-admins.
create or replace function public.protect_conversation_participants()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  new.buyer_id := old.buyer_id;
  new.seller_id := old.seller_id;
  new.listing_id := old.listing_id;
  return new;
end $$;
drop trigger if exists trg_protect_conversation_participants on public.conversations;
create trigger trg_protect_conversation_participants
  before update on public.conversations
  for each row execute function public.protect_conversation_participants();

do $$
begin
  begin
    alter table public.messages add constraint messages_content_length
      check (char_length(btrim(content)) between 1 and 2000);
  exception when duplicate_object then null; end;
end $$;

drop policy if exists piacpro_messages_select on public.messages;
create policy piacpro_messages_select on public.messages
  for select to authenticated
  using (exists (select 1 from public.conversations c
                  where c.id = conversation_id
                    and (c.buyer_id = (select auth.uid()) or c.seller_id = (select auth.uid())))
         or public.is_admin());
drop policy if exists piacpro_messages_insert on public.messages;
create policy piacpro_messages_insert on public.messages
  for insert to authenticated
  with check (sender_id = (select auth.uid()) and not public.is_banned_user()
    and exists (select 1 from public.conversations c
                 where c.id = conversation_id
                   and (c.buyer_id = (select auth.uid()) or c.seller_id = (select auth.uid()))));
-- Read receipts only: the other participant may mark messages read/seen.
drop policy if exists piacpro_messages_update_read on public.messages;
create policy piacpro_messages_update_read on public.messages
  for update to authenticated
  using (sender_id <> (select auth.uid())
    and exists (select 1 from public.conversations c
                 where c.id = conversation_id
                   and (c.buyer_id = (select auth.uid()) or c.seller_id = (select auth.uid()))))
  with check (sender_id <> (select auth.uid()));

create or replace function public.protect_message_immutable()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  new.id := old.id;
  new.conversation_id := old.conversation_id;
  new.sender_id := old.sender_id;
  new.content := old.content;
  new.created_at := old.created_at;
  return new;
end $$;
drop trigger if exists trg_protect_message_immutable on public.messages;
create trigger trg_protect_message_immutable
  before update on public.messages
  for each row execute function public.protect_message_immutable();

-- ---------- auction bidding: first bid may equal the starting price ----------
-- Direct inserts into auction_bids are denied; place_bid() (security definer)
-- is the only path, so price/timer/extension rules cannot be bypassed.
do $$
declare r record;
begin
  for r in select policyname from pg_policies
            where schemaname = 'public' and tablename = 'auction_bids'
              and cmd in ('INSERT','ALL')
  loop
    execute format('drop policy if exists %I on public.auction_bids', r.policyname);
  end loop;
end $$;
drop policy if exists piacpro_auction_bids_no_direct_insert on public.auction_bids;
create policy piacpro_auction_bids_no_direct_insert on public.auction_bids
  for insert to authenticated with check (false);

create or replace function public.place_bid(p_auction_id uuid, p_amount numeric)
returns json
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_auction public.auctions%rowtype;
  v_user_id uuid := (select auth.uid());
  v_has_bids boolean;
  v_min numeric;
  v_my_bids integer;
begin
  if v_user_id is null then
    return json_build_object('success', false, 'error', 'Bejelentkezés szükséges.');
  end if;
  if public.is_banned_user() then
    return json_build_object('success', false, 'error', 'Fiókod le van tiltva.');
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> floor(p_amount) then
    return json_build_object('success', false, 'error', 'Adj meg érvényes, egész forintösszeget.');
  end if;

  select * into v_auction from public.auctions where id = p_auction_id for update;
  if not found then
    return json_build_object('success', false, 'error', 'Az aukció nem található.');
  end if;
  if v_auction.status <> 'active' then
    return json_build_object('success', false, 'error', 'Az aukció már lezárult.');
  end if;
  if v_auction.timer_started and v_auction.ends_at <= now() then
    return json_build_object('success', false, 'error', 'Az aukció lejárt.');
  end if;
  if v_auction.seller_id = v_user_id then
    return json_build_object('success', false, 'error', 'Saját aukciódra nem licitálhatsz.');
  end if;

  select count(*) into v_my_bids from public.auction_bids
   where auction_id = p_auction_id and bidder_id = v_user_id;
  if v_my_bids >= 30 then
    return json_build_object('success', false, 'error', 'Elérted az aukción belüli maximális licitszámot.');
  end if;

  v_has_bids := exists (select 1 from public.auction_bids where auction_id = p_auction_id);
  -- First bid: the starting (current) price itself is enough.
  v_min := case when v_has_bids
                then v_auction.current_price + v_auction.min_bid_increment
                else v_auction.current_price end;
  if p_amount < v_min then
    return json_build_object('success', false,
      'error', 'Minimum ajánlat: ' || v_min::bigint::text || ' Ft');
  end if;
  if v_auction.starting_price > 0 and p_amount > v_auction.starting_price * 100 then
    return json_build_object('success', false, 'error', 'Az ajánlat összege túl magas.');
  end if;

  insert into public.auction_bids (auction_id, bidder_id, amount)
  values (p_auction_id, v_user_id, p_amount);

  update public.auctions
     set current_price = p_amount,
         timer_started = true,
         timer_started_at = coalesce(timer_started_at, now()),
         ends_at = case when timer_started then ends_at
                        else now() + (duration_hours || ' hours')::interval end,
         updated_at = now()
   where id = p_auction_id;

  return json_build_object('success', true);
end $$;
revoke all on function public.place_bid(uuid, numeric) from public, anon;
grant execute on function public.place_bid(uuid, numeric) to authenticated;

-- ---------- GDPR: account deletion -------------------------------------------
create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  email text,
  status text not null default 'pending' check (status in ('pending','done','rejected')),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
alter table public.account_deletion_requests enable row level security;
create unique index if not exists account_deletion_requests_one_pending_idx
  on public.account_deletion_requests (user_id) where status = 'pending';
drop policy if exists piacpro_deletion_requests_insert on public.account_deletion_requests;
create policy piacpro_deletion_requests_insert on public.account_deletion_requests
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending');
drop policy if exists piacpro_deletion_requests_select on public.account_deletion_requests;
create policy piacpro_deletion_requests_select on public.account_deletion_requests
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_deletion_requests_admin_update on public.account_deletion_requests;
create policy piacpro_deletion_requests_admin_update on public.account_deletion_requests
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Immediate self-deletion. Super admins are refused (lockout protection):
-- demote first, or delete via the dashboard. Deleting auth.users cascades to
-- profiles and, through FK cascades, the user's own content. If a RESTRICT FK
-- blocks this on the live DB, the RPC errors and the frontend records a
-- deletion request instead — verify on staging before relying on it.
create or replace function public.delete_my_account()
returns json
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    return json_build_object('success', false, 'error', 'Bejelentkezés szükséges.');
  end if;
  if public.is_super_admin() then
    return json_build_object('success', false,
      'error', 'Szuperadmin fiók nem törölhető innen. Előbb vond vissza a szuperadmin jogot.');
  end if;
  update public.listings set status = 'deleted', updated_at = now() where seller_id = v_uid;
  delete from public.favorites where user_id = v_uid;
  update public.feedback set user_id = null where user_id = v_uid;
  delete from auth.users where id = v_uid;
  return json_build_object('success', true);
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

commit;
