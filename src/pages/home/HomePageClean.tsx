import { useEffect, useState } from 'react';
import { Briefcase, Gavel, Leaf, MapPin, PlusCircle, Search, ShieldCheck, Store } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import type { Listing } from '../../lib/types';
import ListingCard from '../../components/ListingCard';
import { useRouter } from '../../lib/router';
import { useSEO, SEO_PAGES } from '../../lib/seo';

const CATEGORIES = [
  { label: 'Hirdetések', desc: 'Vegyél és adj el', path: '/search', Icon: Search },
  { label: 'Aukciók', desc: 'Licitálj jó áron', path: '/auctions', Icon: Gavel },
  { label: 'Állások', desc: 'Munka a közeledben', path: '/jobs', Icon: Briefcase },
  { label: 'Vállalkozások', desc: 'Szakemberek és cégek', path: '/helyi-vallalkozasok', Icon: Store },
  { label: 'Termelők', desc: 'Helyi termékek', path: '/producers', Icon: Leaf },
  { label: 'Ötletfal', desc: 'Szólj bele a PiacProba', path: '/otletfal', Icon: ShieldCheck },
];

export default function HomePageClean() {
  useSEO(SEO_PAGES.home);
  const { navigate } = useRouter();
  const [query, setQuery] = useState('');
  const [listings, setListings] = useState<Listing[]>([]);

  useEffect(() => {
    supabase.from('listings').select('*, seller:profiles(*)').eq('status', 'active').eq('listing_type', 'regular').order('created_at', { ascending: false }).limit(8)
      .then(({ data }) => setListings((data as Listing[]) || []));
  }, []);

  return (
    <div className="mx-auto w-full max-w-6xl px-3 pb-16 sm:px-4">
      <section className="relative overflow-hidden rounded-[2rem] border border-white/10 bg-[#0d1f18]">
        <div className="absolute inset-0" style={{background:'radial-gradient(600px 300px at 20% 0%,rgba(14,107,79,.55),transparent 60%),radial-gradient(500px 260px at 90% 10%,rgba(155,34,38,.28),transparent 55%),linear-gradient(160deg,#0d1f18,#07130f 70%)'}} />
        <div className="absolute inset-0 bg-gradient-to-t from-[#07130f] via-[#07130f]/75 to-transparent" />
        <div className="relative px-5 py-14 text-center sm:px-10 sm:py-20">
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-[#7a1f2b]">🇭🇺 Magyar közösségi piactér</p>
          <h1 className="mx-auto mt-4 max-w-3xl text-4xl font-black leading-tight text-[#1c1c1e] sm:text-6xl">A magyarok piactere. Közelben, egy helyen.</h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-zinc-300 sm:text-lg">Adj el, vegyél, találj munkát, szakembert vagy helyi termelőt — egyszerűen, reklám nélkül.</p>
          <form className="mx-auto mt-8 flex max-w-2xl gap-2 rounded-2xl bg-[#12261c] p-2 border border-[#d4af37]/30 shadow-2xl" onSubmit={(e) => { e.preventDefault(); navigate(`/search?q=${encodeURIComponent(query.trim())}`); }}>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Mit keresel? Pl. kanapé, munka, villanyszerelő…" className="min-w-0 flex-1 px-3 text-base text-[#1c1c1e] outline-none" />
            <button className="flex items-center gap-2 rounded-xl bg-[#7a1f2b] px-4 py-3 font-bold text-[#1c1c1e]"><Search className="h-5 w-5" /><span className="hidden sm:inline">Keresés</span></button>
          </form>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button onClick={() => navigate('/create')} className="flex items-center gap-2 rounded-full bg-[#7a1f2b] px-5 py-3 font-bold text-[#1c1c1e]"><PlusCircle className="h-5 w-5" /> Hirdetést adok fel ingyen</button>
            <button onClick={() => navigate('/search')} className="flex items-center gap-2 rounded-full border border-white/25 bg-black/25 px-5 py-3 font-bold text-[#1c1c1e] backdrop-blur"><MapPin className="h-5 w-5" /> Közelben keresek</button>
          </div>
        </div>
      </section>

      <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
        {CATEGORIES.map(({ label, desc, path, Icon }) => (
          <button key={path} onClick={() => navigate(path)} className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-left transition hover:border-[#d4af37]/60 hover:bg-white/[0.06]">
            <Icon className="h-7 w-7 text-[#35a37c]" />
            <span className="mt-3 block text-lg font-bold text-[#1c1c1e]">{label}</span>
            <span className="text-sm text-zinc-400">{desc}</span>
          </button>
        ))}
      </section>

      <section className="mt-12">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div><h2 className="text-2xl font-black text-[#1c1c1e]">Friss hirdetések</h2><p className="text-sm text-zinc-400">A legújabb ajánlatok a közösségtől.</p></div>
          <button onClick={() => navigate('/search')} className="shrink-0 font-bold text-[#35a37c]">Összes →</button>
        </div>
        {listings.length ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{listings.map((listing) => <ListingCard key={listing.id} listing={listing} />)}</div>
        ) : (
          <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-8 text-center">
            <p className="text-lg font-bold text-[#1c1c1e]">Te lehetsz az első hirdető.</p>
            <p className="mt-1 text-sm text-zinc-400">Add fel ingyen, pár perc alatt.</p>
            <button onClick={() => navigate('/create')} className="mt-4 rounded-full bg-[#7a1f2b] px-5 py-3 font-bold text-[#1c1c1e]">Hirdetés feladása</button>
          </div>
        )}
      </section>
    </div>
  );
}
