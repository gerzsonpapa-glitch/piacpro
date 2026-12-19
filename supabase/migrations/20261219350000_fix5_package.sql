-- PiacPro 5 hibás javítócsomag SQL része.
-- Futtatási sorrend: permissions_matrix + producer_admin_revoke_delete +
-- audit_security_fixes UTÁN. Adatot nem töröl, státuszt nem változtat;
-- meglévő feedback sorokat nem ír át (frontend kezeli a régi besorolást).

-- 1) Feedback besorolás: ha bármelyik mező bug/question, az nyer az
--    'idea' alapértelmezés felett, mindkét mezőbe bekerül. Így automatikus
--    hiba sosem válik ötletté és nem kerül az Ötletfalra.
create or replace function public.sync_feedback_category()
returns trigger language plpgsql set search_path = public as $$
declare
  chosen text;
begin
  if 'bug' in (new.category, new.type) then
    chosen := 'bug';
  elsif 'question' in (new.category, new.type) then
    chosen := 'question';
  elsif 'idea' in (new.category, new.type) then
    chosen := 'idea';
  else
    -- Ismeretlen/hiányzó kategória belső bejegyzés: sosem nyilvános ötlet.
    chosen := 'question';
  end if;
  new.category := chosen;
  new.type := chosen;
  new.page_url := coalesce(new.page_url, new.page_path);
  new.page_path := coalesce(new.page_path, new.page_url);
  new.title := coalesce(new.title, left(new.message, 120));
  return new;
end $$;
drop trigger if exists trg_sync_feedback_category on public.feedback;
create trigger trg_sync_feedback_category
  before insert or update on public.feedback
  for each row execute function public.sync_feedback_category();

-- 2) Admin statisztika kanonikus nyilvános definíciókkal: ugyanaz a
--    halmaz, mint az oldalfejléc/élő stat/fejlesztői sáv számlálója.
create or replace function public.admin_stats()
returns table(users bigint, listings bigint, auctions bigint, jobs bigint,
              seekers bigint, reports bigint, businesses bigint, producers bigint)
language plpgsql stable security definer set search_path=public as $$
begin
  if not public.is_admin() then raise exception 'Csak tulajdonos vagy admin kérhet statisztikát.'; end if;
  return query select
    (select count(*) from public.profiles),
    (select count(*) from public.listings where status<>'deleted'),
    (select count(*) from public.auctions a
       join public.listings l on l.id = a.listing_id
       where a.status='active'
         and (not a.timer_started or a.ends_at > now())
         and l.status='active'
         and coalesce(l.moderation_status,'active')='active'),
    (select count(*) from public.jobs
       where status='active' and moderation_status='active' and expires_at > now()),
    (select count(*) from public.job_seeker_ads where status<>'deleted'),
    (select count(*) from public.reports where status='pending'),
    (select count(*) from public.local_businesses where is_active and is_approved),
    (select count(*) from public.producers where is_active);
end $$;
revoke all on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;

-- Ellenőrzés: várt fix5_package = 6
select
  (case when pg_get_functiondef('public.sync_feedback_category()'::regprocedure)
        like '%''bug'' in (new.category, new.type)%' then 1 else 0 end)
+ (case when exists (select 1 from pg_trigger
        where tgname='trg_sync_feedback_category' and not tgisinternal) then 1 else 0 end)
+ (case when pg_get_functiondef('public.admin_stats()'::regprocedure)
        like '%not a.timer_started or a.ends_at > now()%' then 1 else 0 end)
+ (case when pg_get_functiondef('public.admin_stats()'::regprocedure)
        like '%moderation_status=''active'' and expires_at > now()%' then 1 else 0 end)
+ (case when pg_get_functiondef('public.admin_stats()'::regprocedure)
        like '%is_active and is_approved%' then 1 else 0 end)
+ (case when pg_get_functiondef('public.admin_stats()'::regprocedure)
        like '%from public.producers where is_active%' then 1 else 0 end)
  as fix5_package;
