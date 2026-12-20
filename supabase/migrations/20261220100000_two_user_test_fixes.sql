-- Kétfelhasználós teszt javításai: strukturált árajánlat + állás-számláló backfill.
begin;

create table if not exists public.message_price_offers (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  proposer_id uuid not null references auth.users(id) on delete cascade,
  amount_ft bigint not null check (amount_ft > 0 and amount_ft <= 100000000),
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'pending'
    check (status in ('pending','accepted','declined','countered','superseded')),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists message_price_offers_conv_idx
  on public.message_price_offers (conversation_id, created_at desc);
create unique index if not exists message_price_offers_one_pending_idx
  on public.message_price_offers (conversation_id) where status = 'pending';
alter table public.message_price_offers enable row level security;
drop policy if exists message_price_offers_select on public.message_price_offers;
create policy message_price_offers_select on public.message_price_offers
  for select to authenticated using (
    exists (select 1 from public.conversations c
      where c.id = conversation_id and (c.buyer_id = auth.uid() or c.seller_id = auth.uid()))
  );
revoke all on public.message_price_offers from public, anon, authenticated;
grant select on public.message_price_offers to authenticated;

create or replace function public.create_price_offer(
  p_conversation_id uuid, p_amount_ft bigint, p_note text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare conv record; offer_id uuid; amount_text text;
begin
  if auth.uid() is null then return jsonb_build_object('success', false, 'error', 'Bejelentkezés szükséges.'); end if;
  select buyer_id, seller_id into conv from public.conversations where id = p_conversation_id;
  if not found or (conv.buyer_id <> auth.uid() and conv.seller_id <> auth.uid()) then
    return jsonb_build_object('success', false, 'error', 'Csak a saját beszélgetésedben tehetsz árajánlatot.');
  end if;
  if exists (select 1 from public.user_blocks b
    where (b.blocker_id = conv.buyer_id and b.blocked_id = conv.seller_id)
       or (b.blocker_id = conv.seller_id and b.blocked_id = conv.buyer_id)) then
    return jsonb_build_object('success', false, 'error', 'Blokkolás miatt nem küldhetsz árajánlatot.');
  end if;
  if p_amount_ft is null or p_amount_ft <= 0 or p_amount_ft > 100000000 then
    return jsonb_build_object('success', false, 'error', 'Adj meg érvényes, egész forintösszeget.');
  end if;
  -- Korábbi függő ajánlat: ha a partneré volt, ez ellenajánlat.
  update public.message_price_offers
     set status = case when proposer_id <> auth.uid() then 'countered' else 'superseded' end,
         decided_by = case when proposer_id <> auth.uid() then auth.uid() else decided_by end,
         decided_at = case when proposer_id <> auth.uid() then now() else decided_at end
   where conversation_id = p_conversation_id and status = 'pending';
  insert into public.message_price_offers (conversation_id, proposer_id, amount_ft, note)
  values (p_conversation_id, auth.uid(), p_amount_ft, nullif(trim(coalesce(p_note,'')), ''))
  returning id into offer_id;
  amount_text := trim(to_char(p_amount_ft, 'FM999G999G999')) || ' Ft';
  insert into public.messages (conversation_id, sender_id, content, is_read)
  values (p_conversation_id, auth.uid(),
    'Árajánlatot teszek: ' || amount_text || '. Elfogadható neked ez az összeg? A beszélgetésben elfogadhatod, elutasíthatod vagy ellenajánlatot tehetsz.',
    false);
  update public.conversations set last_message_at = now() where id = p_conversation_id;
  return jsonb_build_object('success', true, 'offer_id', offer_id);
end $$;
revoke all on function public.create_price_offer(uuid, bigint, text) from public, anon;
grant execute on function public.create_price_offer(uuid, bigint, text) to authenticated;

create or replace function public.decide_price_offer(
  p_offer_id uuid, p_accept boolean
) returns jsonb language plpgsql security definer set search_path = public as $$
declare prop record; conv record; amount_text text;
begin
  if auth.uid() is null then return jsonb_build_object('success', false, 'error', 'Bejelentkezés szükséges.'); end if;
  select * into prop from public.message_price_offers where id = p_offer_id;
  if not found then return jsonb_build_object('success', false, 'error', 'Az árajánlat nem található.'); end if;
  select buyer_id, seller_id into conv from public.conversations where id = prop.conversation_id;
  if not found or (conv.buyer_id <> auth.uid() and conv.seller_id <> auth.uid()) then
    return jsonb_build_object('success', false, 'error', 'Csak a beszélgetés résztvevője válaszolhat.');
  end if;
  if prop.proposer_id = auth.uid() then
    return jsonb_build_object('success', false, 'error', 'Saját árajánlatodat nem fogadhatod el.');
  end if;
  update public.message_price_offers
     set status = case when p_accept then 'accepted' else 'declined' end,
         decided_by = auth.uid(), decided_at = now()
   where id = p_offer_id and status = 'pending';
  if not found then return jsonb_build_object('success', false, 'error', 'Erre az árajánlatra már válasz született.'); end if;
  amount_text := trim(to_char(prop.amount_ft, 'FM999G999G999')) || ' Ft';
  insert into public.messages (conversation_id, sender_id, content, is_read)
  values (prop.conversation_id, auth.uid(),
    case when p_accept then 'Elfogadom az árajánlatot: ' || amount_text || '. Egyeztessünk az átvételről!'
         else 'Ez az összeg nekem nem jó (' || amount_text || '). Tegyél másik ajánlatot, kérlek.' end,
    false);
  update public.conversations set last_message_at = now() where id = prop.conversation_id;
  return jsonb_build_object('success', true);
end $$;
revoke all on function public.decide_price_offer(uuid, boolean) from public, anon;
grant execute on function public.decide_price_offer(uuid, boolean) to authenticated;

-- Állás jelentkező-számláló: guard ne írja vissza a karbantartó backfillt,
-- közvetlen kliensfrissítés továbbra sem hamisíthat.
do $$
begin
  if to_regprocedure('public.guard_job_stats_columns()') is not null then
    create or replace function public.guard_job_stats_columns()
    returns trigger language plpgsql security definer set search_path = public as $fn$
    begin
      if pg_trigger_depth() <= 1 and current_user not in ('postgres', 'service_role') then
        new.applications_count := old.applications_count;
        new.successful_applicants_count := old.successful_applicants_count;
        new.job_rating_avg := old.job_rating_avg;
        new.job_rating_count := old.job_rating_count;
      end if;
      return new;
    end $fn$;
  end if;
  if to_regprocedure('public.recalc_job_stats(uuid)') is not null then
    revoke all on function public.recalc_job_stats(uuid) from public, anon, authenticated;
    perform public.recalc_job_stats(id) from public.jobs;
  end if;
end $$;

-- Ellenőrző értékek
select
  (select count(*) from pg_proc where proname in ('create_price_offer','decide_price_offer')) as price_offer_rpcs,
  (select count(*) from public.jobs j where j.applications_count <>
    (select count(*) from public.job_applications a where a.job_id = j.id and a.status <> 'withdrawn')) as job_counter_mismatches;

commit;
