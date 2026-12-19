-- Moderátor napló kiegészítés: hibajelentés- és visszajelzés/ötlet-döntések
-- is naplózódjanak (korábban csak hirdetés/állás/jelentés/kérelem/profil),
-- ezért döntés után is üresnek látszhatott a napló. Újrafuttatható, adatot
-- nem töröl. Feltétel: 20261219190000_admin_overview_audit.sql élesítve.
begin;

create or replace function public.log_admin_decision_extra()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_action text;
  v_detail text;
  v_target uuid;
begin
  if not public.is_moderator() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    v_action := case tg_table_name
      when 'bug_reports' then 'bug_report_deleted'
      when 'feedback' then 'feedback_deleted'
      else null end;
    v_target := old.id;
    v_detail := left(coalesce(old.title, ''), 200);
  elsif new.status is distinct from old.status then
    v_action := case tg_table_name
      when 'bug_reports' then 'bug_report_status'
      when 'feedback' then 'feedback_status'
      else null end;
    v_target := new.id;
    v_detail := left(coalesce(new.title, '') || ': ' ||
      coalesce(old.status, '') || ' -> ' || coalesce(new.status, ''), 300);
  end if;
  if v_action is not null then
    insert into public.moderation_audit_log
      (actor_id, actor_role, action, target_table, target_id, detail)
    values ((select auth.uid()), public.current_role(), v_action,
      tg_table_name, v_target, v_detail);
  end if;
  return coalesce(new, old);
exception when others then
  return coalesce(new, old);
end $$;
revoke all on function public.log_admin_decision_extra() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['bug_reports','feedback']
  loop
    if to_regclass('public.' || t) is not null
       and to_regclass('public.moderation_audit_log') is not null then
      execute format('drop trigger if exists moderation_audit_extra_trg on public.%I', t);
      execute format('create trigger moderation_audit_extra_trg after update or delete on public.%I for each row execute function public.log_admin_decision_extra()', t);
    end if;
  end loop;
  -- Alap triggerek újraélesztése, ha valamelyik tábla később jött létre.
  foreach t in array array['listings','reports','producer_applications','local_business_applications','profiles','jobs','job_seeker_ads']
  loop
    if to_regclass('public.' || t) is not null
       and to_regclass('public.moderation_audit_log') is not null
       and not exists (select 1 from pg_trigger
         where tgname = 'moderation_audit_trg'
           and tgrelid = ('public.' || t)::regclass and not tgisinternal) then
      if t in ('jobs','job_seeker_ads') then
        execute format('create trigger moderation_audit_trg after update or delete on public.%I for each row execute function public.log_moderation_action()', t);
      else
        execute format('create trigger moderation_audit_trg after update on public.%I for each row execute function public.log_moderation_action()', t);
      end if;
    end if;
  end loop;
end $$;

commit;

-- Ellenőrzés: várt admin_audit_log_extra = 4
select
  (case when to_regprocedure('public.log_admin_decision_extra()') is not null then 1 else 0 end)
+ (case when exists (select 1 from pg_trigger where tgname='moderation_audit_extra_trg' and not tgisinternal) then 1 else 0 end)
+ (case when (select count(*) from pg_trigger where tgname='moderation_audit_extra_trg' and not tgisinternal) >= 2 then 1 else 0 end)
+ (case when pg_get_functiondef('public.log_admin_decision_extra()'::regprocedure) like '%feedback_status%' then 1 else 0 end)
  as admin_audit_log_extra;
