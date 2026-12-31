-- PiacPro üzenetjelzés javítása (2026-12-31, Vörös pontosítása):
-- NE a tulajdonos kapjon jelzést arról, hogy mások beszélgetnek,
-- hanem MINDENKI kapjon jelzést, ha írtak NEKI a PiacPrón.
--
-- A címzettnek szóló út alapja már éles (notify_on_message_trg,
-- notification_outbox, notification-sender 5 perces cronnal, web-push +
-- e-mail hozzájárulással). Ez a migráció azt teszi rendbe és teszi
-- bizonyíthatóvá:
--   1. Tulajdonosi üzenetjelzés levétele (ha korábbi csomagváltozat
--      triggerje élne), tulajdonos mások beszélgetéséről nem kap jelet.
--   2. Címzett = a beszélgetés másik résztvevője; feladó saját magának
--      nem kap jelzést.
--   3. Jelzésben nincs üzenettartalom (zárolt képernyőn sem látszik),
--      csak a feladó neve; kattintás a konkrét beszélgetést nyitja.
--   4. Üzenetsorozat nem csipogtat sorban: csak az első olvasatlan
--      üzenet jelez beszélgetésenként; olvasás után a következő újra jelez.
--   5. Saját tesztjelzés RPC minden bejelentkezett felhasználónak,
--      hogy a saját telefonján ellenőrizhesse a bekapcsolást.
--
-- Hozzájárulást nem kerül meg: push csak bekapcsolt push + élő
-- feliratkozás esetén megy, e-mail csak bekapcsolt összefoglalóval,
-- az "Új üzenet" kategória kikapcsolását az enqueue tiszteletben tartja.
-- Adatot nem töröl, újra futtatható.
begin;

-- 1. Tulajdonos ne kapjon jelzést mások üzenetváltásáról.
do $$
begin
  if to_regclass('public.messages') is not null then
    drop trigger if exists notify_owner_event_trg on public.messages;
  end if;
end $$;

-- 2-4. Címzettnek szóló üzenetjelzés.
create or replace function public.notify_on_message()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  conv record;
  recipient uuid;
  sender_name text;
  is_order boolean;
begin
  if coalesce(new.is_read, false) then return new; end if;
  select buyer_id, seller_id into conv
  from public.conversations where id = new.conversation_id;
  if not found then return new; end if;
  -- Csak a beszélgetés résztvevője kaphat jelzést, és csak a másik fél.
  if new.sender_id is distinct from conv.buyer_id
     and new.sender_id is distinct from conv.seller_id then
    return new;
  end if;
  recipient := case when conv.buyer_id = new.sender_id
                    then conv.seller_id else conv.buyer_id end;
  if recipient is null or recipient = new.sender_id then return new; end if;

  -- Csak az első olvasatlan üzenet csipogjon: ha ebben a beszélgetésben
  -- már van korábbi olvasatlan üzenete a címzettnek, arról már ment jelzés.
  if exists (
    select 1 from public.messages m
    where m.conversation_id = new.conversation_id
      and m.id <> new.id
      and m.sender_id = new.sender_id
      and coalesce(m.is_read, false) = false
  ) then
    return new;
  end if;

  select coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.username), ''))
    into sender_name
  from public.profiles p where p.id = new.sender_id;

  is_order := new.content like 'Rendelés%'
           or new.content like '%rendelés%elfogadtam%';
  perform public.enqueue_notification_both(
    recipient,
    case when is_order then 'order' else 'message' end,
    case when is_order then 'Rendelés a PiacPrón'
         else 'Új üzeneted érkezett a PiacPrón' end,
    case when sender_name is not null
         then sender_name || ' írt neked. Kattints a beszélgetés megnyitásához.'
         else 'Valaki írt neked. Kattints a beszélgetés megnyitásához.' end,
    '/chat/' || new.conversation_id::text,
    'msg:' || new.id::text
  );
  return new;
exception when others then
  return new; -- értesítési hiba sosem törheti az üzenetküldést
end $$;
revoke all on function public.notify_on_message() from public, anon, authenticated;

do $$
begin
  if to_regclass('public.messages') is not null then
    drop trigger if exists notify_on_message_trg on public.messages;
    create trigger notify_on_message_trg
      after insert on public.messages
      for each row execute function public.notify_on_message();
  end if;
end $$;

-- 5. Saját tesztjelzés: csak magának, percenként egyszer, okot ad vissza.
create or replace function public.send_my_message_test_alert()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := (select auth.uid());
  v_push jsonb;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  v_push := public.enqueue_notification(
    v_uid, 'push', 'message',
    'PiacPro tesztjelzés',
    'Ha ezt látod a telefonodon, csipogni fog, ha írnak neked a PiacPrón.',
    '/notifications',
    'my-message-test:' || to_char(date_trunc('minute', now()), 'YYYY-MM-DD-HH24-MI')
  );
  return jsonb_build_object('push', v_push);
end $$;
revoke all on function public.send_my_message_test_alert() from public, anon;
grant execute on function public.send_my_message_test_alert() to authenticated;

commit;

select
  (select count(*) from pg_trigger where tgname = 'notify_on_message_trg') as recipient_message_trigger,
  (select count(*) from pg_trigger
    where tgname = 'notify_owner_event_trg'
      and tgrelid = 'public.messages'::regclass) as owner_message_trigger_must_be_0,
  (to_regprocedure('public.send_my_message_test_alert()') is not null)::int as test_rpc;
