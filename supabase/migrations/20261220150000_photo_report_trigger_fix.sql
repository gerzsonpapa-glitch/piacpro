-- Fotóútvonal és jelentés-trigger javítása (2026-12-20)
begin;
alter table public.messages drop constraint if exists messages_image_url_sender_chat_check;
alter table public.messages add constraint messages_image_url_sender_chat_check check (
  image_url is null or (
    sender_id is not null and image_url !~ '\.\.'
    and image_url ~ ('^https://yvlaygufbdtvxvpqchon\.supabase\.co/storage/v1/object/public/listing-images/' || sender_id::text || '/chat/[0-9a-f-]{36}/[A-Za-z0-9][A-Za-z0-9._-]*$')
  )
);
create or replace function public.protect_report_spam()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_recent integer;
begin
  if public.is_admin() then return new; end if;
  new.reporter_id := (select auth.uid());
  new.status := 'new';
  select count(*) into v_recent from public.reports
   where reporter_id=new.reporter_id and created_at>now()-interval '1 day';
  if v_recent>=20 then raise exception 'Túl sok bejelentés egy nap alatt. Várj egy kicsit, majd próbáld újra.'; end if;
  return new;
end $$;
notify pgrst,'reload schema';
select
 (select count(*) from pg_constraint where connamespace='public'::regnamespace and conname='messages_image_url_sender_chat_check') as image_check,
 (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname='protect_report_spam') as report_trigger_fn;
commit;
