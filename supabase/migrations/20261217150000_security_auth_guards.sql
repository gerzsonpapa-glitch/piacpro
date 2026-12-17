-- PiacPro security guards. Idempotent; run in Supabase SQL Editor.
-- Frontend guards are UX only: RLS below is the real boundary.

-- Feedback: align live table (category/title/page_url/reviewed) with app.
alter table public.feedback
  add column if not exists category text,
  add column if not exists title text,
  add column if not exists page_url text,
  add column if not exists rating integer,
  add column if not exists admin_notes text,
  add column if not exists updated_at timestamptz not null default now();
update public.feedback set category = coalesce(category, 'idea') where category is null;
alter table public.feedback alter column category set default 'idea';
alter table public.feedback enable row level security;
drop policy if exists feedback_insert on public.feedback;
create policy feedback_insert on public.feedback for insert to anon, authenticated
  with check ((user_id is null or user_id = auth.uid()) and status = 'new' and votes = 0 and category in ('bug','idea','question'));
drop policy if exists feedback_read_ideas on public.feedback;
create policy feedback_read_ideas on public.feedback for select to anon, authenticated
  using (category = 'idea' and status in ('reviewed','planned','done'));
drop policy if exists feedback_admin_all on public.feedback;
create policy feedback_admin_all on public.feedback for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)));
revoke all on public.feedback from anon;
grant insert on public.feedback to anon;
grant select (id, category, title, message, status, votes, created_at) on public.feedback to anon;
grant select, insert, update, delete on public.feedback to authenticated;

-- Jobs: own-row writes, public active read, admin moderation.
alter table public.jobs add column if not exists moderation_status text not null default 'pending';
alter table public.jobs add column if not exists poster_trust_level integer not null default 1;
alter table public.jobs enable row level security;
drop policy if exists jobs_select_public on public.jobs;
create policy jobs_select_public on public.jobs for select to anon, authenticated
  using ((status = 'active' and moderation_status = 'active') or poster_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)));
drop policy if exists jobs_insert_own on public.jobs;
create policy jobs_insert_own on public.jobs for insert to authenticated
  with check (poster_id = auth.uid());
drop policy if exists jobs_update_own on public.jobs;
create policy jobs_update_own on public.jobs for update to authenticated
  using (poster_id = auth.uid() or exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)))
  with check (poster_id = auth.uid() or exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)));
drop policy if exists jobs_delete_own on public.jobs;
create policy jobs_delete_own on public.jobs for delete to authenticated
  using (poster_id = auth.uid() or exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)));

-- Producer: own update/delete + RPC (re)deployment.
alter table public.producers enable row level security;
drop policy if exists producers_update_own on public.producers;
create policy producers_update_own on public.producers for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists producers_delete_own on public.producers;
create policy producers_delete_own on public.producers for delete to authenticated
  using (user_id = auth.uid());
create or replace function public.delete_own_producer(p_producer_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.producers where id = p_producer_id and user_id = auth.uid()
  ) then raise exception 'Unauthorized'; end if;
  delete from public.producers where id = p_producer_id and user_id = auth.uid();
  update public.profiles set is_producer_approved = false where id = auth.uid();
end $$;
revoke all on function public.delete_own_producer(uuid) from public, anon;
grant execute on function public.delete_own_producer(uuid) to authenticated;

-- Listings/business/profile own-row write policies (additive, named).
alter table public.listings enable row level security;
drop policy if exists listings_insert_own on public.listings;
create policy listings_insert_own on public.listings for insert to authenticated
  with check (seller_id = auth.uid());
drop policy if exists listings_update_own on public.listings;
create policy listings_update_own on public.listings for update to authenticated
  using (seller_id = auth.uid() or exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)))
  with check (seller_id = auth.uid() or exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)));
alter table public.local_businesses enable row level security;
drop policy if exists businesses_write_own on public.local_businesses;
create policy businesses_write_own on public.local_businesses for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- NOTE: profiles update policy must not let users self-grant is_admin/
-- is_super_admin/ai_access; verify existing policy/trigger in dashboard
-- before launch (column-level protection needs a trigger if absent).

alter table public.job_seeker_ads add column if not exists moderation_status text not null default 'pending';
create or replace function public.admin_delete_producer(p_producer_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and (is_admin or is_super_admin)) then
    raise exception 'Unauthorized';
  end if;
  delete from public.producers where id = p_producer_id;
end $$;
revoke all on function public.admin_delete_producer(uuid) from public, anon;
grant execute on function public.admin_delete_producer(uuid) to authenticated;
