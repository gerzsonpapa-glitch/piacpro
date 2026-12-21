-- PiacPro AI kvóta: uuid usage_id javítás.
-- Élő eltérés ellen: ha az ai_usage.id nem uuid (pl. bigint/serial egy
-- korábbi kézi létrehozásból), vagy a régi claim_ai_usage visszatérési
-- típusa nem (usage_id uuid, used integer), a 20261221160000 migráció
-- create or replace része hibára fut. Ez a migráció idempotensen
-- normalizálja az id oszlopot uuid-ra (sorok megmaradnak, új uuid-t
-- kapnak), és drop+create módon hozza létre a három RPC-t, így a
-- visszatérésitípus-ütközés sem akadály. Csak service_role hívhatja.
begin;

create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Régi függvények eldobása előbb: visszatérési típusuk ütközhet, és az
-- id oszlop cseréjét is blokkolhatják. Újra létrehozzuk őket lent.
drop function if exists public.claim_ai_quota(uuid, integer);
drop function if exists public.refund_ai_quota(uuid, uuid);
drop function if exists public.claim_ai_usage(uuid, integer);

-- id normalizálása uuid-ra, ha nem az.
do $$
declare
  v_type text;
  v_pk text;
begin
  select data_type into v_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'ai_usage'
    and column_name = 'id';
  if v_type is null then
    alter table public.ai_usage
      add column id uuid not null default gen_random_uuid();
    alter table public.ai_usage add primary key (id);
  elsif v_type <> 'uuid' then
    alter table public.ai_usage
      add column if not exists id_uuid uuid default gen_random_uuid();
    update public.ai_usage set id_uuid = gen_random_uuid()
      where id_uuid is null;
    select conname into v_pk
    from pg_constraint
    where conrelid = 'public.ai_usage'::regclass and contype = 'p';
    if v_pk is not null then
      execute format('alter table public.ai_usage drop constraint %I', v_pk);
    end if;
    alter table public.ai_usage drop column id;
    alter table public.ai_usage rename column id_uuid to id;
    alter table public.ai_usage
      alter column id set default gen_random_uuid(),
      alter column id set not null,
      add primary key (id);
  else
    update public.ai_usage set id = gen_random_uuid() where id is null;
    alter table public.ai_usage
      alter column id set default gen_random_uuid(),
      alter column id set not null;
    select conname into v_pk
    from pg_constraint
    where conrelid = 'public.ai_usage'::regclass and contype = 'p';
    if v_pk is null then
      alter table public.ai_usage add primary key (id);
    end if;
  end if;
end $$;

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

-- Atomi keretfoglalás, usage_id uuid. Keretkimerülésnél null.
create function public.claim_ai_quota(p_user_id uuid, p_quota integer)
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

-- Refund: csak saját, friss (1 napon belüli) usage-sort töröl.
create function public.refund_ai_quota(p_usage_id uuid, p_user_id uuid)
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

-- Régi név wrapperként, azonos (usage_id uuid, used integer) típussal.
create function public.claim_ai_usage(p_user_id uuid, p_quota integer)
returns table (usage_id uuid, used integer)
language sql security definer set search_path = public as $$
  select * from public.claim_ai_quota(p_user_id, p_quota);
$$;
revoke all on function public.claim_ai_usage(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.claim_ai_usage(uuid, integer) to service_role;

notify pgrst, 'reload schema';
commit;

-- Ellenőrzés: várt ai_quota_uuid_fix = 4
-- (id uuid + claim_ai_quota + refund_ai_quota + claim_ai_usage)
select
  (case when exists (
     select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'ai_usage'
       and column_name = 'id' and data_type = 'uuid'
   ) then 1 else 0 end)
  + (case when to_regprocedure('public.claim_ai_quota(uuid,integer)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.refund_ai_quota(uuid,uuid)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.claim_ai_usage(uuid,integer)') is not null then 1 else 0 end)
  as ai_quota_uuid_fix;
