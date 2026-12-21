-- Admin: megerősítetlen regisztrációk láthatósága.
-- Aki regisztrált, de a megerősítő linkre nem kattintott, eddig sehol nem
-- látszott: nem hiba, nem aktív felhasználó. Itt maszkolva (moderátor),
-- teljes e-maillel csak tulajdonos/admin RPC-válaszban jelenik meg.
-- Jelszó, token, megerősítő kód SOHA nem kerül ki. Adatot nem módosít.

begin;

create or replace function public.get_unconfirmed_registrations(p_limit integer default 200)
returns table (
  id uuid, created_at timestamptz, email_masked text, email_full text,
  username text, full_name text, provider text,
  confirmation_sent_at timestamptz, last_sign_in_at timestamptz,
  profile_exists boolean
)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.created_at,
    case when position('@' in coalesce(u.email, '')) > 1
      then left(split_part(u.email, '@', 1), 1) || '***@' || split_part(u.email, '@', 2)
      else '***' end,
    case when public.is_admin() then u.email else null end,
    coalesce(p.username, nullif(u.raw_user_meta_data ->> 'username', '')),
    coalesce(p.full_name, nullif(u.raw_user_meta_data ->> 'full_name', '')),
    coalesce(nullif(u.raw_app_meta_data ->> 'provider', ''), 'email'),
    u.confirmation_sent_at, u.last_sign_in_at,
    p.id is not null
  from auth.users u
  left join public.profiles p on p.id = u.id
  where public.is_moderator()
    and u.email_confirmed_at is null
    and u.deleted_at is null
  order by u.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 200);
$$;
revoke all on function public.get_unconfirmed_registrations(integer) from public, anon;
grant execute on function public.get_unconfirmed_registrations(integer) to authenticated;

commit;

-- Ellenőrzés: várt unconfirmed_registrations_rpc = 1
select (case when to_regprocedure('public.get_unconfirmed_registrations(integer)') is not null then 1 else 0 end)
  as unconfirmed_registrations_rpc;
