-- PiacPro közösség csomag: főoldali blokk adatai, egygombos sikerzárás,
-- esemény dátum/hely + Ott leszek, elveszett-talált közeli értesítés,
-- sürgős segítség moderálással és visszaélés-korláttal.
-- Értesítés csak outboxba kerül; küldő/secretek külön körben kapcsolódnak.

begin;

alter table public.listings
  add column if not exists community_resolution text,
  add column if not exists community_resolved_at timestamptz,
  add column if not exists event_starts_at timestamptz,
  add column if not exists event_ends_at timestamptz,
  add column if not exists event_place text,
  add column if not exists help_urgency_requested boolean not null default false,
  add column if not exists help_urgency_status text not null default 'none',
  add column if not exists help_urgency_requested_at timestamptz;

alter table public.listings drop constraint if exists listings_community_resolution_check;
alter table public.listings add constraint listings_community_resolution_check
  check (community_resolution is null or community_resolution in ('taken','swapped','found','resolved','completed'));
alter table public.listings drop constraint if exists listings_help_urgency_status_check;
alter table public.listings add constraint listings_help_urgency_status_check
  check (help_urgency_status in ('none','pending','approved','rejected'));
alter table public.listings drop constraint if exists listings_event_fields_check;
alter table public.listings add constraint listings_event_fields_check check (
  (listing_type = 'event' and event_starts_at is not null
    and (event_ends_at is null or (event_ends_at > event_starts_at
      and event_ends_at <= event_starts_at + interval '31 days')))
  or (listing_type <> 'event' and event_starts_at is null and event_ends_at is null and event_place is null)
  or (listing_type = 'event' and event_starts_at is null)
);
alter table public.listings drop constraint if exists listings_event_place_check;
alter table public.listings add constraint listings_event_place_check
  check (event_place is null or char_length(event_place) <= 160);

grant select (
  community_resolution, community_resolved_at, event_starts_at, event_ends_at,
  event_place, help_urgency_requested, help_urgency_status, help_urgency_requested_at
) on table public.listings to anon, authenticated;

create index if not exists listings_community_home_idx
  on public.listings (listing_type, status, moderation_status, created_at desc)
  where listing_type in ('free','swap','help','lost','event','wanted');
create index if not exists listings_help_urgency_pending_idx
  on public.listings (created_at desc)
  where listing_type = 'help' and help_urgency_status = 'pending';

-- Településközpontok a közeli elveszett-talált értesítéshez (nem személyes adat).
create table if not exists public.piacpro_settlement_coords (
  settlement text primary key,
  lat double precision not null,
  lng double precision not null
);
alter table public.piacpro_settlement_coords enable row level security;
revoke all on public.piacpro_settlement_coords from public, anon, authenticated;
insert into public.piacpro_settlement_coords (settlement, lat, lng) values
  ('Esztergom', 47.7856, 18.7403),
  ('Dorog', 47.7194, 18.7317),
  ('Kesztölc', 47.7120, 18.7969),
  ('Tokod', 47.7253, 18.6889),
  ('Tokodaltáró', 47.7056, 18.7000),
  ('Tát', 47.7333, 18.6500),
  ('Nyergesújfalu', 47.7667, 18.5500),
  ('Lábatlan', 47.7500, 18.5000),
  ('Süttő', 47.7500, 18.4500),
  ('Bajót', 47.7333, 18.6000),
  ('Nagysáp', 47.6833, 18.5667),
  ('Bajna', 47.6500, 18.5667),
  ('Epöl', 47.6833, 18.6667),
  ('Máriahalom', 47.6667, 18.7000),
  ('Úny', 47.6333, 18.6833),
  ('Dág', 47.6500, 18.7333),
  ('Csolnok', 47.6833, 18.7500),
  ('Annavölgy', 47.7000, 18.7333),
  ('Sárisáp', 47.6833, 18.7833),
  ('Piliscsév', 47.6833, 18.8333),
  ('Leányvár', 47.6833, 18.8000),
  ('Pilismarót', 47.7667, 18.8667),
  ('Dömös', 47.7667, 18.9167),
  ('Visegrád', 47.7833, 18.9667),
  ('Pilisszentlélek', 47.7167, 18.8500),
  ('Budapest', 47.4979, 19.0402),
  ('Tatabánya', 47.5692, 18.4048),
  ('Komárom', 47.7390, 18.1220),
  ('Győr', 47.6875, 17.6504),
  ('Székesfehérvár', 47.1860, 18.4221),
  ('Veszprém', 47.0930, 17.9110),
  ('Pécs', 46.0727, 18.2323),
  ('Szeged', 46.2530, 20.1414),
  ('Debrecen', 47.5316, 21.6273),
  ('Miskolc', 48.1035, 20.7784)
