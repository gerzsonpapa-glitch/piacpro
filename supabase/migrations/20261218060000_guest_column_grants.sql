-- PiacPro vendég oszlopjogok és SELECT policy szigorítás.
-- Idempotens, adatot nem töröl. Csak külön jóváhagyással futtatandó.
-- A kliens explicit oszloplistákat kér; ez a migráció adatbázis-szinten is
-- lezárja a kapcsolati oszlopokat vendég (anon) elől, és explicit SELECT
-- jogot ad a nyilvános oszlopokra, hogy select('*')-ra ne legyen szükség.
begin;

do $$
declare
  spec record;
  cols text;
  contact_cols text;
begin
  for spec in
    select * from (values
      ('auctions',
       'id,listing_id,seller_id,starting_price,current_price,min_bid_increment,duration_hours,ends_at,timer_started,timer_started_at,extension_count,status,winner_id,bid_count,created_at,updated_at',
       ''),
      ('categories',
       'id,name,slug,icon,description,sort_order,parent_id,created_at,updated_at',
       ''),
      ('jobs',
       'id,poster_id,title,company,description,category,type,location,salary_min,salary_max,salary_currency,logo_url,remote,status,expires_at,created_at,updated_at,moderation_status,poster_trust_level',
       'contact_email,contact_phone'),
      ('job_seeker_ads',
       'id,user_id,title,description,category,type,location,remote,expected_salary_min,expected_salary_max,salary_currency,experience,status,expires_at,created_at,updated_at,moderation_status',
       'contact_email,contact_phone'),
      ('producers',
       'id,user_id,name,slug,bio,cover_url,avatar_url,location,lat,lng,latitude,longitude,is_verified,is_local_favorite,is_available_today,categories,avg_rating,review_count,transaction_count,created_at,updated_at',
       'contact_phone,contact_email'),
      ('producer_products',
       'id,producer_id,name,description,images,price,unit,category_tag,is_available,is_seasonal,is_fresh_harvest,stock_note,stock_quantity,created_at,updated_at',
       ''),
      ('local_businesses',
       'id,owner_id,name,slug,tagline,description,business_type,logo_url,cover_url,location,settlement,lat,lng,latitude,longitude,categories,website,is_active,is_verified,is_local_favorite,is_available_today,avg_rating,review_count,created_at,updated_at',
       'contact_phone,contact_email'),
      ('local_business_items',
       'id,business_id,name,description,images,price,compare_at_price,unit,category_tag,is_available,is_featured,is_seasonal,is_fresh,stock_quantity,stock_note,created_at,updated_at',
       ''),
      ('seller_badges',
       'id,seller_id,badge_type,total_ratings,avg_score,total_sales,updated_at',
       '')
    ) as t(tbl, public_cols, contact)
  loop
    if to_regclass('public.' || spec.tbl) is null then
      continue;
    end if;
    execute format('alter table public.%I enable row level security', spec.tbl);
    execute format('revoke select on public.%I from public, anon, authenticated', spec.tbl);

    select string_agg(quote_ident(column_name), ',')
      into cols
      from information_schema.columns
     where table_schema = 'public' and table_name = spec.tbl
       and column_name = any (string_to_array(spec.public_cols, ','));
    if cols is not null then
      execute format('grant select (%s) on public.%I to anon, authenticated', cols, spec.tbl);
    end if;

    if spec.contact <> '' then
      select string_agg(quote_ident(column_name), ',')
        into contact_cols
        from information_schema.columns
       where table_schema = 'public' and table_name = spec.tbl
         and column_name = any (string_to_array(spec.contact, ','));
      if contact_cols is not null then
        -- Kapcsolati adat csak bejelentkezett felhasználónak, vendégnek nem.
        execute format('grant select (%s) on public.%I to authenticated', contact_cols, spec.tbl);
      end if;
    end if;
  end loop;
end $$;

-- Régi, feltétel nélküli (true) SELECT policy-k eltávolítása ott, ahol a
-- moderációs/aktív szűrőnek érvényesülnie kell. A piacpro_* policy-k maradnak.
do $$
declare pol record;
begin
  for pol in
    select schemaname, tablename, policyname
      from pg_policies
     where schemaname = 'public'
       and tablename in ('listings','auctions','jobs','job_seeker_ads','local_businesses','local_business_items')
       and cmd = 'SELECT'
       and coalesce(qual, '') in ('true', '(true)')
  loop
    execute format('drop policy if exists %I on public.%I', pol.policyname, pol.tablename);
  end loop;
end $$;

-- Hirdetés vendégnek csak aktív moderációs állapotban (lezárt is látható,
-- törölt/rejtett/elutasított nem); tulajdonos és admin mindent lát.
do $$
begin
  if to_regclass('public.listings') is not null
     and exists (select 1 from information_schema.columns
                  where table_schema='public' and table_name='listings'
                    and column_name='moderation_status') then
    execute 'drop policy if exists piacpro_listings_select on public.listings';
    execute $p$
      create policy piacpro_listings_select on public.listings
        for select to anon, authenticated
        using (
          (status in ('active','sold','ended')
             and coalesce(moderation_status, 'active') = 'active')
          or seller_id = (select auth.uid())
          or public.is_admin()
        )
    $p$;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
