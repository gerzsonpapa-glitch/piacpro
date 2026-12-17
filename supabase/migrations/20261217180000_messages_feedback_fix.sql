-- PiacPro üzenetek + visszajelzés javítás (2026-12-17 képernyőkép alapján).
-- Tünet: olvasatlan jelvény 2, de a beszélgetéslista nem tölt be;
-- „Hiba vagy ötlet?" beküldés: „Nem sikerült elküldeni".
-- Ok: az élő séma eltér a repó migrációitól (kézzel készült feedback tábla,
-- hiányzó oszlopok a kapcsolódó táblákban), és egyetlen beágyazott join /
-- egyetlen felesleges oszlop az egész lekérdezést/beküldést eldobta.
-- A frontend már join nélkül, best-effort csatolással tölt és séma-változatokat
-- próbál; ez a migráció az élő sémát is rendbe teszi. Idempotens.
-- Futtatás: Supabase SQL Editor, jóváhagyás után. Adatot nem töröl.

begin;

-- ---------- feedback: mindkét séma-változat oszlopai ----------
alter table public.feedback
  add column if not exists category text default 'idea',
  add column if not exists type text default 'idea',
  add column if not exists title text,
  add column if not exists page_url text,
  add column if not exists page_path text,
  add column if not exists rating integer,
  add column if not exists admin_notes text,
  add column if not exists updated_at timestamptz not null default now();

-- Kézzel készült táblán a rating/type NOT NULL lehet alapértelmezés nélkül:
-- ilyenkor minden beküldés elhasalt. Ezek nem kötelezők a beküldéshez.
do $$
begin
  alter table public.feedback alter column rating drop not null;
exception when undefined_column then null; end $$;
do $$
begin
  alter table public.feedback alter column type drop not null;
  alter table public.feedback alter column type set default 'idea';
exception when undefined_column then null; end $$;
do $$
begin
  alter table public.feedback alter column category set default 'idea';
exception when undefined_column then null; end $$;

-- category és type szinkronban tartása, bármelyiket küldi a kliens.
create or replace function public.sync_feedback_category()
returns trigger language plpgsql set search_path = public as $$
begin
  new.category := coalesce(nullif(new.category, ''), nullif(new.type, ''), 'idea');
  new.type := coalesce(nullif(new.type, ''), new.category);
  if new.category not in ('bug','idea','question') then new.category := 'idea'; end if;
  if new.type not in ('bug','idea','question') then new.type := new.category; end if;
  new.page_url := coalesce(new.page_url, new.page_path);
  new.page_path := coalesce(new.page_path, new.page_url);
  new.title := coalesce(new.title, left(new.message, 120));
  return new;
end $$;
drop trigger if exists trg_sync_feedback_category on public.feedback;
create trigger trg_sync_feedback_category
  before insert or update on public.feedback
  for each row execute function public.sync_feedback_category();

alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;
grant insert on public.feedback to anon, authenticated;
grant select (id, category, type, title, message, status, votes, created_at) on public.feedback to anon;
grant select (id, user_id, category, type, title, message, status, votes, page_url, page_path, rating, admin_notes, created_at, updated_at),
      update, delete on public.feedback to authenticated;
drop policy if exists piacpro_feedback_insert on public.feedback;
create policy piacpro_feedback_insert on public.feedback for insert to anon, authenticated
  with check ((user_id is null or user_id = (select auth.uid()))
    and status = 'new' and votes = 0
    and char_length(message) between 3 and 2000);
drop policy if exists piacpro_feedback_select on public.feedback;
create policy piacpro_feedback_select on public.feedback for select to anon, authenticated
  using ((category = 'idea' and status in ('reviewed','reviewing','planned','done'))
    or user_id = (select auth.uid()) or public.is_admin());
drop policy if exists piacpro_feedback_admin_update on public.feedback;
create policy piacpro_feedback_admin_update on public.feedback for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists piacpro_feedback_admin_delete on public.feedback;
create policy piacpro_feedback_admin_delete on public.feedback for delete to authenticated
  using (public.is_admin());

-- ---------- conversations / messages: hiányzó oszlopok + grantok ----------
alter table public.conversations
  add column if not exists shop_product_id uuid,
  add column if not exists context_key text,
  add column if not exists transaction_id uuid,
  add column if not exists sold_status text,
  add column if not exists last_message_at timestamptz not null default now();
alter table public.messages
  add column if not exists is_read boolean not null default false,
  add column if not exists seen_at timestamptz;
grant select, insert, update on public.conversations to authenticated;
grant select, insert, update on public.messages to authenticated;

-- Kapcsolódó táblák oszlopai, amiket a felület kér (best-effort, de legyen meg).
do $$
begin
  if to_regclass('public.listings') is not null then
    alter table public.listings
      add column if not exists condition text default 'used',
      add column if not exists sold_at timestamptz;
    grant select on public.listings to anon, authenticated;
  end if;
  if to_regclass('public.shop_products') is not null then
    alter table public.shop_products
      add column if not exists category_tag text not null default '';
    grant select on public.shop_products to anon, authenticated;
  end if;
end $$;

-- Profil-oszlopok, amiket a felület olvas (hiányuk az egész profil-
-- lekérdezést eldobta, név/avatar nélkül maradtak a beszélgetések).
alter table public.profiles
  add column if not exists bio text,
  add column if not exists location text,
  add column if not exists verified boolean not null default false,
  add column if not exists is_business_owner boolean not null default false,
  add column if not exists is_producer_approved boolean not null default false,
  add column if not exists last_seen timestamptz,
  add column if not exists total_sales integer not null default 0,
  add column if not exists avg_rating numeric(3,2) not null default 0,
  add column if not exists total_reviews integer not null default 0,
  add column if not exists rank_level integer not null default 1,
  add column if not exists rank_title text not null default 'Újonc';
grant select (id, username, full_name, avatar_url, bio, location, verified,
  is_business_owner, is_producer_approved, last_seen, total_sales, avg_rating,
  total_reviews, rank_level, rank_title, created_at, updated_at)
  on public.profiles to anon, authenticated;

commit;
