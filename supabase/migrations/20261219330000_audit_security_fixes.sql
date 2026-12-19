-- PiacPro biztonsági javítócsomag (2026-12-19-i teljes audit, B szekció).
-- Futtatási sorrend: KIZÁRÓLAG a 20261219300000_permissions_matrix és a
-- 20261219320000_acceptance_selfheal UTÁN (az SQL-sor végén). Idempotens,
-- adatot nem töröl. A permissions előtti önadmin-ablakot visszamenőleg nem
-- tudja lezárni: futtatás után a tulajdonos nézze át az admin listát
-- (select id, username, role from public.profiles where role <> 'user').
begin;

-- =====================================================================
-- 1) Szerepkört csak a tulajdonos adhat (admin közvetlen update-tel sem).
--    Tulajdonos profilját más nem írhatja át; elfogadás-időpont nem
--    hamisítható/visszadátumozható; is_business_owner a valós
--    vállalkozás-létezéshez igazodik (jóváhagyott vállalkozó mentése).
-- =====================================================================
alter table public.profiles
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists privacy_acknowledged_at timestamptz,
  add column if not exists age_confirmed_at timestamptz,
  add column if not exists welcome_email_queued_at timestamptz;
create or replace function public.protect_profile_privileges()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_diff jsonb;
begin
  if (select auth.uid()) is null then return new; end if; -- service/internal
  if tg_op='INSERT' then
    if not public.is_owner() then
      new.role:='user'; new.is_admin:=false; new.is_super_admin:=false;
      new.ai_access:=false; new.is_banned:=false; new.verified:=false;
      new.is_shop_owner:=false; new.is_business_owner:=false;
      new.is_producer_approved:=false; new.is_business_approved:=false;
      new.trust_level:=1; new.level:=1; new.rank_level:=1;
      new.total_sales:=0; new.avg_rating:=0; new.total_reviews:=0;
    end if;
    return new;
  end if;

  new.id:=old.id;
  -- Szerepkör-jogok: csak tulajdonos változtathatja, tulajdonosi sor nem
  -- fokozható le senki által (set_user_role is ezt őrzi).
  if old.role='owner' then
    new.role:='owner'; new.is_admin:=true; new.is_super_admin:=true;
    if not public.is_owner() then
      -- Rendszerfrissítés (last_seen, számlálók) mehet, identitás/jog nem.
      v_diff := (to_jsonb(new) - 'last_seen' - 'updated_at' - 'total_sales'
                 - 'avg_rating' - 'total_reviews' - 'positive_ratio');
      if v_diff <> (to_jsonb(old) - 'last_seen' - 'updated_at' - 'total_sales'
                    - 'avg_rating' - 'total_reviews' - 'positive_ratio') then
        raise exception 'A PiacPro Tulajdonos profilja nem módosítható.';
      end if;
    end if;
  elsif not public.is_owner() then
    new.role:=old.role; new.is_admin:=old.is_admin;
    new.is_super_admin:=old.is_super_admin;
  else
    -- Tulajdonos ad szerepet: is_admin szinkronban marad a role-lal.
    new.is_admin := (new.role in ('owner','admin'));
    new.is_super_admin := (new.role='owner');
  end if;

  if not public.is_admin() then
    new.ai_access:=old.ai_access; new.is_banned:=old.is_banned;
    new.verified:=old.verified; new.is_shop_owner:=old.is_shop_owner;
    new.is_producer_approved:=old.is_producer_approved;
    new.is_business_approved:=old.is_business_approved;
    new.trust_level:=old.trust_level; new.level:=old.level;
    new.level_title:=old.level_title; new.rank_level:=old.rank_level;
    new.rank_title:=old.rank_title; new.total_sales:=old.total_sales;
    new.avg_rating:=old.avg_rating; new.total_reviews:=old.total_reviews;
    new.positive_ratio:=old.positive_ratio;
    -- Vállalkozó-jelzés nem hamisítható, de valós vállalkozással igazodik:
    -- így a jóváhagyott vállalkozó profil-létrehozása után a jelzés él.
    if to_regclass('public.local_businesses') is not null then
      new.is_business_owner := exists (
        select 1 from public.local_businesses b where b.owner_id=old.id);
    else
      new.is_business_owner:=old.is_business_owner;
    end if;
  end if;

  -- Elfogadás/üdvözlő időpont: csak null -> most, törlés/visszadátum nem.
  if old.terms_accepted_at is not null then
    new.terms_accepted_at:=old.terms_accepted_at;
  elsif new.terms_accepted_at is not null then
    new.terms_accepted_at:=now();
  end if;
  if old.privacy_acknowledged_at is not null then
    new.privacy_acknowledged_at:=old.privacy_acknowledged_at;
  elsif new.privacy_acknowledged_at is not null then
    new.privacy_acknowledged_at:=now();
  end if;
  if old.age_confirmed_at is not null then
    new.age_confirmed_at:=old.age_confirmed_at;
  elsif new.age_confirmed_at is not null then
    new.age_confirmed_at:=now();
  end if;
  if old.welcome_email_queued_at is not null then
    new.welcome_email_queued_at:=old.welcome_email_queued_at;
  elsif new.welcome_email_queued_at is not null then
    new.welcome_email_queued_at:=now();
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_profile_privileges on public.profiles;
create trigger trg_protect_profile_privileges
  before insert or update on public.profiles
  for each row execute function public.protect_profile_privileges();