on conflict (settlement) do update set lat = excluded.lat, lng = excluded.lng;

create table if not exists public.event_attendees (
  listing_id uuid not null references public.listings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (listing_id, user_id)
);
alter table public.event_attendees enable row level security;
revoke all on public.event_attendees from public, anon, authenticated;
create index if not exists event_attendees_listing_idx on public.event_attendees (listing_id);

-- ── Írásőrző: típushoz kötött mezők, sürgősség és zárás védelme ─────────────
create or replace function public.guard_community_listing_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := (select auth.uid());
  v_moderator boolean := coalesce(public.is_moderator(), false);
  v_rpc boolean := coalesce(current_setting('piacpro.community_rpc', true), '') = '1';
  v_recent integer;
begin
  if new.listing_type <> 'event' then
    new.event_starts_at := null; new.event_ends_at := null; new.event_place := null;
  elsif tg_op = 'INSERT' and new.event_starts_at is null then
    raise exception 'Add meg az esemény kezdési időpontját.';
  elsif tg_op = 'INSERT' and new.event_starts_at < now() - interval '1 hour' then
    raise exception 'Az esemény kezdése nem lehet a múltban.';
  end if;
  if new.event_place is not null then
    new.event_place := nullif(btrim(new.event_place), '');
  end if;

  if new.listing_type <> 'help' then
    new.help_urgency_requested := false;
    new.help_urgency_status := 'none';
    new.help_urgency_requested_at := null;
  elsif new.help_urgency_requested then
    if tg_op = 'INSERT' or coalesce(old.help_urgency_requested, false) = false then
      select count(*) into v_recent
        from public.listings
       where seller_id = new.seller_id
         and id <> new.id
         and help_urgency_requested_at >= now() - interval '7 days';
      if v_recent >= 1 and not v_moderator then
        raise exception 'Sürgős segítség jelölés hetente legfeljebb egyszer kérhető.';
      end if;
      new.help_urgency_requested_at := now();
      if not v_moderator and not v_rpc then
        new.help_urgency_status := 'pending';
      end if;
    elsif not v_moderator and not v_rpc
          and new.help_urgency_status is distinct from old.help_urgency_status then
      -- Felhasználó saját sürgősségét nem hagyhatja jóvá és nem állíthatja vissza.
      new.help_urgency_status := old.help_urgency_status;
    end if;
  else
    new.help_urgency_status := 'none';
    if tg_op = 'UPDATE' and coalesce(old.help_urgency_requested, false) then
      new.help_urgency_requested_at := old.help_urgency_requested_at;
    end if;
  end if;

  if v_uid is not null and not v_moderator and not v_rpc then
    if tg_op = 'INSERT' and (new.community_resolution is not null or new.community_resolved_at is not null) then
      raise exception 'Közösségi hirdetés csak közzététel után zárható le.';
    end if;
    if tg_op = 'UPDATE' and (
      new.community_resolution is distinct from old.community_resolution
      or new.community_resolved_at is distinct from old.community_resolved_at
    ) then
      raise exception 'Közösségi zárás csak a lezáró gombbal történhet.';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_community_listing_write() from public, anon, authenticated;
drop trigger if exists guard_community_listing_write_trg on public.listings;
create trigger guard_community_listing_write_trg
  before insert or update on public.listings
  for each row execute function public.guard_community_listing_write();

