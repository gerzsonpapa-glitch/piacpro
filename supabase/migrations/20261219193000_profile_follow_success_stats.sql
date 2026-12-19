-- PiacPro profil csomag (2026-12-19, Vörös jóváhagyásával)
-- 1) Követés eladóra / termelőre / vállalkozásra, követők száma,
--    saját magát senki nem követheti, kikövetés.
-- 2) Új hirdetés / termék esetén értesítési outbox a követőknek
--    (hozzájárulás-ellenőrzés az enqueue_notification-ban).
-- 3) Nyilvános sikerek idővonala személyes adat nélkül.
-- 4) Saját hirdetésstatisztika valós adatból, csak tulajdonosnak.
-- Idempotens; a felület SQL előtt sem törik el.

begin;

-- ── 1) Követések ────────────────────────────────────────────────────────────
create table if not exists public.profile_follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('profile', 'producer', 'business')),
  target_id uuid not null,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, target_type, target_id),
  check (follower_id <> target_user_id)
);

alter table public.profile_follows enable row level security;

create index if not exists profile_follows_target_idx
  on public.profile_follows (target_type, target_id);
create index if not exists profile_follows_target_user_idx
  on public.profile_follows (target_user_id, target_type);

-- A követők személye nem nyilvános: csak a saját követéseid olvashatók.
drop policy if exists profile_follows_own_select on public.profile_follows;
create policy profile_follows_own_select
  on public.profile_follows for select to authenticated
  using (follower_id = auth.uid());

drop policy if exists profile_follows_own_insert on public.profile_follows;
create policy profile_follows_own_insert
  on public.profile_follows for insert to authenticated
  with check (follower_id = auth.uid() and follower_id <> target_user_id);

drop policy if exists profile_follows_own_delete on public.profile_follows;
create policy profile_follows_own_delete
  on public.profile_follows for delete to authenticated
  using (follower_id = auth.uid());

revoke all on public.profile_follows from anon, public;
revoke update on public.profile_follows from authenticated;
grant select, insert, delete on public.profile_follows to authenticated;

-- Cél létezését és tulajdonosát a szerver ellenőrzi, a kliens által
-- küldött target_user_id nem mérvadó: mindig felülírjuk a valós tulajdonossal.
create or replace function public.validate_profile_follow()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  if new.target_type = 'profile' then
    select id into v_owner from public.profiles where id = new.target_id;
  elsif new.target_type = 'producer' then
    select user_id into v_owner from public.producers where id = new.target_id;
  elsif new.target_type = 'business' then
    select owner_id into v_owner from public.local_businesses where id = new.target_id;
  end if;
  if v_owner is null then
    raise exception 'A követett profil nem található.' using errcode = '23503';
  end if;
  if v_owner = new.follower_id then
    raise exception 'Saját magadat nem követheted.' using errcode = '23514';
  end if;
  new.target_user_id := v_owner;
  return new;
end;
$$;

drop trigger if exists validate_profile_follow_trg on public.profile_follows;
create trigger validate_profile_follow_trg
  before insert on public.profile_follows
  for each row execute function public.validate_profile_follow();

-- Követők száma + saját követési állapot, személyek kiadása nélkül.
create or replace function public.get_follow_state(p_target_type text, p_target_id uuid)
returns table (follower_count bigint, is_following boolean)
language sql
stable
security definer
set search_path = public
as $$
  select
    (select count(*) from public.profile_follows
      where target_type = p_target_type and target_id = p_target_id),
    exists (
      select 1 from public.profile_follows
      where target_type = p_target_type and target_id = p_target_id
        and follower_id = auth.uid()
    );
$$;

revoke all on function public.get_follow_state(text, uuid) from public;
grant execute on function public.get_follow_state(text, uuid) to anon, authenticated;

