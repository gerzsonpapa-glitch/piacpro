create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  type text not null check (type in ('bug','idea','question')),
  message text not null check (char_length(message) between 3 and 2000),
  page_path text,
  user_agent text,
  status text not null default 'new' check (status in ('new','reviewing','planned','done','rejected')),
  votes integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
create policy "feedback_insert" on public.feedback for insert to anon, authenticated with check (user_id is null or user_id = auth.uid());
create policy "feedback_read_ideas" on public.feedback for select to anon, authenticated using (type = 'idea' and status in ('reviewing','planned','done'));
create policy "feedback_admin_read" on public.feedback for select to authenticated using (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)));
create policy "feedback_admin_update" on public.feedback for update to authenticated using (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin))) with check (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)));
