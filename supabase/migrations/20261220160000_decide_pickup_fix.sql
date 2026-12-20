-- Átvételi javaslat elfogadása javítása (2026-12-20)
begin;
create or replace function public.decide_pickup_proposal(p_proposal_id uuid,p_accept boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare prop record; conv record; new_status text;
begin
  if auth.uid() is null then return jsonb_build_object('success',false,'error','Bejelentkezés szükséges.'); end if;
  select * into prop from public.message_pickup_proposals where id=p_proposal_id for update;
  if not found then return jsonb_build_object('success',false,'error','A javaslat nem található.'); end if;
  select buyer_id,seller_id into conv from public.conversations where id=prop.conversation_id;
  if conv.buyer_id<>auth.uid() and conv.seller_id<>auth.uid() then
    return jsonb_build_object('success',false,'error','Nincs jogosultságod ehhez a javaslathoz.'); end if;
  if prop.proposer_id=auth.uid() then
    return jsonb_build_object('success',false,'error','A saját javaslatodat a partnered tudja elfogadni.'); end if;
  if prop.status<>'pending' then return jsonb_build_object('success',false,'error','Ez a javaslat már nem függőben lévő.'); end if;
  new_status:=case when p_accept then 'accepted' else 'declined' end;
  update public.message_pickup_proposals set status=new_status,decided_by=auth.uid(),decided_at=now() where id=p_proposal_id;
  insert into public.messages(conversation_id,sender_id,content,is_read)
  values(prop.conversation_id,auth.uid(),
    case when p_accept then 'Elfogadtam az átvételi javaslatot. Találkozunk a megbeszélt helyen és időpontban.'
         else 'Most nem jó az átvételi javaslat. Egyeztessünk másik időpontot.' end,false);
  update public.conversations set last_message_at=now() where id=prop.conversation_id;
  return jsonb_build_object('success',true,'status',new_status);
end $$;
revoke all on function public.decide_pickup_proposal(uuid,boolean) from public,anon;
grant execute on function public.decide_pickup_proposal(uuid,boolean) to authenticated;
notify pgrst,'reload schema';
select count(*) as decide_pickup_fn from pg_proc
 where pronamespace='public'::regnamespace and proname='decide_pickup_proposal';
commit;
