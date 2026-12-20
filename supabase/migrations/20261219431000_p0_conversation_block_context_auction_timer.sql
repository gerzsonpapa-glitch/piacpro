-- PiacPro P0 (2026-12-19): open_conversation blokk/kontextus-őr +
-- aukció időzítő-szemantika. Idempotens, adatot nem töröl.
-- Futtatás csak külön jóváhagyással, a frontenddel együtt élesítendő.
--
-- 1) open_conversation_with_message SECURITY DEFINER, tehát megkerüli az
--    RLS-t: a blokkolást és a kontextus tulajdonosát eddig nem ellenőrizte.
--    Blokkolt fél így is tudott új szálat nyitni, és tetszőleges
--    context_key / idegen listing_id / shop_product_id csatolható volt
--    bármely eladóhoz (pl. job:<id> hamis állásjelentkezés, CV-csatolás
--    jogosultság hamisítása). Most: blokk mindkét irányban tilt, a
--    kontextus tulajdonosának egyeznie kell p_seller_id-val, új szál csak
--    aktív kontextusra nyílik (meglévő szálon státuszváltás után is lehet
--    írni), ismeretlen kontextusformátum elutasítva.
-- 2) Aukció: az időzítő az első licittel indul. El nem indult időzítőnél
--    az ends_at helykitöltő, nem lejárat: place_bid nem utasíthatja el,
--    finalize/auto_end nem zárhatja le. (A lista Lezárult füle ugyanezt a
--    szemantikát használja a frontendben.)

begin;

alter table public.conversations
  add column if not exists context_key text,
  add column if not exists shop_product_id uuid;
alter table public.producers
  add column if not exists is_active boolean not null default true;
alter table public.local_businesses
  add column if not exists is_approved boolean not null default true;
alter table public.listings
  add column if not exists moderation_status text not null default 'active';
alter table public.jobs
  add column if not exists moderation_status text not null default 'active';
alter table public.job_seeker_ads
  add column if not exists moderation_status text not null default 'active';
alter table public.profiles
  add column if not exists is_banned boolean not null default false;
alter table public.messages
  add column if not exists is_read boolean not null default false;

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from anon, public;

