-- PiacPro folyamat-javítócsomag (2026-12-19 audit C + mobil session/chat).
-- Csak előkészítés: élesben NEM futott le, élő teszt SQL után kell.
-- 1) Állásértékelés policy: viewed/replied állapotban is értékelhet a
--    jelentkező (a UI eddig engedte, a policy nem). Átlagba továbbra is
--    csak elfogadott jelentkező értékelése számít (recalc_job_stats).
-- 2) Pending hirdetés jóváhagyása: eladó értesítése outboxba + mentett
--    keresés/árfigyelő indítása (trigger eddig csak status/price-ra futott).
-- 3) Aukció: vezető maximumemelése nem hosszabbít; bid_count a proxy
--    akciók összege, nem a látható sorok száma.
-- 4) Fórum view_count atomi RPC (kliens read-modify-write helyett).
-- Idempotens; outbox hiányában az értesítés csendben kimarad, a jóváhagyás
-- nem törhet el értesítési hibától.

begin;

-- ── 1) Állásértékelés policy igazítása a UI-hoz ─────────────────────────────
do $$
begin
  if to_regclass('public.job_reviews') is not null
     and to_regclass('public.job_applications') is not null then
    drop policy if exists job_reviews_insert_applicant on public.job_reviews;
    create policy job_reviews_insert_applicant on public.job_reviews
      for insert to authenticated
      with check (
        reviewer_id = auth.uid()
        and exists (
          select 1 from public.job_applications a
          join public.jobs j on j.id = a.job_id
          where a.job_id = job_reviews.job_id
            and a.applicant_id = auth.uid()
            and a.status in ('applied','viewed','replied','accepted','rejected')
            and j.poster_id = employer_id
            and j.poster_id <> auth.uid()
        )
        and not coalesce((select is_banned from public.profiles where id = auth.uid()), false)
      );
  end if;
end $$;

-- ── 2) Pending jóváhagyás: eladó értesítése ──────────────────────────────────
create or replace function public.notify_listing_moderation_decision()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is null then
    return new;
  end if;
  if coalesce(old.moderation_status, 'active') = 'pending'
     and new.moderation_status in ('active', 'rejected') then
    perform public.enqueue_notification_both(
      new.seller_id, 'system',
      case when new.moderation_status = 'active'
        then 'A hirdetésed jóváhagyva, megjelent'
        else 'A hirdetésed nem került ki' end,
      left(coalesce(new.title, 'Hirdetés'), 160),
      '/listing/' || new.id::text,
      'listing_moderation:' || new.id::text || ':' || new.moderation_status
        || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;
  return new;
exception when others then
  return new; -- értesítési hiba sosem törheti a jóváhagyást
end $$;
revoke all on function public.notify_listing_moderation_decision()
  from public, anon, authenticated;

do $$
begin
  if to_regclass('public.listings') is not null then
    drop trigger if exists notify_listing_moderation_decision_trg on public.listings;
    create trigger notify_listing_moderation_decision_trg
      after update of moderation_status on public.listings
      for each row execute function public.notify_listing_moderation_decision();
    -- Régi duplikált mentettkeresés-trigger (paused/frequency-t nem nézte,
    -- jóváhagyáskor a 220000-es triggerrel együtt duplán jelezhetett).
    drop trigger if exists notify_saved_search_match_trg on public.listings;
  end if;
end $$;

-- Mentett keresés / árfigyelő: jóváhagyáskor is fusson.
create or replace function public.notify_saved_search_and_price_alert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s record; a record; v_new_active boolean; v_price_event boolean;
begin
  if new.status <> 'active' or coalesce(new.moderation_status, 'approved') = 'pending' then
    return new;
  end if;
  -- Pending -> active jóváhagyás is új megjelenés: mentett keresés és
  -- árfigyelő ilyenkor indul, nem csak státuszváltáskor.
  v_new_active := tg_op = 'INSERT'
    or old.status is distinct from 'active'
    or (coalesce(old.moderation_status, 'approved') = 'pending'
        and coalesce(new.moderation_status, 'approved') <> 'pending');
  v_price_event := tg_op = 'INSERT' or new.price is distinct from old.price;

  if v_new_active then
    for s in
      select * from public.saved_searches
      where notify and not paused and frequency <> 'off' and user_id <> new.seller_id
    loop
      if s.listing_type is not null and s.listing_type <> ''
         and not (case when s.listing_type = 'community'
           then coalesce(new.listing_type, 'regular') in ('free','swap','help','lost','event','wanted')
           else coalesce(new.listing_type, 'regular') = s.listing_type end) then
        continue;
      end if;
      if s.min_price is not null and new.price < s.min_price then continue; end if;
      if s.max_price is not null and new.price > s.max_price then continue; end if;
      if s.location is not null and s.location <> ''
         and position(lower(s.location) in lower(coalesce(new.location, '') || ' ' || coalesce(new.settlement, ''))) = 0 then
        continue;
      end if;
      -- Település-közelség szöveges egyezéssel (valós sugár-számítás külön kör).
      if s.near_settlement is not null and s.near_settlement <> ''
         and lower(coalesce(new.settlement, '')) <> lower(s.near_settlement)
         and position(lower(s.near_settlement) in lower(coalesce(new.location, ''))) = 0 then
        continue;
      end if;
      if s.category_slug is not null and s.category_slug <> '' and not exists (
        select 1 from public.categories c
        left join public.categories parent on parent.id = c.parent_id
        where c.id = new.category_id and s.category_slug in (c.slug, parent.slug)
      ) then continue; end if;
      if s.query <> '' and exists (
        select 1 from regexp_split_to_table(lower(s.query), '\s+') as word
        where word <> '' and position(word in lower(new.title || ' ' || coalesce(new.description, ''))) = 0
      ) then continue; end if;
      perform public.enqueue_notification_both_scheduled(
        s.user_id, 'saved_search', 'Új találat a mentett keresésedre',
        left(new.title, 160), '/listing/' || new.id::text,
        'saved:' || s.id::text || ':' || new.id::text, s.frequency);
      update public.saved_searches set last_notified_at = now() where id = s.id;
    end loop;
  end if;

  if v_price_event then
    for a in
      select * from public.price_alerts
      where active and frequency <> 'off' and user_id <> new.seller_id
        and new.price <= target_price
        and (listing_id = new.id or (listing_id is null and query is not null and query <> ''))
    loop
      if a.listing_id is null and exists (
        select 1 from regexp_split_to_table(lower(a.query), '\s+') as word
        where word <> '' and position(word in lower(new.title || ' ' || coalesce(new.description, ''))) = 0
      ) then continue; end if;
      perform public.enqueue_notification_both_scheduled(
        a.user_id, 'price_drop', 'Árfigyelés: ' || left(coalesce(a.title, new.title), 80),
        left(new.title, 120) || ' — ' || new.price::text || ' Ft',
        '/listing/' || new.id::text,
        'pricealert:' || a.id::text || ':' || new.id::text || ':' || new.price::text,
        a.frequency);
      update public.price_alerts
        set last_notified_at = now(), last_seen_price = new.price where id = a.id;
    end loop;
  end if;
  return new;
exception when others then
  return new; -- értesítési hiba sosem törheti a hirdetés mentését
end $$;

drop trigger if exists notify_saved_search_price_alert_trg on public.listings;
create trigger notify_saved_search_price_alert_trg
  after insert or update of status, price, moderation_status on public.listings
  for each row execute function public.notify_saved_search_and_price_alert();

-- ── 3) Aukció place_bid: hosszabbítás + bid_count ───────────────────────────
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

