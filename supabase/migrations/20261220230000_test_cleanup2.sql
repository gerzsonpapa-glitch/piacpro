begin;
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
