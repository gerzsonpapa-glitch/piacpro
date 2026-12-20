-- PiacPro E2E javítócsomag 2026-12-20 (push/SQL csak Vörös jóváhagyásával)
-- 1) Második termelői rendelés ugyanabban a chatben: élő DB-ben maradt
--    beszélgetésenkénti unique a producer_order_confirmations táblán
--    (repóban nincs ilyen), ez adta a 23505 duplicate key hibát és
--    görgette vissza a készletlevonást is. Csak conversation_id-t
--    tartalmazó unique constraint/index törlődik, az order_id unique marad.
-- 4) Értékelésszámláló: protect_profile_privileges nem-admin értékelőnél
--    némán visszaállította a számlálókat; rendszer-számláló frissítés
--    piacpro.system_counters jelzéssel mehet, minden más védelem marad.
--    Tulajdonos-diffből rank/level kizárva (rendszerfrissítés).
-- 6) get_profile_sold_count: eladott hirdetés + átadott termelői rendelés.
begin;

do $$
declare r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.producer_order_confirmations'::regclass
      and con.contype = 'u'
      and exists (
        select 1 from unnest(con.conkey) k
        join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k
        where a.attname = 'conversation_id'
      )
  loop
    execute format('alter table public.producer_order_confirmations drop constraint %I', r.conname);
  end loop;
  for r in
    select i.indexname
    from pg_indexes i
    where i.schemaname = 'public'
      and i.tablename = 'producer_order_confirmations'
      and i.indexdef ilike '%unique%'
      and i.indexdef ilike '%conversation_id%'
  loop
    execute format('drop index if exists public.%I', r.indexname);
  end loop;
end $$;

create unique index if not exists producer_order_confirmations_order_uidx
  on public.producer_order_confirmations(order_id) where order_id is not null;

create or replace function public.protect_profile_privileges()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_diff jsonb;
begin
  if (select auth.uid()) is null then return new; end if; -- service/internal
  if tg_op='INSERT' then
    if not public.is_owner() then
      new.role:='user'; new.is_admin:=false; new.is_super_admin:=false;
      new.ai_access:=false; new.is_banned:=false; new.verified:=false;
      new.is_shop_owner:=false; new.is_business_owner:=false;
      new.is_producer_approved:=false; new.is_business_approved:=false;
      new.trust_level:=1; new.level:=1; new.rank_level:=1;
      new.total_sales:=0; new.avg_rating:=0; new.total_reviews:=0;
    end if;
    return new;
  end if;

  new.id:=old.id;
  -- Szerepkör-jogok: csak tulajdonos változtathatja, tulajdonosi sor nem
  -- fokozható le senki által (set_user_role is ezt őrzi).
  if old.role='owner' then
    new.role:='owner'; new.is_admin:=true; new.is_super_admin:=true;
    if not public.is_owner() then
      -- Rendszerfrissítés (last_seen, számlálók) mehet, identitás/jog nem.
      v_diff := (to_jsonb(new) - 'last_seen' - 'updated_at' - 'total_sales'
                 - 'avg_rating' - 'total_reviews' - 'positive_ratio' - 'rank_level' - 'rank_title' - 'level' - 'level_title');
      if v_diff <> (to_jsonb(old) - 'last_seen' - 'updated_at' - 'total_sales'
                    - 'avg_rating' - 'total_reviews' - 'positive_ratio' - 'rank_level' - 'rank_title' - 'level' - 'level_title') then
        raise exception 'A PiacPro Tulajdonos profilja nem módosítható.';
      end if;
    end if;
  elsif not public.is_owner() then
    new.role:=old.role; new.is_admin:=old.is_admin;
    new.is_super_admin:=old.is_super_admin;
  else
    -- Tulajdonos ad szerepet: is_admin szinkronban marad a role-lal.
    new.is_admin := (new.role in ('owner','admin'));
    new.is_super_admin := (new.role='owner');
  end if;

  if not public.is_admin() then
    new.ai_access:=old.ai_access; new.is_banned:=old.is_banned;
    new.verified:=old.verified; new.is_shop_owner:=old.is_shop_owner;
    new.is_producer_approved:=old.is_producer_approved;
    new.is_business_approved:=old.is_business_approved;
    new.trust_level:=old.trust_level;
    if coalesce(current_setting('piacpro.system_counters', true),'') <> '1' then
      new.level:=old.level;
      new.level_title:=old.level_title; new.rank_level:=old.rank_level;
      new.rank_title:=old.rank_title; new.total_sales:=old.total_sales;
      new.avg_rating:=old.avg_rating; new.total_reviews:=old.total_reviews;
      new.positive_ratio:=old.positive_ratio;
    end if;
    -- Vállalkozó-jelzés nem hamisítható, de valós vállalkozással igazodik:
    -- így a jóváhagyott vállalkozó profil-létrehozása után a jelzés él.
    if to_regclass('public.local_businesses') is not null then
      new.is_business_owner := exists (
        select 1 from public.local_businesses b where b.owner_id=old.id);
    else
      new.is_business_owner:=old.is_business_owner;
    end if;
  end if;

  -- Elfogadás/üdvözlő időpont: csak null -> most, törlés/visszadátum nem.
  if old.terms_accepted_at is not null then
    new.terms_accepted_at:=old.terms_accepted_at;
  elsif new.terms_accepted_at is not null then
    new.terms_accepted_at:=now();
  end if;
  if old.privacy_acknowledged_at is not null then
    new.privacy_acknowledged_at:=old.privacy_acknowledged_at;
  elsif new.privacy_acknowledged_at is not null then
    new.privacy_acknowledged_at:=now();
  end if;
  if old.age_confirmed_at is not null then
    new.age_confirmed_at:=old.age_confirmed_at;
  elsif new.age_confirmed_at is not null then
    new.age_confirmed_at:=now();
  end if;
  if old.welcome_email_queued_at is not null then
    new.welcome_email_queued_at:=old.welcome_email_queued_at;
  elsif new.welcome_email_queued_at is not null then
    new.welcome_email_queued_at:=now();
  end if;
  return new;
