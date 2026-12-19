-- PiacPro álláshirdetés-tökéletesítés (2026-12-19, Vörös jóváhagyásával)
-- 1) Műszak, munkaidő, diák/nyugdíjas jelölés állásnál és álláskeresőnél.
-- 2) Jelentkezés állapota: applied / viewed / replied / accepted / rejected / withdrawn.
-- 3) Csaló állás szűrés: előrefizetés stb. -> függő + moderátori jelzés.
-- 4) Lejárat: új állás/álláskereső 30 nap, tulajdonos frissítheti.
-- 5) Értesítési outbox esemény állapotváltozásra (küldő külön szál).
-- 6) Állásértékelés átlagába csak elfogadott jelentkező értékelése számít.
-- Bér továbbra sem kötelező (ajánlott, bizalomépítő szöveggel a felületen).
-- Idempotens; a felület SQL előtt is működik (új oszlopokat tartalékkal kéri).

begin;

-- ── 1) Új mezők ──────────────────────────────────────────────────────────────
alter table public.jobs add column if not exists shift text;
alter table public.jobs add column if not exists work_hours text;
alter table public.jobs add column if not exists suitable_for_student boolean not null default false;
alter table public.jobs add column if not exists suitable_for_retired boolean not null default false;

alter table public.job_seeker_ads add column if not exists shift text;
alter table public.job_seeker_ads add column if not exists work_hours text;
alter table public.job_seeker_ads add column if not exists suitable_for_student boolean not null default false;
alter table public.job_seeker_ads add column if not exists suitable_for_retired boolean not null default false;

alter table public.job_applications add column if not exists viewed_at timestamptz;
alter table public.job_applications add column if not exists replied_at timestamptz;

-- Műszak értékkészlet (null = nincs megadva)
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'jobs_shift_check') then
    alter table public.jobs add constraint jobs_shift_check
      check (shift is null or shift in ('egy','ketto','harom','ejszakai','hetvegi','rugalmas'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'job_seeker_ads_shift_check') then
    alter table public.job_seeker_ads add constraint job_seeker_ads_shift_check
      check (shift is null or shift in ('egy','ketto','harom','ejszakai','hetvegi','rugalmas'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'jobs_work_hours_len') then
    alter table public.jobs add constraint jobs_work_hours_len
      check (work_hours is null or char_length(work_hours) <= 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'job_seeker_ads_work_hours_len') then
    alter table public.job_seeker_ads add constraint job_seeker_ads_work_hours_len
      check (work_hours is null or char_length(work_hours) <= 80);
  end if;
end $$;

-- ── 2) Jelentkezés állapotok ─────────────────────────────────────────────────
alter table public.job_applications drop constraint if exists job_applications_status_check;
alter table public.job_applications add constraint job_applications_status_check
  check (status in ('applied','viewed','replied','accepted','rejected','withdrawn'));

-- ── 3) Csaló állás jelzés ────────────────────────────────────────────────────
-- Ugyanaz a minta, mint a listing fraud watcher: nem töröl, függőbe tesz és
-- moderátori jelzést hagy. A felület is figyelmeztet (ne fizess előre).
create table if not exists public.job_risk_flags (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now()
);
alter table public.job_risk_flags enable row level security;
drop policy if exists "job risk flags admin read" on public.job_risk_flags;
create policy "job risk flags admin read" on public.job_risk_flags
  for select using (public.is_admin() or public.is_moderator());
revoke all on public.job_risk_flags from anon, authenticated;
grant select on public.job_risk_flags to authenticated;

