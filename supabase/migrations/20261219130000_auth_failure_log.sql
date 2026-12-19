-- Sikertelen regisztráció / jelszó-visszaállítás napló adminnak.
-- Adatvédelem: jelszó soha, e-mail csak maszkolva + SHA-256 hash.
-- Olvasni csak admin tud, írni csak a korlátozott RPC-n keresztül lehet.

create table if not exists public.auth_failure_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  action text not null check (action in ('register','password_reset')),
  reason text not null check (reason in (
    'email_rate_limit','request_rate_limit','email_exists','weak_password',
    'invalid_email','signup_disabled','captcha','network',
    'validation_terms','validation_age','validation_name',
    'validation_username','validation_password','unknown'
  )),
  error_code text check (error_code is null or char_length(error_code) <= 80),
  email_masked text not null check (char_length(email_masked) <= 120),
  email_hash text check (email_hash is null or email_hash ~ '^[0-9a-f]{64}$')
);

create index if not exists auth_failure_log_created_idx
  on public.auth_failure_log (created_at desc);
create index if not exists auth_failure_log_reason_idx
  on public.auth_failure_log (reason, created_at desc);

alter table public.auth_failure_log enable row level security;

-- Közvetlen tábla-hozzáférés senkinek: olvasás admin policy-val,
-- írás csak az RPC-n keresztül.
revoke all on public.auth_failure_log from anon, authenticated;
grant select on public.auth_failure_log to authenticated;

drop policy if exists auth_failure_log_admin_read on public.auth_failure_log;
create policy auth_failure_log_admin_read on public.auth_failure_log
  for select to authenticated
  using (public.is_admin());

create or replace function public.log_auth_failure(
  p_action text,
  p_reason text,
  p_error_code text,
  p_email_masked text,
  p_email_hash text
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Érvénytelen / spam-gyanús hívás csendben eldobva.
  if p_action not in ('register','password_reset') then return; end if;
  if p_reason not in (
    'email_rate_limit','request_rate_limit','email_exists','weak_password',
    'invalid_email','signup_disabled','captcha','network',
    'validation_terms','validation_age','validation_name',
    'validation_username','validation_password','unknown'
  ) then return; end if;
  if p_email_masked is null or char_length(p_email_masked) > 120
     or position('@' in p_email_masked) = 0 and p_email_masked <> '***' then
    return;
  end if;
  -- Ugyanaz a cím + művelet percenként legfeljebb 5 bejegyzés.
  if p_email_hash is not null and (
    select count(*) from public.auth_failure_log
    where email_hash = p_email_hash and action = p_action
      and created_at > now() - interval '1 minute'
  ) >= 5 then
    return;
  end if;
  insert into public.auth_failure_log (action, reason, error_code, email_masked, email_hash)
  values (
    p_action,
    p_reason,
    nullif(left(coalesce(p_error_code, ''), 80), ''),
    p_email_masked,
    case when p_email_hash ~ '^[0-9a-f]{64}$' then p_email_hash else null end
  );
end;
$$;

revoke all on function public.log_auth_failure(text,text,text,text,text) from public;
grant execute on function public.log_auth_failure(text,text,text,text,text) to anon, authenticated;

-- Ellenőrző lekérdezés: várt auth_failure_log = 1
select count(*) as auth_failure_log
from information_schema.tables
where table_schema = 'public' and table_name = 'auth_failure_log';
