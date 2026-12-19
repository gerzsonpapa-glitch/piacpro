-- Admin hibarészletek: ki, pontos ok, eszköz, ismétlődés.
-- Teljes e-mail csak tulajdonos/admin RPC-válaszban; moderátor maszkolva látja.
-- Jelszó soha nem kerül naplóba. Adatot nem töröl.

begin;

alter table public.auth_failure_log
  add column if not exists email_full text check (email_full is null or char_length(email_full) <= 254),
  add column if not exists attempted_username text check (attempted_username is null or char_length(attempted_username) <= 80),
  add column if not exists attempted_full_name text check (attempted_full_name is null or char_length(attempted_full_name) <= 120),
  add column if not exists detail text check (detail is null or char_length(detail) <= 500),
  add column if not exists device text check (device is null or char_length(device) <= 60);

alter table public.auth_failure_log drop constraint if exists auth_failure_log_reason_check;
alter table public.auth_failure_log add constraint auth_failure_log_reason_check check (reason in (
  'email_rate_limit','request_rate_limit','email_exists','weak_password',
  'invalid_email','signup_disabled','captcha','network',
  'validation_terms','validation_age','validation_name',
  'validation_username','validation_username_taken','validation_password','unknown'
));

alter table public.site_error_log
  add column if not exists user_id uuid references auth.users(id) on delete set null,
  add column if not exists user_display text check (user_display is null or char_length(user_display) <= 160),
  add column if not exists operation text check (operation is null or char_length(operation) <= 120),
  add column if not exists detail text check (detail is null or char_length(detail) <= 3000);

-- Közvetlen olvasás csak biztonságos oszlopokra; email_full/email_hash nem.
revoke all on public.auth_failure_log from anon, authenticated;
grant select (id, created_at, action, reason, error_code, email_masked,
  attempted_username, attempted_full_name, detail, device)
  on public.auth_failure_log to authenticated;
drop policy if exists auth_failure_log_admin_read on public.auth_failure_log;
create policy auth_failure_log_admin_read on public.auth_failure_log
  for select to authenticated using (public.is_moderator());

revoke all on public.site_error_log from anon, authenticated;
grant select (id, created_at, source, reason, error_code, message, path,
  is_authenticated, device, user_id, user_display, operation, detail)
  on public.site_error_log to authenticated;
drop policy if exists site_error_log_admin_read on public.site_error_log;
create policy site_error_log_admin_read on public.site_error_log
  for select to authenticated using (public.is_moderator());

create or replace function public.log_auth_failure_v2(
  p_action text, p_reason text, p_error_code text, p_email_masked text,
  p_email_hash text, p_email_full text, p_attempted_username text,
  p_attempted_full_name text, p_detail text, p_device text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_action not in ('register','password_reset') then return; end if;
  if p_reason not in (
    'email_rate_limit','request_rate_limit','email_exists','weak_password',
    'invalid_email','signup_disabled','captcha','network',
    'validation_terms','validation_age','validation_name',
    'validation_username','validation_username_taken','validation_password','unknown'
  ) then return; end if;
  if p_email_masked is null or char_length(p_email_masked) > 120 then return; end if;
  if p_email_hash is not null and (
    select count(*) from public.auth_failure_log
    where email_hash = p_email_hash and action = p_action
      and created_at > now() - interval '1 minute'
  ) >= 5 then return; end if;
  insert into public.auth_failure_log (
    action, reason, error_code, email_masked, email_hash, email_full,
    attempted_username, attempted_full_name, detail, device
  ) values (
    p_action, p_reason,
    nullif(left(coalesce(p_error_code, ''), 80), ''),
    p_email_masked,
    case when p_email_hash ~ '^[0-9a-f]{64}$' then p_email_hash else null end,
    nullif(left(lower(trim(coalesce(p_email_full, ''))), 254), ''),
    nullif(left(trim(coalesce(p_attempted_username, '')), 80), ''),
    nullif(left(trim(coalesce(p_attempted_full_name, '')), 120), ''),
    nullif(left(trim(coalesce(p_detail, '')), 500), ''),
    nullif(left(trim(coalesce(p_device, '')), 60), '')
  );
end;
$$;
revoke all on function public.log_auth_failure_v2(text,text,text,text,text,text,text,text,text,text) from public;
grant execute on function public.log_auth_failure_v2(text,text,text,text,text,text,text,text,text,text) to anon, authenticated;

create or replace function public.get_auth_failures(p_limit integer default 200)
returns table (
  id uuid, created_at timestamptz, action text, reason text, error_code text,
  email_masked text, email_full text, attempted_username text,
  attempted_full_name text, detail text, device text, repeat_count bigint
)
language sql stable security definer set search_path = public as $$
  select f.id, f.created_at, f.action, f.reason, f.error_code,
    f.email_masked,
    case when public.is_admin() then f.email_full else null end,
    f.attempted_username, f.attempted_full_name, f.detail, f.device,
    case when f.email_hash is null then 1 else (
      select count(*) from public.auth_failure_log r
      where r.email_hash = f.email_hash and r.action = f.action
    ) end
  from public.auth_failure_log f
  where public.is_moderator()
  order by f.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 200);
