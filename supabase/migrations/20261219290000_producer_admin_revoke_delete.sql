-- PiacPro termelői admin javítás (2026-12-19)
-- Jogvisszavonáskor a profil és a termékek azonnal eltűnnek nyilvánosan.
-- Törléskor a termékek és képek törölhetők, a rendelési előzmény viszont
-- anonimizált termelőjelöléssel megmarad. Újrafuttatható.
-- Fontos: a 20261219170000_producer_share_search.sql után fusson.

begin;

alter table public.producers
  add column if not exists is_active boolean not null default true,
  add column if not exists rights_revoked_at timestamptz;

-- A már visszavont jogú profil SQL után azonnal rejtett legyen.
update public.producers pr
set is_active = false,
    rights_revoked_at = coalesce(pr.rights_revoked_at, now()),
    is_available_today = false
where not exists (
    select 1 from public.profiles p
    where p.id = pr.user_id
      and (p.is_producer_approved or p.role in ('owner', 'admin'))
  )
  and not exists (
    select 1 from public.producer_applications a
    where a.user_id = pr.user_id and a.status = 'approved'
  );

grant select (is_active, rights_revoked_at) on public.producers to anon, authenticated;

create or replace function public.producer_is_publicly_visible(p_producer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.producers pr
    join public.profiles p on p.id = pr.user_id
    where pr.id = p_producer_id
      and pr.is_active = true
      and (
        p.is_producer_approved
        or p.role in ('owner', 'admin')
        or exists (
          select 1 from public.producer_applications a
          where a.user_id = pr.user_id and a.status = 'approved'
        )
      )
  );
$$;

create or replace function public.producer_owner_id(p_producer_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select user_id from public.producers where id = p_producer_id;
$$;

revoke all on function public.producer_is_publicly_visible(uuid) from public;
revoke all on function public.producer_owner_id(uuid) from public;
grant execute on function public.producer_is_publicly_visible(uuid) to anon, authenticated;
grant execute on function public.producer_owner_id(uuid) to anon, authenticated;

-- A tulajdonos nem kapcsolhatja vissza saját magát jogvisszavonás után.
create or replace function public.protect_verified_flags()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select auth.uid()) is null or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.is_verified := false;
    new.is_local_favorite := false;
    new.avg_rating := 0;
    new.review_count := 0;
    if tg_table_name = 'producers' then
      new.is_active := exists (
        select 1 from public.profiles p
        where p.id = new.user_id and p.is_producer_approved
      ) or exists (
        select 1 from public.producer_applications a
        where a.user_id = new.user_id and a.status = 'approved'
      );
      new.rights_revoked_at := case when new.is_active then null else now() end;
    end if;
  else
    new.is_verified := old.is_verified;
    new.is_local_favorite := old.is_local_favorite;
    new.avg_rating := old.avg_rating;
    new.review_count := old.review_count;
    if tg_table_name = 'producers' then
      new.user_id := old.user_id;
      new.is_active := old.is_active;
      new.rights_revoked_at := old.rights_revoked_at;
    else
      new.owner_id := old.owner_id;
    end if;
  end if;
  return new;
end $$;

-- Minden régi, feltétel nélküli SELECT policy-t eltávolítunk, különben
-- a permissive policy-k OR kapcsolata továbbra is nyilvánossá tenné.
do $$
declare p record;
begin
  for p in
    select policyname
    from pg_policies
    where schemaname = 'public' and tablename = 'producers' and cmd = 'SELECT'
  loop
    execute format('drop policy if exists %I on public.producers', p.policyname);
  end loop;
end $$;

alter table public.producers enable row level security;
create policy piacpro_producers_select
  on public.producers for select to anon, authenticated
  using (
    public.producer_is_publicly_visible(id)
    or user_id = (select auth.uid())
    or public.is_admin()
  );