end $$;

-- Számláló-frissítő függvények rendszerjelzéssel
create or replace function public.recalc_profile_rating(p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_total integer; v_avg numeric; v_positive integer; v_sales integer;
  v_ratio integer; v_rank_level integer; v_rank_title text;
begin
  select count(*)::integer, coalesce(avg(score),0),
         count(*) filter (where score >= 4)::integer
    into v_total, v_avg, v_positive
    from public.listing_reviews where reviewed_id = p_user_id;
  select coalesce(total_sales,0) into v_sales from public.profiles where id = p_user_id;
  v_ratio := case when v_total > 0 then (v_positive * 100 / v_total) else 0 end;
  if coalesce(v_sales,0) >= 50 and v_ratio >= 90 then v_rank_level:=5; v_rank_title:='PiacPro Partner';
  elsif coalesce(v_sales,0) >= 50 then v_rank_level:=4; v_rank_title:='Kiemelt Eladó';
  elsif coalesce(v_sales,0) >= 25 then v_rank_level:=3; v_rank_title:='Profi Eladó';
  elsif coalesce(v_sales,0) >= 5 and v_total >= 5 then v_rank_level:=2; v_rank_title:='Megbízható Eladó';
  else v_rank_level:=1; v_rank_title:='Újonc'; end if;
  perform set_config('piacpro.system_counters','1',true);
  update public.profiles set total_reviews=v_total, avg_rating=round(v_avg,2),
    positive_ratio=v_ratio, rank_level=v_rank_level, rank_title=v_rank_title
   where id = p_user_id;
  perform set_config('piacpro.system_counters','0',true);
end $$;
revoke all on function public.recalc_profile_rating(uuid) from public, anon, authenticated;

create or replace function public.update_seller_rank()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.recalc_profile_rating(new.reviewed_id);
  return new;
end $$;

create or replace function public.update_seller_rank_by_id(p_seller_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.recalc_profile_rating(p_seller_id);
end $$;

-- Meglévő értékelések számlálóinak újraszámolása (adat nem törlődik)
do $$
declare r record;
begin
  for r in select distinct reviewed_id from public.listing_reviews where reviewed_id is not null loop
    perform public.recalc_profile_rating(r.reviewed_id);
  end loop;
end $$;

create or replace function public.get_profile_sold_count(p_profile_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select (
    (select count(*) from public.listings where seller_id = p_profile_id and status = 'sold')
    + (select count(*) from public.producer_orders where producer_user_id = p_profile_id and status = 'delivered')
  )::integer;
$$;
revoke all on function public.get_profile_sold_count(uuid) from public;
grant execute on function public.get_profile_sold_count(uuid) to anon, authenticated;

commit;

-- Ellenőrző értékek (elvárt: conversation_unique=0, order_unique=1,
-- sold_count_rpc=1, system_counters_guard=1)
select
  (select count(*) from pg_indexes where schemaname='public'
     and tablename='producer_order_confirmations'
     and indexdef ilike '%unique%' and indexdef ilike '%conversation_id%') as conversation_unique,
  (select count(*) from pg_indexes where schemaname='public'
     and indexname='producer_order_confirmations_order_uidx') as order_unique,
  (select count(*) from pg_proc where proname='get_profile_sold_count') as sold_count_rpc,
  (select count(*) from pg_proc where proname='protect_profile_privileges'
     and pg_get_functiondef(oid) like '%system_counters%') as system_counters_guard;
