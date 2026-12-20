-- TESZT-E2E takarítás Vörös jóváhagyásával (2026-12-20)
begin;
delete from public.listings where title ilike '%TESZT-E2E%';
delete from public.jobs where title ilike '%TESZT-E2E%';
delete from public.local_businesses where name ilike '%TESZT-E2E%';
delete from public.producers where name ilike '%TESZT-E2E%';
select
 (select count(*) from public.listings where title ilike '%TESZT-E2E%') as listings_left,
 (select count(*) from public.jobs where title ilike '%TESZT-E2E%') as jobs_left,
 (select count(*) from public.local_businesses where name ilike '%TESZT-E2E%') as businesses_left,
 (select count(*) from public.producers where name ilike '%TESZT-E2E%') as producers_left;
commit;
