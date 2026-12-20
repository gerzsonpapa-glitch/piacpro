-- Élő teszt javítás: vendég lezárult aukció + ötletfal láthatóság
begin;
alter table public.auctions enable row level security;
drop policy if exists piacpro_auctions_select on public.auctions;
create policy piacpro_auctions_select on public.auctions
  for select to anon, authenticated
  using (
    seller_id = (select auth.uid())
    or public.is_moderator()
    or exists (
      select 1 from public.listings l
      where l.id = listing_id
        and l.status::text in ('active','sold','ended')
        and coalesce(l.moderation_status::text,'active') = 'active'
    )
  );
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ',') into cols
  from information_schema.columns
  where table_schema='public' and table_name='auctions'
    and column_name = any (string_to_array('id,listing_id,seller_id,starting_price,current_price,min_bid_increment,duration_hours,ends_at,timer_started,timer_started_at,extension_count,status,bid_count,has_reserve,reserve_met,fulfillment_status,ended_at,created_at,updated_at', ','));
  if cols is not null then
    execute format('grant select (%s) on public.auctions to anon, authenticated', cols);
  end if;
end $$;
drop policy if exists "feedback_read_ideas" on public.feedback;
create policy "feedback_read_ideas" on public.feedback
  for select to anon, authenticated
  using (
    public.is_admin()
    or user_id = (select auth.uid())
    or (merged_into_id is null and category='idea' and type='idea' and status in ('planned','done'))
  );
notify pgrst, 'reload schema';
commit;
select
  (select count(*) from pg_policies where schemaname='public' and tablename='auctions' and policyname='piacpro_auctions_select') as guest_auction_policy,
  (select count(*) from pg_policies where schemaname='public' and tablename='feedback' and policyname='feedback_read_ideas' and qual like '%planned%') as idea_public_policy;