$$;
revoke all on function public.get_auth_failures(integer) from public, anon;
grant execute on function public.get_auth_failures(integer) to authenticated;

create or replace function public.log_site_error_v2(
  p_source text, p_reason text, p_error_code text, p_message text,
  p_path text, p_is_authenticated boolean, p_device text,
  p_detail text, p_operation text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := (select auth.uid());
  v_display text;
begin
  if p_source not in ('boundary','window','unhandledrejection','operation') then return; end if;
  if p_reason not in ('network','permission','not_found','validation','rate_limit','chunk_load','unknown') then return; end if;
  if p_message is null or char_length(trim(p_message)) = 0 then return; end if;
  if p_path is null or p_path not like '/%' or position('?' in p_path) > 0 or position('#' in p_path) > 0 then return; end if;
  if p_message ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then return; end if;
  if coalesce(p_detail, '') ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then
    p_detail := regexp_replace(p_detail, '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}', '[e-mail]', 'gi');
  end if;
  if (select count(*) from public.site_error_log
      where path = left(p_path, 200) and message = left(trim(p_message), 500)
        and created_at > now() - interval '1 minute') >= 5 then return; end if;
  if (select count(*) from public.site_error_log
      where created_at > now() - interval '1 minute') >= 60 then return; end if;
  if v_user is not null then
    select nullif(trim(coalesce(full_name, '') || case when username is not null then ' (@' || username || ')' else '' end), '')
      into v_display from public.profiles where id = v_user;
  end if;
  insert into public.site_error_log (
    source, reason, error_code, message, path, is_authenticated, device,
    user_id, user_display, operation, detail
  ) values (
    p_source, p_reason,
    nullif(left(coalesce(p_error_code, ''), 80), ''),
    left(trim(p_message), 500), left(p_path, 200),
    v_user is not null,
    nullif(left(trim(coalesce(p_device, '')), 60), ''),
    v_user, v_display,
    nullif(left(trim(coalesce(p_operation, '')), 120), ''),
    nullif(left(trim(coalesce(p_detail, '')), 3000), '')
  );
  delete from public.site_error_log where created_at < now() - interval '90 days';
end;
$$;
revoke all on function public.log_site_error_v2(text,text,text,text,text,boolean,text,text,text) from public;
grant execute on function public.log_site_error_v2(text,text,text,text,text,boolean,text,text,text) to anon, authenticated;

create or replace function public.get_site_errors(p_limit integer default 200)
returns table (
  id uuid, created_at timestamptz, source text, reason text, error_code text,
  message text, path text, is_authenticated boolean, device text,
  user_id uuid, user_display text, operation text, detail text
)
language sql stable security definer set search_path = public as $$
  select id, created_at, source, reason, error_code, message, path,
    is_authenticated, device, user_id, user_display, operation, detail
  from public.site_error_log
  where public.is_moderator()
  order by created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 200);
$$;
revoke all on function public.get_site_errors(integer) from public, anon;
grant execute on function public.get_site_errors(integer) to authenticated;

commit;

-- Ellenőrzés: várt admin_error_details = 12
select
  (select count(*) from information_schema.columns
   where table_schema = 'public' and (
     (table_name = 'auth_failure_log' and column_name in ('email_full','attempted_username','attempted_full_name','detail','device'))
     or (table_name = 'site_error_log' and column_name in ('user_display','operation','detail'))))
  + (case when to_regprocedure('public.get_auth_failures(integer)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.get_site_errors(integer)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.log_auth_failure_v2(text,text,text,text,text,text,text,text,text,text)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.log_site_error_v2(text,text,text,text,text,boolean,text,text,text)') is not null then 1 else 0 end)
  as admin_error_details;
