-- Részletező: ártörténet + eladó válaszidő.
-- Pontos cím sehol: a felület csak települést és távolságot mutat.

create table if not exists public.listing_price_history (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  price numeric not null check (price >= 0),
  created_at timestamptz not null default now()
);
create index if not exists listing_price_history_listing_idx
  on public.listing_price_history (listing_id, created_at);

alter table public.listing_price_history enable row level security;
revoke all on public.listing_price_history from anon, authenticated;
grant select (listing_id, price, created_at) on public.listing_price_history to anon, authenticated;

drop policy if exists listing_price_history_public_read on public.listing_price_history;
create policy listing_price_history_public_read
  on public.listing_price_history for select
  to anon, authenticated
  using (exists (
    select 1 from public.listings l
    where l.id = listing_id and l.status <> 'deleted'
  ));

create or replace function public.record_listing_price()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.listing_price_history (listing_id, price)
    values (new.id, new.price);
  elsif new.price is distinct from old.price then
    -- Régi hirdetésnél az első módosítás előtt a régi ár is bekerül,
    -- hogy az árcsökkenés visszamenőleg is látszódjon.
    if not exists (select 1 from public.listing_price_history h where h.listing_id = new.id) then
      insert into public.listing_price_history (listing_id, price, created_at)
      values (new.id, old.price, coalesce(old.created_at, now()));
    end if;
    insert into public.listing_price_history (listing_id, price)
    values (new.id, new.price);
  end if;
  return new;
end;
$$;

drop trigger if exists listings_price_history_trg on public.listings;
create trigger listings_price_history_trg
  after insert or update of price on public.listings
  for each row execute function public.record_listing_price();

-- Meglévő hirdetések kiinduló ára (csak ahol még nincs napló).
insert into public.listing_price_history (listing_id, price, created_at)
select l.id, l.price, l.created_at
from public.listings l
where l.status <> 'deleted'
  and not exists (select 1 from public.listing_price_history h where h.listing_id = l.id);

-- Eladó válaszideje: beszélgetésenként az első vevői üzenet és az eladó
-- első válasza közti idő mediánja. Csak összesített szám megy ki.
create or replace function public.get_seller_response_stats(p_seller_id uuid)
returns table (median_minutes numeric, answered_count integer, successful_sales integer)
language sql
stable
security definer
set search_path = public
as $$
  with first_buyer as (
    select c.id as conversation_id, min(m.created_at) as asked_at
    from public.conversations c
    join public.messages m on m.conversation_id = c.id
    where c.seller_id = p_seller_id and m.sender_id <> p_seller_id
      and m.deleted_at is null
    group by c.id
  ),
  first_reply as (
    select f.conversation_id,
      extract(epoch from (min(m.created_at) - f.asked_at)) / 60.0 as minutes
    from first_buyer f
    join public.messages m
      on m.conversation_id = f.conversation_id
     and m.sender_id = p_seller_id
     and m.created_at > f.asked_at
     and m.deleted_at is null
    group by f.conversation_id, f.asked_at
  )
  select
    (select percentile_cont(0.5) within group (order by minutes)
       from first_reply where minutes between 0 and 60 * 24 * 30)::numeric,
    (select count(*)::integer from first_reply),
    coalesce((select total_sales from public.profiles where id = p_seller_id), 0)::integer;
$$;

revoke all on function public.get_seller_response_stats(uuid) from public;
grant execute on function public.get_seller_response_stats(uuid) to anon, authenticated;

select (
  (case when to_regclass('public.listing_price_history') is not null then 1 else 0 end)
  + (case when exists (select 1 from pg_trigger where tgname = 'listings_price_history_trg') then 1 else 0 end)
  + (case when to_regprocedure('public.get_seller_response_stats(uuid)') is not null then 1 else 0 end)
) as listing_detail_price_response;
