-- Admin csomag: moderátor napló (szerveroldali triggerekkel, hamisítás
-- ellen), tulajdonosi értesítés kérelemre és súlyos oldalhibára,
-- napi összefoglaló e-mail előkészítése a küldő élesítése utánra.
-- Adatot nem töröl. A küldő/secretek nem érintve.

begin;

-- ── Moderátor napló ──────────────────────────────────────────────────
create table if not exists public.moderation_audit_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_id uuid,
  actor_role text,
  action text not null check (char_length(action) <= 60),
  target_table text not null check (char_length(target_table) <= 60),
  target_id uuid,
  detail text check (detail is null or char_length(detail) <= 300)
);
create index if not exists moderation_audit_log_created_idx
  on public.moderation_audit_log (created_at desc);

alter table public.moderation_audit_log enable row level security;
revoke all on public.moderation_audit_log from anon, authenticated;
grant select on public.moderation_audit_log to authenticated;
drop policy if exists moderation_audit_log_admin_read on public.moderation_audit_log;
create policy moderation_audit_log_admin_read on public.moderation_audit_log
  for select to authenticated
  using (public.is_admin());
-- Írni kliens nem tud: csak a security definer trigger naplóz.

create or replace function public.log_moderation_action()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_action text;
  v_detail text;
  v_target uuid;
begin
  -- Csak moderátor/admin/tulajdonos döntése kerül naplóba; a felhasználó
  -- saját módosítása (pl. saját hirdetés törlése) nem moderációs döntés.
  if not public.is_moderator() then
    return coalesce(new, old);
  end if;

  if tg_table_name = 'listings' then
    v_target := new.id;
    if new.status = 'deleted' and old.status is distinct from 'deleted' then
      v_action := 'listing_deleted';
    elsif new.moderation_status is distinct from old.moderation_status then
      v_action := case new.moderation_status
        when 'active' then 'listing_approved'
        when 'rejected' then 'listing_rejected'
        when 'hidden' then 'listing_hidden'
        else null end;
    end if;
    v_detail := left(coalesce(new.title, ''), 200);
  elsif tg_table_name = 'jobs' then
    if tg_op = 'DELETE' then
      v_action := 'job_deleted'; v_target := old.id; v_detail := left(coalesce(old.title, ''), 200);
      insert into public.moderation_audit_log (actor_id, actor_role, action, target_table, target_id, detail)
      values ((select auth.uid()), public.current_role(), v_action, tg_table_name, v_target, v_detail);
      return old;
    end if;
    v_target := new.id;
    if new.moderation_status is distinct from old.moderation_status then
      v_action := case new.moderation_status
        when 'active' then 'job_approved'
        when 'rejected' then 'job_rejected'
        else null end;
    end if;
    v_detail := left(coalesce(new.title, ''), 200);
  elsif tg_table_name = 'job_seeker_ads' then
    if tg_op = 'DELETE' then
      v_action := 'seeker_deleted'; v_target := old.id; v_detail := left(coalesce(old.title, ''), 200);
      insert into public.moderation_audit_log (actor_id, actor_role, action, target_table, target_id, detail)
      values ((select auth.uid()), public.current_role(), v_action, tg_table_name, v_target, v_detail);
      return old;
    end if;
    v_target := new.id;
    if new.moderation_status is distinct from old.moderation_status then
      v_action := case new.moderation_status
        when 'active' then 'seeker_approved'
        when 'rejected' then 'seeker_rejected'
        else null end;
    end if;
    v_detail := left(coalesce(new.title, ''), 200);
  elsif tg_table_name = 'reports' then
    v_target := new.id;
    if new.status is distinct from old.status then
      v_action := case new.status
        when 'resolved' then 'report_resolved'
        when 'dismissed' then 'report_dismissed'
        else null end;
    end if;
    v_detail := left(coalesce(new.reason, ''), 200);
  elsif tg_table_name = 'producer_applications' then
    v_target := new.id;
    if new.status is distinct from old.status then
      v_action := case new.status
        when 'approved' then 'producer_approved'
        when 'rejected' then 'producer_rejected'
        else null end;
    end if;
  elsif tg_table_name = 'local_business_applications' then
    v_target := new.id;
    if new.status is distinct from old.status then
      v_action := case new.status
        when 'approved' then 'business_approved'
        when 'rejected' then 'business_rejected'
        else null end;
    end if;
  elsif tg_table_name = 'profiles' then
    v_target := new.id;
    if new.is_banned is distinct from old.is_banned then
      v_action := case when new.is_banned then 'user_banned' else 'user_unbanned' end;
      v_detail := left(coalesce(new.full_name, new.username, ''), 200);
    elsif new.role is distinct from old.role then
      v_action := 'role_changed';
      v_detail := left(coalesce(new.full_name, new.username, '') || ': ' || coalesce(old.role, '') || ' -> ' || coalesce(new.role, ''), 300);
    end if;
  end if;

  if v_action is not null then
    insert into public.moderation_audit_log (actor_id, actor_role, action, target_table, target_id, detail)
    values ((select auth.uid()), public.current_role(), v_action, tg_table_name, v_target, v_detail);
  end if;
  return coalesce(new, old);
exception when others then
  return coalesce(new, old); -- naplózási hiba sosem törheti a döntést