-- Termékek: rejtett termelő terméke sem látszik és nem szerkeszthető
-- nyilvánosan; tulajdonos/admin a takarításhoz továbbra is eléri.
do $$
declare p record;
begin
  for p in
    select policyname
    from pg_policies
    where schemaname = 'public' and tablename = 'producer_products'
  loop
    execute format('drop policy if exists %I on public.producer_products', p.policyname);
  end loop;
end $$;

alter table public.producer_products enable row level security;
create policy piacpro_producer_products_select
  on public.producer_products for select to anon, authenticated
  using (
    public.producer_is_publicly_visible(producer_id)
    or public.producer_owner_id(producer_id) = (select auth.uid())
    or public.is_admin()
  );
create policy piacpro_producer_products_insert
  on public.producer_products for insert to authenticated
  with check (
    public.is_admin()
    or (
      public.producer_owner_id(producer_id) = (select auth.uid())
      and public.producer_is_publicly_visible(producer_id)
      and not public.is_banned_user()
    )
  );
create policy piacpro_producer_products_update
  on public.producer_products for update to authenticated
  using (
    public.is_admin()
    or (
      public.producer_owner_id(producer_id) = (select auth.uid())
      and public.producer_is_publicly_visible(producer_id)
    )
  )
  with check (
    public.is_admin()
    or (
      public.producer_owner_id(producer_id) = (select auth.uid())
      and public.producer_is_publicly_visible(producer_id)
    )
  );
create policy piacpro_producer_products_delete
  on public.producer_products for delete to authenticated
  using (
    public.is_admin()
    or public.producer_owner_id(producer_id) = (select auth.uid())
  );

-- Rendelési előzmény: producer_id leválasztható, nem cascade törlődik.
do $$
declare
  v_constraint text;
begin
  if to_regclass('public.producer_orders') is not null then
    alter table public.producer_orders
      add column if not exists producer_display_name text;
    update public.producer_orders o
    set producer_display_name = pr.name
    from public.producers pr
    where pr.id = o.producer_id
      and o.producer_display_name is null;
    alter table public.producer_orders alter column producer_id drop not null;
    select conname into v_constraint
    from pg_constraint
    where conrelid = 'public.producer_orders'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) ilike '%references producers%'
    limit 1;
    if v_constraint is not null then
      execute format('alter table public.producer_orders drop constraint %I', v_constraint);
    end if;
    if not exists (
      select 1 from pg_constraint
      where conname = 'producer_orders_producer_id_fkey'
        and conrelid = 'public.producer_orders'::regclass
    ) then
      alter table public.producer_orders
        add constraint producer_orders_producer_id_fkey
        foreign key (producer_id) references public.producers(id) on delete set null;
    end if;
    grant select (producer_display_name) on public.producer_orders to authenticated;
  end if;

  if to_regclass('public.producer_order_confirmations') is not null then
    alter table public.producer_order_confirmations alter column producer_id drop not null;
    select conname into v_constraint
    from pg_constraint
    where conrelid = 'public.producer_order_confirmations'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) ilike '%references producers%'
    limit 1;
    if v_constraint is not null then
      execute format('alter table public.producer_order_confirmations drop constraint %I', v_constraint);
    end if;
    if not exists (
      select 1 from pg_constraint
      where conname = 'producer_order_confirmations_producer_id_fkey'
        and conrelid = 'public.producer_order_confirmations'::regclass
    ) then
      alter table public.producer_order_confirmations
        add constraint producer_order_confirmations_producer_id_fkey
        foreign key (producer_id) references public.producers(id) on delete set null;
    end if;
  end if;
end $$;

-- Képek: tulajdonos saját mappáját, Tulajdonos/Admin minden termelőképet
-- törölhet a Storage API-n keresztül. Közvetlen storage.objects törlés nincs.
do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists "Owner or admin can delete producer images" on storage.objects;
    drop policy if exists piacpro_producer_images_delete on storage.objects;
    create policy piacpro_producer_images_delete
      on storage.objects for delete to authenticated
      using (
        bucket_id = 'producer-images'
        and (
          (select auth.uid())::text = (storage.foldername(name))[1]
          or public.is_admin()
        )
      );
  end if;
