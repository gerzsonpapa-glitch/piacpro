-- PiacPro aukciócsomag: automatikus maximumlicit, minimálár,
-- utolsó 2 perces hosszabbítás, anonim licitálók, átvételi állapot,
-- kétirányú értékelés és értesítési outbox.
-- A küldő/secretek külön körben kapcsolódnak be; itt csak sorba állítunk.

begin;

-- ── Aukció mezők ────────────────────────────────────────────────────────────
alter table public.auctions
  add column if not exists reserve_price numeric,
  add column if not exists fulfillment_status text not null default 'not_applicable',
  add column if not exists fulfillment_updated_at timestamptz,
  add column if not exists handed_over_at timestamptz,
  add column if not exists not_collected_at timestamptz;

alter table public.auctions
  add column if not exists has_reserve boolean
    generated always as (reserve_price is not null) stored,
  add column if not exists reserve_met boolean
    generated always as (reserve_price is null or current_price >= reserve_price) stored;

alter table public.auctions drop constraint if exists auctions_fulfillment_status_check;
alter table public.auctions add constraint auctions_fulfillment_status_check
  check (fulfillment_status in ('not_applicable', 'awaiting_pickup', 'handed_over', 'not_collected'));

alter table public.auctions drop constraint if exists auctions_reserve_price_check;
alter table public.auctions add constraint auctions_reserve_price_check
  check (reserve_price is null or (reserve_price >= starting_price and reserve_price = floor(reserve_price)));

-- Villámlicit időtartamok a meglévő 48 óra megtartásával.
do $$
declare r record;
begin
  for r in
    select conname
      from pg_constraint
     where conrelid = 'public.auctions'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%duration_hours%'
  loop
    execute format('alter table public.auctions drop constraint if exists %I', r.conname);
  end loop;
end $$;
alter table public.auctions add constraint auctions_duration_hours_check
  check (duration_hours in (1, 6, 24, 48, 72));

update public.auctions
   set fulfillment_status = 'awaiting_pickup',
       fulfillment_updated_at = coalesce(fulfillment_updated_at, ended_at, updated_at, now())
 where status in ('ended', 'sold')
   and winner_id is not null
   and fulfillment_status = 'not_applicable';

alter table public.auction_bids
  add column if not exists is_auto boolean not null default false;

-- ── Rejtett maximumok és aukciós értékelések ───────────────────────────────
create table if not exists public.auction_proxy_bids (
  auction_id uuid not null references public.auctions(id) on delete cascade,
  bidder_id uuid not null references public.profiles(id) on delete cascade,
  max_amount numeric not null check (max_amount > 0 and max_amount = floor(max_amount)),
  action_count integer not null default 1 check (action_count >= 0),
  created_at timestamptz not null default now(),
  reached_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (auction_id, bidder_id)
);
alter table public.auction_proxy_bids enable row level security;
revoke all on public.auction_proxy_bids from public, anon, authenticated;

-- Régi látható licitekből a legnagyobb összeg lesz a feltételezett maximum.
insert into public.auction_proxy_bids (
  auction_id, bidder_id, max_amount, action_count, created_at, reached_at, updated_at
)
select auction_id, bidder_id, max(amount), count(*)::integer,
       min(created_at), max(created_at), max(created_at)
  from public.auction_bids
 group by auction_id, bidder_id
on conflict (auction_id, bidder_id) do nothing;

