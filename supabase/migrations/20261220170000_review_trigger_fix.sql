-- Értékelés trigger javítása: producers.updated_at oszlop nincs (2026-12-20)
begin;
create or replace function public.sync_producer_rating_from_profile()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_total integer; v_avg numeric;
begin
  select count(*), coalesce(avg(score),0) into v_total,v_avg
    from public.listing_reviews where reviewed_id=new.reviewed_id;
  update public.producers set review_count=v_total, avg_rating=v_avg
   where user_id=new.reviewed_id;
  return new;
end $$;
notify pgrst,'reload schema';
select count(*) as review_trigger_fn from pg_proc
 where pronamespace='public'::regnamespace and proname='sync_producer_rating_from_profile';
commit;