-- Vállalkozás létrehozása/törlése szinkronizálja az is_business_owner
-- jelzést (a kliens közvetlen profiles-update-je eddig triggerbe ütközött).
create or replace function public.sync_profile_business_owner()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_owner uuid := coalesce(new.owner_id, old.owner_id);
begin
  update public.profiles p
     set is_business_owner = exists (
       select 1 from public.local_businesses b where b.owner_id=v_owner)
   where p.id=v_owner;
  return coalesce(new, old);
end $$;
do $$ begin
  if to_regclass('public.local_businesses') is not null then
    drop trigger if exists trg_sync_profile_business_owner on public.local_businesses;
    create trigger trg_sync_profile_business_owner
      after insert or delete or update of owner_id on public.local_businesses
      for each row execute function public.sync_profile_business_owner();
  end if;
end $$;

-- =====================================================================
-- 2) Üzenet-update oszlopvédelem: címzett csak olvasott/seen jelzést,
--    küldő csak saját szöveg-szerkesztést/visszavonást tehet. Kép/CV
--    utólag nem csatolható (engedély-kerülés), context_key nem írható át.
-- =====================================================================
alter table public.messages
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz,
  add column if not exists image_url text,
  add column if not exists attachment_path text,
  add column if not exists attachment_name text,
  add column if not exists attachment_size bigint,
  add column if not exists seen_at timestamptz;
alter table public.conversations
  add column if not exists context_key text,
  add column if not exists shop_product_id uuid,
  add column if not exists transaction_id uuid,
  add column if not exists sold_status text;

create or replace function public.protect_message_immutable()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then return new; end if; -- service/internal
  if new.id is distinct from old.id
     or new.conversation_id is distinct from old.conversation_id
     or new.sender_id is distinct from old.sender_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Az üzenet azonosítói nem módosíthatók.';
  end if;

  if v_uid = old.sender_id then
    -- Küldő: olvasott-jelzés a címzetté, nem állíthatja magának.
    new.is_read:=old.is_read; new.seen_at:=old.seen_at;
    if old.deleted_at is not null then
      raise exception 'Visszavont üzenet nem módosítható.';
    end if;
    if new.deleted_at is not null then
      -- Visszavonás: szerveroldalon egységes tartalom, csatolmány törölve.
      new.deleted_at:=now();
      new.content:='Ezt az üzenetet visszavonták.';
      new.image_url:=null; new.attachment_path:=null;
      new.attachment_name:=null; new.attachment_size:=null;
    else
      -- Szerkesztés csak szöveg: kép/CV hozzáadása/cseréje tilos, mert
      -- az engedélykérést (kép) és álláschat-szabályt (CV) kerülné meg.
      if new.image_url is distinct from old.image_url
         or new.attachment_path is distinct from old.attachment_path
         or new.attachment_name is distinct from old.attachment_name
         or new.attachment_size is distinct from old.attachment_size then
        raise exception 'Kép vagy önéletrajz csak új üzenetben, engedéllyel küldhető.';
      end if;
      if new.content is distinct from old.content then
        if char_length(btrim(coalesce(new.content,''))) not between 1 and 2000 then
          raise exception 'Az üzenet 1–2000 karakter lehet.';
        end if;
        new.edited_at:=now();
      else
        new.edited_at:=old.edited_at;
      end if;
    end if;
    return new;
  end if;

  -- Címzett (vagy más résztvevő): kizárólag olvasott/seen jelzés.
  if new.content is distinct from old.content
     or new.image_url is distinct from old.image_url
     or new.attachment_path is distinct from old.attachment_path
     or new.attachment_name is distinct from old.attachment_name
     or new.attachment_size is distinct from old.attachment_size
     or new.edited_at is distinct from old.edited_at
     or new.deleted_at is distinct from old.deleted_at then
    raise exception 'A partnered üzenetét nem módosíthatod.';
  end if;
  if old.is_read and not new.is_read then new.is_read:=true; end if;
  if new.seen_at is distinct from old.seen_at then
    new.seen_at := coalesce(old.seen_at, now());
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_message_immutable on public.messages;
create trigger trg_protect_message_immutable
  before update on public.messages
  for each row execute function public.protect_message_immutable();

