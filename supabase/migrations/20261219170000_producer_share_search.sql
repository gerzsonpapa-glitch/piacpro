-- Termelő + megosztás + keresés csomag (2026-12-19)
-- Szezon/elérhetőség, átvételi infó, rendelésállapot értékeléssel,
-- állás borítókép, álláskereső fotó/borító, mentett keresés és
-- árfigyelő esemény az értesítési outboxba. Küldőt nem érint:
-- e-mail/push csak a notification-sender élesítése után megy ki,
-- hozzájárulás-ellenőrzéssel az enqueue_notification-ban.
-- Újrafuttatható.

begin;

-- ── Termelő: szezon/elérhetőség + átvételi idők/hely ────────────────────────
alter table public.producers
  add column if not exists availability_note text
    check (availability_note is null or char_length(availability_note) <= 300),
  add column if not exists pickup_info text
    check (pickup_info is null or char_length(pickup_info) <= 300);

alter table public.producer_products
  add column if not exists availability_note text
    check (availability_note is null or char_length(availability_note) <= 300);

grant select (availability_note, pickup_info) on public.producers to anon, authenticated;
grant select (availability_note) on public.producer_products to anon, authenticated;

-- ── Állás borítókép, álláskereső fotó/borító (mind opcionális) ───────────────
alter table public.jobs
  add column if not exists cover_url text
    check (cover_url is null or char_length(cover_url) <= 1000);
alter table public.job_seeker_ads
  add column if not exists photo_url text
    check (photo_url is null or char_length(photo_url) <= 1000),
  add column if not exists cover_url text
    check (cover_url is null or char_length(cover_url) <= 1000);

grant select (cover_url) on public.jobs to anon, authenticated;
grant select (photo_url, cover_url) on public.job_seeker_ads to anon, authenticated;

