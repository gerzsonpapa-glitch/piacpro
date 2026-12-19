-- Üzenetek csomag: szándék gombok, strukturált átvételi időpont-javaslat,
-- olvasott jelzés, új üzenet értesítési outboxba.
-- Online állapot szándékosan NINCS: csak olvasott jelzés (seen_at).
-- A küldést a notification-sender Edge Function végzi, hozzájárulással.

begin;

-- Olvasott jelzés oszlop és olvasatlan index (ha még hiányozna).
alter table public.messages
  add column if not exists is_read boolean not null default false,
  add column if not exists seen_at timestamptz;
create index if not exists messages_unread_idx
  on public.messages (conversation_id) where is_read = false;

-- Átvételi hely és idő strukturált javaslata.
create table if not exists public.message_pickup_proposals (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  proposer_id uuid not null references auth.users(id) on delete cascade,
  place text not null check (char_length(place) between 2 and 200),
  starts_at timestamptz not null,
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'superseded')),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists message_pickup_proposals_conv_idx
  on public.message_pickup_proposals (conversation_id, created_at desc);
-- Beszélgetésenként legfeljebb egy függő javaslat.
create unique index if not exists message_pickup_proposals_one_pending_idx
  on public.message_pickup_proposals (conversation_id) where status = 'pending';

alter table public.message_pickup_proposals enable row level security;

drop policy if exists message_pickup_proposals_select on public.message_pickup_proposals;
create policy message_pickup_proposals_select
  on public.message_pickup_proposals for select to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (c.buyer_id = auth.uid() or c.seller_id = auth.uid())
    )
  );
-- Írás csak a lenti RPC-ken keresztül, direkt insert/update nincs.
revoke all on public.message_pickup_proposals from public, anon, authenticated;
grant select on public.message_pickup_proposals to authenticated;

create or replace function public.create_pickup_proposal(
  p_conversation_id uuid, p_place text, p_starts_at timestamptz, p_note text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  conv record;
  proposal_id uuid;
  when_text text;
begin
  if auth.uid() is null then
    return jsonb_build_object('success', false, 'error', 'Bejelentkezés szükséges.');
  end if;
  select buyer_id, seller_id into conv
  from public.conversations where id = p_conversation_id;
  if not found or (conv.buyer_id <> auth.uid() and conv.seller_id <> auth.uid()) then
    return jsonb_build_object('success', false, 'error', 'Csak a saját beszélgetésedben javasolhatsz időpontot.');
  end if;
  if exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = conv.buyer_id and b.blocked_id = conv.seller_id)
       or (b.blocker_id = conv.seller_id and b.blocked_id = conv.buyer_id)
  ) then
    return jsonb_build_object('success', false, 'error', 'Blokkolás miatt nem küldhetsz javaslatot.');
  end if;
  if p_place is null or char_length(trim(p_place)) < 2 or char_length(trim(p_place)) > 200 then
    return jsonb_build_object('success', false, 'error', 'Add meg az átvétel helyét.');
  end if;
  if p_starts_at is null or p_starts_at < now() - interval '1 hour'
     or p_starts_at > now() + interval '180 days' then
    return jsonb_build_object('success', false, 'error', 'Adj meg érvényes, jövőbeli időpontot.');
  end if;

  update public.message_pickup_proposals
     set status = 'superseded'
   where conversation_id = p_conversation_id and status = 'pending';

  insert into public.message_pickup_proposals
    (conversation_id, proposer_id, place, starts_at, note)
  values (p_conversation_id, auth.uid(), trim(p_place), p_starts_at, nullif(trim(coalesce(p_note, '')), ''))
  returning id into proposal_id;

  when_text := to_char(p_starts_at at time zone 'Europe/Budapest', 'YYYY. MM. DD. HH24:MI');
  insert into public.messages (conversation_id, sender_id, content, is_read)
  values (
    p_conversation_id, auth.uid(),
    'Átvételi időpontot javaslok: ' || when_text || ', helyszín: ' || trim(p_place) || '. Megfelel neked? A javaslatot a beszélgetés tetején elfogadhatod vagy módosíthatod.',
    false
  );
  update public.conversations set last_message_at = now() where id = p_conversation_id;

  return jsonb_build_object('success', true, 'proposal_id', proposal_id);
end $$;
revoke all on function public.create_pickup_proposal(uuid, text, timestamptz, text) from public, anon;
grant execute on function public.create_pickup_proposal(uuid, text, timestamptz, text) to authenticated;

