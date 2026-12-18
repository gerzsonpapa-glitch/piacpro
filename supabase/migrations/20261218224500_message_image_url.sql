-- PiacPro: kép küldése chatben, különösen csereajánlathoz.
-- Adatot nem töröl. Futtatás csak jóváhagyással.
begin;

alter table public.messages
  add column if not exists image_url text;

alter table public.messages
  drop constraint if exists messages_image_url_safe;

alter table public.messages
  add constraint messages_image_url_safe check (
    image_url is null
    or (
      char_length(image_url) <= 1000
      and image_url ~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/listing-images/'
      and image_url like '%/listing-images/' || sender_id::text || '/chat/%'
      and position('?' in image_url) = 0
      and position('#' in image_url) = 0
    )
  );

comment on column public.messages.image_url is
  'Chatben csatolt kép nyilvános Supabase Storage URL-je; csak küldő saját chat mappája.';

commit;
