-- PiacPro P0 csomag (2026-12-19): termelői rendelés atomosság/idempotencia,
-- tétel-készlet-aktív ellenőrzés, rendelésenkénti állapot, koordináta-
-- kerekítés, állás moderáció guard + jelentkezés-állapotmegőrzés,
-- bump/kiemelés védelem. Újrafuttatható, adatot nem töröl.
-- Futtatás csak jóváhagyással; a felület SQL előtt tartalék úton működik.

begin;

-- =====================================================================
-- 1) Koordináta-kerekítés: nyilvános lat/lng legfeljebb 3 tizedes
--    (~100 m rács). Pontos lakcím koordinátája nem kerülhet ki.
-- =====================================================================
create or replace function public.round_public_coordinates()
returns trigger language plpgsql set search_path = public as $$
declare
  v jsonb := to_jsonb(new);
  k text;
  v_lat double precision;
  v_lng double precision;
begin
  foreach k in array array['lat', 'latitude'] loop
    if v ? k and v ->> k is not null then
      v_lat := (v ->> k)::double precision;
      if v_lat < -90 or v_lat > 90 or v_lat = 'NaN'::double precision then
        v := jsonb_set(v, array[k], 'null'::jsonb);
      else
        v := jsonb_set(v, array[k], to_jsonb(round(v_lat::numeric, 3)::double precision));
      end if;
    end if;
  end loop;
  foreach k in array array['lng', 'longitude'] loop
    if v ? k and v ->> k is not null then
      v_lng := (v ->> k)::double precision;
      if v_lng < -180 or v_lng > 180 or v_lng = 'NaN'::double precision then
        v := jsonb_set(v, array[k], 'null'::jsonb);
      else
        v := jsonb_set(v, array[k], to_jsonb(round(v_lng::numeric, 3)::double precision));
      end if;
    end if;
  end loop;
  -- Fél pár / (0,0) nem valós hely: mindkettő nullázódik.
  if (v ->> 'lat') is null or (v ->> 'lng') is null
     or ((v ->> 'lat')::double precision = 0 and (v ->> 'lng')::double precision = 0) then
    if v ? 'lat' then v := jsonb_set(v, array['lat'], 'null'::jsonb); end if;
    if v ? 'lng' then v := jsonb_set(v, array['lng'], 'null'::jsonb); end if;
  end if;
  if (v ->> 'latitude') is null or (v ->> 'longitude') is null
     or ((v ->> 'latitude')::double precision = 0 and (v ->> 'longitude')::double precision = 0) then
    if v ? 'latitude' then v := jsonb_set(v, array['latitude'], 'null'::jsonb); end if;
    if v ? 'longitude' then v := jsonb_set(v, array['longitude'], 'null'::jsonb); end if;
  end if;
  new := jsonb_populate_record(new, v);
  return new;
end $$;
revoke all on function public.round_public_coordinates() from public, anon, authenticated;

do $$
declare
  t text;
  cols text;
  sets text;
begin
  foreach t in array array['listings', 'producers', 'local_businesses'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    select string_agg(column_name, ', '), string_agg(
             format('%I = round(%I::numeric, 3)::double precision', column_name, column_name), ', ')
      into cols, sets
      from information_schema.columns
     where table_schema = 'public' and table_name = t
       and column_name in ('lat', 'lng', 'latitude', 'longitude');
    if cols is null then continue; end if;
    -- Meglévő pontos koordináták visszamenőleges kerekítése.
    execute format('update public.%I set %s where %s', t, sets,
      (select string_agg(format('%I is not null and %I <> round(%I::numeric, 3)::double precision',
                                column_name, column_name, column_name), ' or ')
         from information_schema.columns
        where table_schema = 'public' and table_name = t
          and column_name in ('lat', 'lng', 'latitude', 'longitude')));
    execute format('drop trigger if exists aaa_round_public_coordinates_trg on public.%I', t);
    execute format(
      'create trigger aaa_round_public_coordinates_trg before insert or update of %s '
      'on public.%I for each row execute function public.round_public_coordinates()', cols, t);
  end loop;
end $$;

-- =====================================================================
-- 2) Termelői rendelés: idempotencia-kulcs + üzenetkötés +
--    rendelésenkénti megerősítés (nem beszélgetésenkénti).
-- =====================================================================
alter table public.conversations
  add column if not exists context_key text;
alter table public.producer_orders
  add column if not exists producer_display_name text,
  add column if not exists client_request_id uuid,
  add column if not exists message_id uuid references public.messages(id) on delete set null;
create unique index if not exists producer_orders_buyer_request_uidx
  on public.producer_orders (buyer_id, client_request_id)
  where client_request_id is not null;
create index if not exists producer_orders_message_idx
  on public.producer_orders (message_id) where message_id is not null;
grant select (message_id, client_request_id) on public.producer_orders to authenticated;

alter table public.producer_order_confirmations
  add column if not exists order_id uuid references public.producer_orders(id) on delete set null;
create unique index if not exists producer_order_confirmations_order_uidx
  on public.producer_order_confirmations (order_id) where order_id is not null;
grant select (order_id) on public.producer_order_confirmations to authenticated;