create table if not exists public.auction_reviews (
  id uuid primary key default gen_random_uuid(),
  auction_id uuid not null references public.auctions(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  reviewed_id uuid not null references public.profiles(id) on delete cascade,
  score integer not null check (score between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (auction_id, reviewer_id),
  check (reviewer_id <> reviewed_id)
);
alter table public.auction_reviews enable row level security;
drop policy if exists auction_reviews_public_read on public.auction_reviews;
create policy auction_reviews_public_read on public.auction_reviews
  for select to anon, authenticated using (true);
revoke all on public.auction_reviews from public, anon, authenticated;
grant select on public.auction_reviews to anon, authenticated;

-- ── Értesítési típus ────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.notification_outbox') is not null then
    alter table public.notification_outbox
      drop constraint if exists notification_outbox_kind_check;
    alter table public.notification_outbox
      add constraint notification_outbox_kind_check check (kind in (
        'saved_search', 'price_drop', 'message', 'order', 'community', 'system', 'auction'
      ));
  end if;
end $$;

create or replace function public.auction_notify(
  p_user_id uuid, p_title text, p_body text, p_listing_id uuid, p_dedupe_key text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_user_id is null then return; end if;
  perform public.enqueue_notification_both(
    p_user_id, 'auction', left(p_title, 200), left(coalesce(p_body, ''), 1000),
    '/auction/' || p_listing_id::text, left(p_dedupe_key, 300)
  );
exception when others then
  return; -- értesítési hiba sosem törheti a licitet/lezárást
end $$;
revoke all on function public.auction_notify(uuid, text, text, uuid, text)
  from public, anon, authenticated;

create or replace function public.auction_visible_price(
  p_starting_price numeric,
  p_reserve_price numeric,
  p_leader_max numeric,
  p_second_max numeric,
  p_increment numeric
) returns numeric
language sql immutable as $$
  select case
    when p_leader_max is null then p_starting_price
    else least(
      p_leader_max,
      greatest(
        case when p_second_max is null then p_starting_price
             else least(p_leader_max, p_second_max + p_increment) end,
        case when p_reserve_price is not null and p_leader_max >= p_reserve_price
             then p_reserve_price else p_starting_price end
      )
    )
  end;
$$;
revoke all on function public.auction_visible_price(numeric, numeric, numeric, numeric, numeric)
  from public, anon, authenticated;

-- ── Aukció létrehozás/módosítás őrzése ─────────────────────────────────────
create or replace function public.guard_auction_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_listing public.listings%rowtype;
begin
  if (select auth.uid()) is null
     or public.is_admin()
     or coalesce(current_setting('piacpro.auction_rpc', true), '') = '1' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.seller_id <> (select auth.uid()) then
      raise exception 'Csak saját aukció indítható.';
    end if;
    select * into v_listing from public.listings where id = new.listing_id;
    if not found or v_listing.seller_id <> (select auth.uid())
       or v_listing.listing_type <> 'auction' then
      raise exception 'Az aukcióhoz saját aukciós hirdetés tartozhat.';
    end if;
    if new.duration_hours not in (1, 6, 24, 48, 72)
       or new.starting_price <= 0 or new.starting_price <> floor(new.starting_price)
       or new.current_price <> new.starting_price
       or new.min_bid_increment <= 0 or new.min_bid_increment <> floor(new.min_bid_increment)
       or new.min_bid_increment > 100000
       or new.status <> 'active' or new.winner_id is not null
       or coalesce(new.bid_count, 0) <> 0 or coalesce(new.timer_started, false)
       or coalesce(new.extension_count, 0) <> 0
       or new.fulfillment_status <> 'not_applicable'
       or new.ends_at <= now()
       or new.ends_at > now() + (new.duration_hours || ' hours')::interval + interval '1 hour' then
      raise exception 'Érvénytelen aukcióbeállítás.';
    end if;
    if new.reserve_price is not null and (
      new.reserve_price < new.starting_price
      or new.reserve_price <> floor(new.reserve_price)
      or new.reserve_price > least(new.starting_price * 100, 100000000)
    ) then
      raise exception 'A minimálár nem lehet a kikiáltási ár alatt.';
    end if;
    return new;
  end if;

  -- Közvetlen kliensmódosításból csak licit nélküli saját aukció vonható vissza.
  if old.seller_id = (select auth.uid())
     and old.status = 'active' and new.status = 'cancelled'
     and coalesce(old.bid_count, 0) = 0
     and new.listing_id = old.listing_id
     and new.seller_id = old.seller_id
     and new.starting_price = old.starting_price
     and new.current_price = old.current_price
     and new.reserve_price is not distinct from old.reserve_price
     and new.min_bid_increment = old.min_bid_increment
     and new.duration_hours = old.duration_hours
     and new.ends_at = old.ends_at
     and new.winner_id is not distinct from old.winner_id
     and new.fulfillment_status = old.fulfillment_status then
    return new;
  end if;
  raise exception 'Az aukció mezői csak a PiacPro aukciós műveleteivel módosíthatók.';
end $$;
revoke all on function public.guard_auction_write() from public, anon, authenticated;
drop trigger if exists trg_guard_auction_write on public.auctions;
create trigger trg_guard_auction_write
  before insert or update on public.auctions
  for each row execute function public.guard_auction_write();

-- A régi 5 perces trigger helyett a place_bid hosszabbít egységesen.
do $$
declare r record;
begin
  for r in
    select t.tgname
      from pg_trigger t
      join pg_proc p on p.oid = t.tgfoid
      join pg_namespace n on n.oid = p.pronamespace
     where t.tgrelid = 'public.auction_bids'::regclass
       and not t.tgisinternal
       and n.nspname = 'public'
       and p.proname = 'maybe_extend_auction'
  loop
    execute format('drop trigger if exists %I on public.auction_bids', r.tgname);
  end loop;
end $$;

-- ── Nyilvános oszlopjogok: minimálár és nyertes azonosítója rejtve ─────────
revoke select on public.auctions from public, anon, authenticated;
grant select (
  id, listing_id, seller_id, starting_price, current_price, min_bid_increment,
  duration_hours, ends_at, timer_started, timer_started_at, extension_count,
  status, bid_count, has_reserve, reserve_met, fulfillment_status, ended_at,
  created_at, updated_at
) on public.auctions to anon, authenticated;

revoke select on public.auction_bids from public, anon, authenticated;
grant select (id, auction_id, amount, created_at, is_auto)
  on public.auction_bids to anon, authenticated;
revoke insert, update, delete on public.auction_bids from public, anon, authenticated;
drop policy if exists piacpro_auction_bids_no_direct_insert on public.auction_bids;
create policy piacpro_auction_bids_no_direct_insert on public.auction_bids
  for insert to authenticated with check (false);

-- ── Automatikus maximumlicit ────────────────────────────────────────────────
create or replace function public.place_bid(p_auction_id uuid, p_amount numeric)
returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user_id uuid := (select auth.uid());
  v_auction public.auctions%rowtype;
  v_listing public.listings%rowtype;
  v_prev_leader uuid;
  v_prev_leader_max numeric;
  v_my_old_max numeric;
  v_my_actions integer := 0;
  v_leader uuid;
  v_leader_max numeric;
  v_second_max numeric;
  v_min numeric;
  v_new_price numeric;
  v_old_price numeric;
  v_new_ends_at timestamptz;
  v_extension_count integer;
  v_event_id uuid := gen_random_uuid();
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

  perform set_config('piacpro.auction_rpc', '1', true);
  select * into v_auction from public.auctions where id = p_auction_id for update;
  if not found then
    return json_build_object('success', false, 'error', 'Az aukció nem található.');
  end if;
  select * into v_listing from public.listings where id = v_auction.listing_id;
  if not found or v_auction.status <> 'active' or v_listing.status <> 'active' then
    return json_build_object('success', false, 'error', 'Az aukció már lezárult.');
  end if;
  if coalesce(v_listing.moderation_status::text, 'active') <> 'active' then
    return json_build_object('success', false, 'error', 'Az aukció még ellenőrzés alatt áll, licitálni jóváhagyás után lehet.');
  end if;
  if v_auction.ends_at <= now() then
    return json_build_object('success', false, 'error', 'Az aukció lejárt.');
  end if;
  if v_auction.seller_id = v_user_id then
    return json_build_object('success', false, 'error', 'Saját aukciódra nem licitálhatsz.');
  end if;
  if p_amount > least(v_auction.starting_price * 100, 100000000) then
    return json_build_object('success', false, 'error', 'A maximum összege túl magas.');
  end if;

  select bidder_id, max_amount into v_prev_leader, v_prev_leader_max
    from public.auction_proxy_bids
   where auction_id = p_auction_id
   order by max_amount desc, reached_at asc
   limit 1;
  select max_amount, action_count into v_my_old_max, v_my_actions
    from public.auction_proxy_bids
   where auction_id = p_auction_id and bidder_id = v_user_id;
  if coalesce(v_my_actions, 0) >= 30 then
    return json_build_object('success', false, 'error', 'Elérted az aukción belüli maximális licitszámot.');
  end if;

  if v_prev_leader is null then
    v_min := v_auction.starting_price;
  elsif v_prev_leader = v_user_id then
    v_min := v_my_old_max + 1;
  else
    v_min := v_auction.current_price + v_auction.min_bid_increment;
  end if;
  if p_amount < v_min then
    return json_build_object('success', false,
      'error', case when v_prev_leader = v_user_id
        then 'A maximumod csak a jelenlegi maximumodnál magasabb lehet.'
        else 'Minimum maximum: ' || v_min::bigint::text || ' Ft' end);
  end if;

  insert into public.auction_proxy_bids (
    auction_id, bidder_id, max_amount, action_count, created_at, reached_at, updated_at
  ) values (p_auction_id, v_user_id, p_amount, 1, now(), now(), now())
  on conflict (auction_id, bidder_id) do update
    set max_amount = excluded.max_amount,
        action_count = public.auction_proxy_bids.action_count + 1,
        reached_at = now(),
        updated_at = now();

  select bidder_id, max_amount into v_leader, v_leader_max
    from public.auction_proxy_bids
   where auction_id = p_auction_id
   order by max_amount desc, reached_at asc
   limit 1;
  select max_amount into v_second_max
    from public.auction_proxy_bids
   where auction_id = p_auction_id and bidder_id <> v_leader
   order by max_amount desc, reached_at asc
   limit 1;

  v_old_price := v_auction.current_price;
  v_new_price := greatest(
    v_old_price,
    public.auction_visible_price(
      v_auction.starting_price, v_auction.reserve_price,
      v_leader_max, v_second_max, v_auction.min_bid_increment
    )
  );

  -- Látható sor csak áremelkedésnél vagy első licitnél készül; a maximum
  -- sosem kerül a nyilvános licittörténetbe.
  if v_prev_leader is null or v_new_price > v_old_price then
    insert into public.auction_bids (auction_id, bidder_id, amount, is_auto)
    values (
      p_auction_id, v_leader, v_new_price,
      v_leader <> v_user_id or v_new_price < v_leader_max
    );
  end if;

  v_new_ends_at := case
    when not v_auction.timer_started
      then now() + (v_auction.duration_hours || ' hours')::interval
    when v_auction.ends_at - now() <= interval '2 minutes'
      and coalesce(v_auction.extension_count, 0) < 30
      then v_auction.ends_at + interval '2 minutes'
    else v_auction.ends_at
  end;
  v_extension_count := coalesce(v_auction.extension_count, 0) + case
    when v_auction.timer_started
      and v_auction.ends_at - now() <= interval '2 minutes'
      and coalesce(v_auction.extension_count, 0) < 30 then 1 else 0 end;

  update public.auctions
     set current_price = v_new_price,
         timer_started = true,
         timer_started_at = coalesce(timer_started_at, now()),
         ends_at = v_new_ends_at,
         extension_count = v_extension_count,
         updated_at = now()
   where id = p_auction_id;

  if v_prev_leader is not null and v_prev_leader <> v_leader then
    perform public.auction_notify(
      v_prev_leader,
      'Túllicitáltak a PiacPrón',
      '„' || left(v_listing.title, 90) || '” jelenlegi ára: ' || v_new_price::bigint::text || ' Ft. Ha még szeretnéd, emeld a maximumodat.',
      v_listing.id,
      'auction:outbid:' || p_auction_id::text || ':' || v_event_id::text
    );
  end if;

  return json_build_object(
    'success', true,
    'leading', v_leader = v_user_id,
    'current_price', v_new_price,
    'my_max', p_amount,
    'ends_at', v_new_ends_at,
    'extension_count', v_extension_count,
    'has_reserve', v_auction.reserve_price is not null,
    'reserve_met', v_auction.reserve_price is null or v_leader_max >= v_auction.reserve_price,
    'undoable', v_prev_leader is null
  );
end $$;
revoke all on function public.place_bid(uuid, numeric) from public, anon;
grant execute on function public.place_bid(uuid, numeric) to authenticated;

-- Visszavonás csak az első, egyedüli maximumlicitnél biztonságos.
create or replace function public.undo_last_bid(p_auction_id uuid)
returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user_id uuid := (select auth.uid());
  v_auction public.auctions%rowtype;
  v_proxy_count integer;
  v_my_created timestamptz;
begin
  if v_user_id is null then
    return json_build_object('success', false, 'error', 'Bejelentkezés szükséges.');
  end if;
  perform set_config('piacpro.auction_rpc', '1', true);
  select * into v_auction from public.auctions where id = p_auction_id for update;
  if not found or v_auction.status <> 'active' then
    return json_build_object('success', false, 'error', 'Az aukció már lezárult.');
  end if;
  select count(*) into v_proxy_count
    from public.auction_proxy_bids where auction_id = p_auction_id;
  select created_at into v_my_created
    from public.auction_proxy_bids
   where auction_id = p_auction_id and bidder_id = v_user_id;
  if v_proxy_count <> 1 or v_my_created is null then
    return json_build_object('success', false, 'error', 'Automatikus licit más licitáló belépése után nem vonható vissza.');
  end if;
  if v_my_created < now() - interval '60 seconds' then
    return json_build_object('success', false, 'error', 'A visszavonási idő (60 mp) lejárt.');
  end if;
  delete from public.auction_proxy_bids where auction_id = p_auction_id;
  delete from public.auction_bids where auction_id = p_auction_id;
  update public.auctions
     set current_price = starting_price,
         timer_started = false,
         timer_started_at = null,
         ends_at = now() + (duration_hours || ' hours')::interval,
         extension_count = 0,
         bid_count = 0,
         updated_at = now()
   where id = p_auction_id;
  return json_build_object('success', true);
end $$;
revoke all on function public.undo_last_bid(uuid) from public, anon;
grant execute on function public.undo_last_bid(uuid) to authenticated;

-- ── Lezárás minimálárral és értesítéssel ───────────────────────────────────
create or replace function public.finalize_auction_if_expired(p_auction_id uuid)
returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_auction public.auctions%rowtype;
  v_listing public.listings%rowtype;
  v_leader uuid;
  v_leader_max numeric;
  v_winner uuid;
  v_final_price numeric;
begin
  perform set_config('piacpro.auction_rpc', '1', true);
  select * into v_auction from public.auctions where id = p_auction_id for update;
  if not found then
    return json_build_object('success', false, 'error', 'Az aukció nem található.');
  end if;
  if v_auction.status <> 'active' then
    return json_build_object('success', true, 'already_ended', true);
  end if;
  if v_auction.ends_at is null or v_auction.ends_at > now() then
    return json_build_object('success', false, 'error', 'Az aukció még nem járt le.');
  end if;

  select * into v_listing from public.listings where id = v_auction.listing_id;
  select bidder_id, max_amount into v_leader, v_leader_max
    from public.auction_proxy_bids
   where auction_id = p_auction_id
   order by max_amount desc, reached_at asc
   limit 1;
  if v_leader is null then
    select bidder_id, amount into v_leader, v_leader_max
      from public.auction_bids
     where auction_id = p_auction_id
     order by amount desc, created_at asc
     limit 1;
  end if;

  v_winner := case
    when v_leader is not null
      and (v_auction.reserve_price is null or v_leader_max >= v_auction.reserve_price)
    then v_leader else null end;
  v_final_price := case
    when v_winner is not null then least(
      v_leader_max,
      greatest(v_auction.current_price, coalesce(v_auction.reserve_price, v_auction.current_price))
    )
    else v_auction.current_price end;

  update public.auctions
     set status = 'ended',
         ended_at = now(),
         winner_id = v_winner,
         current_price = v_final_price,
         fulfillment_status = case when v_winner is not null then 'awaiting_pickup' else 'not_applicable' end,
         fulfillment_updated_at = now(),
         updated_at = now()
   where id = p_auction_id;

  update public.listings
     set status = case when v_winner is not null then 'sold' else 'ended' end,
         sold_at = case when v_winner is not null then now() else sold_at end,
         ended_at = now(),
         updated_at = now()
   where id = v_auction.listing_id;

  if v_winner is not null then
    perform public.auction_notify(
      v_winner, 'Te nyerted az aukciót!',
      '„' || left(v_listing.title, 90) || '” záró ára: ' || v_final_price::bigint::text || ' Ft. Egyeztess az eladóval az átvételről.',
      v_listing.id, 'auction:closed:winner:' || p_auction_id::text
    );
    perform public.auction_notify(
      v_auction.seller_id, 'Az aukciód nyertessel zárult',
      '„' || left(v_listing.title, 90) || '” záró ára: ' || v_final_price::bigint::text || ' Ft. Egyeztess a nyertessel az átvételről.',
      v_listing.id, 'auction:closed:seller:' || p_auction_id::text
    );
  else
    perform public.auction_notify(
      v_auction.seller_id,
      case when v_leader is not null and v_auction.reserve_price is not null
        then 'A minimálár nem teljesült' else 'Az aukció nyertes nélkül zárult' end,
      '„' || left(v_listing.title, 90) || '” piszkozatból újraindítható.',
      v_listing.id, 'auction:closed:seller:' || p_auction_id::text
    );
  end if;

  return json_build_object(
    'success', true,
    'has_winner', v_winner is not null,
    'reserve_met', v_auction.reserve_price is null or coalesce(v_leader_max, 0) >= v_auction.reserve_price,
    'current_price', v_final_price
  );
end $$;
revoke all on function public.finalize_auction_if_expired(uuid) from public;
grant execute on function public.finalize_auction_if_expired(uuid) to anon, authenticated;

create or replace function public.auto_end_expired_auctions()
returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
  v_count integer := 0;
  v_result json;
begin
  for v_id in
    select id from public.auctions
     where status = 'active' and ends_at is not null and ends_at <= now()
     order by ends_at
     limit 500
  loop
    v_result := public.finalize_auction_if_expired(v_id);
    if coalesce((v_result ->> 'success')::boolean, false)
       and not coalesce((v_result ->> 'already_ended')::boolean, false) then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;
revoke all on function public.auto_end_expired_auctions() from public, anon, authenticated;

-- ── Anonim licittörténet és jogosultságos állapot ──────────────────────────
create or replace function public.get_auction_bids(p_auction_id uuid)
returns table (
  id uuid, amount numeric, created_at timestamptz,
  bidder_initial text, is_me boolean, is_leading boolean, is_auto boolean
)
language sql stable security definer set search_path = public as $$
  with leader as (
    select bidder_id from public.auction_proxy_bids
     where auction_id = p_auction_id
     order by max_amount desc, reached_at asc limit 1
  ), top_amount as (
    select max(amount) as amount from public.auction_bids where auction_id = p_auction_id
  )
  select b.id, b.amount, b.created_at,
         upper(left(coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.username), ''), 'Licitáló'), 1)),
         b.bidder_id = (select auth.uid()),
         b.bidder_id = (select bidder_id from leader)
           and b.amount = (select amount from top_amount),
         b.is_auto
    from public.auction_bids b
    left join public.profiles p on p.id = b.bidder_id
   where b.auction_id = p_auction_id
   order by b.amount desc, b.created_at desc
   limit 50;
