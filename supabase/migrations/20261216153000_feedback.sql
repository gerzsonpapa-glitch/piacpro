-- Visszajelzés (hiba / ötlet / kérdés) + Ötletfal. Újrafuttatható.
-- Fontos: beküldő nem állíthat státuszt/szavazatot, különben bárki
-- azonnal "jóváhagyott" ötletet tehetne ki az Ötletfalra.
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  type text not null check (type in ('bug','idea','question')),
  message text not null check (char_length(btrim(message)) between 3 and 2000),
  page_path text check (page_path is null or char_length(page_path) <= 500),
  user_agent text check (user_agent is null or char_length(user_agent) <= 500),
  status text not null default 'new' check (status in ('new','reviewing','planned','done','rejected')),
  votes integer not null default 0 check (votes >= 0),
  created_at timestamptz not null default now()
);

alter table public.feedback enable row level security;

create index if not exists feedback_type_status_votes_idx
  on public.feedback (type, status, votes desc);
create index if not exists feedback_created_at_idx
  on public.feedback (created_at desc);

drop policy if exists "feedback_insert" on public.feedback;
create policy "feedback_insert" on public.feedback
  for insert to anon, authenticated
  with check (
    (user_id is null or user_id = auth.uid())
    and status = 'new'
    and votes = 0
  );

drop policy if exists "feedback_read_ideas" on public.feedback;
create policy "feedback_read_ideas" on public.feedback
  for select to anon, authenticated
  using (type = 'idea' and status in ('reviewing','planned','done'));

drop policy if exists "feedback_admin_read" on public.feedback;
create policy "feedback_admin_read" on public.feedback
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)));

drop policy if exists "feedback_admin_update" on public.feedback;
create policy "feedback_admin_update" on public.feedback
  for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)));

-- Törlés csak adminnak (spam/teszt takarításhoz, jóváhagyás után).
drop policy if exists "feedback_admin_delete" on public.feedback;
create policy "feedback_admin_delete" on public.feedback
  for delete to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_super_admin)));

-- Jogosultságok: anon csak a nyilvános ötlet-mezőket olvashatja
-- (user_id / page_path / user_agent nem szivárog ki az Ötletfalon át).
revoke all on public.feedback from anon;
grant insert on public.feedback to anon;
grant select (id, type, message, status, votes, created_at) on public.feedback to anon;
grant select, insert, update, delete on public.feedback to authenticated;