-- Tételek validálása + összesítése + aktív/készlet ellenőrzés sorzárral.
-- Visszaadja a szerveroldali (név/egység/ár DB-ből) tételeket és összeget.
create or replace function public.validate_producer_order_items(
  p_producer_id uuid,
  p_items jsonb,
  p_lock boolean default true
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_item record;
  v_product record;
  v_items jsonb := '[]'::jsonb;
  v_total numeric := 0;
  v_has_unpriced boolean := false;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'A rendelés 1–50 tételt tartalmazhat';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where coalesce(e ->> 'product_id', '') !~
      '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       or coalesce(e ->> 'quantity', '') !~ '^[0-9]+(\.[0-9]+)?$'
  ) then
    raise exception 'Érvénytelen tétel a rendelésben';
  end if;
  -- Duplikált terméksorok összevonva, termékazonosító-sorrendben zárva
  -- (párhuzamos rendelések nem deadlockolnak és nem rendelnek túl).
  for v_item in
    select (e ->> 'product_id')::uuid as product_id,
           sum((e ->> 'quantity')::numeric) as quantity
      from jsonb_array_elements(p_items) e
     group by 1 order by 1
  loop
    if v_item.quantity <= 0 or v_item.quantity > 100000 then
      raise exception 'Érvénytelen mennyiség a rendelésben';
    end if;
    if p_lock then
      select id, name, unit, price, is_available, stock_quantity into v_product
        from public.producer_products
       where id = v_item.product_id and producer_id = p_producer_id
       for update;
    else
      select id, name, unit, price, is_available, stock_quantity into v_product
        from public.producer_products
       where id = v_item.product_id and producer_id = p_producer_id;
    end if;
    if not found then
      raise exception 'A rendelésben szereplő termék nem ehhez a termelőhöz tartozik';
    end if;
    if coalesce(v_product.is_available, false) is not true then
      raise exception 'A(z) % jelenleg nem elérhető, ezért nem rendelhető', v_product.name;
    end if;
    if v_product.stock_quantity is not null and v_product.stock_quantity < v_item.quantity then
      raise exception 'A(z) % készlete nem elég: % % van, % % kellene',
        v_product.name, v_product.stock_quantity, coalesce(v_product.unit, 'db'),
        v_item.quantity, coalesce(v_product.unit, 'db');
    end if;
    if v_product.price is null then
      v_has_unpriced := true;
    else
      v_total := v_total + v_product.price * v_item.quantity;
    end if;
    v_items := v_items || jsonb_build_object(
      'product_id', v_product.id, 'product_name', v_product.name,
      'quantity', v_item.quantity, 'unit', coalesce(v_product.unit, 'db'),
      'price', v_product.price);
  end loop;
  return jsonb_build_object(
    'items', v_items,
    'total', case when v_has_unpriced then null else v_total end);
end $$;
revoke all on function public.validate_producer_order_items(uuid, jsonb, boolean)
  from public, anon, authenticated;

-- Rendelő/termelő közös előfeltételei (láthatóság, tiltás, blokkolás).
create or replace function public.producer_order_parties(p_producer_id uuid)
returns table (producer_user_id uuid, producer_name text)
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_name text;
begin
  if auth.uid() is null then raise exception 'Bejelentkezés szükséges'; end if;
  select user_id, name into v_user, v_name from public.producers where id = p_producer_id;
  if v_user is null then raise exception 'A termelő nem található'; end if;
  if not public.producer_is_publicly_visible(p_producer_id) then
    raise exception 'A termelői profil jelenleg nem érhető el rendelésre';
  end if;
  if coalesce((select is_banned from public.profiles where id = auth.uid()), false) then
    raise exception 'Fiókod le van tiltva';
  end if;
  if exists (select 1 from public.user_blocks
             where (blocker_id = auth.uid() and blocked_id = v_user)
                or (blocker_id = v_user and blocked_id = auth.uid())) then
    raise exception 'Ezzel a felhasználóval nem indíthatsz rendelést';
  end if;
  return query select v_user, v_name;
end $$;
revoke all on function public.producer_order_parties(uuid) from public, anon, authenticated;