create or replace function public.protect_conversation_participants()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  new.buyer_id:=old.buyer_id;
  new.seller_id:=old.seller_id;
  new.listing_id:=old.listing_id;
  new.context_key:=old.context_key;
  new.shop_product_id:=old.shop_product_id;
  -- sold_status/transaction_id csak valódi, ehhez a beszélgetéshez tartozó
  -- tranzakcióval változhat (close_sale RPC útja), kézzel nem hamisítható.
  if new.sold_status is distinct from old.sold_status
     or new.transaction_id is distinct from old.transaction_id then
    if new.transaction_id is null
       or not exists (select 1 from public.transactions t
                      where t.id=new.transaction_id
                        and t.conversation_id=old.id) then
      new.sold_status:=old.sold_status;
      new.transaction_id:=old.transaction_id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_conversation_participants on public.conversations;
create trigger trg_protect_conversation_participants
  before update on public.conversations
  for each row execute function public.protect_conversation_participants();

-- =====================================================================
-- 3) Moderátor report/bug/feedback: csak moderálási mezők.
--    Admin-all privát táblákon megszűnik; anon execute kivételek vissza.
-- =====================================================================
create or replace function public.guard_moderator_moderation_update()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_allowed text[];
begin
  if (select auth.uid()) is null or public.is_admin() then return new; end if;
  if not public.is_moderator() then return new; end if;
  -- Szavazatszám-újraszámolás (recount trigger) moderátor szavazásakor is
  -- átmehet, ha a votes érték a valós szavazatsorokból következik.
  if tg_table_name='feedback'
     and (to_jsonb(old) - 'votes' - 'updated_at')
         = (to_jsonb(new) - 'votes' - 'updated_at')
     and new.votes = (select count(*) from public.idea_votes v
                      where v.feedback_id = old.id) then
    return new;
  end if;
  v_allowed := case tg_table_name
    when 'reports' then array['status','reviewed_at','reviewed_by','updated_at']
    when 'bug_reports' then array['status','priority','admin_note','updated_at']
    else array['status','admin_notes','updated_at'] end;
  if (to_jsonb(old) - v_allowed) <> (to_jsonb(new) - v_allowed) then
    raise exception 'Moderátor csak moderálási állapotot és megjegyzést módosíthat.';
  end if;
  if tg_table_name='reports' then
    if new.status not in ('pending','reviewed','resolved','dismissed') then
      raise exception 'Érvénytelen bejelentés-állapot.';
    end if;
    if new.reviewed_by is distinct from old.reviewed_by
       and new.reviewed_by is distinct from (select auth.uid()) then
      raise exception 'Az elbíráló csak saját magad lehetsz.';
    end if;
  elsif tg_table_name='bug_reports' then
    if new.status not in ('open','in_progress','resolved','closed','duplicate') then
      raise exception 'Érvénytelen hibajelentés-állapot.';
    end if;
    if new.priority not in ('low','medium','high','critical') then
      raise exception 'Érvénytelen prioritás.';
    end if;
  else
    if new.status not in ('new','reviewed','reviewing','planned','done','rejected') then
      raise exception 'Érvénytelen visszajelzés-állapot.';
    end if;
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['reports','bug_reports','feedback'] loop
    if to_regclass('public.'||t) is null then continue; end if;
    execute format('drop trigger if exists trg_guard_moderator_%I on public.%I', t, t);
    execute format('create trigger trg_guard_moderator_%I before update on public.%I '
                   'for each row execute function public.guard_moderator_moderation_update()', t, t);
  end loop;
end $$;