-- ── Termelői rendelések állapottal ──────────────────────────────────────────
create table if not exists public.producer_orders (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  producer_id uuid not null references public.producers(id) on delete cascade,
  buyer_id uuid not null references auth.users(id) on delete cascade,
  producer_user_id uuid not null references auth.users(id) on delete cascade,
  items jsonb not null default '[]'::jsonb
    check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 50),
  total numeric check (total is null or total >= 0),
  note text check (note is null or char_length(note) <= 1000),
  status text not null default 'sent'
    check (status in ('sent', 'accepted', 'delivered', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  accepted_at timestamptz,
  delivered_at timestamptz,
  rejected_at timestamptz
);

alter table public.producer_orders enable row level security;
create index if not exists producer_orders_conversation_idx
  on public.producer_orders (conversation_id, created_at desc);
create index if not exists producer_orders_buyer_idx
  on public.producer_orders (buyer_id, created_at desc);
create index if not exists producer_orders_producer_idx
  on public.producer_orders (producer_user_id, created_at desc);

drop policy if exists producer_orders_participants_select on public.producer_orders;
create policy producer_orders_participants_select
  on public.producer_orders for select to authenticated
  using (buyer_id = auth.uid() or producer_user_id = auth.uid());
revoke all on public.producer_orders from anon, public;
revoke insert, update, delete on public.producer_orders from authenticated;
grant select on public.producer_orders to authenticated;

-- Rendelés létrehozása: csak a vevő, saját beszélgetésében, valódi termelőhöz.
create or replace function public.create_producer_order(
  p_conversation_id uuid,
  p_producer_id uuid,
  p_items jsonb,
  p_total numeric default null,
  p_note text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_producer_user uuid;
  v_order_id uuid;
begin
  if auth.uid() is null then raise exception 'Bejelentkezés szükséges'; end if;
  select user_id into v_producer_user from public.producers where id = p_producer_id;
  if v_producer_user is null then raise exception 'A termelő nem található'; end if;
  if v_producer_user = auth.uid() then raise exception 'Saját magadtól nem rendelhetsz'; end if;
  if not exists (
    select 1 from public.conversations
    where id = p_conversation_id
      and ((buyer_id = auth.uid() and seller_id = v_producer_user)
        or (seller_id = auth.uid() and buyer_id = v_producer_user))
  ) then
    raise exception 'A beszélgetés nem található';
  end if;
  insert into public.producer_orders
    (conversation_id, producer_id, buyer_id, producer_user_id, items, total, note)
  values
    (p_conversation_id, p_producer_id, auth.uid(), v_producer_user,
     coalesce(p_items, '[]'::jsonb), p_total, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_order_id;
  return v_order_id;
end $$;
revoke all on function public.create_producer_order(uuid, uuid, jsonb, numeric, text) from public, anon;
grant execute on function public.create_producer_order(uuid, uuid, jsonb, numeric, text) to authenticated;

-- Állapotváltás őrzött átmenetekkel:
-- sent -> accepted/rejected (termelő), accepted -> delivered (termelő vagy vevő).
-- A készletcsökkentést továbbra is a confirm_producer_order végzi elfogadáskor.
create or replace function public.set_producer_order_status(
  p_order_id uuid,
  p_status text
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_order public.producer_orders%rowtype;
begin
  if auth.uid() is null then raise exception 'Bejelentkezés szükséges'; end if;
  select * into v_order from public.producer_orders where id = p_order_id for update;
  if not found then raise exception 'A rendelés nem található'; end if;
  if p_status in ('accepted', 'rejected') then
    if v_order.producer_user_id <> auth.uid() then
      raise exception 'Csak a termelő dönthet a rendelésről';
    end if;
    if v_order.status <> 'sent' then
      raise exception 'Ez a rendelés már nem módosítható így';
    end if;
  elsif p_status = 'delivered' then
    if auth.uid() not in (v_order.producer_user_id, v_order.buyer_id) then
      raise exception 'Csak a rendelés résztvevője jelölheti átadottnak';
    end if;
    if v_order.status <> 'accepted' then
      raise exception 'Csak elfogadott rendelés jelölhető átadottnak';
    end if;
  else
    raise exception 'Ismeretlen rendelésállapot';
  end if;
  update public.producer_orders set
    status = p_status,
    updated_at = now(),
    accepted_at = case when p_status = 'accepted' then now() else accepted_at end,
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
    rejected_at = case when p_status = 'rejected' then now() else rejected_at end
  where id = p_order_id;
  return p_status;
end $$;
revoke all on function public.set_producer_order_status(uuid, text) from public, anon;
grant execute on function public.set_producer_order_status(uuid, text) to authenticated;

-- Rendelésesemény az outboxba (küldő külön élesül, hozzájárulás az enqueue-ban).
create or replace function public.notify_on_producer_order()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  recipient uuid;
  v_title text;
  v_body text;
begin
  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    recipient := new.producer_user_id;
    v_title := 'Új rendelés érkezett';
    v_body := 'Új termelői rendelésed érkezett a PiacPrón. Nézd meg az üzenetek között.';
  elsif new.status is distinct from old.status then
    recipient := case when new.status = 'delivered' and auth.uid() = new.buyer_id
                      then new.producer_user_id else new.buyer_id end;
    v_title := case new.status
      when 'accepted' then 'Rendelésedet elfogadták'
      when 'delivered' then 'Rendelés átadva'
      when 'rejected' then 'Rendelésedet nem tudták vállalni'
      else 'Rendelés állapota változott' end;
    v_body := case new.status
      when 'accepted' then 'A termelő elfogadta a rendelésedet. Az átvétel részleteit üzenetben egyeztethetitek.'
      when 'delivered' then 'A rendelés átadottnak van jelölve. Értékeld a termelőt az üzenetek között!'
      when 'rejected' then 'A termelő most nem tudja vállalni a rendelést. Írj neki üzenetet a részletekért.'
      else 'A rendelésed állapota megváltozott a PiacPrón.' end;
  else
    return new;
  end if;
  if recipient is null or recipient = auth.uid() then return new; end if;
  perform public.enqueue_notification_both(
    recipient, 'order', v_title, v_body,
    '/chat/' || new.conversation_id::text,
    'producer_order:' || new.id::text || ':' || new.status
  );
  return new;
exception when others then
  return new; -- értesítési hiba sosem törheti a rendelést
end $$;

drop trigger if exists notify_on_producer_order_trg on public.producer_orders;
create trigger notify_on_producer_order_trg
  after insert or update of status on public.producer_orders
  for each row execute function public.notify_on_producer_order();

-- ── Termelő értékelése átadott rendelés után ────────────────────────────────
create table if not exists public.producer_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.producer_orders(id) on delete cascade,
  producer_id uuid not null references public.producers(id) on delete cascade,
  reviewer_id uuid not null references auth.users(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 1000),
  created_at timestamptz not null default now()
);
alter table public.producer_reviews enable row level security;
create index if not exists producer_reviews_producer_idx
  on public.producer_reviews (producer_id, created_at desc);
drop policy if exists producer_reviews_public_select on public.producer_reviews;
create policy producer_reviews_public_select
  on public.producer_reviews for select to anon, authenticated using (true);
revoke insert, update, delete on public.producer_reviews from anon, authenticated;
grant select on public.producer_reviews to anon, authenticated;

create or replace function public.submit_producer_review(
  p_order_id uuid,
  p_rating integer,
  p_comment text default ''
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_order public.producer_orders%rowtype;
  v_review_id uuid;
begin
  if auth.uid() is null then raise exception 'Bejelentkezés szükséges'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'Az értékelés 1 és 5 csillag között lehet';
  end if;
  select * into v_order from public.producer_orders where id = p_order_id;
  if not found then raise exception 'A rendelés nem található'; end if;
  if v_order.buyer_id <> auth.uid() then
    raise exception 'Csak a vevő értékelheti a termelőt';
  end if;
  if v_order.status <> 'delivered' then
    raise exception 'Értékelni átadott rendelés után lehet';
  end if;
  insert into public.producer_reviews (order_id, producer_id, reviewer_id, rating, comment)
  values (p_order_id, v_order.producer_id, auth.uid(), p_rating,
          left(btrim(coalesce(p_comment, '')), 1000))
  on conflict (order_id) do update
    set rating = excluded.rating, comment = excluded.comment
  returning id into v_review_id;
  update public.producers set
    avg_rating = coalesce((select avg(rating) from public.producer_reviews
                           where producer_id = v_order.producer_id), 0),
    review_count = (select count(*) from public.producer_reviews
                    where producer_id = v_order.producer_id)
  where id = v_order.producer_id;
  return v_review_id;
end $$;
revoke all on function public.submit_producer_review(uuid, integer, text) from public, anon;
grant execute on function public.submit_producer_review(uuid, integer, text) to authenticated;

-- ── Mentett keresés: új találat az outboxba ─────────────────────────────────
create or replace function public.fold_hu(value text)
returns text language sql immutable as $$
  select translate(lower(coalesce(value, '')),
    'áéíóöőúüű', 'aeiooouuu')
$$;

create or replace function public.notify_saved_search_match()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  saved record;
  v_category_slug text;
begin
  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is null then
    return new;
  end if;
  if new.status <> 'active' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'active'
     and coalesce(old.moderation_status, 'active') = coalesce(new.moderation_status, 'active') then
    return new; -- csak új vagy most aktiválódó hirdetésre jelezzünk
  end if;
  if coalesce(new.moderation_status, 'active') <> 'active' then return new; end if;
  select slug into v_category_slug from public.categories where id = new.category_id;
  for saved in
    select * from public.saved_searches
    where notify = true and user_id <> new.seller_id
  loop
    if saved.query <> ''
       and public.fold_hu(new.title || ' ' || coalesce(new.description, ''))
           not like '%' || public.fold_hu(saved.query) || '%' then
      continue;
    end if;
    if saved.category_slug is not null and saved.category_slug <> ''
       and coalesce(v_category_slug, '') <> saved.category_slug then
      continue;
    end if;
    if saved.location is not null and saved.location <> ''
       and public.fold_hu(coalesce(new.location, '') || ' ' || coalesce(new.settlement, ''))
           not like '%' || public.fold_hu(saved.location) || '%' then
      continue;
    end if;
    if saved.near_settlement is not null and saved.near_settlement <> ''
       and public.fold_hu(coalesce(new.settlement, '') || ' ' || coalesce(new.location, ''))
           not like '%' || public.fold_hu(saved.near_settlement) || '%' then
      continue;
    end if;
    if saved.min_price is not null and coalesce(new.price, 0) < saved.min_price then continue; end if;
    if saved.max_price is not null and coalesce(new.price, 0) > saved.max_price then continue; end if;
    if saved.listing_type is not null and saved.listing_type <> ''
       and saved.listing_type <> 'community'
       and coalesce(new.listing_type, 'regular') <> saved.listing_type then
      continue;
    end if;
    perform public.enqueue_notification_both(
      saved.user_id, 'saved_search',
      'Új találat a mentett keresésedre',
      left(coalesce(new.title, 'Új hirdetés'), 120)
        || case when new.price is not null then ' – ' || new.price::text || ' Ft' else '' end,
      '/listing/' || new.id::text,
      'saved_search:' || saved.id::text || ':' || new.id::text
    );
    update public.saved_searches set last_notified_at = now() where id = saved.id;
  end loop;
  return new;
exception when others then
  return new;
end $$;

do $$
begin
  if to_regclass('public.listings') is not null
     and to_regclass('public.saved_searches') is not null then
    drop trigger if exists notify_saved_search_match_trg on public.listings;
    create trigger notify_saved_search_match_trg
      after insert or update of status, moderation_status on public.listings
      for each row execute function public.notify_saved_search_match();
  end if;
end $$;

-- ── Árfigyelő: célár elérése az outboxba (kedvencek mellé) ──────────────────
create or replace function public.notify_on_price_drop()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  fav record;
  alert record;
begin
  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is null then
    return new;
  end if;
  if new.price is null or old.price is null or new.price >= old.price then
    return new;
  end if;
  for fav in
    select user_id from public.favorites where listing_id = new.id
  loop
    if fav.user_id <> new.seller_id then
      perform public.enqueue_notification_both(
        fav.user_id, 'price_drop',
        'Árcsökkenés: ' || left(coalesce(new.title, 'hirdetés'), 80),
        'Új ár: ' || new.price::text || ' Ft (volt: ' || old.price::text || ' Ft)',
        '/listing/' || new.id::text,
        'price:' || new.id::text || ':' || new.price::text
      );
    end if;
  end loop;
  if to_regclass('public.price_alerts') is not null then
    for alert in
      select * from public.price_alerts
      where active = true
        and user_id <> new.seller_id
        and new.price <= target_price
        and old.price > target_price
        and (
          listing_id = new.id
          or (listing_id is null and query is not null
              and public.fold_hu(new.title || ' ' || coalesce(new.description, ''))
                  like '%' || public.fold_hu(query) || '%')
        )
    loop
      perform public.enqueue_notification_both(
        alert.user_id, 'price_drop',
        'Elérte a céláradat: ' || left(coalesce(new.title, 'hirdetés'), 80),
        'Új ár: ' || new.price::text || ' Ft (célár: ' || alert.target_price::text || ' Ft)',
        '/listing/' || new.id::text,
        'price_alert:' || alert.id::text || ':' || new.id::text || ':' || new.price::text
      );
      update public.price_alerts
        set last_notified_at = now(), last_seen_price = new.price
        where id = alert.id;
    end loop;
  end if;
  return new;
exception when others then
  return new;
end $$;

do $$
begin
  if to_regclass('public.listings') is not null
     and to_regclass('public.favorites') is not null then
    drop trigger if exists notify_on_price_drop_trg on public.listings;
    create trigger notify_on_price_drop_trg
      after update of price on public.listings
      for each row execute function public.notify_on_price_drop();
  end if;
end $$;

commit;

select
  (select count(*) from information_schema.columns
   where table_schema = 'public'
     and ((table_name = 'producers' and column_name in ('availability_note', 'pickup_info'))
       or (table_name = 'producer_products' and column_name = 'availability_note')
       or (table_name = 'jobs' and column_name = 'cover_url')
       or (table_name = 'job_seeker_ads' and column_name in ('photo_url', 'cover_url'))))
  + (select count(*) from pg_trigger
     where tgname in ('notify_on_producer_order_trg',
                      'notify_saved_search_match_trg',
                      'notify_on_price_drop_trg'))
  + (select count(*) from pg_class
     where relname in ('producer_orders', 'producer_reviews')
       and relnamespace = 'public'::regnamespace)
  as producer_share_search;
-- Várt eredmény: producer_share_search = 11
