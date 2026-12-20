-- Átvételi javaslat és jelentés javítása élő séma alapján (2026-12-20)
begin;
create or replace function public.create_pickup_proposal(
  p_conversation_id uuid, p_place text, p_starts_at timestamptz, p_note text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare conv record; proposal_id uuid; when_text text;
begin
  if auth.uid() is null then return jsonb_build_object('success',false,'error','Bejelentkezés szükséges.'); end if;
  select buyer_id, seller_id into conv from public.conversations where id=p_conversation_id;
  if not found or (conv.buyer_id<>auth.uid() and conv.seller_id<>auth.uid()) then
    return jsonb_build_object('success',false,'error','Csak a saját beszélgetésedben javasolhatsz időpontot.'); end if;
  if p_place is null or char_length(trim(p_place))<2 or char_length(trim(p_place))>200 then
    return jsonb_build_object('success',false,'error','Add meg az átvétel helyét.'); end if;
  if p_starts_at is null or p_starts_at<now()-interval '1 hour' or p_starts_at>now()+interval '180 days' then
    return jsonb_build_object('success',false,'error','Adj meg érvényes, jövőbeli időpontot.'); end if;
  update public.message_pickup_proposals set status='superseded'
   where conversation_id=p_conversation_id and status='pending';
  insert into public.message_pickup_proposals(conversation_id,proposer_id,place,starts_at,note)
  values(p_conversation_id,auth.uid(),trim(p_place),p_starts_at,nullif(trim(coalesce(p_note,'')),''))
  returning id into proposal_id;
  when_text:=to_char(p_starts_at at time zone 'Europe/Budapest','YYYY. MM. DD. HH24:MI');
  insert into public.messages(conversation_id,sender_id,content,is_read)
  values(p_conversation_id,auth.uid(),
    'Átvételi időpontot javaslok: '||when_text||', helyszín: '||trim(p_place)||'. Megfelel neked? A javaslatot a beszélgetésben elfogadhatod vagy módosíthatod.',false);
  update public.conversations set last_message_at=now() where id=p_conversation_id;
  return jsonb_build_object('success',true,'proposal_id',proposal_id);
end $$;
revoke all on function public.create_pickup_proposal(uuid,text,timestamptz,text) from public,anon;
grant execute on function public.create_pickup_proposal(uuid,text,timestamptz,text) to authenticated;

create or replace function public.submit_report(p_listing_id uuid,p_user_id uuid,p_reason text,p_description text)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=auth.uid(); v_id uuid; v_seller uuid; v_desc text:=trim(coalesce(p_description,''));
begin
  if v_uid is null then raise exception 'Bejelentést csak bejelentkezve küldhetsz.'; end if;
  if public.is_banned_user() then raise exception 'Tiltott fiókkal nem küldhetsz bejelentést.'; end if;
  if p_reason='offensive' then p_reason:='inappropriate'; end if;
  if p_reason not in ('spam','scam','inappropriate','duplicate','other') then raise exception 'Válassz érvényes bejelentési okot.'; end if;
  if char_length(v_desc)>1000 then raise exception 'A részletek legfeljebb 1000 karakter hosszúak lehetnek.'; end if;
  if p_listing_id is null and p_user_id is null then raise exception 'A bejelentés célja hiányzik.'; end if;
  if p_listing_id is not null then
    select seller_id into v_seller from public.listings where id=p_listing_id;
    if v_seller is null then
      select pr.user_id into v_seller from public.producer_products pp
        join public.producers pr on pr.id=pp.producer_id where pp.id=p_listing_id;
      if v_seller is null then raise exception 'A bejelentett tartalom nem található.'; end if;
      v_desc:=left('[Termelői termék: '||p_listing_id::text||'] '||v_desc,1000);
      p_listing_id:=null;
    end if;
    if v_seller=v_uid then raise exception 'Saját tartalmadat nem jelentheted be.'; end if;
    p_user_id:=coalesce(p_user_id,v_seller);
  end if;
  if p_user_id=v_uid then raise exception 'Saját magadat nem jelentheted be.'; end if;
  if p_user_id is not null and not exists(select 1 from public.profiles where id=p_user_id) then
    raise exception 'A bejelentett felhasználó nem található.'; end if;
  select id into v_id from public.reports
   where reporter_id=v_uid and status='new'
     and reported_listing_id is not distinct from p_listing_id
     and reported_user_id is not distinct from p_user_id limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.reports(reporter_id,reported_listing_id,reported_user_id,reason,description,status)
  values(v_uid,p_listing_id,p_user_id,p_reason,v_desc,'new') returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_report(uuid,uuid,text,text) from public,anon;
grant execute on function public.submit_report(uuid,uuid,text,text) to authenticated;
notify pgrst,'reload schema';
select
 (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname='create_pickup_proposal') as pickup_fn,
 (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname='submit_report') as report_fn;
commit;