create or replace function public.decide_pickup_proposal(
  p_proposal_id uuid, p_accept boolean
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  prop record;
  conv record;
  when_text text;
begin
  if auth.uid() is null then
    return jsonb_build_object('success', false, 'error', 'Bejelentkezés szükséges.');
  end if;
  select * into prop from public.message_pickup_proposals where id = p_proposal_id;
  if not found then
    return jsonb_build_object('success', false, 'error', 'A javaslat nem található.');
  end if;
  select buyer_id, seller_id into conv
  from public.conversations where id = prop.conversation_id;
  if not found or (conv.buyer_id <> auth.uid() and conv.seller_id <> auth.uid()) then
    return jsonb_build_object('success', false, 'error', 'Csak a beszélgetés résztvevője válaszolhat.');
  end if;
  if prop.proposer_id = auth.uid() then
    return jsonb_build_object('success', false, 'error', 'Saját javaslatodat nem fogadhatod el, módosíthatod új javaslattal.');
  end if;
  if prop.status <> 'pending' then
    return jsonb_build_object('success', false, 'error', 'Erre a javaslatra már válasz született.');
  end if;

  update public.message_pickup_proposals
     set status = case when p_accept then 'accepted' else 'declined' end,
         decided_by = auth.uid(), decided_at = now()
   where id = p_proposal_id and status = 'pending';
  if not found then
    return jsonb_build_object('success', false, 'error', 'Erre a javaslatra már válasz született.');
  end if;

  when_text := to_char(prop.starts_at at time zone 'Europe/Budapest', 'YYYY. MM. DD. HH24:MI');
  insert into public.messages (conversation_id, sender_id, content, is_read)
  values (
    prop.conversation_id, auth.uid(),
    case when p_accept
      then 'Elfogadom az átvételi időpontot: ' || when_text || ', helyszín: ' || prop.place || '. Ott találkozunk!'
      else 'Ez az időpont nekem nem jó (' || when_text || ', ' || prop.place || '). Javasolj másik időpontot, kérlek.'
    end,
    false
  );
  update public.conversations set last_message_at = now() where id = prop.conversation_id;

  return jsonb_build_object('success', true);
end $$;
revoke all on function public.decide_pickup_proposal(uuid, boolean) from public, anon;
grant execute on function public.decide_pickup_proposal(uuid, boolean) to authenticated;

-- Új üzenet -> értesítési outbox (mindkét csatorna, hozzájárulással).
-- Ha a korábbi trigger már él, ez ugyanazt állítja be újra.
do $$
begin
  if to_regclass('public.notification_outbox') is not null
     and to_regprocedure('public.enqueue_notification_both(uuid,text,text,text,text,text)') is not null then
    create or replace function public.notify_on_message()
    returns trigger language plpgsql security definer set search_path = public as $fn$
    declare
      conv record;
      recipient uuid;
      is_order boolean;
    begin
      select buyer_id, seller_id into conv
      from public.conversations where id = new.conversation_id;
      if not found then return new; end if;
      recipient := case when conv.buyer_id = new.sender_id then conv.seller_id else conv.buyer_id end;
      if recipient is null or recipient = new.sender_id then return new; end if;
      is_order := new.content like 'Rendelés%' or new.content like '%rendelés%elfogadtam%';
      perform public.enqueue_notification_both(
        recipient,
        case when is_order then 'order' else 'message' end,
        case when is_order then 'Rendelés a PiacPrón' else 'Új üzeneted érkezett' end,
        left(coalesce(new.content, ''), 160),
        '/messages',
        'msg:' || new.id::text
      );
      return new;
    exception when others then
      return new;
    end $fn$;
    drop trigger if exists notify_on_message_trg on public.messages;
    create trigger notify_on_message_trg
      after insert on public.messages
      for each row execute function public.notify_on_message();
  end if;
end $$;

-- Realtime a javaslatokra is (ha a publikáció létezik).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public' and tablename = 'message_pickup_proposals'
     ) then
    alter publication supabase_realtime add table public.message_pickup_proposals;
  end if;
exception when others then
  null;
end $$;

commit;

select (
  (to_regclass('public.message_pickup_proposals') is not null)::int
  + (to_regprocedure('public.create_pickup_proposal(uuid,text,timestamptz,text)') is not null)::int
  + (to_regprocedure('public.decide_pickup_proposal(uuid,boolean)') is not null)::int
  + (select count(*) from pg_trigger where tgname = 'notify_on_message_trg')
) as message_intents_pickup;