-- Privát táblák: admin/moderátor nem olvas/ír résztvevőként kívülről.
-- (A permissions-mátrix piacpro_admin_all policyja ezekre is kiterjedt,
-- és insert/update/delete grantot is adott authenticated szerepnek.)
do $$
declare t text;
begin
  foreach t in array array['job_applications','producer_orders','business_quote_requests'] loop
    if to_regclass('public.'||t) is null then continue; end if;
    execute format('drop policy if exists piacpro_admin_all on public.%I', t);
  end loop;
  -- Rendelés/ajánlatkérés csak RPC-n át írható (security definer).
  foreach t in array array['producer_orders','business_quote_requests'] loop
    if to_regclass('public.'||t) is null then continue; end if;
    execute format('revoke insert, update, delete on public.%I from authenticated', t);
  end loop;
end $$;
do $$ begin
  if to_regclass('public.job_applications') is not null then
    drop policy if exists job_applications_select_own on public.job_applications;
    create policy job_applications_select_own on public.job_applications
      for select to authenticated
      using (applicant_id = (select auth.uid()) or employer_id = (select auth.uid()));
  end if;
  if to_regclass('public.business_quote_requests') is not null then
    drop policy if exists business_quote_requests_participant_read on public.business_quote_requests;
    create policy business_quote_requests_participant_read
      on public.business_quote_requests for select to authenticated
      using ((select auth.uid()) in (requester_id, owner_id));
  end if;
end $$;

-- A permissions RPC-audit ezeket is megvonta anontól, pedig vendégnek
-- kellenek és belső őrük van (kontakt csak bejelentkezve ad értéket,
-- megtekintés rate-limitelt, követésállapot szám, aukciólezárás lejáratra).
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.proname in ('get_listing_contact','increment_listing_views',
                        'get_follow_state','finalize_auction_if_expired')
  loop
    execute format('grant execute on function %s to anon, authenticated', r.sig);
  end loop;
end $$;

-- =====================================================================
-- 4) Elfogadás: e-mailes regisztráció metadata-elfogadása profilba kerül;
--    üdvözlő e-mail csak valódi sorba állításkor jelölődik késznek.
-- =====================================================================
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_base text := coalesce(
    nullif(NEW.raw_user_meta_data->>'username', ''),
    split_part(coalesce(NEW.email, ''), '@', 1),
    'felhasznalo');
  v_name text := v_base;
  v_try int := 0;
  -- E-mailes regisztrációnál a kliens az elfogadás időpontjait metadata-ban
  -- küldi; ezeket rögzítjük a profilban is (jövőbeli időpont nem érvényes).
  v_terms timestamptz := case
    when NEW.raw_user_meta_data->>'terms_accepted_at' ~ '^\d{4}-\d{2}-\d{2}T'
     and (NEW.raw_user_meta_data->>'terms_accepted_at')::timestamptz <= now() + interval '5 minutes'
    then (NEW.raw_user_meta_data->>'terms_accepted_at')::timestamptz end;
  v_privacy timestamptz := case
    when NEW.raw_user_meta_data->>'privacy_acknowledged_at' ~ '^\d{4}-\d{2}-\d{2}T'
     and (NEW.raw_user_meta_data->>'privacy_acknowledged_at')::timestamptz <= now() + interval '5 minutes'
    then (NEW.raw_user_meta_data->>'privacy_acknowledged_at')::timestamptz end;
  v_age timestamptz := case
    when NEW.raw_user_meta_data->>'age_confirmed_at' ~ '^\d{4}-\d{2}-\d{2}T'
     and (NEW.raw_user_meta_data->>'age_confirmed_at')::timestamptz <= now() + interval '5 minutes'
    then (NEW.raw_user_meta_data->>'age_confirmed_at')::timestamptz end;
begin
  -- Csak együtt érvényes a három elfogadás.
  if v_terms is null or v_privacy is null or v_age is null then
    v_terms:=null; v_privacy:=null; v_age:=null;
  end if;
  loop
    begin
      insert into public.profiles
        (id, username, full_name, terms_accepted_at,
         privacy_acknowledged_at, age_confirmed_at)
      values (
        NEW.id, v_name,
        coalesce(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''),
        v_terms, v_privacy, v_age)
      on conflict (id) do nothing;
      return NEW;
    exception when unique_violation then
      v_try := v_try + 1;
      if v_try > 5 then return NEW; end if;
      v_name := v_base || '-' || substr(md5(NEW.id::text || v_try::text), 1, 6);
    end;
  end loop;
exception when others then
  return NEW;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Korábbi e-mailes regisztrációk hiányzó profil-elfogadásának pótlása
