-- Vállalkozói jogosultság + prémium profil (szolgáltatás/referencia/nyitvatartás/értékelés)
-- Termelő külön jog/profil marad (termék/kosár/rendelés).
begin;

alter table public.profiles add column if not exists is_business_approved boolean not null default false;
alter table public.local_businesses add column if not exists is_approved boolean not null default false;
alter table public.local_businesses add column if not exists opening_hours jsonb not null default '{}'::jsonb;
alter table public.local_businesses add column if not exists services jsonb not null default '[]'::jsonb;
alter table public.local_businesses add column if not exists reference_gallery jsonb not null default '[]'::jsonb;

-- Meglévő vállalkozások nem tűnnek el: jogot kapnak.
update public.local_businesses set is_approved = true where is_approved = false;
update public.profiles p set is_business_approved = true
 where exists (select 1 from public.local_businesses b where b.owner_id = p.id);

create table if not exists public.business_reviews (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.local_businesses(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 500),
  created_at timestamptz not null default now(),
  unique (business_id, reviewer_id)
);
alter table public.business_reviews enable row level security;
grant select on public.business_reviews to anon, authenticated;
grant insert, update, delete on public.business_reviews to authenticated;
drop policy if exists business_reviews_read on public.business_reviews;
create policy business_reviews_read on public.business_reviews for select to anon, authenticated using (true);
drop policy if exists business_reviews_write on public.business_reviews;
create policy business_reviews_write on public.business_reviews for all to authenticated
  using (reviewer_id = auth.uid() or public.is_admin())
  with check (reviewer_id = auth.uid()
    and not exists (select 1 from public.local_businesses b where b.id = business_id and b.owner_id = auth.uid()));

create or replace function public.refresh_business_rating() returns trigger
language plpgsql security definer set search_path = public as $$
declare bid uuid := coalesce(new.business_id, old.business_id);
begin
  update public.local_businesses b set
    avg_rating = coalesce((select avg(rating) from public.business_reviews where business_id = bid), 0),
    review_count = (select count(*) from public.business_reviews where business_id = bid)
  where b.id = bid;
  return coalesce(new, old);
end $$;
drop trigger if exists trg_business_reviews_rating on public.business_reviews;
create trigger trg_business_reviews_rating after insert or update or delete on public.business_reviews
  for each row execute function public.refresh_business_rating();

-- Új vállalkozás csak jóváhagyott joggal; is_approved nem hamisítható.
create or replace function public.guard_business_approval() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.profiles where id = new.owner_id and is_business_approved) then
      raise exception 'Vállalkozói jogosultság szükséges' using errcode = '42501';
    end if;
    new.is_approved := true;
  elsif tg_op = 'UPDATE' then
    new.is_approved := old.is_approved;
    new.is_verified := old.is_verified;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_business_approval on public.local_businesses;
create trigger trg_guard_business_approval before insert or update on public.local_businesses
  for each row execute function public.guard_business_approval();

-- Nyilvánosan csak jóváhagyott, aktív vállalkozás látszik; tulajdonos/admin mindent lát.
drop policy if exists piacpro_businesses_select on public.local_businesses;
create policy piacpro_businesses_select on public.local_businesses for select to anon, authenticated
  using ((is_active = true and is_approved = true) or owner_id = auth.uid() or public.is_admin());

grant select (is_approved, opening_hours, services, reference_gallery) on public.local_businesses to anon, authenticated;
grant select (is_business_approved) on public.profiles to authenticated;

create or replace function public.guard_business_approved_flag() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then new.is_business_approved := false;
  else new.is_business_approved := old.is_business_approved; end if;
  return new;
end $$;
drop trigger if exists trg_guard_business_approved_flag on public.profiles;
create trigger trg_guard_business_approved_flag before insert or update on public.profiles
  for each row execute function public.guard_business_approved_flag();

drop policy if exists piacpro_businesses_insert on public.local_businesses;
create policy piacpro_businesses_insert on public.local_businesses for insert to authenticated
  with check (owner_id = auth.uid() and (public.is_admin()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_business_approved)));

commit;
select
  (select count(*) from information_schema.columns where table_schema='public' and table_name='local_businesses' and column_name in ('is_approved','opening_hours','services','reference_gallery')) as business_new_columns,
  (select count(*) from public.local_businesses where is_approved) as approved_businesses;