end $$;
revoke all on function public.log_moderation_action() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['listings','reports','producer_applications','local_business_applications','profiles']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists moderation_audit_trg on public.%I', t);
      execute format('create trigger moderation_audit_trg after update on public.%I for each row execute function public.log_moderation_action()', t);
    end if;
  end loop;
  foreach t in array array['jobs','job_seeker_ads']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists moderation_audit_trg on public.%I', t);
      execute format('create trigger moderation_audit_trg after update or delete on public.%I for each row execute function public.log_moderation_action()', t);
    end if;
  end loop;
end $$;

-- ── Tulajdonosi értesítés outboxba ────────────────────────────────────
create or replace function public.notify_owner(
  p_title text, p_body text, p_url_path text, p_dedupe_key text
) returns void
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  for o in select id from public.profiles where role = 'owner'
  loop
    perform public.enqueue_notification_both(o.id, 'system', p_title, p_body, p_url_path, p_dedupe_key);
  end loop;
exception when others then
  null; -- értesítési hiba sosem törheti az alapműveletet
end $$;
revoke all on function public.notify_owner(text, text, text, text) from public, anon, authenticated;

create or replace function public.notify_owner_on_application()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.status, 'pending') = 'pending' then
    perform public.notify_owner(
      case when tg_table_name = 'producer_applications'
        then 'Új termelői kérelem a PiacPrón'
        else 'Új vállalkozói kérelem a PiacPrón' end,
      'Kérelem érkezett, az admin felületen elbírálható.',
      '/admin',
      'owner-app:' || tg_table_name || ':' || new.id::text
    );
  end if;
  return new;
exception when others then
  return new;
end $$;
revoke all on function public.notify_owner_on_application() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['producer_applications','local_business_applications']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists notify_owner_application_trg on public.%I', t);
      execute format('create trigger notify_owner_application_trg after insert on public.%I for each row execute function public.notify_owner_on_application()', t);
    end if;
  end loop;
end $$;

-- Súlyos oldalhiba: óránként legfeljebb egy tulajdonosi jelzés
-- (dedupe kulcs óránkénti), hogy hibaáradat ne spammeljen.
create or replace function public.notify_owner_on_site_error()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.source = 'boundary' or new.reason in ('unknown', 'permission') then
    perform public.notify_owner(
      'Súlyos oldalhiba a PiacPrón',
      left(coalesce(new.message, ''), 160),
      '/admin?tab=siteerrors',
      'owner-site-error:' || to_char(date_trunc('hour', now()), 'YYYY-MM-DD-HH24')
    );
  end if;
  return new;
exception when others then
  return new;
end $$;
revoke all on function public.notify_owner_on_site_error() from public, anon, authenticated;

do $$
begin
  if to_regclass('public.site_error_log') is not null then
    drop trigger if exists notify_owner_site_error_trg on public.site_error_log;
    create trigger notify_owner_site_error_trg
      after insert on public.site_error_log
      for each row execute function public.notify_owner_on_site_error();
  end if;
end $$;

-- ── Napi összefoglaló e-mail előkészítése ─────────────────────────────
-- A küldő élesítése után ütemezhető (pl. reggel 7-kor). Addig az outboxba
-- áll sorba, hozzájárulás nélkül nem küld semmit. Naponta egyszer fut
-- értelmesen, a dedupe kulcs dátum alapú.
create or replace function public.enqueue_owner_daily_summary()
returns void
language plpgsql security definer set search_path = public as $$
declare
  o record;
  v_users int; v_listings int; v_messages int; v_errors int; v_pending int;
  v_body text;
begin
  select count(*) into v_users from public.profiles
    where created_at >= date_trunc('day', now() - interval '1 day')
      and created_at < date_trunc('day', now());
  select count(*) into v_listings from public.listings
    where created_at >= date_trunc('day', now() - interval '1 day')
      and created_at < date_trunc('day', now());
  select count(*) into v_messages from public.messages
    where created_at >= date_trunc('day', now() - interval '1 day')
      and created_at < date_trunc('day', now());
  select count(*) into v_errors from public.site_error_log
    where created_at >= date_trunc('day', now() - interval '1 day')
      and created_at < date_trunc('day', now());
  select
    (select count(*) from public.producer_applications where status = 'pending')
    + (select count(*) from public.local_business_applications where status = 'pending')
    + (select count(*) from public.reports where status = 'pending')
    into v_pending;
  v_body := 'Tegnap: ' || v_users || ' új felhasználó, ' || v_listings
    || ' új hirdetés, ' || v_messages || ' üzenet, ' || v_errors
    || ' oldalhiba. Függő teendő most: ' || v_pending || '.';
  for o in select id from public.profiles where role = 'owner'
  loop
    perform public.enqueue_notification(
      o.id, 'email', 'system', 'PiacPro napi összefoglaló', v_body, '/admin',
      'owner-daily:' || to_char(now(), 'YYYY-MM-DD')
    );
  end loop;
end $$;
revoke all on function public.enqueue_owner_daily_summary() from public, anon, authenticated;

commit;

-- Ellenőrzés: várt eredmény admin_overview_audit = 4
select
  (case when to_regclass('public.moderation_audit_log') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.log_moderation_action()') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.notify_owner(text,text,text,text)') is not null then 1 else 0 end)
  + (case when to_regprocedure('public.enqueue_owner_daily_summary()') is not null then 1 else 0 end)
  as admin_overview_audit;