-- a saját auth metadata alapján (csak ahol mindhárom megvan).
update public.profiles p set
  terms_accepted_at = coalesce(p.terms_accepted_at,
    (u.raw_user_meta_data->>'terms_accepted_at')::timestamptz),
  privacy_acknowledged_at = coalesce(p.privacy_acknowledged_at,
    (u.raw_user_meta_data->>'privacy_acknowledged_at')::timestamptz),
  age_confirmed_at = coalesce(p.age_confirmed_at,
    (u.raw_user_meta_data->>'age_confirmed_at')::timestamptz)
from auth.users u
where u.id = p.id
  and (p.terms_accepted_at is null or p.privacy_acknowledged_at is null
       or p.age_confirmed_at is null)
  and u.raw_user_meta_data->>'terms_accepted_at' ~ '^\d{4}-\d{2}-\d{2}T'
  and u.raw_user_meta_data->>'privacy_acknowledged_at' ~ '^\d{4}-\d{2}-\d{2}T'
  and u.raw_user_meta_data->>'age_confirmed_at' ~ '^\d{4}-\d{2}-\d{2}T'
  and (u.raw_user_meta_data->>'terms_accepted_at')::timestamptz <= now()
  and (u.raw_user_meta_data->>'privacy_acknowledged_at')::timestamptz <= now()
  and (u.raw_user_meta_data->>'age_confirmed_at')::timestamptz <= now();

-- Üdvözlő: csak akkor jelöljük sorba állítottnak, ha az outboxba valóban
-- bekerült (vagy már ott volt). Hozzájárulás/küldő hiányában hamis
-- „kész” jelölés nem keletkezik, későbbi hívás újra próbálhatja.
create or replace function public.queue_welcome_email()
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_queued timestamptz;
  v_result jsonb;
begin
  if v_user is null then return false; end if;
  select welcome_email_queued_at into v_queued
  from public.profiles where id = v_user;
  if v_queued is not null then return false; end if;
  if to_regprocedure('public.enqueue_notification(uuid,text,text,text,text,text,text,jsonb,timestamptz)') is null then
    return false;
  end if;
  v_result := public.enqueue_notification(
    v_user, 'email', 'system', 'Üdvözöl a PiacPro!',
    'Köszönjük, hogy csatlakoztál a reklámmentes magyar piactérhez. Első lépések: '
      || '1) egészítsd ki a profilodat településsel és képpel, '
      || '2) keresd meg, ami érdekel, vagy add fel az első hirdetésed, '
      || '3) üzenetben egyeztess, és személyesen vedd át, amit megbeszéltetek. '
      || 'Állást, termelőt és helyi vállalkozást is találsz egy helyen.',
    '/onboarding', 'welcome:' || v_user::text);
  if coalesce((v_result->>'enqueued')::boolean, false)
     or v_result->>'reason' = 'duplicate' then
    update public.profiles set welcome_email_queued_at = now()
    where id = v_user and welcome_email_queued_at is null;
    return true;
  end if;
  return false;
exception when others then
  return false;
end $$;
revoke all on function public.queue_welcome_email() from public, anon;
grant execute on function public.queue_welcome_email() to authenticated;

-- =====================================================================
-- 6) Ötletfal: vendég/bejelentkezett csak jóváhagyott ötletet lát;
--    elutasított és belső (bug/question) bejegyzés nem nyilvános.
--    Saját ötlet bármely állapotban, admin mindent lát.
-- =====================================================================
alter table public.feedback
  add column if not exists title text,
  add column if not exists page_url text,
  add column if not exists page_path text,
  add column if not exists votes integer not null default 0,
  add column if not exists category text,
  add column if not exists type text,
  add column if not exists merged_into_id uuid references public.feedback(id) on delete set null;
-- Ismeretlen kategória nem válhat ötletté (belső bejegyzés szivárgása).
create or replace function public.sync_feedback_category()
returns trigger language plpgsql set search_path = public as $$
begin
  new.category := coalesce(nullif(new.category, ''), nullif(new.type, ''), 'idea');
  new.type := coalesce(nullif(new.type, ''), new.category);
  if new.category not in ('bug','idea','question') then
    new.category := 'question'; -- belső/egyéb: sosem nyilvános ötlet
  end if;
  if new.type not in ('bug','idea','question') then
    new.type := new.category;
  end if;
  if new.category <> 'idea' then new.type := new.category; end if;
  new.page_url := coalesce(new.page_url, new.page_path);
  new.page_path := coalesce(new.page_path, new.page_url);
  new.title := coalesce(new.title, left(new.message, 120));
  return new;
