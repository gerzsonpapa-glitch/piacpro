-- PiacPro jogosultság rollback teszt.
-- Supabase SQL Editorban futtatva mindent visszavon a végén.
-- Meglévő szerepkörű fiókokat használ; ha egy szerepkör hiányzik, azt jelzi.
begin;

do $$
declare
  v_owner uuid; v_admin uuid; v_mod uuid; v_user uuid;
  v_job uuid; v_feedback uuid; v_count integer;
begin
  select id into v_owner from public.profiles where role='owner' limit 1;
  select id into v_admin from public.profiles where role='admin' limit 1;
  select id into v_mod from public.profiles where role='moderator' limit 1;
  select id into v_user from public.profiles where role='user' limit 1;
  select id into v_job from public.jobs limit 1;
  select id into v_feedback from public.feedback limit 1;
  raise notice 'owner=% admin=% moderator=% user=%',
    v_owner is not null, v_admin is not null, v_mod is not null, v_user is not null;

  if v_owner is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    if not public.is_owner() or not public.is_admin() or not public.is_moderator() then
      raise exception 'FAIL owner helper';
    end if;
    begin
      perform public.admin_set_banned(v_owner, true);
      raise exception 'FAIL owner ban allowed';
    exception when others then
      if sqlerrm like 'FAIL%' then raise; end if;
    end;
  end if;

  if v_user is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    if public.is_admin() or public.is_moderator() then
      raise exception 'FAIL user helper';
    end if;
    begin
      perform public.set_user_role(v_user, 'admin');
      raise exception 'FAIL user role grant allowed';
    exception when others then
      if sqlerrm like 'FAIL%' then raise; end if;
    end;
    begin
      perform public.admin_stats();
      raise exception 'FAIL user admin_stats allowed';
    exception when others then
      if sqlerrm like 'FAIL%' then raise; end if;
    end;
  end if;

  if v_mod is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_mod, 'role', 'authenticated')::text, true);
    if public.is_admin() or not public.is_moderator() then
      raise exception 'FAIL moderator helper';
    end if;
    if v_job is not null then
      -- RLS alatt moderátor törlése 0 sort érinthet, nem törölhet.
      set local role authenticated;
      delete from public.jobs where id=v_job;
      get diagnostics v_count=row_count;
      reset role;
      if v_count<>0 then raise exception 'FAIL moderator deleted job'; end if;
    end if;
    if v_feedback is not null then
      begin
        perform public.admin_delete_feedback_items(array[v_feedback], '{}');
        raise exception 'FAIL moderator deleted feedback';
      exception when others then
        if sqlerrm like 'FAIL%' then raise; end if;
      end;
    end if;
  end if;

  if v_admin is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
    if public.is_owner() or not public.is_admin() then
      raise exception 'FAIL admin helper';
    end if;
    perform public.admin_stats();
    begin
      perform public.set_user_role(v_admin, 'user');
      raise exception 'FAIL admin role grant allowed';
    exception when others then
      if sqlerrm like 'FAIL%' then raise; end if;
    end;
  end if;
  raise notice 'permissions rollback checks passed for existing roles';
end $$;

rollback;