-- ── Egygombos közösségi zárás ───────────────────────────────────────────────
create or replace function public.close_community_listing(p_listing_id uuid, p_resolution text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_listing public.listings%rowtype;
  v_expected text;
begin
  if (select auth.uid()) is null then raise exception 'Bejelentkezés szükséges.'; end if;
  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found then raise exception 'A hirdetés nem található.'; end if;
  if v_listing.seller_id <> (select auth.uid()) and not public.is_admin() then
    raise exception 'Csak a saját közösségi hirdetésed zárhatod le.';
  end if;
  v_expected := case v_listing.listing_type
    when 'free' then 'taken' when 'swap' then 'swapped'
    when 'wanted' then 'found' when 'help' then 'resolved'
    when 'lost' then 'found' when 'event' then 'completed' else null end;
  if v_expected is null then raise exception 'Ez nem közösségi hirdetés.'; end if;
  if p_resolution <> v_expected then raise exception 'Érvénytelen lezárási állapot.'; end if;
  if v_listing.status <> 'active' then raise exception 'Csak aktív hirdetés zárható le.'; end if;
  perform set_config('piacpro.community_rpc', '1', true);
  update public.listings
     set status = 'ended', ended_at = now(),
         community_resolution = p_resolution, community_resolved_at = now(),
         updated_at = now()
   where id = p_listing_id;
  return true;
end $$;
revoke all on function public.close_community_listing(uuid, text) from public, anon;
grant execute on function public.close_community_listing(uuid, text) to authenticated;

-- ── Esemény: Ott leszek ─────────────────────────────────────────────────────
create or replace function public.get_event_attendance(p_listing_id uuid)
returns table (attendee_count bigint, attending boolean)
language sql stable security definer set search_path = public as $$
  select count(*)::bigint,
         coalesce(bool_or(user_id = (select auth.uid())), false)
    from public.event_attendees
   where listing_id = p_listing_id
     and exists (select 1 from public.listings l
                  where l.id = p_listing_id and l.listing_type = 'event');
$$;
revoke all on function public.get_event_attendance(uuid) from public;
grant execute on function public.get_event_attendance(uuid) to anon, authenticated;

create or replace function public.toggle_event_attendance(p_listing_id uuid)
returns table (attendee_count bigint, attending boolean)
language plpgsql security definer set search_path = public as $$
declare
  v_listing public.listings%rowtype;
  v_attending boolean;
begin
  if (select auth.uid()) is null then raise exception 'Bejelentkezés szükséges.'; end if;
  select * into v_listing from public.listings where id = p_listing_id;
  if not found or v_listing.listing_type <> 'event' then raise exception 'Ez nem esemény.'; end if;
  if v_listing.status <> 'active' or v_listing.moderation_status <> 'active' then
    raise exception 'Csak aktív eseményre lehet jelentkezni.';
  end if;
  if v_listing.seller_id = (select auth.uid()) then
    raise exception 'Saját eseményedre nem kell jelentkezned.';
  end if;
  if exists (select 1 from public.event_attendees
              where listing_id = p_listing_id and user_id = (select auth.uid())) then
    delete from public.event_attendees
     where listing_id = p_listing_id and user_id = (select auth.uid());
    v_attending := false;
  else
    insert into public.event_attendees (listing_id, user_id)
    values (p_listing_id, (select auth.uid()))
    on conflict do nothing;
    v_attending := true;
  end if;
  return query select count(*)::bigint, v_attending
                 from public.event_attendees where listing_id = p_listing_id;
end $$;
revoke all on function public.toggle_event_attendance(uuid) from public, anon;
grant execute on function public.toggle_event_attendance(uuid) to authenticated;

-- ── Sürgősség moderálása ────────────────────────────────────────────────────
create or replace function public.admin_set_help_urgency(p_listing_id uuid, p_approve boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_listing public.listings%rowtype;
begin
  if not public.is_moderator() then raise exception 'Nincs moderátor jogosultságod.'; end if;
  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found or v_listing.listing_type <> 'help' or v_listing.help_urgency_status <> 'pending' then
    raise exception 'Nincs elbírálásra váró sürgősségi kérelem.';
  end if;
  perform set_config('piacpro.community_rpc', '1', true);
  update public.listings
     set help_urgency_status = case when p_approve then 'approved' else 'rejected' end,
         updated_at = now()
   where id = p_listing_id;
  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is not null then
    perform public.enqueue_notification_both(
      v_listing.seller_id, 'community',
      case when p_approve then 'Sürgős segítség jelölés jóváhagyva' else 'Sürgősségi kérelem elutasítva' end,
      left(v_listing.title, 160), '/listing/' || p_listing_id::text,
      'urgency:' || p_listing_id::text || ':' || case when p_approve then 'approved' else 'rejected' end
    );
  end if;
  return true;
end $$;
revoke all on function public.admin_set_help_urgency(uuid, boolean) from public, anon;
grant execute on function public.admin_set_help_urgency(uuid, boolean) to authenticated;

-- ── Elveszett-talált: közeli felhasználók értesítése outboxba ───────────────
create or replace function public.notify_nearby_lost_listing()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_lat double precision := new.lat;
  v_lng double precision := new.lng;
begin
  if new.listing_type <> 'lost' or new.status <> 'active'
     or coalesce(new.moderation_status, 'active') <> 'active' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.listing_type = 'lost' and old.status = 'active'
     and coalesce(old.moderation_status, 'active') = 'active' then
    return new; -- csak első nyilvánossá váláskor
  end if;
  if v_lat is null or v_lng is null then
    select lat, lng into v_lat, v_lng
      from public.piacpro_settlement_coords
     where lower(settlement) = lower(coalesce(new.settlement, split_part(new.location, ',', 1)));
  end if;
  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is null then
    return new;
  end if;
  for r in
    select p.id
      from public.profiles p
      left join public.piacpro_settlement_coords c
        on lower(c.settlement) = lower(coalesce(p.settlement, ''))
     where p.id <> new.seller_id
       and coalesce(p.is_banned, false) = false
       and p.settlement is not null and btrim(p.settlement) <> ''
       and (
         lower(p.settlement) = lower(coalesce(new.settlement, split_part(new.location, ',', 1)))
         or (v_lat is not null and v_lng is not null and c.lat is not null and
             6371 * 2 * asin(sqrt(
               power(sin(radians(c.lat - v_lat) / 2), 2)
               + cos(radians(v_lat)) * cos(radians(c.lat))
                 * power(sin(radians(c.lng - v_lng) / 2), 2)
             )) <= 25)
       )
     limit 500
  loop
    perform public.enqueue_notification_both(
      r.id, 'community',
      'Elveszett–talált a környékeden',
      left(new.title, 160) || coalesce(' · ' || nullif(new.settlement, ''), ''),
      '/listing/' || new.id::text,
      'lost-nearby:' || new.id::text
    );
  end loop;
  return new;
exception when others then
  return new; -- értesítési hiba sosem törheti a közzétételt
end $$;
revoke all on function public.notify_nearby_lost_listing() from public, anon, authenticated;
drop trigger if exists notify_nearby_lost_listing_trg on public.listings;
create trigger notify_nearby_lost_listing_trg
  after insert or update of listing_type, status, moderation_status, settlement, location, lat, lng
  on public.listings
  for each row execute function public.notify_nearby_lost_listing();

commit;

select (
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'listings'
      and column_name in ('community_resolution','community_resolved_at','event_starts_at',
        'event_ends_at','event_place','help_urgency_requested','help_urgency_status',
        'help_urgency_requested_at'))
  + (select count(*) from pg_class where relname in ('event_attendees','piacpro_settlement_coords')
       and relnamespace = 'public'::regnamespace)
  + (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in (
        'close_community_listing','get_event_attendance','toggle_event_attendance',
        'admin_set_help_urgency'))
  + (select count(*) from pg_trigger
      where tgname in ('guard_community_listing_write_trg','notify_nearby_lost_listing_trg'))
) as community_package;
