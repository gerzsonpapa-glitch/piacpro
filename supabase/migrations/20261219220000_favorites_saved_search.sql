-- Kedvenc mappák, mentett keresés szüneteltetés/gyakoriság,
-- árfigyelő gyakoriság, outbox események azonnal vagy napi összefoglalóba.
-- Hozzájárulás nélkül enqueue_notification nem állít sorba semmit.
begin;

create table if not exists public.favorite_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists favorite_folders_user_name_uidx
  on public.favorite_folders (user_id, lower(btrim(name)));
alter table public.favorite_folders enable row level security;
drop policy if exists favorite_folders_own on public.favorite_folders;
create policy favorite_folders_own on public.favorite_folders
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.favorite_folders from anon;
grant select, insert, update, delete on public.favorite_folders to authenticated;

-- Alap mappa: folder_id null = „Általános”. Mappa törlésekor ide kerül vissza.
alter table public.favorites
  add column if not exists folder_id uuid references public.favorite_folders(id) on delete set null;
create index if not exists favorites_user_folder_idx on public.favorites (user_id, folder_id);
drop policy if exists piacpro_favorites_update on public.favorites;
create policy piacpro_favorites_update on public.favorites
  for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (folder_id is null or exists (
      select 1 from public.favorite_folders f where f.id = folder_id and f.user_id = auth.uid()
    ))
  );
grant update on public.favorites to authenticated;

alter table public.saved_searches
  add column if not exists paused boolean not null default false,
  add column if not exists frequency text not null default 'immediate'
    check (frequency in ('immediate', 'daily', 'off'));
alter table public.price_alerts
  add column if not exists frequency text not null default 'immediate'
    check (frequency in ('immediate', 'daily', 'off'));

-- Napi összefoglaló: másnap 08:00 Europe/Budapest, digest_group payloadban,
-- hogy a küldő egy e-mailbe/pushba tudja összevonni az aznapi eseményeket.
create or replace function public.notification_scheduled_for(p_frequency text)
returns timestamptz language sql stable as $$
  select case when p_frequency = 'daily'
    then ((date_trunc('day', now() at time zone 'Europe/Budapest') + interval '1 day 8 hours')
      at time zone 'Europe/Budapest')
    else now() end
$$;

create or replace function public.enqueue_notification_both_scheduled(
  p_user_id uuid, p_kind text, p_title text, p_body text,
  p_url_path text, p_dedupe_key text, p_frequency text
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_when timestamptz := public.notification_scheduled_for(p_frequency);
  v_payload jsonb := jsonb_build_object(
    'frequency', p_frequency,
    'digest_group', case when p_frequency = 'daily'
      then 'daily:' || to_char(v_when at time zone 'Europe/Budapest', 'YYYY-MM-DD') else null end
  );
begin
  if p_frequency = 'off' then return; end if;
  perform public.enqueue_notification(p_user_id, 'email', p_kind, p_title, p_body,
    p_url_path, p_dedupe_key, v_payload, v_when);
  perform public.enqueue_notification(p_user_id, 'push', p_kind, p_title, p_body,
    p_url_path, p_dedupe_key, v_payload, v_when);
end $$;
revoke all on function public.enqueue_notification_both_scheduled(uuid, text, text, text, text, text, text)
  from public, anon, authenticated;

create or replace function public.notify_saved_search_and_price_alert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s record; a record; v_new_active boolean; v_price_event boolean;
begin
  if new.status <> 'active' or coalesce(new.moderation_status, 'approved') = 'pending' then
    return new;
  end if;
  v_new_active := tg_op = 'INSERT' or old.status is distinct from 'active';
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
  after insert or update of status, price on public.listings
  for each row execute function public.notify_saved_search_and_price_alert();

commit;

select
  (case when to_regclass('public.favorite_folders') is not null then 1 else 0 end)
  + (select count(*) from information_schema.columns
     where table_schema = 'public' and (
       (table_name = 'favorites' and column_name = 'folder_id')
       or (table_name = 'saved_searches' and column_name in ('paused', 'frequency'))
       or (table_name = 'price_alerts' and column_name = 'frequency')))
  + (select count(*) from pg_trigger where tgname = 'notify_saved_search_price_alert_trg')
  + (select count(*) from pg_proc where proname in (
      'enqueue_notification_both_scheduled', 'notification_scheduled_for'))
  as favorites_saved_search;
