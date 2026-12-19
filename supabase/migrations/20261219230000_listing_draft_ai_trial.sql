-- Hirdetésfeladás csomag (2026-12-19, Vörös jóváhagyásával):
-- 1) Szerveroldali feladási piszkozat bejelentkezett felhasználónak,
--    csak saját sor olvasható/írható, elérhetőség nem kerül bele.
-- 2) Újonc egy ingyen AI próba: ai_usage.kind='trial', fiókonként
--    legfeljebb egy sor (részleges egyedi index), hiba esetén az
--    Edge Function törli a sort, így a próba visszatér.
begin;

create table if not exists public.listing_drafts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.listing_drafts enable row level security;
revoke all on public.listing_drafts from public, anon;
grant select, insert, update, delete on public.listing_drafts to authenticated;
drop policy if exists listing_drafts_own on public.listing_drafts;
create policy listing_drafts_own on public.listing_drafts
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

alter table public.ai_usage
  add column if not exists kind text not null default 'quota'
  check (kind in ('quota', 'trial'));
create unique index if not exists ai_usage_one_trial_idx
  on public.ai_usage (user_id) where kind = 'trial';

commit;

-- Ellenőrzés: várt eredmény listing_draft_ai_trial = 3
select
  (case when to_regclass('public.listing_drafts') is not null then 1 else 0 end)
  + (select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'kind')
  + (select count(*) from pg_indexes
     where schemaname = 'public' and indexname = 'ai_usage_one_trial_idx')
  as listing_draft_ai_trial;
