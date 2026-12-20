-- Admin felhasználólista: auth e-mail is kereshető legyen, ha profil contact_email üres.
drop function if exists public.admin_list_profiles();
create function public.admin_list_profiles()
returns setof public.profiles
language plpgsql stable security definer set search_path=public,auth as $$
declare r public.profiles;
begin
  if not public.is_admin() then raise exception 'Csak tulajdonos vagy admin listázhat felhasználókat.'; end if;
  for r in select p.* from public.profiles p order by p.created_at desc limit 1000 loop
    if nullif(btrim(coalesce(r.contact_email,'')),'') is null then
      select u.email into r.contact_email from auth.users u where u.id=r.id;
    end if;
    return next r;
  end loop;
end $$;
revoke all on function public.admin_list_profiles() from public, anon;
grant execute on function public.admin_list_profiles() to authenticated;
select 1 as admin_users_email_jobs_cv;
