-- PiacPro Ötletfal: nyilvános szavazás, státusz-értesítés, duplikátum-összevonás.
-- Újrafuttatható, adatot nem töröl (összevonásnál a duplikátum megmarad jelölve).

begin;

alter table public.feedback add column if not exists category text;
alter table public.feedback add column if not exists type text;
alter table public.feedback add column if not exists title text;
alter table public.feedback add column if not exists page_url text;
alter table public.feedback add column if not exists page_path text;
alter table public.feedback add column if not exists rating integer;
alter table public.feedback add column if not exists admin_notes text;
alter table public.feedback add column if not exists votes integer not null default 0;
alter table public.feedback add column if not exists updated_at timestamptz not null default now();
alter table public.feedback add column if not exists merged_into_id uuid references public.feedback(id) on delete set null;

create table if not exists public.idea_votes (
  feedback_id uuid not null references public.feedback(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (feedback_id, user_id)
);
create index if not exists idea_votes_user_idx on public.idea_votes (user_id);
create index if not exists feedback_idea_votes_idx
  on public.feedback (votes desc, created_at desc)
  where merged_into_id is null;

alter table public.feedback enable row level security;
alter table public.idea_votes enable row level security;

-- Nyilvános ötletek + saját új ötlet; összevont duplikátum nem látszik.
drop policy if exists "feedback_read_ideas" on public.feedback;
create policy "feedback_read_ideas" on public.feedback
  for select to anon, authenticated
  using (
    merged_into_id is null
    and (category = 'idea' or type = 'idea')
    and (
      status in ('reviewed','reviewing','planned','done','rejected')
      or (status = 'new' and user_id = (select auth.uid()))
    )
  );

drop policy if exists "idea_votes_read_own" on public.idea_votes;
create policy "idea_votes_read_own" on public.idea_votes
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

revoke all on public.idea_votes from anon, authenticated;
grant select on public.idea_votes to authenticated;
grant select (id, category, type, message, status, votes, created_at, user_id, merged_into_id)
  on public.feedback to anon, authenticated;

-- Szavazatszám mindig a valós szavazatsorokból számolódik.
create or replace function public.recount_idea_votes()
returns trigger language plpgsql security definer set search_path = public as $$
declare target uuid := coalesce(new.feedback_id, old.feedback_id);
begin
  update public.feedback
     set votes = (select count(*) from public.idea_votes where feedback_id = target),
         updated_at = now()
   where id = target;
  return coalesce(new, old);
end $$;

drop trigger if exists idea_votes_recount_trg on public.idea_votes;
create trigger idea_votes_recount_trg
  after insert or delete on public.idea_votes
  for each row execute function public.recount_idea_votes();

-- Egy felhasználó egy szavazat, visszavonható; saját ötletre tilos.
create or replace function public.toggle_idea_vote(p_feedback_id uuid)
returns table (votes integer, voted boolean)
language plpgsql security definer set search_path = public as $$
declare
  idea record;
  removed integer;
begin
  if (select auth.uid()) is null then raise exception 'Bejelentkezés szükséges a szavazáshoz.'; end if;
  select * into idea from public.feedback where id = p_feedback_id for update;
  if not found or idea.merged_into_id is not null
     or not (idea.category = 'idea' or idea.type = 'idea')
     or idea.status not in ('reviewed','reviewing','planned','done','rejected') then
    raise exception 'Ez az ötlet nem szavazható.';
  end if;
  if idea.user_id = (select auth.uid()) then
    raise exception 'Saját ötletedre nem szavazhatsz.';
  end if;
  delete from public.idea_votes
   where feedback_id = p_feedback_id and user_id = (select auth.uid());
  get diagnostics removed = row_count;
  if removed = 0 then
    insert into public.idea_votes (feedback_id, user_id)
    values (p_feedback_id, (select auth.uid()))
    on conflict do nothing;
  end if;
  return query
    select f.votes,
           exists (select 1 from public.idea_votes v
                    where v.feedback_id = p_feedback_id and v.user_id = (select auth.uid()))
      from public.feedback f where f.id = p_feedback_id;
end $$;
revoke all on function public.toggle_idea_vote(uuid) from public, anon;
grant execute on function public.toggle_idea_vote(uuid) to authenticated;

-- Spam / ismétlés védelem ötletbeküldésnél.
create or replace function public.guard_idea_submission()
returns trigger language plpgsql security definer set search_path = public as $$
declare normalized text;
begin
  if not (new.category = 'idea' or new.type = 'idea') then return new; end if;
  normalized := regexp_replace(lower(btrim(coalesce(new.message, ''))), '[^a-z0-9áéíóöőúüű]+', ' ', 'g');
  if char_length(btrim(normalized)) < 10 then
    raise exception 'Írd le kicsit bővebben az ötleted.';
  end if;
  if new.user_id is not null and (
    select count(*) from public.feedback
     where user_id = new.user_id and (category = 'idea' or type = 'idea')
       and created_at > now() - interval '1 day'
  ) >= 3 then
    raise exception 'Ma már 3 ötletet küldtél. Holnap újra várjuk az ötleteidet.';
  end if;
  if exists (
    select 1 from public.feedback f
     where (f.category = 'idea' or f.type = 'idea')
       and f.merged_into_id is null
       and f.created_at > now() - interval '30 days'
       and regexp_replace(lower(btrim(f.message)), '[^a-z0-9áéíóöőúüű]+', ' ', 'g') = normalized
       and (new.user_id is null or f.user_id = new.user_id or f.created_at > now() - interval '1 hour')
  ) then
    raise exception 'Ez az ötlet már szerepel az Ötletfalon. Szavazz inkább a meglévőre.';
  end if;
  return new;
end $$;

drop trigger if exists feedback_idea_guard_trg on public.feedback;
create trigger feedback_idea_guard_trg
  before insert on public.feedback
  for each row execute function public.guard_idea_submission();

-- Státuszváltás: beküldő + szavazók értesítése outboxba.
create or replace function public.notify_on_idea_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  recipient record;
  label text;
begin
  if old.status is not distinct from new.status then return new; end if;
  if not (new.category = 'idea' or new.type = 'idea') then return new; end if;
  label := case new.status
    when 'reviewed' then 'Vizsgáljuk' when 'reviewing' then 'Vizsgáljuk'
    when 'planned' then 'Tervezve' when 'done' then 'Megvalósult'
    when 'rejected' then 'Elutasítva' else 'Új' end;
  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is not null then
    for recipient in
      select distinct uid from (
        select new.user_id as uid
        union
        select user_id from public.idea_votes where feedback_id = new.id
      ) people where uid is not null
    loop
      perform public.enqueue_notification_both(
        recipient.uid, 'community',
        'Ötletfal: ' || label,
        left(coalesce(new.message, ''), 160),
        '/otletfal',
        'idea:' || new.id::text || ':' || new.status || ':' || extract(epoch from now())::bigint::text
      );
    end loop;
  end if;
  return new;
exception when others then
  return new; -- értesítési hiba sosem törheti a státuszváltást
end $$;

drop trigger if exists feedback_idea_status_notify_trg on public.feedback;
create trigger feedback_idea_status_notify_trg
  after update of status on public.feedback
  for each row execute function public.notify_on_idea_status();

-- Duplikátum összevonása adminban, szavazatok megőrzésével.
create or replace function public.admin_merge_ideas(p_source_id uuid, p_target_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare source record; target record;
begin
  if not public.is_admin() then raise exception 'Unauthorized'; end if;
  if p_source_id = p_target_id then raise exception 'Ugyanaz az ötlet nem vonható össze önmagával.'; end if;
  select * into source from public.feedback where id = p_source_id for update;
  select * into target from public.feedback where id = p_target_id for update;
  if not found or source.merged_into_id is not null or target.merged_into_id is not null
     or not (source.category = 'idea' or source.type = 'idea')
     or not (target.category = 'idea' or target.type = 'idea') then
    raise exception 'Csak két különálló ötlet vonható össze.';
  end if;
  insert into public.idea_votes (feedback_id, user_id, created_at)
    select p_target_id, user_id, created_at from public.idea_votes
     where feedback_id = p_source_id
       and user_id is distinct from target.user_id
  on conflict do nothing;
  delete from public.idea_votes where feedback_id = p_source_id;
  update public.feedback
     set votes = (select count(*) from public.idea_votes where feedback_id = p_target_id),
         updated_at = now()
   where id = p_target_id;
  update public.feedback
     set merged_into_id = p_target_id, votes = 0, updated_at = now()
   where id = p_source_id;
end $$;
revoke all on function public.admin_merge_ideas(uuid, uuid) from public, anon;
grant execute on function public.admin_merge_ideas(uuid, uuid) to authenticated;

commit;

select
  (select count(*) from information_schema.tables
    where table_schema = 'public' and table_name = 'idea_votes')
  + (select count(*) from pg_proc where proname in ('toggle_idea_vote','admin_merge_ideas'))
  + (select count(*) from pg_trigger
      where tgname in ('idea_votes_recount_trg','feedback_idea_guard_trg','feedback_idea_status_notify_trg'))
  as idea_wall_votes;
