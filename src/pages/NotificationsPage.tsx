import { useEffect, useState } from 'react';
import { Bell, Bookmark, Gavel, MessageCircle, Settings } from 'lucide-react';
import { useRouter } from '../lib/router';
import { listPriceAlerts, listSavedSearches } from '../lib/savedSearch';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
type Item={id:string;title:string;text:string;href:string;at?:string;kind:'message'|'auction'|'watch'};
export default function NotificationsPage(){
 const {navigate}=useRouter(); const {user,unreadCount}=useAuth();
 const [items,setItems]=useState<Item[]>([]); const [loading,setLoading]=useState(true);
 useEffect(()=>{let live=true;(async()=>{
  const out:Item[]=[];
  if(user){
   const {data}=await supabase.from('messages').select('id,conversation_id,content,created_at').neq('sender_id',user.id).eq('is_read',false).order('created_at',{ascending:false}).limit(20);
   for(const m of data??[]) out.push({id:`m-${m.id}`,kind:'message',title:'Olvasatlan üzenet',text:String(m.content||'Új üzeneted érkezett').slice(0,120),href:m.conversation_id?`/chat/${m.conversation_id}`:'/messages',at:m.created_at});
   const {data:auctions}=await supabase.rpc('get_my_auction_outcomes');
   if(Array.isArray(auctions)) for(const a of auctions as any[]) out.push({id:`a-${a.auction_id}`,kind:'auction',title:a.is_winner?'Nyerted az aukciót':'Aukció lezárult',text:String(a.title||'Aukció'),href:`/auction/${a.listing_id}`,at:a.ended_at});
  }
  for(const s of listSavedSearches(user?.id)) out.push({id:`s-${s.id}`,kind:'watch',title:'Mentett keresés figyelése',text:s.name,href:'/search'});
  for(const a of listPriceAlerts(user?.id)) out.push({id:`p-${a.id}`,kind:'watch',title:'Árfigyelés',text:a.title,href:'/search'});
  out.sort((a,b)=>(Date.parse(b.at||'')||0)-(Date.parse(a.at||'')||0));
  if(live){setItems(out);setLoading(false)}
 })();return()=>{live=false}},[user]);
 const Icon=(k:Item['kind'])=>k==='message'?MessageCircle:k==='auction'?Gavel:Bookmark;
 return <main className="mx-auto w-full max-w-3xl px-4 py-6 space-y-4">
  <div className="flex items-center justify-between gap-3"><h1 className="font-serif text-3xl font-bold">Értesítések</h1>
  <button className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#e3d5bd] bg-[#fffdf8] px-4 font-bold" onClick={()=>navigate('/settings')}><Settings className="h-4 w-4"/>Beállítások</button></div>
  <p className="text-sm text-[#6b5f52]">{unreadCount>0?`${unreadCount} olvasatlan üzeneted van.`:'Valódi eseményeid egy helyen.'}</p>
  {loading?<p role="status">Értesítések betöltése…</p>:items.length===0?
   <section className="piac-empty-compact rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] text-center"><Bell className="mx-auto text-[#7a1f2b]"/><h2 className="mt-2 font-serif text-xl font-bold">Még nincs értesítésed</h2><p className="text-sm text-[#6b5f52]">Új üzenet, aukcióeredmény és figyelés itt jelenik meg.</p></section>:
   <ul className="space-y-2">{items.map(i=>{const I=Icon(i.kind);return <li key={i.id}><button onClick={()=>navigate(i.href)} className="flex w-full gap-3 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-left"><I className="shrink-0 text-[#7a1f2b]"/><span className="min-w-0"><b>{i.title}</b><span className="block truncate text-sm text-[#6b5f52]">{i.text}</span>{i.at&&<span className="text-xs text-[#6b5f52]">{new Date(i.at).toLocaleString('hu-HU')}</span>}</span></button></li>})}</ul>}
 </main>
}
