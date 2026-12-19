-- Ötlet hozzászólások + atomikus bejelentés RPC.
begin;
create table if not exists public.idea_comments(
 id uuid primary key default gen_random_uuid(),
 feedback_id uuid not null references public.feedback(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 message text not null check(char_length(trim(message)) between 2 and 1000),
 created_at timestamptz not null default now()
);
create index if not exists idea_comments_feedback_created_idx on public.idea_comments(feedback_id,created_at);
alter table public.idea_comments enable row level security;
grant select,insert,delete on public.idea_comments to authenticated;
grant select on public.idea_comments to anon;
drop policy if exists piacpro_idea_comments_select on public.idea_comments;
create policy piacpro_idea_comments_select on public.idea_comments for select to anon,authenticated using(
 public.is_admin() or user_id=(select auth.uid()) or exists(select 1 from public.feedback f where f.id=feedback_id and f.category='idea' and f.type='idea' and f.status in('reviewed','reviewing','planned','done') and f.merged_into_id is null));
drop policy if exists piacpro_idea_comments_insert on public.idea_comments;
create policy piacpro_idea_comments_insert on public.idea_comments for insert to authenticated with check(
 user_id=(select auth.uid()) and not public.is_banned_user() and exists(select 1 from public.feedback f where f.id=feedback_id and f.category='idea' and f.type='idea' and f.merged_into_id is null and (f.status in('reviewed','reviewing','planned','done') or f.user_id=(select auth.uid()))));
drop policy if exists piacpro_idea_comments_delete on public.idea_comments;
create policy piacpro_idea_comments_delete on public.idea_comments for delete to authenticated using(public.is_admin() or user_id=(select auth.uid()));

create or replace function public.submit_report(p_listing_id uuid,p_user_id uuid,p_reason text,p_description text)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=(select auth.uid()); v_id uuid; v_seller uuid;
begin
 if v_uid is null then raise exception 'Bejelentést csak bejelentkezve küldhetsz.'; end if;
 if public.is_banned_user() then raise exception 'Tiltott fiókkal nem küldhetsz bejelentést.'; end if;
 if p_reason not in('spam','scam','inappropriate','duplicate','offensive','other') then raise exception 'Válassz érvényes bejelentési okot.'; end if;
 if char_length(coalesce(p_description,''))>1000 then raise exception 'A részletek legfeljebb 1000 karakter hosszúak lehetnek.'; end if;
 if p_listing_id is null and p_user_id is null then raise exception 'A bejelentés célja hiányzik.'; end if;
 if p_listing_id is not null then
   select seller_id into v_seller from public.listings where id=p_listing_id;
   if v_seller is null then raise exception 'A bejelentett hirdetés nem található.'; end if;
   if v_seller=v_uid then raise exception 'Saját hirdetésedet nem jelentheted be.'; end if;
   p_user_id:=coalesce(p_user_id,v_seller);
 end if;
 if p_user_id=v_uid then raise exception 'Saját magadat nem jelentheted be.'; end if;
 if p_user_id is not null and not exists(select 1 from public.profiles where id=p_user_id) then raise exception 'A bejelentett felhasználó nem található.'; end if;
 select id into v_id from public.reports where reporter_id=v_uid and status='pending'
  and reported_listing_id is not distinct from p_listing_id and reported_user_id is not distinct from p_user_id limit 1;
 if v_id is not null then return v_id; end if;
 insert into public.reports(reporter_id,reported_listing_id,reported_user_id,reason,description,status)
 values(v_uid,p_listing_id,p_user_id,p_reason,trim(coalesce(p_description,'')),'pending') returning id into v_id;
 return v_id;
end $$;
revoke all on function public.submit_report(uuid,uuid,text,text) from public,anon;
grant execute on function public.submit_report(uuid,uuid,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
-- Ellenőrzés: várt idea_comments_report = 2
select (case when to_regclass('public.idea_comments') is not null then 1 else 0 end)
+(case when to_regprocedure('public.submit_report(uuid,uuid,text,text)') is not null then 1 else 0 end) as idea_comments_report;
