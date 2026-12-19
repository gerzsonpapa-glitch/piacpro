-- Értesítési triggerek: új üzenet / rendelés / árcsökkenés -> outbox.
-- A küldést a notification-sender Edge Function végzi (Resend + web-push),
-- csak akkor, ha a titkok be vannak állítva. Hozzájárulás nélkül az
-- enqueue_notification nem állít sorba semmit.

begin;

-- 'order' típus engedélyezése
alter table public.notification_outbox
  drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox
  add constraint notification_outbox_kind_check check (kind in (
    'saved_search', 'price_drop', 'message', 'order', 'community', 'system'
  ));

-- Mindkét csatornára sorba állít (hozzájárulás-ellenőrzés az enqueue-ban).
create or replace function public.enqueue_notification_both(
  p_user_id uuid, p_kind text, p_title text, p_body text,
  p_url_path text, p_dedupe_key text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.enqueue_notification(p_user_id, 'email', p_kind, p_title, p_body, p_url_path, p_dedupe_key);
  perform public.enqueue_notification(p_user_id, 'push', p_kind, p_title, p_body, p_url_path, p_dedupe_key);
end $$;
revoke all on function public.enqueue_notification_both(uuid, text, text, text, text, text)
  from public, anon, authenticated;

-- Új üzenet / rendelés: a beszélgetés másik résztvevője kap értesítést.
create or replace function public.notify_on_message()
returns trigger language plpgsql security definer set search_path = public as $$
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
  return new; -- értesítési hiba sosem törheti az üzenetküldést
end $$;

do $$
begin
  if to_regclass('public.messages') is not null then
    drop trigger if exists notify_on_message_trg on public.messages;
    create trigger notify_on_message_trg
      after insert on public.messages
      for each row execute function public.notify_on_message();
  end if;
end $$;

-- Árcsökkenés: a hirdetést kedvelők kapnak értesítést.
create or replace function public.notify_on_price_drop()
returns trigger language plpgsql security definer set search_path = public as $$
declare fav record;
begin
  if new.price is null or old.price is null or new.price >= old.price then
    return new;
  end if;
  for fav in
    select user_id from public.favorites where listing_id = new.id
  loop
    if fav.user_id <> new.user_id then
      perform public.enqueue_notification_both(
        fav.user_id, 'price_drop',
        'Árcsökkenés: ' || left(coalesce(new.title, 'hirdetés'), 80),
        'Új ár: ' || new.price::text || ' Ft (volt: ' || old.price::text || ' Ft)',
        '/listing/' || new.id::text,
        'price:' || new.id::text || ':' || new.price::text
      );
    end if;
  end loop;
  return new;
exception when others then
  return new;
end $$;

do $$
begin
  if to_regclass('public.listings') is not null
     and to_regclass('public.favorites') is not null then
    drop trigger if exists notify_on_price_drop_trg on public.listings;
    create trigger notify_on_price_drop_trg
      after update of price on public.listings
      for each row execute function public.notify_on_price_drop();
  end if;
end $$;

commit;

select
  (select count(*) from pg_trigger where tgname in ('notify_on_message_trg','notify_on_price_drop_trg')) as notification_triggers;