$$;
revoke all on function public.get_auction_bids(uuid) from public;
grant execute on function public.get_auction_bids(uuid) to anon, authenticated;

create or replace function public.get_auction_state(p_auction_id uuid)
returns json
language plpgsql stable security definer set search_path = public as $$
declare
  v_user_id uuid := (select auth.uid());
  v_auction public.auctions%rowtype;
  v_leader uuid;
  v_my_max numeric;
  v_winner_name text;
  v_my_review public.auction_reviews%rowtype;
  v_can_see_winner boolean;
begin
  select * into v_auction from public.auctions where id = p_auction_id;
  if not found then return null; end if;
  select bidder_id into v_leader
    from public.auction_proxy_bids
   where auction_id = p_auction_id
   order by max_amount desc, reached_at asc limit 1;
  select max_amount into v_my_max
    from public.auction_proxy_bids
   where auction_id = p_auction_id and bidder_id = v_user_id;
  v_can_see_winner := v_user_id is not null and (
    v_user_id = v_auction.seller_id
    or v_user_id = v_auction.winner_id
    or public.is_admin()
  );
  if v_can_see_winner and v_auction.winner_id is not null then
    select coalesce(nullif(btrim(full_name), ''), nullif(btrim(username), ''), 'Nyertes')
      into v_winner_name from public.profiles where id = v_auction.winner_id;
  end if;
  select * into v_my_review
    from public.auction_reviews
   where auction_id = p_auction_id and reviewer_id = v_user_id;

  return json_build_object(
    'auction_id', v_auction.id,
    'my_max', v_my_max,
    'is_leading', v_user_id is not null and v_leader = v_user_id,
    'has_reserve', v_auction.reserve_price is not null,
    'reserve_met', v_auction.reserve_price is null or v_auction.current_price >= v_auction.reserve_price
      or exists (
        select 1 from public.auction_proxy_bids
         where auction_id = p_auction_id and max_amount >= v_auction.reserve_price
      ),
    'reserve_price', case when v_user_id = v_auction.seller_id or public.is_admin()
      then v_auction.reserve_price else null end,
    'fulfillment_status', v_auction.fulfillment_status,
    'winner_id', case when v_can_see_winner then v_auction.winner_id else null end,
    'winner_name', case when v_can_see_winner then v_winner_name else null end,
    'is_winner', v_user_id is not null and v_user_id = v_auction.winner_id,
    'can_review', v_auction.winner_id is not null
      and v_auction.fulfillment_status in ('handed_over', 'not_collected')
      and v_user_id in (v_auction.seller_id, v_auction.winner_id),
    'my_review', case when v_my_review.id is null then null else json_build_object(
      'score', v_my_review.score, 'comment', v_my_review.comment
    ) end
  );
