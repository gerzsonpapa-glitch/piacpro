-- PiacPro egységes feltöltési tárhelylimitek.
-- Kliens tömörít profilonként; bucket limit a szerveroldali kemény határ.
-- Semmit nem töröl, meglévő fájlokat nem módosít, újra futtatható.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('listing-images', 'listing-images', true, 614400,
    array['image/jpeg','image/png','image/webp','image/gif']),
  ('producer-images', 'producer-images', true, 614400,
    array['image/jpeg','image/png','image/webp','image/gif']),
  ('business-images', 'business-images', true, 614400,
    array['image/jpeg','image/png','image/webp','image/gif']),
  ('job-images', 'job-images', true, 614400,
    array['image/jpeg','image/png','image/webp','image/gif']),
  ('avatars', 'avatars', true, 153600,
    array['image/jpeg','image/png','image/webp','image/gif']),
  ('site-assets', 'site-assets', true, 512000,
    array['image/jpeg','image/png','image/webp','image/gif']),
  ('category-images', 'category-images', true, 512000,
    array['image/jpeg','image/png','image/webp','image/gif']),
  ('forum-images', 'forum-images', true, 512000,
    array['image/jpeg','image/png','image/webp','image/gif']),
  ('listing-videos', 'listing-videos', true, 20971520,
    array['video/mp4','video/quicktime','video/webm','video/ogg']),
  ('message-cvs', 'message-cvs', false, 5242880,
    array['application/pdf','application/msword',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types,
      public = case when excluded.id = 'message-cvs' then false else storage.buckets.public end;

commit;

-- Ellenőrzés: storage_upload_limits = 10
select count(*) as storage_upload_limits
from storage.buckets
where (id in ('listing-images','producer-images','business-images','job-images')
       and file_size_limit = 614400)
   or (id = 'avatars' and file_size_limit = 153600)
   or (id in ('site-assets','category-images','forum-images')
       and file_size_limit = 512000)
   or (id = 'listing-videos' and file_size_limit = 20971520)
   or (id = 'message-cvs' and file_size_limit = 5242880 and public = false);
