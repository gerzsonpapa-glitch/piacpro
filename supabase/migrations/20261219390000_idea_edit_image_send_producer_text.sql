-- Ötletszerkesztés, atomikus engedélyezett képküldés, termelőleírás-őr.
begin;

create or replace function public.update_own_idea(p_feedback_id uuid, p_message text)
returns integer language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=(select auth.uid()); v_row public.feedback%rowtype; v_text text:=trim(coalesce(p_message,''));
begin
  if v_uid is null then raise exception 'Ötletet csak bejelentkezve szerkeszthetsz.'; end if;
  if char_length(v_text)<3 or char_length(v_text)>2000 then raise exception 'Az ötlet 3–2000 karakter legyen.'; end if;
  select * into v_row from public.feedback where id=p_feedback_id for update;
  if not found or coalesce(v_row.category,v_row.type)<>'idea' or coalesce(v_row.type,v_row.category)<>'idea' then raise exception 'Az ötlet nem található.'; end if;
  if v_row.user_id<>v_uid then raise exception 'Csak a saját ötletedet szerkesztheted.'; end if;
  update public.feedback set message=v_text, status='new' where id=p_feedback_id;
  return 1;
end $$;
revoke all on function public.update_own_idea(uuid,text) from public,anon;
grant execute on function public.update_own_idea(uuid,text) to authenticated;

-- Engedély ellenőrzése + elhasználása + üzenet beszúrása egy tranzakcióban.
-- Így RLS/policy eltérés nem tudja külön elhasználni vagy blokkolni az engedélyt.
create or replace function public.send_message_with_image(p_conversation_id uuid,p_content text,p_image_url text)
returns public.messages language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=(select auth.uid()); conv record; req_id uuid; msg public.messages%rowtype; v_other uuid;
begin
  if v_uid is null then raise exception 'Képüzenetet csak bejelentkezve küldhetsz.'; end if;
  if coalesce(trim(p_image_url),'')='' then raise exception 'Hiányzik a kép.'; end if;
  if char_length(coalesce(p_content,''))>2000 then raise exception 'Az üzenet legfeljebb 2000 karakter lehet.'; end if;
  select buyer_id,seller_id into conv from public.conversations where id=p_conversation_id for update;
  if conv is null or v_uid not in (conv.buyer_id,conv.seller_id) then raise exception 'Csak a beszélgetés résztvevője küldhet képet.'; end if;
  if public.is_banned_user() then raise exception 'Tiltott fiókkal nem küldhetsz üzenetet.'; end if;
  if public.is_blocked_between(conv.buyer_id,conv.seller_id) then raise exception 'Ennek a felhasználónak nem küldhetsz üzenetet.'; end if;
  v_other:=case when conv.buyer_id=v_uid then conv.seller_id else conv.buyer_id end;
  select id into req_id from public.message_image_requests
   where conversation_id=p_conversation_id and requester_id=v_uid and recipient_id=v_other and status='approved'
   order by created_at asc limit 1 for update;
  if req_id is null then raise exception 'Kép csak a partnered engedélyével küldhető. Előbb küldj fotóküldési kérést.'; end if;
  perform set_config('piacpro.image_send_request_id', req_id::text, true);
  insert into public.messages(conversation_id,sender_id,content,image_url)
  values(p_conversation_id,v_uid,coalesce(nullif(trim(p_content),''),'Kép csatolva'),p_image_url)
  returning * into msg;
  update public.message_image_requests set status='used',used_at=now() where id=req_id and status='approved';
  if not found then raise exception 'A fotóküldési engedély már felhasználásra került.'; end if;
  update public.conversations set last_message_at=now() where id=p_conversation_id;
  return msg;
end $$;
revoke all on function public.send_message_with_image(uuid,text,text) from public,anon;
grant execute on function public.send_message_with_image(uuid,text,text) to authenticated;

create or replace function public.guard_message_attachments()
returns trigger language plpgsql security definer set search_path=public as $$
declare conv record; req_id uuid; v_rpc_req text:=coalesce(current_setting('piacpro.image_send_request_id',true),'');
begin
  if new.image_url is null and new.attachment_path is null then return new; end if;
  select buyer_id,seller_id,context_key into conv from public.conversations where id=new.conversation_id;
  if conv is null or new.sender_id not in (conv.buyer_id,conv.seller_id) then raise exception 'Csak a beszélgetés résztvevője küldhet csatolmányt.'; end if;
  if new.image_url is not null then
    select id into req_id from public.message_image_requests
     where conversation_id=new.conversation_id and requester_id=new.sender_id and status='approved'
     order by created_at asc limit 1 for update;
    if req_id is null then raise exception 'Kép csak a partnered engedélyével küldhető. Előbb küldj fotóküldési kérést.'; end if;
    if v_rpc_req<>req_id::text then
      update public.message_image_requests set status='used',used_at=now() where id=req_id;
    end if;
  end if;
  if new.attachment_path is not null then
    if conv.context_key is null or not (conv.context_key like 'job:%' or conv.context_key like 'seeker:%') then
      raise exception 'Önéletrajz csak álláshirdetésnél vagy álláskeresésnél indított beszélgetésben csatolható.';
    end if;
    if split_part(new.attachment_path,'/',1)<>new.conversation_id::text or split_part(new.attachment_path,'/',2)<>new.sender_id::text then
      raise exception 'Az önéletrajz útvonala nem ehhez a beszélgetéshez tartozik.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists guard_message_attachments_trg on public.messages;
create trigger guard_message_attachments_trg before insert on public.messages
for each row execute function public.guard_message_attachments();

create or replace function public.guard_producer_meaningful_text()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_text text:=trim(coalesce(new.bio,'')); v_letters text; v_vowels int;
begin
  if v_text='' then return new; end if;
  v_letters:=regexp_replace(lower(v_text),'[^a-záéíóöőúüű]','','g');
  v_vowels:=length(regexp_replace(v_letters,'[^aeiouáéíóöőúüű]','','g'));
  if (select count(*) from regexp_split_to_table(v_text,'\s+') w where w~'[a-záéíóöőúüű]')<3
     or length(v_letters)<12
     or (length(v_letters)>0 and v_vowels::numeric/length(v_letters)<0.18)
     or replace(lower(v_text),' ','') ~ '(asdf|qwer|zxcv|dsadas)' then
    raise exception 'A termelői leírás értelmetlennek tűnik. Írj legalább három értelmes szót arról, mit kínálsz.';
  end if;
  return new;
end $$;
drop trigger if exists guard_producer_meaningful_text_trg on public.producers;
create trigger guard_producer_meaningful_text_trg before insert or update of bio on public.producers
for each row execute function public.guard_producer_meaningful_text();
revoke all on function public.guard_producer_meaningful_text() from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
-- Ellenőrzés: várt idea_edit_image_producer = 3
select
 (case when to_regprocedure('public.update_own_idea(uuid,text)') is not null then 1 else 0 end)
+(case when to_regprocedure('public.send_message_with_image(uuid,text,text)') is not null then 1 else 0 end)
+(case when exists(select 1 from pg_trigger where tgname='guard_producer_meaningful_text_trg' and not tgisinternal) then 1 else 0 end)
as idea_edit_image_producer;
