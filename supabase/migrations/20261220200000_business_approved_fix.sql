-- Vállalkozás jóváhagyás egyeztetés (2026-12-20)
begin;
update public.local_businesses set is_approved=true
 where slug='teszt-e2e-tulajdonosi-vallalkozas-jr28';
select count(*) as business_approved from public.local_businesses
 where slug='teszt-e2e-tulajdonosi-vallalkozas-jr28' and is_active=true and is_approved=true;
commit;