-- Atomi rendelésleadás: beszélgetés + üzenet + rendeléssor EGY
-- tranzakcióban, idempotencia-kulccsal. Újraküldés (dupla kattintás,
-- hálózati retry) ugyanazt a rendelést adja vissza, duplikátum nélkül.
create or replace function public.place_producer_order(
  p_producer_id uuid,
  p_items jsonb,
  p_note text default null,
  p_client_request_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_producer_user uuid;
  v_producer_name text;
  v_existing public.producer_orders%rowtype;
  v_validated jsonb;
  v_items jsonb;
  v_total numeric;
  v_conversation_id uuid;
  v_message_id uuid;
  v_order_id uuid;
  v_lines text;
  v_message text;
begin
  if auth.uid() is null then raise exception 'Bejelentkezés szükséges'; end if;
  if p_client_request_id is null then
    raise exception 'Hiányzó rendelési azonosító, próbáld újra';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'A megjegyzés legfeljebb 1000 karakter lehet';
  end if;
  -- Ugyanazon kulcs párhuzamos kérései sorba állnak, nem duplikálnak.
  perform pg_advisory_xact_lock(
    hashtextextended(auth.uid()::text || ':' || p_client_request_id::text, 0));
  select * into v_existing from public.producer_orders
   where buyer_id = auth.uid() and client_request_id = p_client_request_id;
  if found then
    return jsonb_build_object('success', true, 'already_exists', true,
      'order_id', v_existing.id, 'conversation_id', v_existing.conversation_id,
      'status', v_existing.status);
  end if;

  select producer_user_id, producer_name into v_producer_user, v_producer_name
    from public.producer_order_parties(p_producer_id);
  if v_producer_user = auth.uid() then
    raise exception 'Saját magadtól nem rendelhetsz';
  end if;

  v_validated := public.validate_producer_order_items(p_producer_id, p_items, true);
  v_items := v_validated -> 'items';
  v_total := (v_validated ->> 'total')::numeric;

  perform pg_advisory_xact_lock(
    hashtextextended('producer-conv:' || auth.uid()::text || ':' || p_producer_id::text, 0));
  select id into v_conversation_id from public.conversations
   where buyer_id = auth.uid() and seller_id = v_producer_user
     and context_key = 'producer:' || p_producer_id::text
   order by created_at asc limit 1
   for update;
  if v_conversation_id is null then
    insert into public.conversations
      (buyer_id, seller_id, context_key, last_message_at)
    values (auth.uid(), v_producer_user, 'producer:' || p_producer_id::text, now())
    returning id into v_conversation_id;
  end if;

  select string_agg(
           '• ' || (e ->> 'product_name') || ': '
           || trim(to_char((e ->> 'quantity')::numeric, 'FM999999999.999'))
           || ' ' || (e ->> 'unit')
           || case when e ->> 'price' is not null
                   then ' — ' || replace(to_char(
                          round((e ->> 'price')::numeric * (e ->> 'quantity')::numeric),
                          'FM999,999,999'), ',', ' ') || ' Ft'
                   else '' end,
           E'\n' order by ord)
    into v_lines
    from jsonb_array_elements(v_items) with ordinality as t(e, ord);
  v_message := 'Szia! Szeretnék rendelni:' || E'\n\n' || v_lines
    || case when v_total is not null and v_total > 0
            then E'\n\nBecsült összeg: '
                 || replace(to_char(round(v_total), 'FM999,999,999'), ',', ' ') || ' Ft'
            else '' end
    || case when nullif(btrim(coalesce(p_note, '')), '') is not null
            then E'\n\nMegjegyzés: ' || btrim(p_note) else '' end;
  if char_length(v_message) > 2000 then
    raise exception 'A rendelés üzenete túl hosszú, rövidítsd a megjegyzést';
  end if;

  insert into public.messages (conversation_id, sender_id, content, is_read)
  values (v_conversation_id, auth.uid(), v_message, false)
  returning id into v_message_id;

  insert into public.producer_orders
    (conversation_id, producer_id, buyer_id, producer_user_id, items, total,
     note, producer_display_name, client_request_id, message_id)
  values
    (v_conversation_id, p_producer_id, auth.uid(), v_producer_user, v_items,
     v_total, nullif(btrim(coalesce(p_note, '')), ''), v_producer_name,
     p_client_request_id, v_message_id)
  returning id into v_order_id;

  update public.conversations set last_message_at = now() where id = v_conversation_id;
  return jsonb_build_object('success', true, 'already_exists', false,
    'order_id', v_order_id, 'conversation_id', v_conversation_id, 'status', 'sent');
end $$;
revoke all on function public.place_producer_order(uuid, jsonb, text, uuid) from public, anon;
grant execute on function public.place_producer_order(uuid, jsonb, text, uuid) to authenticated;

-- Régi create_producer_order: ugyanazok az ellenőrzések (aktív/készlet/
-- láthatóság/blokkolás), kliensár figyelmen kívül. Azonos, még függő
-- rendelés 10 percen belüli ismétlése nem hoz létre duplikátumot.
create or replace function public.create_producer_order(
  p_conversation_id uuid,
  p_producer_id uuid,
  p_items jsonb,
  p_total numeric default null,
  p_note text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_producer_user uuid;
  v_producer_name text;
  v_validated jsonb;
  v_existing uuid;
  v_order_id uuid;
begin
  if auth.uid() is null then raise exception 'Bejelentkezés szükséges'; end if;
  select producer_user_id, producer_name into v_producer_user, v_producer_name
    from public.producer_order_parties(p_producer_id);
  if v_producer_user = auth.uid() then raise exception 'Saját magadtól nem rendelhetsz'; end if;
  if not exists (
    select 1 from public.conversations
    where id = p_conversation_id
      and ((buyer_id = auth.uid() and seller_id = v_producer_user)
        or (seller_id = auth.uid() and buyer_id = v_producer_user))
  ) then
    raise exception 'A beszélgetés nem található';
  end if;
  v_validated := public.validate_producer_order_items(p_producer_id, p_items, true);
  perform pg_advisory_xact_lock(
    hashtextextended('producer-order:' || p_conversation_id::text || ':' || auth.uid()::text, 0));
  select id into v_existing from public.producer_orders
   where conversation_id = p_conversation_id and buyer_id = auth.uid()
     and producer_id = p_producer_id and status = 'sent'
     and items = v_validated -> 'items'
     and coalesce(note, '') = coalesce(nullif(btrim(coalesce(p_note, '')), ''), '')
     and created_at > now() - interval '10 minutes'
   order by created_at desc limit 1;
  if v_existing is not null then return v_existing; end if;
  insert into public.producer_orders
    (conversation_id, producer_id, buyer_id, producer_user_id, items, total,
     note, producer_display_name)
  values
    (p_conversation_id, p_producer_id, auth.uid(), v_producer_user,
     v_validated -> 'items', (v_validated ->> 'total')::numeric,
     nullif(btrim(coalesce(p_note, '')), ''), v_producer_name)
  returning id into v_order_id;
  return v_order_id;
end $$;
revoke all on function public.create_producer_order(uuid, uuid, jsonb, numeric, text)
  from public, anon;
grant execute on function public.create_producer_order(uuid, uuid, jsonb, numeric, text)
  to authenticated;

-- Rendelés elfogadása: csak a rendelésben szereplő termékek, aktív +
-- készlet ellenőrzéssel, pontos levonással (nincs csendes túlrendelés),
-- rendelésenkénti idempotenciával. Mennyiség a termelő által módosítható.
create or replace function public.accept_producer_order(
  p_order_id uuid, p_items jsonb, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_order public.producer_orders%rowtype;
  v_validated jsonb;
  v_conf uuid;
  v_item record;
begin
  if auth.uid() is null then raise exception 'Bejelentkezés szükséges'; end if;
  select * into v_order from public.producer_orders where id = p_order_id for update;
  if not found then raise exception 'A rendelés nem található'; end if;
  if v_order.producer_user_id <> auth.uid() then
    raise exception 'Csak a termelő fogadhatja el a rendelést';
  end if;
  select id into v_conf from public.producer_order_confirmations where order_id = p_order_id;
  if v_conf is not null then
    return jsonb_build_object('success', true, 'already_accepted', true,
      'confirmation_id', v_conf, 'status', v_order.status);
  end if;
  -- 'accepted' megerősítés nélkül (régi kerülőút) itt fejezhető be egyszer;
  -- elutasított/átadott rendelés nem fogadható el újra.
  if v_order.status not in ('sent', 'accepted') then
    raise exception 'Ez a rendelés már nem fogadható el';
  end if;
  if v_order.producer_id is null
     or not public.producer_is_publicly_visible(v_order.producer_id) then
    raise exception 'A termelői profil jelenleg nem érhető el, a rendelés nem fogadható el';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e
    where not exists (
      select 1 from jsonb_array_elements(v_order.items) o
      where o ->> 'product_id' = e ->> 'product_id')
  ) or exists (
    select 1 from jsonb_array_elements(v_order.items) o
    where o ->> 'product_id' is not null
      and not exists (
        select 1 from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e
        where e ->> 'product_id' = o ->> 'product_id')
  ) then
    raise exception 'Csak a rendelésben szereplő termékek fogadhatók el, mindegyik tétellel';
  end if;
  v_validated := public.validate_producer_order_items(v_order.producer_id, p_items, true);
  for v_item in select * from jsonb_array_elements(v_validated -> 'items') loop
    update public.producer_products
       set stock_quantity = case when stock_quantity is not null
                                 then stock_quantity - (v_item.value ->> 'quantity')::numeric end,
           is_available = case when stock_quantity is not null
                                 and stock_quantity - (v_item.value ->> 'quantity')::numeric <= 0
                               then false else is_available end
     where id = (v_item.value ->> 'product_id')::uuid
       and producer_id = v_order.producer_id;
    if not found then raise exception 'A rendelt termék nem található a termelőnél'; end if;
  end loop;
  insert into public.producer_order_confirmations
    (conversation_id, producer_id, confirmed_by, items, note, order_id)
  values (v_order.conversation_id, v_order.producer_id, auth.uid(),
          v_validated -> 'items', coalesce(p_note, ''), p_order_id)
  returning id into v_conf;
  update public.producer_orders
     set status = 'accepted', accepted_at = coalesce(accepted_at, now()),
         items = v_validated -> 'items', total = (v_validated ->> 'total')::numeric,
         updated_at = now()
   where id = p_order_id;
  return jsonb_build_object('success', true, 'already_accepted', false,
    'confirmation_id', v_conf, 'status', 'accepted');
end $$;
revoke all on function public.accept_producer_order(uuid, jsonb, text) from public, anon;
grant execute on function public.accept_producer_order(uuid, jsonb, text) to authenticated;

-- Régi, rendeléssor nélküli üzenet megerősítése: csak ha nincs függő
-- rendeléssor a beszélgetésben (azt rendelésenként kell elfogadni),
-- és csak egyszer, aktív/készlet ellenőrzéssel.
create or replace function public.confirm_producer_order(
  p_conversation_id uuid, p_producer_id uuid, p_items jsonb, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_producer_user uuid;
  v_validated jsonb;
  v_existing uuid;
  v_conf uuid;
  v_item record;
begin
  select user_id into v_producer_user from public.producers where id = p_producer_id;
  if v_producer_user is null or v_producer_user <> auth.uid() then
    return jsonb_build_object('error', 'Nincs jogosultságod ehhez a művelethez.');
  end if;
  if not public.producer_is_publicly_visible(p_producer_id) then
    return jsonb_build_object('error', 'A termelői profil jelenleg nem érhető el, rendelés nem fogadható el.');
  end if;
  perform 1 from public.conversations
   where id = p_conversation_id and auth.uid() in (buyer_id, seller_id) for update;
  if not found then return jsonb_build_object('error', 'A beszélgetés nem található.'); end if;
  if exists (select 1 from public.producer_orders
             where conversation_id = p_conversation_id and status = 'sent') then
    return jsonb_build_object('error', 'Van függő rendelés ebben a beszélgetésben: azt a rendelés kártyáján fogadd el.');
  end if;
  select id into v_existing from public.producer_order_confirmations
   where conversation_id = p_conversation_id and order_id is null
   order by confirmed_at asc limit 1;
  if v_existing is not null then
    return jsonb_build_object('success', true, 'already_confirmed', true,
      'confirmation_id', v_existing);
  end if;
  begin
    v_validated := public.validate_producer_order_items(p_producer_id, p_items, true);
  exception when others then
    return jsonb_build_object('error', SQLERRM);
  end;
  for v_item in select * from jsonb_array_elements(v_validated -> 'items') loop
    update public.producer_products
       set stock_quantity = case when stock_quantity is not null
                                 then stock_quantity - (v_item.value ->> 'quantity')::numeric end,
           is_available = case when stock_quantity is not null
                                 and stock_quantity - (v_item.value ->> 'quantity')::numeric <= 0
                               then false else is_available end
     where id = (v_item.value ->> 'product_id')::uuid and producer_id = p_producer_id;
  end loop;
  insert into public.producer_order_confirmations
    (conversation_id, producer_id, confirmed_by, items, note)
  values (p_conversation_id, p_producer_id, auth.uid(),
          v_validated -> 'items', coalesce(p_note, ''))
  returning id into v_conf;
  return jsonb_build_object('success', true, 'confirmation_id', v_conf);
end $$;
revoke all on function public.confirm_producer_order(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.confirm_producer_order(uuid, uuid, jsonb, text) to authenticated;

-- Állapotváltás: 'accepted' csak accept_producer_order útján (készlet!),
-- azonos állapot ismétlése idempotens no-op.
create or replace function public.set_producer_order_status(p_order_id uuid, p_status text)
returns text language plpgsql security definer set search_path = public as $$
declare v_order public.producer_orders%rowtype;
begin
  if auth.uid() is null then raise exception 'Bejelentkezés szükséges'; end if;
  select * into v_order from public.producer_orders where id = p_order_id for update;
  if not found then raise exception 'A rendelés nem található'; end if;
  if p_status = v_order.status
     and auth.uid() in (v_order.producer_user_id, v_order.buyer_id) then
    return p_status;
  end if;
  if p_status = 'accepted' then
    raise exception 'Elfogadni a rendelés kártyáján lehet, készletcsökkentéssel';
  elsif p_status = 'rejected' then
    if v_order.producer_user_id <> auth.uid() then
      raise exception 'Csak a termelő dönthet a rendelésről';
    end if;
    if v_order.status <> 'sent' then
      raise exception 'Ez a rendelés már nem utasítható el';
    end if;
  elsif p_status = 'delivered' then
    if auth.uid() not in (v_order.producer_user_id, v_order.buyer_id) then
      raise exception 'Csak a rendelés résztvevője jelölheti átadottnak';
    end if;
    if v_order.status <> 'accepted' then
      raise exception 'Csak elfogadott rendelés jelölhető átadottnak';
    end if;
  else
    raise exception 'Ismeretlen rendelésállapot';
  end if;
  update public.producer_orders set
    status = p_status, updated_at = now(),
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
    rejected_at = case when p_status = 'rejected' then now() else rejected_at end
  where id = p_order_id;
  return p_status;
end $$;
revoke all on function public.set_producer_order_status(uuid, text) from public, anon;
grant execute on function public.set_producer_order_status(uuid, text) to authenticated;

-- =====================================================================
-- 3) Állás / álláskereső moderáció guard
--    - alacsony trust: feladáskor pending, önjóváhagyás nincs;
--    - jóváhagyott tartalom érdemi szerkesztése alacsony trustnál
--      újra pending (a jóváhagyás nem örökölhető át másik szövegre);
--    - elutasított/elrejtett tartalom szerkesztése újra pending
--      (felülvizsgálati út), puszta státuszfrissítés nem élesíti;
--    - moderátor (nem tulajdonos) csak moderation_status-t változtat.
-- =====================================================================
alter table public.jobs
  add column if not exists moderation_status text not null default 'pending',
  add column if not exists poster_trust_level integer not null default 1;
alter table public.job_seeker_ads
  add column if not exists moderation_status text not null default 'pending';
alter table public.job_applications
  add column if not exists viewed_at timestamptz,
  add column if not exists replied_at timestamptz;

create or replace function public.protect_job_moderation()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_trust integer;
  v_owner uuid;
  v_old jsonb;
  v_new jsonb;
  v_content_changed boolean;
begin
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  v_owner := case when tg_op = 'UPDATE'
    then coalesce(to_jsonb(old) ->> 'poster_id', to_jsonb(old) ->> 'user_id')::uuid
    else coalesce(to_jsonb(new) ->> 'poster_id', to_jsonb(new) ->> 'user_id')::uuid end;

  if tg_op = 'UPDATE' and public.is_moderator()
     and coalesce(to_jsonb(old) ->> 'poster_id', to_jsonb(old) ->> 'user_id')
         <> (select auth.uid())::text then
    v_old := to_jsonb(old) - 'moderation_status' - 'updated_at';
    v_new := to_jsonb(new) - 'moderation_status' - 'updated_at';
    if v_old <> v_new then
      raise exception 'Moderátor csak moderálási állapotot módosíthat.';
    end if;
    if new.moderation_status not in ('pending', 'active', 'rejected', 'hidden') then
      raise exception 'Érvénytelen moderálási állapot.';
    end if;
    return new;
  end if;

  select trust_level into v_trust from public.profiles where id = (select auth.uid());
  if tg_op = 'INSERT' then
    if coalesce(v_trust, 1) < 3 then
      new.moderation_status := 'pending';
    elsif new.moderation_status is distinct from 'pending' then
      -- Magas trust azonnal megjelenhet, de rejected/hidden nem adható fel.
      -- (A gyanús-tartalom trigger pendingje megmarad.)
      new.moderation_status := 'active';
    end if;
    if tg_table_name = 'jobs' then new.poster_trust_level := coalesce(v_trust, 1); end if;
    return new;
  end if;

  -- UPDATE tulajdonos / rendszertrigger (pl. jelentkezésszámláló) útja.
  if tg_table_name = 'jobs' then
    new.poster_id := old.poster_id;
    new.poster_trust_level := old.poster_trust_level;
  else
    new.user_id := old.user_id;
  end if;
  -- Érdemi tartalomváltozás: minden, ami nem státusz/időbélyeg/számláló.
  v_old := to_jsonb(old) - 'moderation_status' - 'status' - 'updated_at'
           - 'expires_at' - 'found_job_at' - 'applications_count'
           - 'successful_applicants_count' - 'job_rating_avg' - 'job_rating_count';
  v_new := to_jsonb(new) - 'moderation_status' - 'status' - 'updated_at'
           - 'expires_at' - 'found_job_at' - 'applications_count'
           - 'successful_applicants_count' - 'job_rating_avg' - 'job_rating_count';
  v_content_changed := v_old <> v_new;

  if v_content_changed and (select auth.uid()) = v_owner then
    if coalesce(old.moderation_status, 'pending') in ('rejected', 'hidden') then
      new.moderation_status := 'pending';
    elsif coalesce(old.moderation_status, 'pending') = 'active'
          and coalesce(v_trust, 1) < 3 then
      new.moderation_status := 'pending';
    else
      new.moderation_status := old.moderation_status;
    end if;
  else
    new.moderation_status := old.moderation_status;
  end if;

  -- Elutasított/elrejtett hirdetés puszta frissítéssel nem élesíthető.
  if (select auth.uid()) = v_owner
     and coalesce(new.status, '') = 'active'
     and coalesce(old.status, '') <> 'active'
     and coalesce(new.moderation_status, 'pending') in ('rejected', 'hidden') then
    new.status := old.status;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_job_moderation on public.jobs;
create trigger trg_protect_job_moderation before insert or update on public.jobs
  for each row execute function public.protect_job_moderation();
drop trigger if exists trg_protect_seeker_moderation on public.job_seeker_ads;
create trigger trg_protect_seeker_moderation before insert or update on public.job_seeker_ads
  for each row execute function public.protect_job_moderation();
revoke all on function public.protect_job_moderation() from public, anon, authenticated;

-- Moderátori elbírálás csak moderációs állapotot állít: lezárt hirdetést
-- jóváhagyás nem nyit újra, elutasítás nem zárja le a tulajdonos helyett.
create or replace function public.admin_moderate_job(job_id uuid, new_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'Nincs moderátor jogosultságod.'; end if;
  if new_status not in ('active', 'rejected', 'hidden', 'pending') then
    raise exception 'Érvénytelen moderálási állapot.';
  end if;
  update public.jobs set moderation_status = new_status, updated_at = now()
   where id = job_id;
  if not found then raise exception 'Az álláshirdetés nem található.'; end if;
end $$;
create or replace function public.admin_moderate_seeker_ad(seeker_ad_id uuid, new_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'Nincs moderátor jogosultságod.'; end if;
  if new_status not in ('active', 'rejected', 'hidden', 'pending') then
    raise exception 'Érvénytelen moderálási állapot.';
  end if;
  update public.job_seeker_ads set moderation_status = new_status, updated_at = now()
   where id = seeker_ad_id;
  if not found then raise exception 'Az álláskereső hirdetés nem található.'; end if;
end $$;
revoke all on function public.admin_moderate_job(uuid, text),
  public.admin_moderate_seeker_ad(uuid, text) from public, anon;
grant execute on function public.admin_moderate_job(uuid, text),
  public.admin_moderate_seeker_ad(uuid, text) to authenticated;

-- =====================================================================
-- 4) Jelentkezés: állapotmegőrzés
--    - csak nyilvános (active + jóváhagyott + nem lejárt) állásra;
--    - újrajelentkezés nem írja felül a munkaadó döntését
--      (viewed/replied/accepted/rejected megmarad), csak visszavont
--      jelentkezés indítható újra;
--    - munkaadó sem tudja visszaminősíteni/visszavonni a jelentkezést.
-- =====================================================================
drop policy if exists job_applications_insert on public.job_applications;
create policy job_applications_insert on public.job_applications
  for insert to authenticated
  with check (
    applicant_id = auth.uid()
    and status = 'applied'
    and char_length(coalesce(message, '')) <= 2000
    and exists (
      select 1 from public.jobs j
      where j.id = job_id and j.poster_id = employer_id
        and j.poster_id <> auth.uid() and j.status = 'active'
        and coalesce(j.moderation_status, 'pending') = 'active'
        and (j.expires_at is null or j.expires_at > now())
    )
    and not coalesce((select is_banned from public.profiles where id = auth.uid()), false)
    and not exists (select 1 from public.user_blocks b
                    where (b.blocker_id = auth.uid() and b.blocked_id = employer_id)
                       or (b.blocker_id = employer_id and b.blocked_id = auth.uid()))
  );

create or replace function public.guard_job_application_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.job_id <> old.job_id or new.applicant_id <> old.applicant_id
     or new.employer_id <> old.employer_id or new.created_at <> old.created_at then
    raise exception 'job_application_immutable';
  end if;
  new.viewed_at := old.viewed_at;
  new.replied_at := old.replied_at;
  if auth.uid() = old.employer_id then
    new.message := old.message;
    if new.status = old.status then
      null; -- idempotens ismétlés
    elsif old.status = 'applied' and new.status in ('viewed', 'replied', 'accepted', 'rejected') then
      null;
    elsif old.status = 'viewed' and new.status in ('replied', 'accepted', 'rejected') then
      null;
    elsif old.status = 'replied' and new.status in ('accepted', 'rejected') then
      null;
    elsif old.status = 'rejected' and new.status = 'accepted' then
      null; -- munkaadó meggondolhatja magát
    else
      raise exception 'job_application_employer_transition';
    end if;
  elsif auth.uid() = old.applicant_id then
    if old.status = 'accepted' then
      if new.status <> 'accepted' then
        raise exception 'job_application_accepted_locked';
      end if;
      new.message := old.message;
    elsif new.status = 'withdrawn' then
      new.message := old.message;
    elsif old.status = 'withdrawn' and new.status = 'applied' then
      new.viewed_at := null;
      new.replied_at := null;
    elsif new.status = old.status and old.status = 'applied' then
      null; -- üzenet javítása döntés előtt
    else
      -- viewed/replied/rejected -> applied tilos: döntés nem törölhető
      -- újrajelentkezéssel.
      raise exception 'job_application_applicant_transition';
    end if;
  elsif public.is_moderator() then
    if new.status <> old.status or new.message <> old.message then
      raise exception 'job_application_moderator_readonly';
    end if;
  else
    raise exception 'job_application_forbidden';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists job_applications_guard_trg on public.job_applications;
create trigger job_applications_guard_trg
  before update on public.job_applications
  for each row execute function public.guard_job_application_update();
revoke all on function public.guard_job_application_update() from public, anon, authenticated;

-- Atomi jelentkezés: meglévő döntés megőrzésével, versenyhelyzet nélkül.
create or replace function public.apply_to_job(p_job_id uuid, p_message text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_job public.jobs%rowtype;
  v_existing public.job_applications%rowtype;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Bejelentkezés szükséges'; end if;
  if char_length(btrim(coalesce(p_message, ''))) = 0
     or char_length(p_message) > 2000 then
    raise exception 'A jelentkezés üzenete 1–2000 karakter lehet';
  end if;
  if coalesce((select is_banned from public.profiles where id = auth.uid()), false) then
    raise exception 'Fiókod le van tiltva';
  end if;
  perform pg_advisory_xact_lock(
    hashtextextended('job-apply:' || p_job_id::text || ':' || auth.uid()::text, 0));
  select * into v_job from public.jobs where id = p_job_id for share;
  if not found then raise exception 'Az álláshirdetés nem található'; end if;
  if v_job.poster_id = auth.uid() then
    raise exception 'Saját álláshirdetésedre nem jelentkezhetsz';
  end if;
  if v_job.status <> 'active'
     or coalesce(v_job.moderation_status, 'pending') <> 'active'
     or (v_job.expires_at is not null and v_job.expires_at <= now()) then
    raise exception 'Ez az álláshirdetés jelenleg nem fogad jelentkezést';
  end if;
  if exists (select 1 from public.user_blocks b
             where (b.blocker_id = auth.uid() and b.blocked_id = v_job.poster_id)
                or (b.blocker_id = v_job.poster_id and b.blocked_id = auth.uid())) then
    raise exception 'Ezzel a felhasználóval nem indíthatsz jelentkezést';
  end if;
  select * into v_existing from public.job_applications
   where job_id = p_job_id and applicant_id = auth.uid() for update;
  if found then
    if v_existing.status = 'withdrawn' then
      update public.job_applications
         set status = 'applied', message = btrim(p_message),
             viewed_at = null, replied_at = null, updated_at = now()
       where id = v_existing.id;
      return jsonb_build_object('success', true, 'already_applied', false,
        'reapplied', true, 'application_id', v_existing.id, 'status', 'applied');
    end if;
    return jsonb_build_object('success', true, 'already_applied', true,
      'reapplied', false, 'application_id', v_existing.id, 'status', v_existing.status);
  end if;
  insert into public.job_applications (job_id, applicant_id, employer_id, message, status)
  values (p_job_id, auth.uid(), v_job.poster_id, btrim(p_message), 'applied')
  returning id into v_id;
  return jsonb_build_object('success', true, 'already_applied', false,
    'reapplied', false, 'application_id', v_id, 'status', 'applied');
end $$;
revoke all on function public.apply_to_job(uuid, text) from public, anon;
grant execute on function public.apply_to_job(uuid, text) to authenticated;

-- =====================================================================
-- 5) Bump / kiemelés védelem
--    - kiemelést csak admin adhat, lejárattal (featured_until);
--    - bump legfeljebb 24 óránként, csak nyilvános aktív hirdetésre,
--      created_at nem hamisítható (effective_at rendezi előre);
--    - közvetlen API-írás sem kerüli meg a guard triggert.
-- =====================================================================
alter table public.listings
  add column if not exists moderation_status text not null default 'active',
  add column if not exists bumped_at timestamptz,
  add column if not exists is_featured boolean not null default false,
  add column if not exists featured_until timestamptz;
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'listings'
                   and column_name = 'effective_at') then
    alter table public.listings
      add column effective_at timestamptz
      generated always as (greatest(created_at, coalesce(bumped_at, created_at))) stored;
  end if;
end $$;
create index if not exists listings_effective_at_idx
  on public.listings (status, moderation_status, effective_at desc);
grant select (bumped_at, is_featured, featured_until, effective_at)
  on public.listings to anon, authenticated;

create or replace function public.guard_listing_bump_featured()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.is_featured := false;
    new.featured_until := null;
    new.bumped_at := null;
    return new;
  end if;
  new.seller_id := old.seller_id;
  new.created_at := old.created_at;
  new.is_featured := old.is_featured;
  new.featured_until := old.featured_until;
  if new.bumped_at is distinct from old.bumped_at then
    if (select auth.uid()) = old.seller_id
       and coalesce(old.status, '') = 'active'
       and coalesce(old.moderation_status, 'active') = 'active'
       and greatest(old.created_at, coalesce(old.bumped_at, old.created_at))
           <= now() - interval '24 hours'
       and new.bumped_at is not null
       and new.bumped_at between now() - interval '5 minutes'
                             and now() + interval '5 minutes' then
      new.bumped_at := now();
    else
      new.bumped_at := old.bumped_at;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_listing_bump_featured on public.listings;
create trigger trg_guard_listing_bump_featured
  before insert or update on public.listings
  for each row execute function public.guard_listing_bump_featured();
revoke all on function public.guard_listing_bump_featured() from public, anon, authenticated;

create or replace function public.bump_listing(p_listing_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_listing public.listings%rowtype;
  v_last timestamptz;
  v_next timestamptz;
begin
  if auth.uid() is null then raise exception 'Bejelentkezés szükséges'; end if;
  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found then raise exception 'A hirdetés nem található'; end if;
  if v_listing.seller_id <> auth.uid() then
    raise exception 'Csak a saját hirdetésedet frissítheted';
  end if;
  if v_listing.status <> 'active'
     or coalesce(v_listing.moderation_status, 'active') <> 'active' then
    raise exception 'Csak nyilvános, aktív hirdetés frissíthető';
  end if;
  v_last := greatest(v_listing.created_at, coalesce(v_listing.bumped_at, v_listing.created_at));
  v_next := v_last + interval '24 hours';
  if v_next > now() then
    raise exception 'Következő frissítés % óra múlva lehetséges',
      ceil(extract(epoch from (v_next - now())) / 3600)::integer;
  end if;
  update public.listings set bumped_at = now(), updated_at = now()
   where id = p_listing_id
   returning bumped_at into v_last;
  return jsonb_build_object('success', true, 'bumped_at', v_last,
    'next_available_at', v_last + interval '24 hours');
end $$;
revoke all on function public.bump_listing(uuid) from public, anon;
grant execute on function public.bump_listing(uuid) to authenticated;

create or replace function public.admin_set_listing_featured(
  p_listing_id uuid, p_featured boolean, p_days integer default 7)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_until timestamptz;
begin
  if not public.is_admin() then
    raise exception 'Kiemelést csak admin állíthat';
  end if;
  if p_days is null or p_days not between 1 and 90 then
    raise exception 'A kiemelés 1–90 napra adható';
  end if;
  v_until := case when p_featured then now() + make_interval(days => p_days) end;
  update public.listings
     set is_featured = coalesce(p_featured, false), featured_until = v_until,
         updated_at = now()
   where id = p_listing_id;
  if not found then raise exception 'A hirdetés nem található'; end if;
  return jsonb_build_object('success', true, 'is_featured', coalesce(p_featured, false),
    'featured_until', v_until);
end $$;
revoke all on function public.admin_set_listing_featured(uuid, boolean, integer)
  from public, anon;
grant execute on function public.admin_set_listing_featured(uuid, boolean, integer)
  to authenticated;

notify pgrst, 'reload schema';
commit;

select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('place_producer_order', 'apply_to_job', 'bump_listing',
                        'admin_set_listing_featured')) as p0_rpcs,
  (select count(*) from pg_trigger
    where tgname in ('aaa_round_public_coordinates_trg',
                     'trg_guard_listing_bump_featured')
      and not tgisinternal) as p0_triggers;
