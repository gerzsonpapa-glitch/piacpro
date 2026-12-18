-- PiacPro blokk insert + elfogadott rendelés állapot (2026-12-18)
-- Idempotens, adatot nem töröl. Futtatás csak külön jóváhagyással.
begin;

-- A kliens sima insertet használ (nem upsertet), ezért update jog nem kell.
alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from anon, public;
revoke update on public.user_blocks from authenticated;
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

-- Elfogadott rendelés visszaolvasása: résztvevő láthatja, közvetlen írás nincs.
alter table public.producer_order_confirmations enable row level security;
revoke all on public.producer_order_confirmations from anon, public;
revoke insert, update, delete on public.producer_order_confirmations from authenticated;
grant select on public.producer_order_confirmations to authenticated;
drop policy if exists piacpro_producer_order_confirmations_select on public.producer_order_confirmations;
create policy piacpro_producer_order_confirmations_select
  on public.producer_order_confirmations for select to authenticated
  using (exists (
    select 1 from public.conversations c
    where c.id = conversation_id
      and (c.buyer_id = (select auth.uid()) or c.seller_id = (select auth.uid()))
  ));

commit;