create or replace function public.is_blocked_between(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;
revoke all on function public.is_blocked_between(uuid, uuid) from public, anon;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated;

create or replace function public.open_conversation_with_message(
  p_seller_id uuid,
  p_message text,
  p_listing_id uuid default null,
  p_shop_product_id uuid default null,
  p_context_key text default null
)
returns json
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_buyer_id uuid := (select auth.uid());
  v_conv_id uuid;
  v_trimmed text := trim(coalesce(p_message, ''));
  v_context text := nullif(trim(coalesce(p_context_key, '')), '');
  v_owner uuid;
  v_context_active boolean := false;
  v_kind text;
  v_target uuid;
  v_match text[];
  v_uuid_re text := '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})';
begin
  if v_buyer_id is null then
    return json_build_object('success', false, 'error', 'Bejelentkezés szükséges.');
  end if;
  if p_seller_id is null or v_buyer_id = p_seller_id then
    return json_build_object('success', false, 'error', 'Saját magaddal nem indíthatsz beszélgetést.');
  end if;
  if char_length(v_trimmed) < 1 or char_length(v_trimmed) > 2000 then
    return json_build_object('success', false, 'error', 'Az üzenet 1–2000 karakter lehet.');
  end if;
  if exists (select 1 from public.profiles where id = v_buyer_id and is_banned is true) then
    return json_build_object('success', false, 'error', 'Fiókod le van tiltva.');
  end if;
  if not exists (select 1 from public.profiles where id = p_seller_id and coalesce(is_banned, false) = false) then
    return json_build_object('success', false, 'error', 'A címzett profilja nem található.');
  end if;
  -- Blokk mindkét irányban tilt, meglévő szálon is. Az üzenet nem árulja
  -- el, melyik fél blokkolt.
  if public.is_blocked_between(v_buyer_id, p_seller_id) then
    return json_build_object('success', false, 'error', 'Ennek a felhasználónak nem küldhetsz üzenetet.');
  end if;

  -- Kontextus: pontosan egyféle, tulajdonosa kötelezően a címzett.
  if p_listing_id is not null and (p_shop_product_id is not null or v_context is not null) then
    return json_build_object('success', false, 'error', 'Érvénytelen beszélgetési kontextus.');
  end if;
  if p_shop_product_id is not null
     and v_context is not null
     and v_context <> 'shop_product:' || p_shop_product_id::text then
    return json_build_object('success', false, 'error', 'Érvénytelen beszélgetési kontextus.');
  end if;

  if p_listing_id is not null then
    select seller_id,
           (status = 'active' and coalesce(moderation_status, 'active') = 'active')
      into v_owner, v_context_active
      from public.listings where id = p_listing_id;
  elsif p_shop_product_id is not null then
    v_context := 'shop_product:' || p_shop_product_id::text;
    select s.owner_id, (coalesce(sp.is_active, true) and coalesce(s.is_active, true))
      into v_owner, v_context_active
      from public.shop_products sp
      join public.shops s on s.id = sp.shop_id
     where sp.id = p_shop_product_id;
  elsif v_context is null or v_context = 'general:profile' then
    v_owner := p_seller_id;
    v_context_active := true;
  else
    v_match := regexp_match(v_context, '^(shop|producer|job|seeker):' || v_uuid_re || '$');
    if v_match is not null then
      v_kind := v_match[1];
      v_target := v_match[2]::uuid;
    else
      v_match := regexp_match(v_context,
        '^general:(business_contact|business_quote|producer_contact):' || v_uuid_re || '$');
      if v_match is null then
        return json_build_object('success', false, 'error', 'Érvénytelen beszélgetési kontextus.');
      end if;
      v_kind := v_match[1];
      v_target := v_match[2]::uuid;
    end if;
    if v_kind = 'shop' then
      select owner_id, coalesce(is_active, true) into v_owner, v_context_active
        from public.shops where id = v_target;
    elsif v_kind in ('producer', 'producer_contact') then
      select user_id, coalesce(is_active, true) into v_owner, v_context_active
        from public.producers where id = v_target;
    elsif v_kind = 'job' then
      select poster_id,
             (status = 'active' and coalesce(moderation_status, 'active') = 'active'
              and (expires_at is null or expires_at > now()))
        into v_owner, v_context_active
        from public.jobs where id = v_target;
    elsif v_kind = 'seeker' then
      select user_id,
             (status = 'active' and coalesce(moderation_status, 'active') = 'active'
              and (expires_at is null or expires_at > now()))
        into v_owner, v_context_active
        from public.job_seeker_ads where id = v_target;
    elsif v_kind in ('business_contact', 'business_quote') then
      select owner_id, (coalesce(is_active, true) and coalesce(is_approved, true))
        into v_owner, v_context_active
        from public.local_businesses where id = v_target;
    end if;
  end if;

  if v_owner is null or v_owner <> p_seller_id then
    return json_build_object('success', false, 'error', 'Érvénytelen beszélgetési kontextus.');
  end if;

  -- Meglévő szál pontos kontextussal; státuszváltás után is folytatható.
  if p_listing_id is not null then
    select id into v_conv_id from public.conversations
     where buyer_id = v_buyer_id and seller_id = p_seller_id
       and listing_id = p_listing_id
     order by created_at asc limit 1;
  elsif p_shop_product_id is not null then
    select id into v_conv_id from public.conversations
     where buyer_id = v_buyer_id and seller_id = p_seller_id
       and shop_product_id = p_shop_product_id
     order by created_at asc limit 1;
  elsif v_context is not null then
    select id into v_conv_id from public.conversations
     where buyer_id = v_buyer_id and seller_id = p_seller_id
       and context_key = v_context
     order by created_at asc limit 1;
  else
    select id into v_conv_id from public.conversations
     where buyer_id = v_buyer_id and seller_id = p_seller_id
       and listing_id is null and shop_product_id is null and context_key is null
     order by created_at asc limit 1;
  end if;

  if v_conv_id is null then
    if not coalesce(v_context_active, false) then
      return json_build_object('success', false,
        'error', 'A beszélgetés tárgya már nem aktív, új üzenet nem indítható róla.');
    end if;
    begin
      insert into public.conversations
        (buyer_id, seller_id, listing_id, shop_product_id, context_key, last_message_at)
      values
        (v_buyer_id, p_seller_id, p_listing_id, p_shop_product_id, v_context, now())
      returning id into v_conv_id;
    exception when unique_violation then
      -- Párhuzamos létrehozás: a közben létrejött szálat használjuk.
      select id into v_conv_id from public.conversations
       where buyer_id = v_buyer_id and seller_id = p_seller_id
         and listing_id is not distinct from p_listing_id
         and shop_product_id is not distinct from p_shop_product_id
         and context_key is not distinct from v_context
       order by created_at asc limit 1;
      if v_conv_id is null then raise; end if;
    end;
  end if;

  insert into public.messages (conversation_id, sender_id, content, is_read)
  values (v_conv_id, v_buyer_id, v_trimmed, false);

  update public.conversations set last_message_at = now() where id = v_conv_id;

  return json_build_object('success', true, 'conversation_id', v_conv_id);
exception when others then
  -- Nincs SQLERRM-kiszivárogtatás és nincs kliens-oldali direkt fallback
  -- (az megkerülné a fenti blokk/kontextus-őrt): fail-closed.
  return json_build_object('success', false,
    'error', 'A beszélgetés megnyitása sikertelen. Próbáld újra.');
end;
$$;

revoke all on function public.open_conversation_with_message(uuid, text, uuid, uuid, text)
  from public, anon;
grant execute on function public.open_conversation_with_message(uuid, text, uuid, uuid, text)
  to authenticated;


-- ── Aukció időzítő-szemantika (place_bid / finalize / auto_end) ──────
-- A függvénytörzsek a legutóbbi definíciók (20261219340000 place_bid,
-- 20261219240000 finalize/auto_end), csak a lejárat-ellenőrzés változott.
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
  -- El nem indult időzítőnél az ends_at helykitöltő, nem lejárat.
  if v_auction.timer_started and v_auction.ends_at <= now() then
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

  -- Vezető saját maximumemelése nem hosszabbít: nincs új kihívó, akinek
  -- válaszidőt kellene adni, és a látható ár sem feltétlenül változik.
  v_new_ends_at := case
    when not v_auction.timer_started
      then now() + (v_auction.duration_hours || ' hours')::interval
    when v_prev_leader is distinct from v_user_id
      and v_auction.ends_at - now() <= interval '2 minutes'
      and coalesce(v_auction.extension_count, 0) < 30
      then v_auction.ends_at + interval '2 minutes'
    else v_auction.ends_at
  end;
  v_extension_count := coalesce(v_auction.extension_count, 0) + case
    when v_auction.timer_started
      and v_prev_leader is distinct from v_user_id
      and v_auction.ends_at - now() <= interval '2 minutes'
      and coalesce(v_auction.extension_count, 0) < 30 then 1 else 0 end;

  update public.auctions
     set current_price = v_new_price,
         -- bid_count = proxy licitakciók összege. A látható sorok száma
         -- alulszámolta a maximumemeléseket (áremelkedés nélkül nem
         -- készül látható sor), a triggeres +1-et ez felülírja.
         bid_count = (select coalesce(sum(action_count), 0)::integer
                        from public.auction_proxy_bids
                       where auction_id = p_auction_id),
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
  -- El nem indult időzítő nem jár le: nincs mit lezárni.
  if not coalesce(v_auction.timer_started, false) or v_auction.ends_at is null or v_auction.ends_at > now() then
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
     where status = 'active' and timer_started = true and ends_at is not null and ends_at <= now()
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

notify pgrst, 'reload schema';
commit;

-- Ellenőrzés: várt eredmény p0_conversation_auction = 5
select
  (case when pg_get_functiondef('public.open_conversation_with_message(uuid,text,uuid,uuid,text)'::regprocedure)
        like '%is_blocked_between(v_buyer_id, p_seller_id)%' then 1 else 0 end)
+ (case when pg_get_functiondef('public.open_conversation_with_message(uuid,text,uuid,uuid,text)'::regprocedure)
        like '%v_owner <> p_seller_id%' then 1 else 0 end)
+ (case when pg_get_functiondef('public.place_bid(uuid,numeric)'::regprocedure)
        like '%v_auction.timer_started and v_auction.ends_at <= now()%' then 1 else 0 end)
+ (case when pg_get_functiondef('public.finalize_auction_if_expired(uuid)'::regprocedure)
        like '%not coalesce(v_auction.timer_started, false)%' then 1 else 0 end)
+ (case when pg_get_functiondef('public.auto_end_expired_auctions()'::regprocedure)
        like '%timer_started = true and ends_at is not null%' then 1 else 0 end)
as p0_conversation_auction;
