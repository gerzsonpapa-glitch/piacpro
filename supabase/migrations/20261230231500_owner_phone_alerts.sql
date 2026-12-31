-- PiacPro tulajdonosi telefonos jelzőrendszer.
-- Meglévő notification_outbox + notification-sender (5 perces cron) újrahasznosítása.
-- Nem töröl adatot, újra futtatható. Push csak meglévő hozzájárulással és
-- élő feliratkozással megy; e-mail a meglévő digest-beállítás szerint.
begin;

alter table public.notification_preferences
  add column if not exists owner_alerts boolean not null default true;

-- Tulajdonosi jelzés tiszteletben tartja a kapcsolót.
create or replace function public.notify_owner(
  p_title text, p_body text, p_url_path text, p_dedupe_key text
) returns void language plpgsql security definer set search_path = public as $$
declare o record;
begin
  for o in
    select p.id from public.profiles p
    left join public.notification_preferences np on np.user_id = p.id
    where p.role = 'owner' and coalesce(np.owner_alerts, true)
  loop
    perform public.enqueue_notification_both(o.id, 'system', p_title, p_body, p_url_path, p_dedupe_key);
  end loop;
exception when others then null;
end $$;
revoke all on function public.notify_owner(text,text,text,text) from public, anon, authenticated;

-- Minden oldalhiba első előfordulása jelez, azonos hiba óránként egyszer.
create or replace function public.notify_owner_on_site_error()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_owner(
    'Oldalhiba a PiacPrón',
    left(coalesce(new.path,'/') || ' · ' || coalesce(new.message,''), 180),
    '/admin?tab=siteerrors',
    'owner-site-error:' || md5(coalesce(new.source,'')||coalesce(new.reason,'')||coalesce(new.message,'')) || ':' || to_char(date_trunc('hour',now()),'YYYY-MM-DD-HH24')
  );
  return new;
exception when others then return new;
end $$;
revoke all on function public.notify_owner_on_site_error() from public, anon, authenticated;

-- Általános eseményjelző: regisztráció, hirdetés, állás, jelentés,
-- hibajelentés, visszajelzés, sikertelen belépés (utóbbi óránként összevonva).
create or replace function public.notify_owner_on_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v jsonb := to_jsonb(new);
  v_title text; v_body text; v_url text; v_key text;
begin
  case tg_table_name
    when 'profiles' then
      v_title := 'Új regisztráció a PiacPrón'; v_body := coalesce(v->>'full_name', v->>'username', 'Új felhasználó'); v_url := '/admin?tab=users';
    when 'listings' then
      v_title := 'Új hirdetés a PiacPrón'; v_body := coalesce(v->>'title','Új hirdetés'); v_url := '/admin?tab=listings';
    when 'jobs' then
      v_title := 'Új álláshirdetés a PiacPrón'; v_body := coalesce(v->>'title','Új állás'); v_url := '/admin?tab=jobs';
    when 'reports' then
      v_title := 'Új bejelentés a PiacPrón'; v_body := left(coalesce(v->>'reason','Bejelentés érkezett'),160); v_url := '/admin?tab=reports';
    when 'bug_reports' then
      v_title := 'Új hibajelentés a PiacPrón'; v_body := coalesce(v->>'title','Hibajelentés érkezett'); v_url := '/admin?tab=bugreports';
    when 'feedback' then
      v_title := 'Új visszajelzés a PiacPrón'; v_body := left(coalesce(v->>'message', v->>'title','Visszajelzés érkezett'),160); v_url := '/admin?tab=feedback';
    when 'auth_failure_log' then
      v_title := 'Sikertelen belépési próbák a PiacPrón'; v_body := 'Nézd meg az admin Belépési hibák fülét.'; v_url := '/admin?tab=authfailures';
    else return new;
  end case;
  v_key := case when tg_table_name='auth_failure_log'
    then 'owner-event:auth:' || to_char(date_trunc('hour',now()),'YYYY-MM-DD-HH24')
    else 'owner-event:' || tg_table_name || ':' || coalesce(v->>'id', md5(v::text)) end;
  perform public.notify_owner(v_title, v_body, v_url, v_key);
  return new;
exception when others then return new;
end $$;
revoke all on function public.notify_owner_on_event() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['profiles','listings','jobs','reports','bug_reports','feedback','auth_failure_log'] loop
    if to_regclass('public.'||t) is not null then
      execute format('drop trigger if exists notify_owner_event_trg on public.%I', t);
      execute format('create trigger notify_owner_event_trg after insert on public.%I for each row execute function public.notify_owner_on_event()', t);
    end if;
  end loop;
  -- Üzenetről SOHA nem a tulajdonos kap jelzést: a címzett kap (lásd
  -- 20261231100000_message_notifications_recipient.sql). Ha egy korábbi
  -- csomagváltozat triggerje élne az üzeneteken, azt itt levesszük.
  if to_regclass('public.messages') is not null then
    drop trigger if exists notify_owner_event_trg on public.messages;
  end if;
  if to_regclass('public.site_error_log') is not null then
    drop trigger if exists notify_owner_site_error_trg on public.site_error_log;
    create trigger notify_owner_site_error_trg after insert on public.site_error_log
      for each row execute function public.notify_owner_on_site_error();
  end if;
end $$;

-- Állapot + teszt csak tulajdonosnak/adminnak; okot ad vissza, titkot nem.
create or replace function public.owner_alert_status()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select jsonb_build_object(
    'owner_alerts', coalesce(np.owner_alerts,true),
    'push_enabled', coalesce(np.push_enabled,false),
    'push_consent', np.push_consent_at is not null,
    'subscriptions', (select count(*) from public.push_subscriptions ps where ps.user_id=(select auth.uid()) and ps.revoked_at is null),
    'email_digest', coalesce(np.email_digest,'off')
  ) into v from public.notification_preferences np where np.user_id=(select auth.uid());
  return coalesce(v, jsonb_build_object('owner_alerts',true,'push_enabled',false,'push_consent',false,'subscriptions',0,'email_digest','off'));
end $$;
revoke all on function public.owner_alert_status() from public, anon;
grant execute on function public.owner_alert_status() to authenticated;

create or replace function public.send_owner_test_alert()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_push jsonb; v_email jsonb; v_key text := 'owner-test:' || extract(epoch from now())::bigint::text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  v_push := public.enqueue_notification((select auth.uid()),'push','system','PiacPro tesztjelzés','Ha ezt látod a telefonodon, a jelzőrendszer működik.','/admin?tab=siteerrors',v_key);
  v_email := public.enqueue_notification((select auth.uid()),'email','system','PiacPro tesztjelzés','Ha ezt látod, az e-mail jelzés működik.','/admin?tab=siteerrors',v_key);
  return jsonb_build_object('push',v_push,'email',v_email,'status',public.owner_alert_status());
end $$;
revoke all on function public.send_owner_test_alert() from public, anon;
grant execute on function public.send_owner_test_alert() to authenticated;

commit;