end $$;
drop trigger if exists trg_sync_feedback_category on public.feedback;
create trigger trg_sync_feedback_category
  before insert or update on public.feedback
  for each row execute function public.sync_feedback_category();

drop policy if exists "feedback_read_ideas" on public.feedback;
drop policy if exists piacpro_feedback_select on public.feedback;
drop policy if exists feedback_admin_read on public.feedback;
create policy "feedback_read_ideas" on public.feedback
  for select to anon, authenticated
  using (
    public.is_admin()
    or user_id = (select auth.uid())
    or (
      merged_into_id is null
      and category = 'idea' and type = 'idea'
      and status in ('reviewed','reviewing','planned','done')
    )
  );
-- Szavazni is csak jóváhagyott (nyilvános) ötletre lehet.
create or replace function public.toggle_idea_vote(p_feedback_id uuid)
returns table (votes integer, voted boolean)
language plpgsql security definer set search_path = public as $$
declare idea record; removed integer;
begin
  if (select auth.uid()) is null then raise exception 'Bejelentkezés szükséges a szavazáshoz.'; end if;
  select * into idea from public.feedback where id = p_feedback_id for update;
  if not found or idea.merged_into_id is not null
     or not (idea.category = 'idea' and idea.type = 'idea')
     or idea.status not in ('reviewed','reviewing','planned','done') then
    raise exception 'Ez az ötlet nem szavazható.';
  end if;
  if idea.user_id = (select auth.uid()) then
    raise exception 'Saját ötletedre nem szavazhatsz.';
  end if;
  delete from public.idea_votes
   where feedback_id = p_feedback_id and user_id = (select auth.uid());
  get diagnostics removed = row_count;
  if removed = 0 then
    insert into public.idea_votes (feedback_id, user_id)
    values (p_feedback_id, (select auth.uid()))
    on conflict do nothing;
  end if;
  return query
    select f.votes,
           exists (select 1 from public.idea_votes v
                    where v.feedback_id = p_feedback_id and v.user_id = (select auth.uid()))
      from public.feedback f where f.id = p_feedback_id;
end $$;
revoke all on function public.toggle_idea_vote(uuid) from public, anon;
grant execute on function public.toggle_idea_vote(uuid) to authenticated;

-- =====================================================================
-- 7) Álláskereső lista: nyilvános oszlopok SELECT-grantja egységesen
--    (a frontend explicit oszloplistája minden oszlopára), kapcsolat
--    továbbra is zárt. A betöltési hiba frontend-oldali gyökéroka az
--    új oszlopokra nem újrapróbáló lekérdezés volt (JobsPage javítva).
-- =====================================================================
do $$
declare cols text;
begin
  if to_regclass('public.job_seeker_ads') is null then return; end if;
  select string_agg(quote_ident(column_name), ',') into cols
  from information_schema.columns
  where table_schema='public' and table_name='job_seeker_ads'
    and column_name in (
      'id','user_id','title','description','category','type','location',
      'remote','expected_salary_min','expected_salary_max','salary_currency',
      'experience','status','expires_at','created_at','updated_at',
      'moderation_status','photo_url','cover_url','shift','work_hours',
      'suitable_for_student','suitable_for_retired','skill_tags','languages',
      'certificates','has_driving_licence','has_own_car',
      'available_immediately','available_from','travel_radius_km',
      'preferred_settlements','found_job_at');
  if cols is not null then
    execute format('grant select (%s) on public.job_seeker_ads to anon, authenticated', cols);
  end if;
  revoke select (contact_email, contact_phone)
    on public.job_seeker_ads from public, anon, authenticated;
end $$;