-- Meglévő bid_count újraszámolása proxy akciókból (ahol van proxy sor).
update public.auctions a
   set bid_count = coalesce((
     select sum(p.action_count)::integer
       from public.auction_proxy_bids p
      where p.auction_id = a.id), a.bid_count)
 where exists (select 1 from public.auction_proxy_bids p where p.auction_id = a.id);

-- ── 4) Fórum megtekintés atomi számlálás ────────────────────────────────────
create or replace function public.increment_forum_thread_views(p_thread_id uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  update public.forum_threads
     set view_count = coalesce(view_count, 0) + 1
   where id = p_thread_id
     and coalesce(status, 'active') = 'active'
  returning view_count into v_count;
  return v_count; -- null: nincs ilyen / nem aktív téma
end $$;
revoke all on function public.increment_forum_thread_views(uuid) from public;
grant execute on function public.increment_forum_thread_views(uuid) to anon, authenticated;

commit;

-- Ellenőrzés: process_fixes_20261219340000 = 5
-- (policy viewed/replied + moderációs trigger + mentettkeresés trigger
--  moderation_status-szal + place_bid proxy bid_count + fórum RPC)
select
  (case when exists (
     select 1 from pg_policies
      where schemaname = 'public' and tablename = 'job_reviews'
        and policyname = 'job_reviews_insert_applicant'
        and with_check ilike '%viewed%' and with_check ilike '%replied%')
   then 1 else 0 end)
  + (select count(*) from pg_trigger where tgname = 'notify_listing_moderation_decision_trg')
  + (case when exists (
       select 1 from pg_trigger t
        where t.tgname = 'notify_saved_search_price_alert_trg'
          and pg_get_triggerdef(t.oid) ilike '%moderation_status%')
     then 1 else 0 end)
  + (case when exists (
       select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'place_bid'
          and pg_get_functiondef(p.oid) ilike '%sum(action_count)%'
          and pg_get_functiondef(p.oid) ilike '%v_prev_leader is distinct from v_user_id%')
     then 1 else 0 end)
  + (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'increment_forum_thread_views')
  as process_fixes_20261219340000;
