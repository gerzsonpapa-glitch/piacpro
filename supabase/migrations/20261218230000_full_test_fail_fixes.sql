-- PiacPro teljes teszt FAIL javítások (2026-12-18)
-- Idempotens, adatot nem töröl. Futtatás csak külön jóváhagyással.
begin;

-- 1) Termelői termék mentés: hiányzó oszlopok, jogok, tulajdonosi policy
alter table public.producer_products
  add column if not exists description text default '',
  add column if not exists images text[] default '{}',
  add column if not exists price numeric,
  add column if not exists unit text default 'db',
  add column if not exists category_tag text,
  add column if not exists is_available boolean default true,
  add column if not exists is_seasonal boolean default false,
  add column if not exists is_fresh_harvest boolean default false,
  add column if not exists stock_note text,
  add column if not exists stock_quantity numeric;
alter table public.producer_products enable row level security;
grant select, insert, update, delete on public.producer_products to authenticated;
drop policy if exists "Producer owner can insert products" on public.producer_products;
drop policy if exists "Producer owner can update products" on public.producer_products;
drop policy if exists "Producer owner can delete products" on public.producer_products;
drop policy if exists piacpro_producer_products_insert on public.producer_products;
drop policy if exists piacpro_producer_products_update on public.producer_products;
drop policy if exists piacpro_producer_products_delete on public.producer_products;
create policy piacpro_producer_products_insert on public.producer_products
  for insert to authenticated
  with check (exists (select 1 from public.producers p where p.id = producer_id and p.user_id = (select auth.uid())) or public.is_admin());
create policy piacpro_producer_products_update on public.producer_products
  for update to authenticated
  using (exists (select 1 from public.producers p where p.id = producer_id and p.user_id = (select auth.uid())) or public.is_admin())
  with check (exists (select 1 from public.producers p where p.id = producer_id and p.user_id = (select auth.uid())) or public.is_admin());
create policy piacpro_producer_products_delete on public.producer_products
  for delete to authenticated
  using (exists (select 1 from public.producers p where p.id = producer_id and p.user_id = (select auth.uid())) or public.is_admin());

-- 2) Üzenet szerkesztés/visszavonás + blokkolás
alter table public.messages
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz,
  add column if not exists image_url text;
alter table public.conversations add column if not exists context_key text;

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from anon, public;
grant select, insert, delete on public.user_blocks to authenticated;
drop policy if exists piacpro_user_blocks_select on public.user_blocks;
drop policy if exists piacpro_user_blocks_insert on public.user_blocks;
drop policy if exists piacpro_user_blocks_delete on public.user_blocks;
create policy piacpro_user_blocks_select on public.user_blocks for select to authenticated
  using (blocker_id = (select auth.uid()) or blocked_id = (select auth.uid()));
create policy piacpro_user_blocks_insert on public.user_blocks for insert to authenticated
  with check (blocker_id = (select auth.uid()) and blocker_id <> blocked_id and not public.is_banned_user());
create policy piacpro_user_blocks_delete on public.user_blocks for delete to authenticated
  using (blocker_id = (select auth.uid()));

create or replace function public.is_blocked_between(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;
revoke all on function public.is_blocked_between(uuid, uuid) from public, anon;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated;

-- Beszélgetés/üzenet policyk kanonikusan, blokkolással és saját üzenet szerkesztéssel.
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename in ('conversations', 'messages')
  loop execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename); end loop;
end $$;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
revoke all on public.conversations, public.messages from anon, public;
grant select, insert, update on public.conversations to authenticated;
grant select, insert, update on public.messages to authenticated;

create policy piacpro_conversations_select on public.conversations for select to authenticated
  using (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()));
create policy piacpro_conversations_insert on public.conversations for insert to authenticated
  with check (buyer_id <> seller_id
    and (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()))
    and not public.is_banned_user()
    and not public.is_blocked_between(buyer_id, seller_id));
create policy piacpro_conversations_update on public.conversations for update to authenticated
  using (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()))
  with check (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()));

create policy piacpro_messages_select on public.messages for select to authenticated
  using (exists (select 1 from public.conversations c where c.id = conversation_id
    and (c.buyer_id = (select auth.uid()) or c.seller_id = (select auth.uid()))));
create policy piacpro_messages_insert on public.messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and not public.is_banned_user()
    and exists (select 1 from public.conversations c where c.id = conversation_id
      and (c.buyer_id = (select auth.uid()) or c.seller_id = (select auth.uid()))
      and not public.is_blocked_between(c.buyer_id, c.seller_id)));
create policy piacpro_messages_update_read on public.messages for update to authenticated
  using (sender_id <> (select auth.uid())
    and exists (select 1 from public.conversations c where c.id = conversation_id
      and (c.buyer_id = (select auth.uid()) or c.seller_id = (select auth.uid()))))
  with check (sender_id <> (select auth.uid()));
create policy piacpro_messages_update_own on public.messages for update to authenticated
  using (sender_id = (select auth.uid()))
  with check (sender_id = (select auth.uid()));

-- 3) Sikeres eladások számláló: backfill + sold átmenetkor szinkron (duplázás nélkül)
alter table public.profiles add column if not exists total_sales integer not null default 0;
update public.profiles p set total_sales = greatest(coalesce(p.total_sales, 0), s.cnt)
from (select seller_id, count(*)::integer cnt from public.listings where status = 'sold' group by seller_id) s
where s.seller_id = p.id and coalesce(p.total_sales, 0) < s.cnt;

create or replace function public.sync_seller_total_sales()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status is distinct from new.status and new.status = 'sold' then
    update public.profiles p set total_sales = greatest(coalesce(p.total_sales, 0),
      (select count(*)::integer from public.listings l where l.seller_id = new.seller_id and l.status = 'sold'))
    where p.id = new.seller_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_sync_seller_total_sales on public.listings;
create trigger trg_sync_seller_total_sales after update of status on public.listings
  for each row execute function public.sync_seller_total_sales();

-- 4) Aukció licitszámláló és jelenlegi ár szinkron
alter table public.auctions add column if not exists bid_count integer not null default 0;
update public.auctions a set
  bid_count = coalesce(b.cnt, 0),
  current_price = greatest(coalesce(a.current_price, a.starting_price, 0), coalesce(b.max_amount, 0))
from (select auction_id, count(*)::integer cnt, max(amount) max_amount from public.auction_bids group by auction_id) b
where b.auction_id = a.id;

create or replace function public.sync_auction_bid_stats()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_auction_id uuid := coalesce(new.auction_id, old.auction_id);
begin
  update public.auctions a set
    bid_count = (select count(*)::integer from public.auction_bids b where b.auction_id = v_auction_id),
    current_price = greatest(coalesce(a.starting_price, 0),
      coalesce((select max(b.amount) from public.auction_bids b where b.auction_id = v_auction_id), coalesce(a.starting_price, 0))),
    timer_started = case when exists (select 1 from public.auction_bids b where b.auction_id = v_auction_id) then true else a.timer_started end
  where a.id = v_auction_id;
  return coalesce(new, old);
end $$;
drop trigger if exists trg_sync_auction_bid_stats on public.auction_bids;
create trigger trg_sync_auction_bid_stats after insert or update or delete on public.auction_bids
  for each row execute function public.sync_auction_bid_stats();

commit;
