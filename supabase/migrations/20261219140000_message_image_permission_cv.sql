-- PiacPro: képküldés csak címzett engedélyével + önéletrajz csak álláschatben.
-- Vörös kérése 2026-12-19. Adatot nem töröl. Futtatás csak jóváhagyással.
-- Egy engedély = egy képüzenet (a trigger használja el).
-- Önéletrajz PRIVATE bucketbe kerül, csak a beszélgetés résztvevői olvashatják.
begin;

-- ── Fotóküldési kérések ─────────────────────────────────────────────────────
create table if not exists public.message_image_requests (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  requester_id uuid not null,
  recipient_id uuid not null,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','used')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  used_at timestamptz,
  check (requester_id <> recipient_id)
);
create index if not exists message_image_requests_conv_idx
  on public.message_image_requests (conversation_id, created_at desc);

alter table public.message_image_requests enable row level security;
revoke all on public.message_image_requests from anon;
grant select, insert, update on public.message_image_requests to authenticated;

drop policy if exists message_image_requests_participant_read on public.message_image_requests;
create policy message_image_requests_participant_read
  on public.message_image_requests for select to authenticated
  using (auth.uid() in (requester_id, recipient_id));

drop policy if exists message_image_requests_requester_insert on public.message_image_requests;
create policy message_image_requests_requester_insert
  on public.message_image_requests for insert to authenticated
  with check (auth.uid() = requester_id and status = 'pending');

-- Dönteni csak a címzett tud, csak függő kérésről (trigger is ellenőrzi).
drop policy if exists message_image_requests_recipient_decide on public.message_image_requests;
create policy message_image_requests_recipient_decide
  on public.message_image_requests for update to authenticated
  using (auth.uid() = recipient_id and status = 'pending')
  with check (auth.uid() = recipient_id and status in ('approved','rejected'));

create or replace function public.guard_message_image_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  conv record;
begin
  select buyer_id, seller_id into conv
    from public.conversations where id = new.conversation_id;
  if conv is null then
    raise exception 'A beszélgetés nem található.';
  end if;
  if tg_op = 'INSERT' then
    -- Csak résztvevő kérhet, a másik résztvevőtől.
    if new.requester_id not in (conv.buyer_id, conv.seller_id)
       or new.recipient_id not in (conv.buyer_id, conv.seller_id)
       or new.requester_id = new.recipient_id then
      raise exception 'Fotóküldési kérés csak a beszélgetés partnerétől kérhető.';
    end if;
    if new.status <> 'pending' then
      raise exception 'Új fotóküldési kérés csak függő állapotban jöhet létre.';
    end if;
    -- Egy irányban egyszerre egy függő kérés.
    if exists (
      select 1 from public.message_image_requests
      where conversation_id = new.conversation_id
        and requester_id = new.requester_id
        and status = 'pending'
    ) then
      raise exception 'Már van függő fotóküldési kérésed ebben a beszélgetésben.';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.conversation_id <> old.conversation_id
       or new.requester_id <> old.requester_id
       or new.recipient_id <> old.recipient_id then
      raise exception 'A fotóküldési kérés résztvevői nem módosíthatók.';
    end if;
    -- 'used' állapotot csak a képüzenet-trigger állíthatja (auth.uid() nélkül
    -- futó belső frissítés); felhasználói döntés csak pending -> approved/rejected.
    if new.status = 'used' then
      if old.status <> 'approved' then
        raise exception 'Csak engedélyezett kérés használható el.';
      end if;
    elsif old.status <> 'pending' or new.status not in ('approved','rejected') then
      raise exception 'Csak függő kérésről lehet dönteni.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_message_image_request_trg on public.message_image_requests;
create trigger guard_message_image_request_trg
  before insert or update on public.message_image_requests
  for each row execute function public.guard_message_image_request();

-- ── Önéletrajz mezők az üzeneten ────────────────────────────────────────────
alter table public.messages
  add column if not exists attachment_path text,
  add column if not exists attachment_name text,
  add column if not exists attachment_size bigint;

