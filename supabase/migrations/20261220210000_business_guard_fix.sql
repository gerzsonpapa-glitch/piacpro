-- Vállalkozás jóváhagyás őr javítása (2026-12-20)
begin;
create or replace function public.guard_business_approval()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if public.is_admin() or current_user in ('postgres','service_role') then
    if tg_op='INSERT' then new.is_approved := true; end if;
    return new;
  end if;
  if tg_op='INSERT' then
    if not exists (select 1 from public.profiles where id=new.owner_id and is_business_approved) then
      raise exception 'Vállalkozói jogosultság szükséges' using errcode='42501';
    end if;
    new.is_approved := true;
  elsif tg_op='UPDATE' then
    new.is_approved := old.is_approved;
    new.is_verified := old.is_verified;
  end if;
  return new;
end $$;
update public.local_businesses set is_approved=true
 where slug='teszt-e2e-tulajdonosi-vallalkozas-jr28';
select count(*) as business_approved2 from public.local_businesses
 where slug='teszt-e2e-tulajdonosi-vallalkozas-jr28' and is_active=true and is_approved=true;
commit;
