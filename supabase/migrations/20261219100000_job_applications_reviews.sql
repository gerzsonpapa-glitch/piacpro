-- Állás jelentkezések + értékelések (2026-12-19, Vörös kérése)
-- Elfogadáskor a hirdetés NEM záródik le: több embert is felvehetnek.
-- Munkaadó kézzel zárja le (status='closed'), ha betelt.
begin;

alter table public.jobs
  add column if not exists applications_count integer not null default 0,
  add column if not exists successful_applicants_count integer not null default 0,
  add column if not exists job_rating_avg numeric(3,2) not null default 0,
  add column if not exists job_rating_count integer not null default 0;

create table if not exists public.job_applications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  applicant_id uuid not null references public.profiles(id) on delete cascade,
  employer_id uuid not null references public.profiles(id) on delete cascade,
  message text not null default '',
  status text not null default 'applied' check (status in ('applied','accepted','rejected','withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id, applicant_id),
  check (applicant_id <> employer_id)
);

create table if not exists public.job_reviews (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  employer_id uuid not null references public.profiles(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id, reviewer_id),
  check (reviewer_id <> employer_id)
);

create index if not exists job_applications_job_idx on public.job_applications(job_id, status);
create index if not exists job_applications_employer_idx on public.job_applications(employer_id, created_at desc);
create index if not exists job_reviews_job_idx on public.job_reviews(job_id, created_at desc);

alter table public.job_applications enable row level security;
alter table public.job_reviews enable row level security;

grant select, insert, update on public.job_applications to authenticated;
grant select on public.job_reviews to anon, authenticated;
grant insert, update, delete on public.job_reviews to authenticated;
grant select (applications_count, successful_applicants_count, job_rating_avg, job_rating_count)
  on public.jobs to anon, authenticated;

drop policy if exists job_applications_select_own on public.job_applications;
create policy job_applications_select_own on public.job_applications
  for select to authenticated
  using (applicant_id = auth.uid() or employer_id = auth.uid() or public.is_moderator());

drop policy if exists job_applications_insert on public.job_applications;
create policy job_applications_insert on public.job_applications
  for insert to authenticated
  with check (
    applicant_id = auth.uid()
    and status = 'applied'
    and exists (
      select 1 from public.jobs j
      where j.id = job_id and j.poster_id = employer_id
        and j.poster_id <> auth.uid() and j.status = 'active'
    )
    and not coalesce((select is_banned from public.profiles where id = auth.uid()), false)
  );

drop policy if exists job_applications_update on public.job_applications;
create policy job_applications_update on public.job_applications
  for update to authenticated
  using (applicant_id = auth.uid() or employer_id = auth.uid())
  with check (applicant_id = auth.uid() or employer_id = auth.uid());

drop policy if exists job_reviews_public_read on public.job_reviews;
create policy job_reviews_public_read on public.job_reviews
  for select to anon, authenticated using (true);

drop policy if exists job_reviews_insert_applicant on public.job_reviews;
create policy job_reviews_insert_applicant on public.job_reviews
  for insert to authenticated
  with check (
    reviewer_id = auth.uid()
    and exists (
      select 1 from public.job_applications a
      join public.jobs j on j.id = a.job_id
      where a.job_id = job_reviews.job_id
        and a.applicant_id = auth.uid()
        and a.status in ('applied','accepted','rejected')
        and j.poster_id = employer_id
        and j.poster_id <> auth.uid()
    )
    and not coalesce((select is_banned from public.profiles where id = auth.uid()), false)
  );

drop policy if exists job_reviews_update_own on public.job_reviews;
create policy job_reviews_update_own on public.job_reviews
  for update to authenticated
  using (reviewer_id = auth.uid()) with check (reviewer_id = auth.uid());

drop policy if exists job_reviews_delete_own on public.job_reviews;
create policy job_reviews_delete_own on public.job_reviews
  for delete to authenticated
  using (reviewer_id = auth.uid() or public.is_moderator());

-- Átmenetek őrzése: munkaadó elfogad/elutasít, jelentkező visszavon/újrajelentkezik.
create or replace function public.guard_job_application_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.job_id <> old.job_id or new.applicant_id <> old.applicant_id or new.employer_id <> old.employer_id then
    raise exception 'job_application_immutable';
  end if;
  if auth.uid() = old.employer_id then
    if new.status not in ('accepted','rejected','applied') then
      raise exception 'job_application_employer_transition';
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

drop trigger if exists job_applications_guard_trg on public.job_applications;
create trigger job_applications_guard_trg
  before update on public.job_applications
  for each row execute function public.guard_job_application_update();

create or replace function public.recalc_job_stats(p_job_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.jobs j set
    applications_count = (select count(*) from public.job_applications a where a.job_id = p_job_id and a.status <> 'withdrawn'),
    successful_applicants_count = (select count(*) from public.job_applications a where a.job_id = p_job_id and a.status = 'accepted'),
    job_rating_count = (select count(*) from public.job_reviews r where r.job_id = p_job_id),
    job_rating_avg = coalesce((select round(avg(r.rating)::numeric, 2) from public.job_reviews r where r.job_id = p_job_id), 0)
  where j.id = p_job_id;
end $$;

create or replace function public.job_stats_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.recalc_job_stats(coalesce(new.job_id, old.job_id));
  return coalesce(new, old);
end $$;

drop trigger if exists job_applications_stats_trg on public.job_applications;
create trigger job_applications_stats_trg
  after insert or update or delete on public.job_applications
  for each row execute function public.job_stats_trigger();

drop trigger if exists job_reviews_stats_trg on public.job_reviews;
create trigger job_reviews_stats_trg
  after insert or update or delete on public.job_reviews
  for each row execute function public.job_stats_trigger();

-- Számlálókat csak a trigger írhatja, kézzel nem hamisíthatók.
create or replace function public.guard_job_stats_columns()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() <= 1 then
    new.applications_count := old.applications_count;
    new.successful_applicants_count := old.successful_applicants_count;
    new.job_rating_avg := old.job_rating_avg;
    new.job_rating_count := old.job_rating_count;
  end if;
  return new;
end $$;

drop trigger if exists jobs_stats_guard_trg on public.jobs;
create trigger jobs_stats_guard_trg
  before update on public.jobs
  for each row execute function public.guard_job_stats_columns();

-- Meglévő sorok újraszámolása
do $$ declare r record; begin
  for r in select id from public.jobs loop
    perform public.recalc_job_stats(r.id);
  end loop;
end $$;

commit;

select
  (select count(*) from public.job_applications) as applications,
  (select count(*) from public.job_reviews) as reviews,
  (select count(*) from information_schema.columns
    where table_schema='public' and table_name='jobs'
      and column_name in ('applications_count','successful_applicants_count','job_rating_avg','job_rating_count')) as stats_columns;
