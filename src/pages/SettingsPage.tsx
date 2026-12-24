import { useState } from 'react';
import { Bell, Shield, User } from 'lucide-react';
import { useRouter } from '../lib/router';
import { useAuth } from '../contexts/AuthContext';
import { loadNotificationPrefs, saveNotificationPrefs, type NotificationPrefs } from '../lib/community';
import { supabase } from '../lib/supabase';
const ROWS:{key:keyof Omit<NotificationPrefs,'emailDigest'>;label:string}[]=[
 {key:'savedSearch',label:'Mentett keresés találata'},{key:'priceDrop',label:'Árcsökkenés'},
 {key:'messages',label:'Új üzenet'},{key:'community',label:'Közösségi hirdetések'}];
export default function SettingsPage(){
 const {navigate}=useRouter(); const {user}=useAuth();
 const [prefs,setPrefs]=useState(()=>loadNotificationPrefs(user?.id)); const [msg,setMsg]=useState('');
 async function update(next:NotificationPrefs){setPrefs(next);saveNotificationPrefs(next,user?.id);
  if(user){const {error}=await supabase.from('notification_preferences').upsert({user_id:user.id,saved_search:next.savedSearch,price_drop:next.priceDrop,messages:next.messages,community:next.community,email_digest:next.emailDigest,updated_at:new Date().toISOString()});setMsg(error?'Ezen az eszközön elmentve, fiókba nem szinkronizált.':'Beállítás elmentve.');}}
 return <main className="mx-auto w-full max-w-3xl px-4 py-6 space-y-4"><h1 className="font-serif text-3xl font-bold">Beállítások</h1>
 <button onClick={()=>navigate(user?`/profile/${user.id}`:'/login')} className="flex w-full gap-3 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5 text-left"><User className="text-[#7a1f2b]"/><span><b>Fiók és profil</b><span className="block text-sm text-[#6b5f52]">Név, bemutatkozás, elérhetőségek</span></span></button>
 <section className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5"><h2 className="flex gap-2 font-serif text-xl font-bold"><Bell className="text-[#7a1f2b]"/>Értesítési kapcsolók</h2>
 <div className="mt-3 space-y-2">{ROWS.map(r=><button key={r.key} role="switch" aria-checked={prefs[r.key]} onClick={()=>void update({...prefs,[r.key]:!prefs[r.key]})} className="flex min-h-[44px] w-full items-center justify-between rounded-2xl bg-[#f7f1e7] px-4 py-3 text-left font-bold">{r.label}<span className={`relative h-6 w-11 rounded-full ${prefs[r.key]?'bg-[#7a1f2b]':'bg-[#d8c9a8]'}`}><span className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow" style={{left:prefs[r.key]?22:2}}/></span></button>)}
 <label className="flex min-h-[44px] items-center justify-between rounded-2xl bg-[#f7f1e7] px-4 py-3 font-bold">E-mail összefoglaló
 <select aria-label="E-mail összefoglaló" value={prefs.emailDigest} onChange={e=>void update({...prefs,emailDigest:e.target.value as NotificationPrefs['emailDigest']})} className="rounded-xl border border-[#e3d5bd] bg-white px-3 py-2"><option value="off">Ki</option><option value="daily">Naponta</option><option value="weekly">Hetente</option></select></label></div>
 {msg&&<p role="status" className="mt-3 text-sm">{msg}</p>}</section>
 <button onClick={()=>navigate('/biztonsag')} className="flex w-full gap-3 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5 text-left"><Shield className="text-[#7a1f2b]"/><span><b>Adatvédelem és biztonság</b><span className="block text-sm text-[#6b5f52]">Szabályok és biztonsági tanácsok</span></span></button>
 </main>}
