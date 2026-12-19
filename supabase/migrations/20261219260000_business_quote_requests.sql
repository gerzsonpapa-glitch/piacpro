-- PiacPro vállalkozás árajánlatkérés: mit/hol/mikor, állapot, értesítés.
-- Kép továbbra is csak a meglévő engedélykéréses üzenetrendszerrel küldhető.
begin;

alter table public.local_businesses
  add column if not exists service_area text
    check (service_area is null or char_length(service_area) <= 300),
  add column if not exists availability_note text
    check (availability_note is null or char_length(availability_note) <= 300);
grant select (service_area, availability_note) on public.local_businesses to anon, authenticated;

create table if not exists public.business_quote_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.local_businesses(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  service_name text not null check (char_length(trim(service_name)) between 2 and 120),
  what text not null check (char_length(trim(what)) between 10 and 1000),
  where_text text not null check (char_length(trim(where_text)) between 2 and 200),
  when_text text not null check (char_length(trim(when_text)) between 2 and 120),
  wants_photos boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending','viewed','replied','accepted','declined','cancelled')),
  response_note text check (response_note is null or char_length(response_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  responded_at timestamptz,
  check (requester_id <> owner_id)
);
create index if not exists business_quote_requests_business_idx
  on public.business_quote_requests (business_id, created_at desc);
create index if not exists business_quote_requests_owner_idx
  on public.business_quote_requests (owner_id, status, created_at desc);
create index if not exists business_quote_requests_requester_idx
  on public.business_quote_requests (requester_id, created_at desc);

alter table public.business_quote_requests enable row level security;
revoke all on public.business_quote_requests from public, anon, authenticated;
grant select on public.business_quote_requests to authenticated;
drop policy if exists business_quote_requests_participant_read on public.business_quote_requests;
create policy business_quote_requests_participant_read
  on public.business_quote_requests for select to authenticated
  using (auth.uid() in (requester_id, owner_id) or public.is_admin());

create or replace function public.create_business_quote_request(
  p_business_id uuid,
  p_service_name text,
  p_what text,
  p_where_text text,
  p_when_text text,
  p_wants_photos boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  biz record;
  conv_id uuid;
  quote_id uuid;
  message_text text;
begin
  if auth.uid() is null then
    return jsonb_build_object('success', false, 'error', 'Bejelentkezés szükséges.');
  end if;
  if p_service_name is null or char_length(trim(p_service_name)) not between 2 and 120
     or p_what is null or char_length(trim(p_what)) not between 10 and 1000
     or p_where_text is null or char_length(trim(p_where_text)) not between 2 and 200
     or p_when_text is null or char_length(trim(p_when_text)) not between 2 and 120 then
    return jsonb_build_object('success', false, 'error', 'Töltsd ki a szolgáltatást, a munkát, a helyet és az időt.');
  end if;
  if trim(p_what) ~* 'https?://|www\.' or trim(p_where_text) ~* 'https?://|www\.' then
    return jsonb_build_object('success', false, 'error', 'Biztonsági okból link nem küldhető árajánlatkérésben.');
  end if;

  select id, owner_id, name, is_active, coalesce(is_approved, true) as is_approved
    into biz
    from public.local_businesses
   where id = p_business_id;
  if not found or not biz.is_active or not biz.is_approved then
    return jsonb_build_object('success', false, 'error', 'Ez a vállalkozás jelenleg nem fogad árajánlatkérést.');
  end if;
  if biz.owner_id = auth.uid() then
    return jsonb_build_object('success', false, 'error', 'Saját vállalkozásodtól nem kérhetsz árajánlatot.');
  end if;
  if to_regclass('public.user_blocks') is not null and exists (
    select 1 from public.user_blocks b
     where (b.blocker_id = auth.uid() and b.blocked_id = biz.owner_id)
        or (b.blocker_id = biz.owner_id and b.blocked_id = auth.uid())
  ) then
    return jsonb_build_object('success', false, 'error', 'Blokkolás miatt nem küldhetsz árajánlatkérést.');
  end if;
  -- Spamvédelem: egy kérő egy vállalkozáshoz legfeljebb 5 nyitott kérést adhat.
  if (select count(*) from public.business_quote_requests
       where business_id = p_business_id and requester_id = auth.uid()
         and status in ('pending','viewed','replied')) >= 5 then
    return jsonb_build_object('success', false, 'error', 'Már 5 nyitott árajánlatkérésed van ennél a vállalkozásnál. Várd meg a választ, vagy vond vissza az egyiket.');
  end if;

  select id into conv_id
    from public.conversations
   where buyer_id = auth.uid()
     and seller_id = biz.owner_id
     and context_key = 'general:business_quote:' || p_business_id::text
   order by created_at asc
   limit 1;
  if conv_id is null then
    insert into public.conversations (buyer_id, seller_id, context_key, last_message_at)
    values (auth.uid(), biz.owner_id, 'general:business_quote:' || p_business_id::text, now())
    returning id into conv_id;
  end if;

  insert into public.business_quote_requests
    (business_id, requester_id, owner_id, conversation_id, service_name, what, where_text, when_text, wants_photos)
  values
    (p_business_id, auth.uid(), biz.owner_id, conv_id, trim(p_service_name), trim(p_what),
     trim(p_where_text), trim(p_when_text), coalesce(p_wants_photos, false))
  returning id into quote_id;

  message_text := 'Árajánlatot kérek – ' || biz.name || E'\n'
    || 'Szolgáltatás: ' || trim(p_service_name) || E'\n'
    || 'Mit kell elvégezni: ' || trim(p_what) || E'\n'
    || 'Hol: ' || trim(p_where_text) || E'\n'
    || 'Mikorra: ' || trim(p_when_text);
  if coalesce(p_wants_photos, false) then
    message_text := message_text || E'\nFotót is szeretnék küldeni a munkáról. Kérlek, engedélyezd a fotóküldést az üzenetekben.';
    if to_regclass('public.message_image_requests') is not null and not exists (
      select 1 from public.message_image_requests
       where conversation_id = conv_id and requester_id = auth.uid() and status = 'pending'
    ) then
      insert into public.message_image_requests (conversation_id, requester_id, recipient_id, status)
      values (conv_id, auth.uid(), biz.owner_id, 'pending');
    end if;
  end if;

  insert into public.messages (conversation_id, sender_id, content, is_read)
  values (conv_id, auth.uid(), left(message_text, 2000), false);
  update public.conversations set last_message_at = now() where id = conv_id;

  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is not null then
    begin
      perform public.enqueue_notification_both(
        biz.owner_id, 'message', 'Új árajánlatkérés: ' || left(biz.name, 80),
        left(trim(p_service_name) || ' – ' || trim(p_what), 160),
        '/helyi-vallalkozasok/' || p_business_id::text,
        'business-quote:' || quote_id::text
      );
    exception when others then null;
    end;
  end if;

  return jsonb_build_object('success', true, 'quote_id', quote_id, 'conversation_id', conv_id);
end $$;
revoke all on function public.create_business_quote_request(uuid, text, text, text, text, boolean) from public, anon;
grant execute on function public.create_business_quote_request(uuid, text, text, text, text, boolean) to authenticated;

create or replace function public.decide_business_quote_request(
  p_quote_id uuid,
  p_status text,
  p_response_note text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  quote record;
  recipient uuid;
  status_label text;
  message_text text;
begin
  if auth.uid() is null then
    return jsonb_build_object('success', false, 'error', 'Bejelentkezés szükséges.');
  end if;
  select * into quote from public.business_quote_requests where id = p_quote_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Az árajánlatkérés nem található.');
  end if;
  if p_response_note is not null and char_length(trim(p_response_note)) > 500 then
    return jsonb_build_object('success', false, 'error', 'A válasz legfeljebb 500 karakter lehet.');
  end if;

  if auth.uid() = quote.owner_id then
    if p_status not in ('viewed','replied','accepted','declined') then
      return jsonb_build_object('success', false, 'error', 'Érvénytelen állapot.');
    end if;
    if quote.status in ('accepted','declined','cancelled') then
      return jsonb_build_object('success', false, 'error', 'Ez az árajánlatkérés már lezárult.');
    end if;
    recipient := quote.requester_id;
  elsif auth.uid() = quote.requester_id then
    if p_status <> 'cancelled' or quote.status not in ('pending','viewed') then
      return jsonb_build_object('success', false, 'error', 'Csak válaszra váró árajánlatkérést vonhatsz vissza.');
    end if;
    recipient := quote.owner_id;
  else
    return jsonb_build_object('success', false, 'error', 'Csak a kérő vagy a vállalkozó módosíthatja az állapotot.');
  end if;

  update public.business_quote_requests
     set status = p_status,
         response_note = coalesce(nullif(trim(coalesce(p_response_note, '')), ''), response_note),
         responded_at = case when auth.uid() = owner_id then now() else responded_at end,
         updated_at = now()
   where id = p_quote_id;

  status_label := case p_status
    when 'viewed' then 'megtekintve'
    when 'replied' then 'válaszolt'
    when 'accepted' then 'elfogadva'
    when 'declined' then 'elutasítva'
    when 'cancelled' then 'visszavonva'
    else p_status end;
  message_text := 'Árajánlatkérés állapota: ' || status_label || ' (' || quote.service_name || ').';
  if nullif(trim(coalesce(p_response_note, '')), '') is not null then
    message_text := message_text || E'\n' || trim(p_response_note);
  end if;

  if quote.conversation_id is not null then
    insert into public.messages (conversation_id, sender_id, content, is_read)
    values (quote.conversation_id, auth.uid(), left(message_text, 2000), false);
    update public.conversations set last_message_at = now() where id = quote.conversation_id;
  end if;

  if to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is not null then
    begin
      perform public.enqueue_notification_both(
        recipient, 'message', 'Árajánlatkérés: ' || status_label,
        left(message_text, 160), '/messages',
        'business-quote-status:' || quote.id::text || ':' || p_status
      );
    exception when others then null;
    end;
  end if;

  return jsonb_build_object('success', true, 'status', p_status);
end $$;
revoke all on function public.decide_business_quote_request(uuid, text, text) from public, anon;
grant execute on function public.decide_business_quote_request(uuid, text, text) to authenticated;

commit;

select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'local_businesses'
      and column_name in ('service_area','availability_note'))
  + (select count(*) from pg_tables
      where schemaname = 'public' and tablename = 'business_quote_requests')
  + (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('create_business_quote_request','decide_business_quote_request'))
  + (select count(*) from pg_policies
      where schemaname = 'public' and tablename = 'business_quote_requests'
        and policyname = 'business_quote_requests_participant_read')
  as business_quote_requests;
