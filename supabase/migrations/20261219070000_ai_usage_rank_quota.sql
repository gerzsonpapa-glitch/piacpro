-- PiacPro AI hirdetéskitöltés heti kerete rang szerint (2026-12-19)
-- Újonc: 0 · Megbízható: heti 1 · Profi: heti 10 · Kiemelt/Partner: heti 30
-- Admin/tulajdonos: korlátlan. A 90 napos fiókkor-szabály megszűnt.
-- A számlálást az ai-listing-assistant Edge Function végzi service role-lal,
-- gördülő 7 napos ablakban. Adatot nem töröl.
begin;

create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_user_created_idx
  on public.ai_usage(user_id, created_at desc);

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from public, anon;
grant select on public.ai_usage to authenticated;

drop policy if exists piacpro_ai_usage_own_select on public.ai_usage;
create policy piacpro_ai_usage_own_select
  on public.ai_usage for select to authenticated
  using (user_id = auth.uid());

commit;
