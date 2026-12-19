-- PiacPro ötlettörlés (2026-12-19)
-- Tulajdonos/admin bármely ötletet, szerző a saját ötletét törölheti.
-- Csak ötlet (category/type = idea) törölhető ezzel az RPC-vel; hibajelentés
-- és kérdés nem. Minden törlés auditnaplóba kerül (moderation_audit_log),
-- ha a naplótábla létezik. Futtatási sorrend: 20261219360000 után.
-- Adatot önmagában nem töröl. Újrafuttatható.
begin;

create or replace function public.delete_idea(p_feedback_id uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.feedback%rowtype;
begin
  if v_uid is null then
    raise exception 'Ötletet csak bejelentkezve törölhetsz.';
  end if;
  if exists (select 1 from public.profiles where id = v_uid and coalesce(is_banned, false)) then
    raise exception 'Tiltott fiókkal nem törölhetsz ötletet.';
  end if;
  select * into v_row from public.feedback where id = p_feedback_id for update;
  if not found then
    raise exception 'Az ötlet nem található.';
  end if;
  if coalesce(v_row.category, v_row.type) <> 'idea' or coalesce(v_row.type, v_row.category) <> 'idea' then
    raise exception 'Ezzel csak ötlet törölhető.';
  end if;
  if not (public.is_admin() or v_row.user_id = v_uid) then
    raise exception 'Csak a tulajdonos, admin vagy az ötlet szerzője törölheti.';
  end if;
  -- Auditnapló: a triggeres naplózást jelöljük, hogy ne legyen dupla sor.
  perform set_config('piacpro.idea_delete_logged', '1', true);
  if to_regclass('public.moderation_audit_log') is not null then
    insert into public.moderation_audit_log
      (actor_id, actor_role, action, target_table, target_id, detail)
    values (v_uid, public.current_role(), 'feedback_deleted', 'feedback',
      v_row.id, left(coalesce(v_row.message, ''), 200));
  end if;
  delete from public.feedback where id = p_feedback_id;
  if not found then
    raise exception 'Az ötlet törlése nem sikerült.';
  end if;
  return 1;
end $$;
revoke all on function public.delete_idea(uuid) from public, anon;
grant execute on function public.delete_idea(uuid) to authenticated;

-- A döntésnapló-trigger ne írjon második sort RPC-s ötlettörlésnél.
create or replace function public.log_admin_decision_extra()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_action text;
  v_detail text;
  v_target uuid;
begin
  if tg_op = 'DELETE' and tg_table_name = 'feedback'
     and coalesce(current_setting('piacpro.idea_delete_logged', true), '') = '1' then
    return old;
  end if;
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

notify pgrst, 'reload schema';
commit;

-- Ellenőrzés: várt idea_delete = 3
select
  (case when to_regprocedure('public.delete_idea(uuid)') is not null then 1 else 0 end)
+ (case when pg_get_functiondef('public.delete_idea(uuid)'::regprocedure) like '%is_admin%' then 1 else 0 end)
+ (case when pg_get_functiondef('public.log_admin_decision_extra()'::regprocedure) like '%idea_delete_logged%' then 1 else 0 end)
  as idea_delete;
