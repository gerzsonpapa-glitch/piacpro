-- PiacPro AI kvóta: hiányzó claim_ai_quota / refund_ai_quota RPC-k.
-- Eddig csak claim_ai_usage létezett (20261219330000), a refund pedig
-- közvetlen DELETE volt az Edge Functionből. Ez a migráció önállóan,
-- idempotensen hozza létre a kanonikus párt, és a régi nevet is
-- megtartja wrapperként, hogy a már éles Edge Function se törjön el.
-- Csak service_role hívhatja (ai-listing-assistant Edge Function).
-- Adatot nem töröl, kivéve a refund által célzott saját usage-sort.
begin;

create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.ai_usage
  add column if not exists kind text not null default 'quota'
  check (kind in ('quota', 'trial'));
create index if not exists ai_usage_user_created_idx
  on public.ai_usage(user_id, created_at desc);
create unique index if not exists ai_usage_one_trial_idx
  on public.ai_usage (user_id) where kind = 'trial';

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from public, anon;
grant select on public.ai_usage to authenticated;
drop policy if exists piacpro_ai_usage_own_select on public.ai_usage;
create policy piacpro_ai_usage_own_select
  on public.ai_usage for select to authenticated
  using (user_id = auth.uid());

-- Atomi keretfoglalás: count+insert egy tranzakcióban, felhasználónkénti
-- advisory lockkal. Gördülő 7 napos ablak, csak kind='quota' sorok.
-- Keretkimerülésnél usage_id null, used a jelenlegi darabszám.
create or replace function public.claim_ai_quota(p_user_id uuid, p_quota integer)
returns table (usage_id uuid, used integer)
language plpgsql security definer set search_path = public as $$
declare v_used integer; v_id uuid; v_quota integer;
begin
  v_quota := least(coalesce(p_quota, 0), 1000);
  if p_user_id is null or v_quota <= 0 then
    return query select null::uuid, 0; return;
  end if;
  perform pg_advisory_xact_lock(hashtext('ai_usage:' || p_user_id::text));
  select count(*)::integer into v_used
  from public.ai_usage
  where user_id = p_user_id and kind = 'quota'
    and created_at >= now() - interval '7 days';
  if v_used >= v_quota then
    return query select null::uuid, v_used; return;
  end if;
  insert into public.ai_usage (user_id, kind) values (p_user_id, 'quota')
  returning id into v_id;
  return query select v_id, v_used + 1;
end $$;
revoke all on function public.claim_ai_quota(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.claim_ai_quota(uuid, integer) to service_role;

-- Refund: csak a megadott felhasználó saját, friss (1 napon belüli)
-- usage-sorát törli (quota és trial egyaránt), így hibás AI-kérés
-- nem égeti el a keretet/próbát, régi előzmény viszont nem törölhető.
-- Visszatérés: true, ha sor törlődött.
create or replace function public.refund_ai_quota(p_usage_id uuid, p_user_id uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
declare v_deleted integer;
begin
  if p_usage_id is null or p_user_id is null then
    return false;
  end if;
  delete from public.ai_usage
  where id = p_usage_id
    and user_id = p_user_id
    and created_at >= now() - interval '1 day';
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end $$;
revoke all on function public.refund_ai_quota(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.refund_ai_quota(uuid, uuid) to service_role;

-- Régi név megtartva: a korábban élesített Edge Function ezt hívja,
-- amíg az új kóddal újra nem települ. Ugyanaz a lockkulcs, ugyanaz
-- a viselkedés, mint a claim_ai_quota.
create or replace function public.claim_ai_usage(p_user_id uuid, p_quota integer)
returns table (usage_id uuid, used integer)
language sql security definer set search_path = public as $$
  select * from public.claim_ai_quota(p_user_id, p_quota);
$$;
revoke all on function public.claim_ai_usage(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.claim_ai_usage(uuid, integer) to service_role;

notify pgrst, 'reload schema';
commit;

-- Ellenőrzés: várt ai_quota_rpc = 3
select
  (case when to_regprocedure('public.claim_ai_quota(uuid,integer)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.refund_ai_quota(uuid,uuid)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.claim_ai_usage(uuid,integer)') is not null then 1 else 0 end)
  as ai_quota_rpc;
