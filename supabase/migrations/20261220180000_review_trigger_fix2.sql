-- Értékelés trigger javítása 2: producers rating/rating_count oszlopok (2026-12-20)
begin;
create or replace function public.sync_producer_rating_from_profile()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_total integer; v_avg numeric;
begin
  select count(*), coalesce(avg(score),0) into v_total,v_avg
    from public.listing_reviews where reviewed_id=new.reviewed_id;
  update public.producers set rating_count=v_total, rating=v_avg, updated_at=now()
   where user_id=new.reviewed_id;
  return new;
end $$;
notify pgrst,'reload schema';
select count(*) as review_trigger_fn2 from pg_proc
 where pronamespace='public'::regnamespace and proname='sync_producer_rating_from_profile';
commit;
