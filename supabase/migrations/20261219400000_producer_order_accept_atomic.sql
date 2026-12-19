begin;
create or replace function public.accept_producer_order(p_order_id uuid,p_items jsonb,p_note text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_order public.producer_orders%rowtype; v_item jsonb; v_conf uuid;
begin
 if auth.uid() is null then raise exception 'Bejelentkezés szükséges'; end if;
 select * into v_order from public.producer_orders where id=p_order_id for update;
 if not found then raise exception 'A rendelés nem található'; end if;
 if v_order.producer_user_id<>auth.uid() then raise exception 'Csak a termelő fogadhatja el a rendelést'; end if;
 if v_order.status<>'sent' then raise exception 'Ez a rendelés már nem fogadható el'; end if;
 if jsonb_typeof(coalesce(p_items,'[]'::jsonb))<>'array' or jsonb_array_length(coalesce(p_items,'[]'::jsonb))=0 then raise exception 'Nincs azonosított termék a rendelésben'; end if;
 for v_item in select * from jsonb_array_elements(p_items) loop
   update public.producer_products set stock_quantity=case when stock_quantity is not null then greatest(0,stock_quantity-(v_item->>'quantity')::numeric) else null end,
     is_available=case when stock_quantity is not null and stock_quantity-(v_item->>'quantity')::numeric<=0 then false else is_available end
   where id=(v_item->>'product_id')::uuid and producer_id=v_order.producer_id;
   if not found then raise exception 'A rendelt termék nem található a termelőnél'; end if;
 end loop;
 insert into public.producer_order_confirmations(conversation_id,producer_id,confirmed_by,items,note)
 values(v_order.conversation_id,v_order.producer_id,auth.uid(),p_items,coalesce(p_note,''))
 returning id into v_conf;
 update public.producer_orders set status='accepted',accepted_at=now(),updated_at=now() where id=p_order_id;
 return jsonb_build_object('success',true,'confirmation_id',v_conf,'status','accepted');
end $$;
revoke all on function public.accept_producer_order(uuid,jsonb,text) from public,anon;
grant execute on function public.accept_producer_order(uuid,jsonb,text) to authenticated;
notify pgrst,'reload schema';
commit;
select count(*) as producer_order_accept from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='accept_producer_order';