create or replace function public.job_suspicious_reason(p_text text)
returns text
language sql
immutable
as $$
  select case
    when p_text ~* '(előre|elore)\s*(fizet|utal|kuld|küld)' then 'előrefizetést kér'
    when p_text ~* '(regisztrációs|regisztracios|belépési|belepesí|belepes)\s*(díj|dij|költség|koltseg)' then 'regisztrációs díjat kér'
    when p_text ~* '\bkaució|\bkaucio' then 'kauciót kér a munkáért'
    when p_text ~* 'bitcoin|kripto|crypto|ajándékkártya|ajandekkartya' then 'kripto/ajándékkártya fizetést kér'
    when p_text ~* '(csak|kizárólag|kizarolag)\s+(telegram|whatsapp)' then 'csak külső üzenetküldőre terel'
    when p_text ~* 'garantált( jövedelem| kereset| bevétel)|garantalt( jovedelem| kereset| bevetel)' then 'garantált jövedelmet ígér'
    else null
  end;
$$;

create or replace function public.guard_suspicious_job()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text;
begin
  v_reason := public.job_suspicious_reason(
    coalesce(new.title,'') || ' ' || coalesce(new.company,'') || ' ' || coalesce(new.description,''));
  if v_reason is not null then
    -- Nagyon gyanús: csak moderátori jóváhagyás után jelenik meg.
    new.moderation_status := 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_suspicious_job_trigger on public.jobs;
create trigger guard_suspicious_job_trigger
  before insert or update of title, company, description on public.jobs
  for each row execute function public.guard_suspicious_job();

create or replace function public.flag_suspicious_job()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text;
begin
  v_reason := public.job_suspicious_reason(
    coalesce(new.title,'') || ' ' || coalesce(new.company,'') || ' ' || coalesce(new.description,''));
  if v_reason is not null then
    insert into public.job_risk_flags (job_id, reason) values (new.id, v_reason);
  end if;
  return new;
end;
$$;

drop trigger if exists flag_suspicious_job_trigger on public.jobs;
create trigger flag_suspicious_job_trigger
  after insert or update of title, company, description on public.jobs
  for each row execute function public.flag_suspicious_job();

-- ── 4) Lejárat ───────────────────────────────────────────────────────────────
-- Meglévő aktív állás/álláskereső kap 30 napot, ha még nincs lejárata.
update public.jobs set expires_at = now() + interval '30 days'
  where status = 'active' and expires_at is null;
update public.job_seeker_ads set expires_at = now() + interval '30 days'
  where status = 'active' and expires_at is null;

create or replace function public.set_job_expiry()
returns trigger
language plpgsql
as $$
begin
  if new.expires_at is null then
    new.expires_at := now() + interval '30 days';
  end if;
  return new;
end;
$$;

drop trigger if exists set_job_expiry_trigger on public.jobs;
create trigger set_job_expiry_trigger
  before insert on public.jobs
  for each row execute function public.set_job_expiry();

drop trigger if exists set_seeker_expiry_trigger on public.job_seeker_ads;
create trigger set_seeker_expiry_trigger
  before insert on public.job_seeker_ads
  for each row execute function public.set_job_expiry();

-- ── 5) Értesítési outbox állapotváltozásra ───────────────────────────────────
-- Meglévő enqueue_notification_both: hozzájárulás nélkül nem áll sorba semmit.
-- Értesítési hiba sosem törheti a jelentkezést.
create or replace function public.notify_on_job_application()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job_title text;
  v_recipient uuid;
  v_title text;
begin
  select title into v_job_title from public.jobs where id = new.job_id;
  if tg_op = 'INSERT' then
    v_recipient := new.employer_id;
    v_title := 'Új jelentkező érkezett';
  elsif new.status is distinct from old.status then
    v_recipient := case when new.status = 'withdrawn'
                        then new.employer_id else new.applicant_id end;
    v_title := case new.status
      when 'accepted' then 'Elfogadták a jelentkezésed'
      when 'rejected' then 'Döntés a jelentkezésedről'
      when 'replied' then 'A munkaadó válaszolt'
      when 'viewed' then 'A munkaadó megnézte a jelentkezésed'
      when 'withdrawn' then 'Jelentkezést vontak vissza'
      else 'Álláshirdetés frissítés' end;
  else
    return new;
  end if;
  if v_recipient is null then return new; end if;
  perform public.enqueue_notification_both(
    v_recipient, 'system', v_title,
    coalesce(v_job_title, 'Álláshirdetés'),
    '/jobs',
    'jobapp:' || new.id::text || ':' || new.status || ':' ||
      to_char(coalesce(new.updated_at, now()), 'YYYYMMDDHH24MISS')
  );
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists notify_on_job_application_trigger on public.job_applications;
create trigger notify_on_job_application_trigger
  after insert or update of status on public.job_applications
  for each row execute function public.notify_on_job_application();