end $$;

-- Egyetlen atomikus jogkezelés: jóváhagyáskor újra látható, elutasításkor
-- és visszavonáskor azonnal rejtett a meglévő profil és minden terméke.
create or replace function public.admin_set_producer_rights(
  p_user_id uuid,
  p_approved boolean,
  p_producer_id uuid default null,
  p_application_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_producer public.producers%rowtype;
  v_products_hidden integer := 0;
begin
  if (select auth.uid()) is null then
    raise exception 'Bejelentkezés szükséges a termelői jog módosításához';
  end if;
  if not public.is_admin() then
    raise exception 'Csak PiacPro Tulajdonos vagy Admin módosíthat termelői jogot';
  end if;
  if p_user_id is null or p_approved is null then
    raise exception 'Hiányzik a felhasználó vagy a termelői döntés';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'A felhasználó nem található';
  end if;

  if p_producer_id is not null then
    select * into v_producer
    from public.producers
    where id = p_producer_id
    for update;
    if not found then
      raise exception 'A termelői profil nem található';
    end if;
    if v_producer.user_id <> p_user_id then
      raise exception 'A termelői profil nem ehhez a felhasználóhoz tartozik';
    end if;
  else
    select * into v_producer
    from public.producers
    where user_id = p_user_id
    order by created_at
    limit 1
    for update;
  end if;

  if p_application_id is not null then
    update public.producer_applications
    set status = case when p_approved then 'approved' else 'rejected' end,
        reviewed_by = (select auth.uid()),
        reviewed_at = now()
    where id = p_application_id and user_id = p_user_id;
    if not found then
      raise exception 'A termelői kérelem nem található ehhez a felhasználóhoz';
    end if;
  elsif not p_approved then
    update public.producer_applications
    set status = 'rejected',
        reviewed_by = (select auth.uid()),
        reviewed_at = now()
    where user_id = p_user_id and status = 'approved';
  end if;

  update public.profiles
  set is_producer_approved = p_approved
  where id = p_user_id;

  if v_producer.id is not null then
    select count(*) into v_products_hidden
    from public.producer_products
    where producer_id = v_producer.id;
    update public.producers
    set is_active = p_approved,
        rights_revoked_at = case when p_approved then null else now() end,
        is_available_today = case when p_approved then is_available_today else false end
    where id = v_producer.id;
  end if;

  return jsonb_build_object(
    'user_id', p_user_id,
    'producer_id', v_producer.id,
    'approved', p_approved,
    'is_active', case when v_producer.id is null then null else p_approved end,
    'products_affected', v_products_hidden
  );
end $$;
revoke all on function public.admin_set_producer_rights(uuid, boolean, uuid, uuid) from public, anon;
grant execute on function public.admin_set_producer_rights(uuid, boolean, uuid, uuid) to authenticated;

-- Közös, ellenőrzött törlés adminnak és saját tulajdonosnak.
-- A rendelés nem vész el: producer_id null, megjelenített név anonimizált,
-- személyes megjegyzés törlődik, tételek/összeg/állapot megmarad.
create or replace function public.delete_producer_profile_checked(p_producer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_producer public.producers%rowtype;
  v_image_urls text[] := '{}';
  v_products_deleted integer := 0;
  v_orders_preserved integer := 0;
  v_confirmations_preserved integer := 0;
  v_reviews_deleted integer := 0;
begin
  if (select auth.uid()) is null then
    raise exception 'Bejelentkezés szükséges a termelői profil törléséhez';
  end if;
  select * into v_producer
  from public.producers
  where id = p_producer_id
  for update;
  if not found then
    raise exception 'A termelői profil nem található';
  end if;
  if not public.is_admin() and v_producer.user_id <> (select auth.uid()) then
    raise exception 'Csak PiacPro Tulajdonos, Admin vagy a profil tulajdonosa törölheti a termelői profilt';
  end if;

  select coalesce(array_agg(distinct image_url), '{}')
  into v_image_urls
  from (
    select v_producer.cover_url as image_url
    union all select v_producer.avatar_url
    union all
    select unnest(coalesce(images, '{}')) from public.producer_products
    where producer_id = p_producer_id
  ) images
  where image_url is not null and btrim(image_url) <> '';

  if to_regclass('public.producer_orders') is not null then
    execute 'select count(*) from public.producer_orders where producer_id = $1'
      into v_orders_preserved using p_producer_id;
    execute 'update public.producer_orders
             set producer_id = null,
                 producer_display_name = ''Törölt termelő'',
                 note = null,
                 updated_at = now()
             where producer_id = $1'
      using p_producer_id;
  end if;

  if to_regclass('public.producer_order_confirmations') is not null then
    execute 'select count(*) from public.producer_order_confirmations where producer_id = $1'
      into v_confirmations_preserved using p_producer_id;
    execute 'update public.producer_order_confirmations
             set producer_id = null, note = ''''
             where producer_id = $1'
      using p_producer_id;
  end if;

  if to_regclass('public.producer_reviews') is not null then
    execute 'delete from public.producer_reviews where producer_id = $1'
      using p_producer_id;
    get diagnostics v_reviews_deleted = row_count;
  end if;

  if to_regclass('public.profile_follows') is not null then
    execute 'delete from public.profile_follows
             where target_type = ''producer'' and target_id = $1'
      using p_producer_id;
  end if;

  delete from public.producer_products where producer_id = p_producer_id;
  get diagnostics v_products_deleted = row_count;

  update public.producer_applications
  set status = 'rejected',
      reviewed_by = (select auth.uid()),
      reviewed_at = now()
  where user_id = v_producer.user_id and status = 'approved';

  update public.profiles
  set is_producer_approved = false
  where id = v_producer.user_id;

  delete from public.producers where id = p_producer_id;
  if not found then
    raise exception 'A termelői profil törlése nem igazolható';
  end if;

  return jsonb_build_object(
    'deleted', true,
    'producer_id', p_producer_id,
    'user_id', v_producer.user_id,
    'products_deleted', v_products_deleted,
    'orders_preserved', v_orders_preserved,
    'confirmations_preserved', v_confirmations_preserved,
    'reviews_deleted', v_reviews_deleted,
    'image_urls', to_jsonb(v_image_urls)
  );
end $$;
revoke all on function public.delete_producer_profile_checked(uuid) from public, anon;
grant execute on function public.delete_producer_profile_checked(uuid) to authenticated;

-- Régi void visszatérésű változatok cseréje részletes eredményre.
drop function if exists public.admin_delete_producer(uuid);
create function public.admin_delete_producer(p_producer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Csak PiacPro Tulajdonos vagy Admin törölhet termelői profilt';
  end if;
  return public.delete_producer_profile_checked(p_producer_id);
end $$;
revoke all on function public.admin_delete_producer(uuid) from public, anon;
grant execute on function public.admin_delete_producer(uuid) to authenticated;

drop function if exists public.delete_own_producer(uuid);
create function public.delete_own_producer(p_producer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.producers
    where id = p_producer_id and user_id = (select auth.uid())
  ) then
    raise exception 'A termelői profil nem található vagy nem a tiéd';
  end if;
  return public.delete_producer_profile_checked(p_producer_id);
end $$;
revoke all on function public.delete_own_producer(uuid) from public, anon;
grant execute on function public.delete_own_producer(uuid) to authenticated;

-- Rejtett termelőhöz új rendelés és készletcsökkentő elfogadás sem indulhat.
create or replace function public.create_producer_order(
  p_conversation_id uuid,
  p_producer_id uuid,
  p_items jsonb,
  p_total numeric default null,
  p_note text default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_producer_user uuid;
  v_order_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Bejelentkezés szükséges';
  end if;
  if not public.producer_is_publicly_visible(p_producer_id) then
    raise exception 'A termelői profil jelenleg nem érhető el rendelésre';
  end if;
  select user_id into v_producer_user
  from public.producers where id = p_producer_id;
  if v_producer_user = (select auth.uid()) then
    raise exception 'Saját magadtól nem rendelhetsz';
  end if;
  if not exists (
    select 1 from public.conversations
    where id = p_conversation_id
      and ((buyer_id = (select auth.uid()) and seller_id = v_producer_user)
        or (seller_id = (select auth.uid()) and buyer_id = v_producer_user))
  ) then
    raise exception 'A beszélgetés nem található';
  end if;
  insert into public.producer_orders
    (conversation_id, producer_id, buyer_id, producer_user_id, items, total, note, producer_display_name)
  select p_conversation_id, p_producer_id, (select auth.uid()), v_producer_user,
         coalesce(p_items, '[]'::jsonb), p_total,
         nullif(btrim(coalesce(p_note, '')), ''), name
  from public.producers where id = p_producer_id
  returning id into v_order_id;
  return v_order_id;
end $$;
revoke all on function public.create_producer_order(uuid, uuid, jsonb, numeric, text) from public, anon;
grant execute on function public.create_producer_order(uuid, uuid, jsonb, numeric, text) to authenticated;

create or replace function public.confirm_producer_order(
  p_conversation_id uuid,
  p_producer_id uuid,
  p_items jsonb,
  p_note text default ''
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_producer_user_id uuid;
  v_item jsonb;
  v_product_id uuid;
  v_qty numeric;
  v_conf_id uuid;
begin
  select user_id into v_producer_user_id
  from public.producers where id = p_producer_id;
  if v_producer_user_id is null or v_producer_user_id <> (select auth.uid()) then
    return jsonb_build_object('error', 'Nincs jogosultságod ehhez a művelethez.');
  end if;
  if not public.producer_is_publicly_visible(p_producer_id) then
    return jsonb_build_object('error', 'A termelői jog visszavonása miatt a profil rejtett, rendelés nem fogadható el.');
  end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_product_id := (v_item->>'product_id')::uuid;
    v_qty := (v_item->>'quantity')::numeric;
    update public.producer_products
    set stock_quantity = case
          when stock_quantity is not null then greatest(0, stock_quantity - v_qty)
          else null end,
        is_available = case
          when stock_quantity is not null and (stock_quantity - v_qty) <= 0 then false
          else is_available end
    where id = v_product_id and producer_id = p_producer_id;
  end loop;
  insert into public.producer_order_confirmations
    (conversation_id, producer_id, confirmed_by, items, note)
  values (p_conversation_id, p_producer_id, (select auth.uid()), p_items, p_note)
  returning id into v_conf_id;
  return jsonb_build_object('success', true, 'confirmation_id', v_conf_id);
end $$;
revoke all on function public.confirm_producer_order(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.confirm_producer_order(uuid, uuid, jsonb, text) to authenticated;

notify pgrst, 'reload schema';
commit;

select
  (select count(*) from information_schema.columns
   where table_schema = 'public'
     and ((table_name = 'producers' and column_name in ('is_active', 'rights_revoked_at'))
       or (table_name = 'producer_orders' and column_name = 'producer_display_name')))
  + (select count(*) from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('producer_is_publicly_visible', 'admin_set_producer_rights',
                         'delete_producer_profile_checked', 'admin_delete_producer',
                         'delete_own_producer'))
  + (select count(*) from pg_policies
     where schemaname = 'public'
       and policyname in ('piacpro_producers_select',
                          'piacpro_producer_products_select'))
  + (select count(*) from pg_constraint
     where conname in ('producer_orders_producer_id_fkey',
                       'producer_order_confirmations_producer_id_fkey')
       and pg_get_constraintdef(oid) ilike '%on delete set null%')
  as producer_admin_revoke_delete;
-- Várt eredmény: producer_admin_revoke_delete = 12