alter table public.messages
  drop constraint if exists messages_attachment_safe;
alter table public.messages
  add constraint messages_attachment_safe check (
    attachment_path is null
    or (
      attachment_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|doc|docx)$'
      and attachment_size is not null
      and attachment_size > 0
      and attachment_size <= 8388608
      and (attachment_name is null or char_length(attachment_name) <= 200)
    )
  );

-- ── Üzenet-őr: kép csak engedéllyel, önéletrajz csak álláschatben ──────────
create or replace function public.guard_message_attachments()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  conv record;
  req_id uuid;
begin
  if new.image_url is null and new.attachment_path is null then
    return new;
  end if;
  select buyer_id, seller_id, context_key into conv
    from public.conversations where id = new.conversation_id;
  if conv is null or new.sender_id not in (conv.buyer_id, conv.seller_id) then
    raise exception 'Csak a beszélgetés résztvevője küldhet csatolmányt.';
  end if;

  if new.image_url is not null then
    select id into req_id
      from public.message_image_requests
      where conversation_id = new.conversation_id
        and requester_id = new.sender_id
        and status = 'approved'
      order by created_at asc
      limit 1
      for update;
    if req_id is null then
      raise exception 'Kép csak a partnered engedélyével küldhető. Előbb küldj fotóküldési kérést.';
    end if;
    update public.message_image_requests
      set status = 'used', used_at = now()
      where id = req_id;
  end if;

  if new.attachment_path is not null then
    if conv.context_key is null
       or not (conv.context_key like 'job:%' or conv.context_key like 'seeker:%') then
      raise exception 'Önéletrajz csak álláshirdetésnél vagy álláskeresésnél indított beszélgetésben csatolható.';
    end if;
    if split_part(new.attachment_path, '/', 1) <> new.conversation_id::text
       or split_part(new.attachment_path, '/', 2) <> new.sender_id::text then
      raise exception 'Az önéletrajz útvonala nem ehhez a beszélgetéshez tartozik.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_message_attachments_trg on public.messages;
create trigger guard_message_attachments_trg
  before insert on public.messages
  for each row execute function public.guard_message_attachments();

-- ── Private önéletrajz bucket + storage policyk ─────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'message-cvs', 'message-cvs', false, 8388608,
  array['application/pdf','application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 8388608,
      allowed_mime_types = excluded.allowed_mime_types;

-- Feltöltés: csak saját mappába (<conversation_id>/<saját id>/...),
-- és csak ha résztvevője annak a beszélgetésnek.
drop policy if exists message_cvs_participant_insert on storage.objects;
create policy message_cvs_participant_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'message-cvs'
    and (storage.foldername(name))[2] = auth.uid()::text
    and exists (
      select 1 from public.conversations c
      where c.id::text = (storage.foldername(name))[1]
        and auth.uid() in (c.buyer_id, c.seller_id)
        and (c.context_key like 'job:%' or c.context_key like 'seeker:%')
    )
  );

-- Olvasás (aláírt URL): csak a beszélgetés két résztvevője.
drop policy if exists message_cvs_participant_read on storage.objects;
create policy message_cvs_participant_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'message-cvs'
    and exists (
      select 1 from public.conversations c
      where c.id::text = (storage.foldername(name))[1]
        and auth.uid() in (c.buyer_id, c.seller_id)
    )
  );

-- Törlés: csak a feltöltő (saját mappa).
drop policy if exists message_cvs_owner_delete on storage.objects;
create policy message_cvs_owner_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'message-cvs'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

commit;

-- Ellenőrzés: várt eredmény message_image_permission_cv = 1
select case when
  to_regclass('public.message_image_requests') is not null
  and exists (select 1 from storage.buckets where id = 'message-cvs' and public = false)
  and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'messages'
      and column_name = 'attachment_path'
  )
then 1 else 0 end as message_image_permission_cv;