-- ── 6) Értékelés: csak elfogadott jelentkező számít az átlagba ───────────────
-- Átmenetek: munkaadó megnézte/válaszolt/elfogadott/elutasított,
-- jelentkező visszavon/újrajelentkezik. Elfogadott állapot zárolt.
create or replace function public.guard_job_application_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.job_id <> old.job_id or new.applicant_id <> old.applicant_id or new.employer_id <> old.employer_id then
    raise exception 'job_application_immutable';
  end if;
  if auth.uid() = old.employer_id then
    if new.status not in ('viewed','replied','accepted','rejected','applied') then
      raise exception 'job_application_employer_transition';
    end if;
    if old.status = 'accepted' and new.status <> 'accepted' then
      raise exception 'job_application_accepted_locked';
    end if;
    new.message := old.message;
  elsif auth.uid() = old.applicant_id then
    if new.status not in ('applied','withdrawn') then
      raise exception 'job_application_applicant_transition';
    end if;
    if old.status = 'accepted' and new.status <> 'accepted' then
      raise exception 'job_application_accepted_locked';
    end if;
  elsif not public.is_moderator() then
    raise exception 'job_application_forbidden';
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.recalc_job_stats(p_job_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.jobs j set
    applications_count = (select count(*) from public.job_applications a
      where a.job_id = p_job_id and a.status <> 'withdrawn'),
    successful_applicants_count = (select count(*) from public.job_applications a
      where a.job_id = p_job_id and a.status = 'accepted'),
    job_rating_count = (select count(*) from public.job_reviews r
      join public.job_applications a
        on a.job_id = r.job_id and a.applicant_id = r.reviewer_id
      where r.job_id = p_job_id and a.status = 'accepted'),
    job_rating_avg = coalesce((select round(avg(r.rating)::numeric, 2)
      from public.job_reviews r
      join public.job_applications a
        on a.job_id = r.job_id and a.applicant_id = r.reviewer_id
      where r.job_id = p_job_id and a.status = 'accepted'), 0)
  where j.id = p_job_id;
end $$;

-- Meglévő átlagok újraszámolása az új szabállyal.
do $$ declare r record; begin
  for r in select id from public.jobs loop
    perform public.recalc_job_stats(r.id);
  end loop;
end $$;

-- Állapot időbélyegek karbantartása.
create or replace function public.stamp_job_application_status()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'viewed' and new.viewed_at is null then
    new.viewed_at := now();
  end if;
  if new.status = 'replied' and new.replied_at is null then
    new.replied_at := now();
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists stamp_job_application_status_trigger on public.job_applications;
create trigger stamp_job_application_status_trigger
  before update on public.job_applications
  for each row execute function public.stamp_job_application_status();

commit;

-- Ellenőrzés: job_perfection = 1
select case when
  exists (select 1 from information_schema.columns
          where table_schema = 'public' and table_name = 'jobs' and column_name = 'shift')
  and exists (select 1 from information_schema.columns
          where table_schema = 'public' and table_name = 'job_seeker_ads' and column_name = 'work_hours')
  and exists (select 1 from pg_trigger where tgname = 'guard_suspicious_job_trigger')
  and exists (select 1 from pg_trigger where tgname = 'set_job_expiry_trigger')
  and to_regclass('public.job_risk_flags') is not null
then 1 else 0 end as job_perfection;
