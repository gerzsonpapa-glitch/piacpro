begin;
create or replace function public.sync_producer_rating_from_profile()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_total int; v_avg numeric;
begin
 select count(*),coalesce(avg(score),0) into v_total,v_avg from public.listing_reviews where reviewed_id=new.reviewed_id;
 update public.producers set review_count=v_total, avg_rating=v_avg where user_id=new.reviewed_id;
 return new;
end $$;
delete from public.transactions where listing_id in (select id from public.listings where title ilike '%TESZT-E2E%');
delete from public.listings where title ilike '%TESZT-E2E%';
delete from public.jobs where title ilike '%TESZT-E2E%';
delete from public.local_businesses where name ilike '%TESZT-E2E%';
delete from public.producers where name ilike '%TESZT-E2E%';
select (select count(*) from public.listings where title ilike '%TESZT-E2E%') listings_left,
(select count(*) from public.jobs where title ilike '%TESZT-E2E%') jobs_left,
(select count(*) from public.local_businesses where name ilike '%TESZT-E2E%') businesses_left,
(select count(*) from public.producers where name ilike '%TESZT-E2E%') producers_left;
commit;
