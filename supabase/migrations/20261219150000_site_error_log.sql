-- Oldalhiba-napló adminnak: kliensoldali hibák és sikertelen műveletek.
-- Adatvédelem: jelszó/token/e-mail/telefon nem tárolódik (kliens tisztít,
-- itt hossz- és formakorlát van), útvonal query nélkül, eszköz alapszinten.
-- Olvasni csak admin tud, írni csak a korlátozott RPC-n keresztül lehet.

create table if not exists public.site_error_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  source text not null check (source in ('boundary','window','unhandledrejection','operation')),
  reason text not null check (reason in (
    'network','permission','not_found','validation','rate_limit','chunk_load','unknown'
  )),
  error_code text check (error_code is null or char_length(error_code) <= 80),
  message text not null check (char_length(message) between 1 and 500),
  path text not null check (char_length(path) <= 200 and path like '/%'),
  is_authenticated boolean not null default false,
  device text check (device is null or char_length(device) <= 60)
);

create index if not exists site_error_log_created_idx
  on public.site_error_log (created_at desc);
create index if not exists site_error_log_reason_idx
  on public.site_error_log (reason, created_at desc);
create index if not exists site_error_log_path_idx
  on public.site_error_log (path, created_at desc);

alter table public.site_error_log enable row level security;

revoke all on public.site_error_log from anon, authenticated;
grant select on public.site_error_log to authenticated;

drop policy if exists site_error_log_admin_read on public.site_error_log;
create policy site_error_log_admin_read on public.site_error_log
  for select to authenticated
  using (public.is_admin());

create or replace function public.log_site_error(
  p_source text,
  p_reason text,
  p_error_code text,
  p_message text,
  p_path text,
  p_is_authenticated boolean,
  p_device text
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Érvénytelen / spam-gyanús hívás csendben eldobva.
  if p_source not in ('boundary','window','unhandledrejection','operation') then return; end if;
  if p_reason not in ('network','permission','not_found','validation','rate_limit','chunk_load','unknown') then return; end if;
  if p_message is null or char_length(trim(p_message)) = 0 then return; end if;
  if p_path is null or p_path not like '/%' or position('?' in p_path) > 0 or position('#' in p_path) > 0 then return; end if;
  -- E-mail-szerű tartalom nem kerülhet naplóba, akkor sem, ha a kliens hibázik.
  if p_message ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then return; end if;

  -- Ugyanaz a hiba ugyanazon az oldalon percenként legfeljebb 5 bejegyzés.
  if (
    select count(*) from public.site_error_log
    where path = left(p_path, 200)
      and message = left(trim(p_message), 500)
      and created_at > now() - interval '1 minute'
  ) >= 5 then
    return;
  end if;
  -- Globális spam-plafon: percenként legfeljebb 60 bejegyzés összesen.
  if (
    select count(*) from public.site_error_log
    where created_at > now() - interval '1 minute'
  ) >= 60 then
    return;
  end if;

  insert into public.site_error_log
    (source, reason, error_code, message, path, is_authenticated, device)
  values (
    p_source,
    p_reason,
    nullif(left(coalesce(p_error_code, ''), 80), ''),
    left(trim(p_message), 500),
    left(p_path, 200),
    coalesce(p_is_authenticated, false),
    nullif(left(coalesce(p_device, ''), 60), '')
  );

  -- Napló ne nőjön korlátlanul: 90 napnál régebbi bejegyzés törlődik.
  delete from public.site_error_log where created_at < now() - interval '90 days';
end;
$$;

revoke all on function public.log_site_error(text,text,text,text,text,boolean,text) from public;
grant execute on function public.log_site_error(text,text,text,text,text,boolean,text) to anon, authenticated;

-- Ellenőrző lekérdezés: várt site_error_log = 1
select count(*) as site_error_log
from information_schema.tables
where table_schema = 'public' and table_name = 'site_error_log';
