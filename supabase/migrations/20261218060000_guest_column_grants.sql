-- PiacPro vendég oszlopjogok és SELECT policy szigorítás.
-- guarded-existing-columns-v3: minden tábla/oszlop/függvény hivatkozás
-- őrzött; hiányzó élő oszlop (profiles/categories/listings esetén is)
-- egyszerűen kimarad, nem okoz 42703 hibát.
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
      -- profiles/listings: az élő séma oszlopnevei eltérhetnek a repótól
      -- (pl. lat/lng vagy latitude/longitude, hiányzó rank/trust mezők),
      -- ezért itt is csak a ténylegesen létező oszlop kap jogot (lásd lent
      -- az information_schema szűrést). Kapcsolati/jogosultsági oszlop
      -- (phone, contact_email, contact_phone, is_admin stb.) szándékosan
      -- nincs a nyilvános listákban. A listings/local_businesses
      -- settlement mezője a hirdetés/vállalkozás nyilvános települése;
      -- a profiles settlement mezője viszont nincs a listában.
      ('profiles',
       'id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,created_at,updated_at',
       ''),
      ('listings',
       'id,seller_id,category_id,title,description,price,currency,condition,location,settlement,lat,lng,latitude,longitude,images,video_url,negotiable,bumped_at,is_featured,views,status,listing_type,moderation_status,trust_required,delivery_options,sold_at,ended_at,created_at,updated_at',
       ''),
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

    -- Őrzött grant: a kívánt lista és a tényleges élő oszlopok metszete.
    -- A tiltólista második védelmi vonal arra az esetre is, ha egy későbbi
    -- szerkesztés kapcsolati/jogosultsági oszlopot tenne a listába.
    select string_agg(quote_ident(column_name), ',')
      into cols
      from information_schema.columns
     where table_schema = 'public' and table_name = spec.tbl
       and column_name = any (string_to_array(spec.public_cols, ','))
       and column_name not in (
         'phone', 'contact_phone', 'contact_email',
         'is_admin', 'is_super_admin', 'ai_access',
         'settlement_visible', 'is_banned'
       );
    if cols is not null then
      execute format('grant select (%s) on public.%I to anon, authenticated', cols, spec.tbl);
    end if;

    if spec.contact <> '' then
      select string_agg(quote_ident(column_name), ',')
        into contact_cols
        from information_schema.columns
       where table_schema = 'public' and table_name = spec.tbl
         and column_name = any (string_to_array(spec.contact, ','))
         and column_name in ('contact_email', 'contact_phone');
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
declare
  has_status boolean;
  has_moderation boolean;
  has_seller boolean;
  has_auth_uid boolean;
  has_is_admin boolean;
  public_clause text;
  clauses text[] := '{}';
begin
  if to_regclass('public.listings') is null then
    return;
  end if;
  select
    coalesce(bool_or(column_name = 'status'), false),
    coalesce(bool_or(column_name = 'moderation_status'), false),
    coalesce(bool_or(column_name = 'seller_id' and data_type = 'uuid'), false)
    into has_status, has_moderation, has_seller
    from information_schema.columns
   where table_schema = 'public' and table_name = 'listings';
  -- Függvényt is csak akkor használunk, ha létezik és a várt típust adja.
  select exists (
    select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'auth' and p.proname = 'uid'
       and p.pronargs = 0 and p.prorettype = 'uuid'::regtype
  ) into has_auth_uid;
  select exists (
    select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'is_admin'
       and p.pronargs = 0 and p.prorettype = 'boolean'::regtype
  ) into has_is_admin;

  -- Csak létező oszlopra/függvényre hivatkozunk: az élő sémában bármelyik
  -- hiányozhat, ilyenkor az adott feltétel egyszerűen kimarad, a migráció
  -- nem bukik el oszlopnév-hibával.
  if has_status and has_moderation then
    public_clause := '(status::text in (''active'',''sold'',''ended'')'
      || ' and coalesce(moderation_status::text, ''active'') = ''active'')';
  elsif has_status then
    public_clause := '(status::text in (''active'',''sold'',''ended''))';
  elsif has_moderation then
    public_clause := '(coalesce(moderation_status::text, ''active'') = ''active'')';
  end if;
  if public_clause is not null then
    clauses := array_append(clauses, public_clause);
  end if;
  if has_seller and has_auth_uid then
    clauses := array_append(clauses, '(seller_id = (select auth.uid()))');
  end if;
  if has_is_admin then
    clauses := array_append(clauses, 'public.is_admin()');
  end if;
  if coalesce(array_length(clauses, 1), 0) = 0 then
    return;
  end if;

  execute 'drop policy if exists piacpro_listings_select on public.listings';
  execute format(
    'create policy piacpro_listings_select on public.listings'
    || ' for select to anon, authenticated using (%s)',
    array_to_string(clauses, ' or '));
end $$;

notify pgrst, 'reload schema';
commit;