-- ── 2) Követők értesítése új hirdetésről / termékről ───────────────────────
create or replace function public.notify_followers(
  p_target_type text,
  p_target_id uuid,
  p_title text,
  p_body text,
  p_url_path text,
  p_dedupe_key text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  follower record;
begin
  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is null then
    return;
  end if;
  for follower in
    select follower_id from public.profile_follows
    where target_type = p_target_type and target_id = p_target_id
  loop
    perform public.enqueue_notification_both(
      follower.follower_id, 'community', p_title, p_body, p_url_path, p_dedupe_key
    );
  end loop;
exception when others then
  return; -- értesítési hiba sosem törheti a közzétételt
end;
$$;
revoke all on function public.notify_followers(text, uuid, text, text, text, text)
  from public, anon, authenticated;

create or replace function public.notify_followers_on_listing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'active'
     and coalesce(new.moderation_status, 'active') <> 'pending'
     and (tg_op = 'INSERT' or old.status <> 'active') then
    perform public.notify_followers(
      'profile', new.seller_id,
      'Új hirdetés egy követett eladótól',
      left(coalesce(new.title, 'Új hirdetés'), 160),
      '/listing/' || new.id::text,
      'follow:listing:' || new.id::text
    );
  end if;
  return new;
exception when others then
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.listings') is not null then
    drop trigger if exists notify_followers_on_listing_trg on public.listings;
    create trigger notify_followers_on_listing_trg
      after insert or update of status on public.listings
      for each row execute function public.notify_followers_on_listing();
  end if;
end $$;

create or replace function public.notify_followers_on_producer_product()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(new.is_available, true) then
    perform public.notify_followers(
      'producer', new.producer_id,
      'Új termék egy követett termelőtől',
      left(coalesce(new.name, 'Új termék'), 160),
      '/producers/' || new.producer_id::text || '#termek-' || new.id::text,
      'follow:product:' || new.id::text
    );
  end if;
  return new;
exception when others then
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.producer_products') is not null then
    drop trigger if exists notify_followers_on_producer_product_trg on public.producer_products;
    create trigger notify_followers_on_producer_product_trg
      after insert on public.producer_products
      for each row execute function public.notify_followers_on_producer_product();
  end if;
end $$;

create or replace function public.notify_followers_on_business_item()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slug text;
begin
  if coalesce(new.is_available, true) then
    select slug into v_slug from public.local_businesses where id = new.business_id;
    perform public.notify_followers(
      'business', new.business_id,
      'Új szolgáltatás vagy termék egy követett vállalkozástól',
      left(coalesce(new.name, 'Új tétel'), 160),
      '/helyi-vallalkozasok/' || coalesce(v_slug, new.business_id::text),
      'follow:business-item:' || new.id::text
    );
  end if;
  return new;
exception when others then
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.local_business_items') is not null then
    drop trigger if exists notify_followers_on_business_item_trg on public.local_business_items;
    create trigger notify_followers_on_business_item_trg
      after insert on public.local_business_items
      for each row execute function public.notify_followers_on_business_item();
  end if;
end $$;

-- ── 3) Nyilvános sikerek idővonala, személyes adat nélkül ───────────────────
-- Csak kategória / csillag / nyilvános hirdetéscím megy ki.
-- Név, elérhetőség, pontos hely és a másik fél kiléte sosem.
create or replace function public.get_public_success_timeline(p_profile_id uuid)
returns table (id text, kind text, title text, detail text, at timestamptz, path text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return query
    select 'sold-' || l.id::text, 'sold', 'Sikeres eladás',
           left(l.title, 120),
           coalesce(l.sold_at, l.updated_at, l.created_at),
           '/listing/' || l.id::text
    from public.listings l
    where l.seller_id = p_profile_id and l.status = 'sold';

  if to_regclass('public.job_applications') is not null
     and to_regclass('public.jobs') is not null then
    return query execute
      'select ''job-'' || a.id::text, ''job'', ''Munkát talált'',
              coalesce(nullif(btrim(j.category), ''''), ''Állás''),
              coalesce(a.updated_at, a.created_at),
              null::text
       from public.job_applications a
       join public.jobs j on j.id = a.job_id
       where a.applicant_id = $1 and a.status = ''accepted'''
      using p_profile_id;
  end if;

  if to_regclass('public.producer_orders') is not null then
    return query execute
      'select ''order-'' || o.id::text, ''producer_order'',
              ''Termelői rendelés teljesítve'',
              ''Sikeres átadás a PiacPrón'',
              coalesce(o.delivered_at, o.updated_at, o.created_at),
              ''/producers/'' || o.producer_id::text
       from public.producer_orders o
       where o.producer_user_id = $1 and o.status = ''delivered'''
      using p_profile_id;
  end if;

  if to_regclass('public.listing_reviews') is not null then
    return query execute
      'select ''rating-'' || r.id::text, ''rating'', ''Új értékelés'',
              r.score::text || '' csillag'',
              r.created_at,
              null::text
       from public.listing_reviews r
       where r.reviewed_id = $1'
      using p_profile_id;
  end if;

  return;
end;
$$;

-- A hívó rendez és korlátoz; itt csak a jogosultság számít.
revoke all on function public.get_public_success_timeline(uuid) from public;
grant execute on function public.get_public_success_timeline(uuid) to anon, authenticated;

-- ── 4) Saját hirdetésstatisztika, csak tulajdonosnak ───────────────────────
create or replace function public.get_my_listing_stats()
returns table (
  listing_id uuid,
  title text,
  status text,
  views bigint,
  favorites bigint,
  messages bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    l.id,
    l.title,
    l.status,
    coalesce(l.views, 0)::bigint,
    (select count(*) from public.favorites f where f.listing_id = l.id),
    (select count(*)
       from public.messages m
       join public.conversations c on c.id = m.conversation_id
      where c.listing_id = l.id and m.sender_id <> l.seller_id)
  from public.listings l
  where l.seller_id = auth.uid() and l.status <> 'deleted'
  order by l.created_at desc
  limit 200;
$$;

revoke all on function public.get_my_listing_stats() from public, anon;
grant execute on function public.get_my_listing_stats() to authenticated;

commit;

select
  (case when to_regclass('public.profile_follows') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.get_follow_state(text,uuid)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.get_public_success_timeline(uuid)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.get_my_listing_stats()') is not null then 1 else 0 end)
  + (select count(*) from pg_trigger where tgname in (
      'validate_profile_follow_trg',
      'notify_followers_on_listing_trg',
      'notify_followers_on_producer_product_trg',
      'notify_followers_on_business_item_trg'
    )) as profile_follow_success_stats;