-- =====================================================================
-- 8) Termelői rendelés: ár/összeg szerveroldalon a termékárakból;
--    confirm idempotens (beszélgetésenként egyszer von készletet).
-- =====================================================================
create or replace function public.create_producer_order(
  p_conversation_id uuid,
  p_producer_id uuid,
  p_items jsonb,
  p_total numeric default null,
  p_note text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_producer_user uuid;
  v_order_id uuid;
  v_items jsonb := '[]'::jsonb;
  v_total numeric := 0;
  v_has_unpriced boolean := false;
  v_item jsonb;
  v_product record;
  v_qty numeric;
begin
  if auth.uid() is null then raise exception 'Bejelentkezés szükséges'; end if;
  select user_id into v_producer_user from public.producers where id = p_producer_id;
  if v_producer_user is null then raise exception 'A termelő nem található'; end if;
  if v_producer_user = auth.uid() then raise exception 'Saját magadtól nem rendelhetsz'; end if;
  if not exists (
    select 1 from public.conversations
    where id = p_conversation_id
      and ((buyer_id = auth.uid() and seller_id = v_producer_user)
        or (seller_id = auth.uid() and buyer_id = v_producer_user))
  ) then
    raise exception 'A beszélgetés nem található';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'A rendelés 1–50 tételt tartalmazhat';
  end if;
  -- Kliens ára/összege figyelmen kívül: név, egység, ár a DB-ből.
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > 100000 then
      raise exception 'Érvénytelen mennyiség a rendelésben';
    end if;
    select id, name, unit, price into v_product
    from public.producer_products
    where id = (v_item->>'product_id')::uuid and producer_id = p_producer_id;
    if not found then
      raise exception 'A rendelésben szereplő termék nem ehhez a termelőhöz tartozik';
    end if;
    if v_product.price is null then
      v_has_unpriced := true;
    else
      v_total := v_total + v_product.price * v_qty;
    end if;
    v_items := v_items || jsonb_build_object(
      'product_id', v_product.id,
      'product_name', v_product.name,
      'quantity', v_qty,
      'unit', v_product.unit,
      'price', v_product.price);
  end loop;
  insert into public.producer_orders
    (conversation_id, producer_id, buyer_id, producer_user_id, items, total, note)
  values
    (p_conversation_id, p_producer_id, auth.uid(), v_producer_user,
     v_items, case when v_has_unpriced then null else v_total end,
     nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_order_id;
  return v_order_id;
end $$;
revoke all on function public.create_producer_order(uuid, uuid, jsonb, numeric, text)
  from public, anon;
grant execute on function public.create_producer_order(uuid, uuid, jsonb, numeric, text)
  to authenticated;

create or replace function public.confirm_producer_order(
  p_conversation_id uuid,
  p_producer_id uuid,
  p_items jsonb,
  p_note text default ''
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_producer_user_id uuid;
  v_existing uuid;
  v_conf_id uuid;
  v_item record;
begin
  select user_id into v_producer_user_id
  from public.producers where id = p_producer_id;
  if v_producer_user_id is null or v_producer_user_id <> auth.uid() then
    return jsonb_build_object('error', 'Nincs jogosultságod ehhez a művelethez.');
  end if;
  -- Beszélgetés-sor zárása serializálja a párhuzamos megerősítéseket;
  -- a résztvevő-ellenőrzés is itt történik.
  perform 1 from public.conversations
  where id = p_conversation_id
    and auth.uid() in (buyer_id, seller_id)
  for update;
  if not found then
    return jsonb_build_object('error', 'A beszélgetés nem található.');
  end if;
  -- Idempotencia: egy beszélgetés rendelése egyszer erősíthető meg,
  -- ismételt hívás nem von újra készletet.
  select id into v_existing
  from public.producer_order_confirmations
  where conversation_id = p_conversation_id
  order by confirmed_at asc limit 1;
  if v_existing is not null then
    return jsonb_build_object('success', true, 'confirmation_id', v_existing,
                              'already_confirmed', true);
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 50 then
    return jsonb_build_object('error', 'Érvénytelen rendelési tételek.');
  end if;
  -- Tételek összesítése termékenként, tulajdon és mennyiség ellenőrzése
  -- a készletvonás előtt (részleges vonás nem történhet).
  for v_item in
    select (e->>'product_id')::uuid as product_id,
           sum((e->>'quantity')::numeric) as quantity
    from jsonb_array_elements(p_items) e
    group by 1
  loop
    if v_item.product_id is null or v_item.quantity is null
       or v_item.quantity <= 0 or v_item.quantity > 100000 then
      return jsonb_build_object('error', 'Érvénytelen mennyiség a rendelésben.');
    end if;
    if not exists (select 1 from public.producer_products
                   where id = v_item.product_id and producer_id = p_producer_id) then
      return jsonb_build_object('error', 'A rendelésben szereplő termék nem ehhez a termelőhöz tartozik.');
    end if;
  end loop;
  for v_item in
    select (e->>'product_id')::uuid as product_id,
           sum((e->>'quantity')::numeric) as quantity
    from jsonb_array_elements(p_items) e
    group by 1
  loop
    update public.producer_products
    set stock_quantity = case
          when stock_quantity is not null
          then greatest(0, stock_quantity - v_item.quantity) end,
        is_available = case
          when stock_quantity is not null
               and stock_quantity - v_item.quantity <= 0 then false
          else is_available end
    where id = v_item.product_id and producer_id = p_producer_id;
  end loop;
  insert into public.producer_order_confirmations
    (conversation_id, producer_id, confirmed_by, items, note)
  values (p_conversation_id, p_producer_id, auth.uid(), p_items, coalesce(p_note, ''))
  returning id into v_conf_id;
  return jsonb_build_object('success', true, 'confirmation_id', v_conf_id);
end $$;
revoke all on function public.confirm_producer_order(uuid, uuid, jsonb, text)
  from public, anon;
grant execute on function public.confirm_producer_order(uuid, uuid, jsonb, text)
  to authenticated;

-- =====================================================================
-- 9) Kedvenc mappa tulajdon insertnél is; AI keret atomi foglalása.
-- =====================================================================
create table if not exists public.favorite_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.favorites
  add column if not exists folder_id uuid
    references public.favorite_folders(id) on delete set null;
drop policy if exists piacpro_favorites_insert on public.favorites;
create policy piacpro_favorites_insert on public.favorites
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and not public.is_banned_user()
    and not exists (select 1 from public.listings l
                    where l.id = listing_id and l.seller_id = (select auth.uid()))
    and (folder_id is null or exists (
      select 1 from public.favorite_folders f
      where f.id = folder_id and f.user_id = (select auth.uid())))
  );

-- AI heti keret: count+insert egy tranzakcióban, felhasználónkénti
-- advisory lockkal; csak service_role hívhatja (Edge Function).
create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.ai_usage
  add column if not exists kind text not null default 'quota'
  check (kind in ('quota', 'trial'));
create or replace function public.claim_ai_usage(p_user_id uuid, p_quota integer)
returns table (usage_id uuid, used integer)
language plpgsql security definer set search_path = public as $$
declare v_used integer; v_id uuid;
begin
  if p_user_id is null or coalesce(p_quota, 0) <= 0 then
    return query select null::uuid, 0; return;
  end if;
  perform pg_advisory_xact_lock(hashtext('ai_usage:' || p_user_id::text));
  select count(*)::integer into v_used
  from public.ai_usage
  where user_id = p_user_id and kind = 'quota'
    and created_at >= now() - interval '7 days';
  if v_used >= p_quota then
    return query select null::uuid, v_used; return;
  end if;
  insert into public.ai_usage (user_id, kind) values (p_user_id, 'quota')
  returning id into v_id;
  return query select v_id, v_used + 1;
end $$;
revoke all on function public.claim_ai_usage(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.claim_ai_usage(uuid, integer) to service_role;

notify pgrst, 'reload schema';
commit;

-- Ellenőrzés: várt audit_security_fixes = 24
-- (11 függvény + 6 trigger + 3 policy-állapot + 4 anon-execute funkció;
--  kevesebb érték hiányzó előzmény-migrációt jelez az SQL-sorban)
select
  (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in (
      'protect_profile_privileges','protect_message_immutable',
      'protect_conversation_participants','guard_moderator_moderation_update',
      'queue_welcome_email','handle_new_user','create_producer_order',
      'confirm_producer_order','claim_ai_usage','sync_profile_business_owner',
      'toggle_idea_vote'))
  + (select count(*) from pg_trigger where not tgisinternal and tgname in (
      'trg_protect_profile_privileges','trg_protect_message_immutable',
      'trg_protect_conversation_participants','trg_guard_moderator_reports',
      'trg_guard_moderator_bug_reports','trg_sync_profile_business_owner'))
  + (case when exists (select 1 from pg_policies
      where schemaname='public' and tablename='feedback'
        and policyname='feedback_read_ideas'
        and coalesce(qual,'') not like '%rejected%') then 1 else 0 end)
  + (case when not exists (select 1 from pg_policies
      where schemaname='public' and policyname='piacpro_admin_all'
        and tablename in ('job_applications','producer_orders',
                          'business_quote_requests')) then 1 else 0 end)
  + (case when exists (select 1 from pg_policies
      where schemaname='public' and tablename='favorites'
        and policyname='piacpro_favorites_insert'
        and coalesce(with_check,'') like '%favorite_folders%') then 1 else 0 end)
  + (select count(distinct p.proname) from pg_proc p
      join pg_namespace n on n.oid=p.pronamespace
     where n.nspname='public'
       and p.proname in ('get_listing_contact','increment_listing_views',
                         'get_follow_state','finalize_auction_if_expired')
       and has_function_privilege('anon', p.oid, 'execute'))
  as audit_security_fixes;