end $$;
revoke all on function public.get_auction_state(uuid) from public;
grant execute on function public.get_auction_state(uuid) to anon, authenticated;

create or replace function public.admin_list_auction_winners(p_auction_ids uuid[])
returns table (
  auction_id uuid, winner_id uuid, winner_name text,
  fulfillment_status text, has_reserve boolean, reserve_met boolean
)
language sql stable security definer set search_path = public as $$
  select a.id, a.winner_id,
         coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.username), ''), null),
         a.fulfillment_status, a.has_reserve, a.reserve_met
    from public.auctions a
    left join public.profiles p on p.id = a.winner_id
   where public.is_admin()
     and a.id = any (coalesce(p_auction_ids, array[]::uuid[]))
   limit 200;
$$;
revoke all on function public.admin_list_auction_winners(uuid[]) from public, anon;
grant execute on function public.admin_list_auction_winners(uuid[]) to authenticated;

-- ── Átvételi állapot ────────────────────────────────────────────────────────
create or replace function public.set_auction_fulfillment(
  p_auction_id uuid, p_status text
) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user_id uuid := (select auth.uid());
  v_auction public.auctions%rowtype;
  v_listing public.listings%rowtype;
  v_recipient uuid;
begin
  if v_user_id is null then
    return json_build_object('success', false, 'error', 'Bejelentkezés szükséges.');
  end if;
  if p_status not in ('handed_over', 'not_collected') then
    return json_build_object('success', false, 'error', 'Érvénytelen átvételi állapot.');
  end if;
  perform set_config('piacpro.auction_rpc', '1', true);
  select * into v_auction from public.auctions where id = p_auction_id for update;
  if not found or v_auction.winner_id is null or v_auction.status not in ('ended', 'sold') then
    return json_build_object('success', false, 'error', 'Ehhez az aukcióhoz nincs nyertes.');
  end if;
  if v_user_id not in (v_auction.seller_id, v_auction.winner_id) and not public.is_admin() then
    return json_build_object('success', false, 'error', 'Csak az eladó vagy a nyertes jelölheti az átvételt.');
  end if;
  if p_status = 'not_collected' and v_user_id <> v_auction.seller_id and not public.is_admin() then
    return json_build_object('success', false, 'error', 'A nem átvételt az eladó jelölheti.');
  end if;
  if v_auction.fulfillment_status = 'handed_over' and not public.is_admin() then
    return json_build_object('success', false, 'error', 'Az átadás már rögzítve van.');
  end if;

  update public.auctions
     set fulfillment_status = p_status,
         fulfillment_updated_at = now(),
         handed_over_at = case when p_status = 'handed_over' then now() else handed_over_at end,
         not_collected_at = case when p_status = 'not_collected' then now() else not_collected_at end,
         updated_at = now()
   where id = p_auction_id;

  select * into v_listing from public.listings where id = v_auction.listing_id;
  v_recipient := case when v_user_id = v_auction.seller_id then v_auction.winner_id else v_auction.seller_id end;
  perform public.auction_notify(
    v_recipient,
    case when p_status = 'handed_over' then 'Aukciós átadás rögzítve' else 'A nyertes nem vette át' end,
    '„' || left(v_listing.title, 90) || '” állapota frissült. Most értékelhetitek egymást.',
    v_listing.id,
    'auction:fulfillment:' || p_auction_id::text || ':' || p_status || ':' || extract(epoch from now())::bigint::text
  );
  return json_build_object('success', true, 'fulfillment_status', p_status);
