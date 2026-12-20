-- Értékelések nyilvános olvasása (2026-12-20)
begin;
drop policy if exists "Reviews are public" on public.listing_reviews;
create policy "Reviews are public" on public.listing_reviews for select using (true);
grant select on public.listing_reviews to anon, authenticated;
notify pgrst,'reload schema';
select count(*) as review_select_policy from pg_policies
 where schemaname='public' and tablename='listing_reviews' and cmd='SELECT';
commit;
