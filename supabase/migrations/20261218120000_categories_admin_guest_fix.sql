-- PiacPro kategória + admin számláló jogosultság javítás.
-- CSAK külön jóváhagyással futtatandó, adatot nem töröl.
-- Ok: hirdetésfeladásnál üres kategóriaválasztó; admin statisztika
-- vállalkozás/termelő 0-t mutatott élő 2/1 mellett.
begin;

-- 1) Categories: nyilvános oszlopok grantja anon + authenticated részére,
--    SELECT policy true (kategória nem szenzitív).
do $$
declare cols text;
begin
  if to_regclass('public.categories') is not null then
    execute 'alter table public.categories enable row level security';
    select string_agg(quote_ident(column_name), ',')
      into cols
      from information_schema.columns
     where table_schema = 'public' and table_name = 'categories'
       and column_name in ('id','name','slug','icon','description','sort_order','parent_id','created_at','updated_at');
    if cols is not null then
      execute format('grant select (%s) on public.categories to anon, authenticated', cols);
    end if;
    execute 'drop policy if exists piacpro_categories_select on public.categories';
    execute 'create policy piacpro_categories_select on public.categories for select to anon, authenticated using (true)';
  end if;
end $$;

-- 2) Admin számlálókhoz szükséges oszlopok (id + szűrőoszlopok) grantja
--    authenticated részére; kapcsolati oszlop nem kerül bele.
do $$
declare spec record; cols text;
begin
  for spec in
    select * from (values
      ('local_businesses', 'id,is_active'),
      ('producers', 'id'),
      ('reports', 'id,status'),
      ('producer_applications', 'id,user_id,status,created_at'),
      ('local_business_applications', 'id,user_id,status,created_at'),
      ('bug_reports', 'id,reporter_id,type,title,description,status,priority,created_at,updated_at')
    ) as t(tbl, wanted)
  loop
    if to_regclass('public.' || spec.tbl) is null then continue; end if;
    select string_agg(quote_ident(column_name), ',')
      into cols
      from information_schema.columns
     where table_schema = 'public' and table_name = spec.tbl
       and column_name = any (string_to_array(spec.wanted, ','));
    if cols is not null then
      execute format('grant select (%s) on public.%I to authenticated', cols, spec.tbl);
    end if;
  end loop;
end $$;

commit;

-- Ellenőrzés (külön futtatva, anon szimuláció):
-- set local role anon;
-- select id, name, slug, parent_id from public.categories order by name limit 5;
-- reset role;
-- set local role authenticated;
-- select count(*) from public.local_businesses where is_active;
-- select count(*) from public.producers;
-- reset role;