end $$;
revoke all on function public.set_auction_fulfillment(uuid, text) from public, anon;
grant execute on function public.set_auction_fulfillment(uuid, text) to authenticated;

-- ── Kétirányú értékelés, profilátlagba is beszámítva ───────────────────────
create or replace function public.recalc_profile_rating(p_user_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_total integer;
  v_avg numeric;
  v_positive integer;
  v_sales integer;
  v_ratio integer;
  v_rank_level integer;
  v_rank_title text;
begin
  select count(*)::integer, coalesce(avg(score), 0),
         count(*) filter (where score >= 4)::integer
    into v_total, v_avg, v_positive
    from public.listing_reviews where reviewed_id = p_user_id;
  select coalesce(total_sales, 0) into v_sales from public.profiles where id = p_user_id;
  v_ratio := case when v_total > 0 then (v_positive * 100 / v_total) else 0 end;
  if coalesce(v_sales, 0) >= 50 and v_ratio >= 90 then
    v_rank_level := 5; v_rank_title := 'PiacPro Partner';
  elsif coalesce(v_sales, 0) >= 50 then
    v_rank_level := 4; v_rank_title := 'Kiemelt Eladó';
  elsif coalesce(v_sales, 0) >= 25 then
    v_rank_level := 3; v_rank_title := 'Profi Eladó';
  elsif coalesce(v_sales, 0) >= 5 and v_total >= 5 then
    v_rank_level := 2; v_rank_title := 'Megbízható Eladó';
  else
    v_rank_level := 1; v_rank_title := 'Újonc';
  end if;
  update public.profiles
     set total_reviews = v_total,
         avg_rating = round(v_avg, 2),
         positive_ratio = v_ratio,
         rank_level = v_rank_level,
         rank_title = v_rank_title
   where id = p_user_id;
end $$;
revoke all on function public.recalc_profile_rating(uuid) from public, anon, authenticated;

create or replace function public.submit_auction_review(
  p_auction_id uuid, p_score integer, p_comment text default ''
) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user_id uuid := (select auth.uid());
  v_auction public.auctions%rowtype;
  v_reviewed uuid;
  v_existing_review uuid;
begin
  if v_user_id is null then
    return json_build_object('success', false, 'error', 'Bejelentkezés szükséges.');
  end if;
  if p_score is null or p_score < 1 or p_score > 5 then
    return json_build_object('success', false, 'error', 'Adj 1–5 közötti értékelést.');
  end if;
  select * into v_auction from public.auctions where id = p_auction_id for update;
  if not found or v_auction.winner_id is null then
    return json_build_object('success', false, 'error', 'Ehhez az aukcióhoz nincs nyertes.');
  end if;
  if v_auction.fulfillment_status not in ('handed_over', 'not_collected') then
    return json_build_object('success', false, 'error', 'Értékelni az átadás vagy a nem átvétel rögzítése után lehet.');
  end if;
  if v_user_id = v_auction.seller_id then
    v_reviewed := v_auction.winner_id;
  elsif v_user_id = v_auction.winner_id then
    v_reviewed := v_auction.seller_id;
  else
    return json_build_object('success', false, 'error', 'Csak az eladó és a nyertes értékelheti egymást.');
  end if;

  insert into public.auction_reviews (
    auction_id, listing_id, reviewer_id, reviewed_id, score, comment
  ) values (
    p_auction_id, v_auction.listing_id, v_user_id, v_reviewed,
    p_score, left(coalesce(p_comment, ''), 1000)
  )
  on conflict (auction_id, reviewer_id) do update
    set score = excluded.score,
        comment = excluded.comment,
        updated_at = now();

  select id into v_existing_review
    from public.listing_reviews
   where listing_id = v_auction.listing_id and reviewer_id = v_user_id
   order by created_at desc limit 1;
  if v_existing_review is not null then
    update public.listing_reviews
       set reviewed_id = v_reviewed,
           score = p_score,
           comment = left(coalesce(p_comment, ''), 1000),
           recommended = p_score >= 4
     where id = v_existing_review;
  else
    insert into public.listing_reviews (
      transaction_id, listing_id, reviewer_id, reviewed_id, score, comment, recommended
    ) values (
      null, v_auction.listing_id, v_user_id, v_reviewed,
      p_score, left(coalesce(p_comment, ''), 1000), p_score >= 4
    );
  end if;
  perform public.recalc_profile_rating(v_reviewed);
  return json_build_object('success', true);
end $$;
revoke all on function public.submit_auction_review(uuid, integer, text) from public, anon;
grant execute on function public.submit_auction_review(uuid, integer, text) to authenticated;

-- ── Újraindítás piszkozatból, beállítások megőrzésével ─────────────────────
create or replace function public.relist_auction(p_auction_id uuid)
returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user_id uuid := (select auth.uid());
  v_auction public.auctions%rowtype;
  v_listing public.listings%rowtype;
  v_new_listing_id uuid;
  v_new_auction_id uuid;
begin
  if v_user_id is null then
    return json_build_object('success', false, 'error', 'Bejelentkezés szükséges.');
  end if;
  perform set_config('piacpro.auction_rpc', '1', true);
  select * into v_auction from public.auctions
   where id = p_auction_id or listing_id = p_auction_id
   order by created_at desc limit 1 for update;
  if not found then
    return json_build_object('success', false, 'error', 'Az aukció nem található.');
  end if;
  if v_auction.seller_id <> v_user_id and not public.is_admin() then
    return json_build_object('success', false, 'error', 'Csak az eladó indíthatja újra az aukciót.');
  end if;
  if v_auction.status not in ('ended', 'sold', 'cancelled')
     or (v_auction.winner_id is not null and v_auction.fulfillment_status <> 'not_collected') then
    return json_build_object('success', false, 'error', 'Újraindítani nyertes nélküli vagy nem átvett aukciót lehet.');
  end if;
  select * into v_listing from public.listings where id = v_auction.listing_id;

  insert into public.listings (
    seller_id, title, description, price, category_id, condition, location,
    settlement, images, listing_type, status, moderation_status, currency,
    negotiable, delivery_options
  ) values (
    v_auction.seller_id, v_listing.title, v_listing.description,
    v_auction.starting_price, v_listing.category_id, v_listing.condition,
    v_listing.location, v_listing.settlement, v_listing.images,
    'auction', 'active', 'active', coalesce(v_listing.currency, 'HUF'),
    false, v_listing.delivery_options
  ) returning id into v_new_listing_id;

  insert into public.auctions (
    listing_id, seller_id, starting_price, current_price, reserve_price,
    min_bid_increment, duration_hours, ends_at, status, fulfillment_status
  ) values (
    v_new_listing_id, v_auction.seller_id, v_auction.starting_price,
    v_auction.starting_price, v_auction.reserve_price,
    v_auction.min_bid_increment, v_auction.duration_hours,
    now() + (v_auction.duration_hours || ' hours')::interval,
    'active', 'not_applicable'
  ) returning id into v_new_auction_id;

  return json_build_object(
    'success', true,
    'listing_id', v_new_listing_id,
    'auction_id', v_new_auction_id,
    'duration_hours', v_auction.duration_hours
  );
end $$;
revoke all on function public.relist_auction(uuid) from public, anon;
grant execute on function public.relist_auction(uuid) to authenticated;

create or replace function public.get_my_auction_bids()
returns table (
  auction_id uuid, listing_id uuid, visible_amount numeric,
  my_max numeric, is_auto boolean, created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select b.auction_id, a.listing_id, b.amount, p.max_amount, b.is_auto, b.created_at
    from public.auction_bids b
    join public.auctions a on a.id = b.auction_id
    left join public.auction_proxy_bids p
      on p.auction_id = b.auction_id and p.bidder_id = b.bidder_id
   where b.bidder_id = (select auth.uid())
   order by b.created_at desc
   limit 1000;
$$;
revoke all on function public.get_my_auction_bids() from public, anon;
grant execute on function public.get_my_auction_bids() to authenticated;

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

select
  (case when to_regclass('public.auction_proxy_bids') is not null then 1 else 0 end
 + case when to_regclass('public.auction_reviews') is not null then 1 else 0 end
 + case when to_regprocedure('public.place_bid(uuid,numeric)') is not null then 1 else 0 end
 + case when to_regprocedure('public.get_auction_state(uuid)') is not null then 1 else 0 end
 + case when to_regprocedure('public.set_auction_fulfillment(uuid,text)') is not null then 1 else 0 end
 + case when to_regprocedure('public.submit_auction_review(uuid,integer,text)') is not null then 1 else 0 end
 + case when to_regprocedure('public.relist_auction(uuid)') is not null then 1 else 0 end
 + case when to_regprocedure('public.get_my_auction_bids()') is not null then 1 else 0 end
 + case when to_regprocedure('public.get_my_auction_outcomes()') is not null then 1 else 0 end
 + case when exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'auctions'
         and column_name = 'reserve_price'
    ) then 1 else 0 end
  ) as auction_proxy_reserve;
