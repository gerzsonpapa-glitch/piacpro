import { useMemo, useState } from 'react';
import { HelpCircle, ShoppingBag, Briefcase, Leaf, Search, Camera, Tag, MessageCircle, MapPin, Star, FileText, CheckCircle, Store, Share2, Shield } from 'lucide-react';
import { Link } from '../lib/router';
import { SEO_PAGES, useSEO } from '../lib/seo';
import Breadcrumb from '../components/navigation/Breadcrumb';
import { GUIDE_TOPICS, FAQ_ITEMS, filterFaq, type GuideTopic } from '../lib/guideContent';

const TOPIC_ICONS = { hirdetes: ShoppingBag, allas: Briefcase, termelo: Leaf } as const;
const STEP_ICONS = [Camera, Tag, MessageCircle, MapPin, Star, FileText, CheckCircle, Store, Share2];
const CATEGORIES = ['Összes', ...Array.from(new Set(FAQ_ITEMS.map((i) => i.category)))];

export default function HowItWorksPage() {
  useSEO(SEO_PAGES.howItWorks);
  const [topic, setTopic] = useState<GuideTopic>('hirdetes');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Összes');
  const active = GUIDE_TOPICS.find((t) => t.id === topic) ?? GUIDE_TOPICS[0];
  const faq = useMemo(() => filterFaq(query, category), [query, category]);

  return (
    <div className="max-w-3xl mx-auto space-y-8 pb-8">
      <Breadcrumb items={[{ label: 'Főoldal', path: '/' }, { label: 'Hogyan működik?' }]} />
      <div className="text-center space-y-3">
        <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center bg-[#7a1f2b]/10 border border-[#7a1f2b]/25">
          <HelpCircle className="w-7 h-7 text-[#7a1f2b]" aria-hidden="true" />
        </div>
        <h1 className="text-2xl md:text-3xl font-black" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>Hogyan működik a PiacPro?</h1>
        <p className="text-sm text-zinc-400 leading-relaxed max-w-lg mx-auto">Képes útmutató lépésenként: hirdetés, állás és termelő. Reklám nélkül, jó szándékkal, személyes átvétellel.</p>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Útmutató témák">
        {GUIDE_TOPICS.map((t) => {
          const Icon = TOPIC_ICONS[t.id];
          const selected = t.id === topic;
          return (
            <button key={t.id} type="button" role="tab" aria-selected={selected} onClick={() => setTopic(t.id)}
              className={`min-h-[44px] shrink-0 rounded-full px-4 py-2 text-sm font-semibold inline-flex items-center gap-2 ${selected ? 'bg-[#7a1f2b] text-white' : 'glass-pill'}`}>
              <Icon className="w-4 h-4" aria-hidden="true" />{t.title}
            </button>
          );
        })}
      </div>
      <section aria-labelledby="guide-heading" className="space-y-4">
        <div>
          <h2 id="guide-heading" className="text-xl font-bold">{active.title}</h2>
          <p className="text-sm text-zinc-400 mt-1">{active.intro}</p>
        </div>
        <ol className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {active.steps.map((step, i) => {
            const Icon = STEP_ICONS[i % STEP_ICONS.length];
            return (
              <li key={step.title} className="glass rounded-3xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="w-12 h-12 rounded-2xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/25 flex items-center justify-center">
                    <Icon className="w-6 h-6 text-[#7a1f2b]" aria-hidden="true" />
                  </span>
                  <span aria-hidden="true" className="w-7 h-7 rounded-full bg-[#7a1f2b] text-white text-sm font-bold flex items-center justify-center">{i + 1}</span>
                </div>
                <h3 className="font-bold text-sm">{step.title}</h3>
                <p className="text-sm text-zinc-400 leading-relaxed">{step.text}</p>
              </li>
            );
          })}
        </ol>
        <Link to={active.path} className="inline-flex min-h-[44px] items-center rounded-xl px-5 py-3 text-white text-sm font-medium" style={{ background: '#7a1f2b' }}>{active.cta}</Link>
      </section>
      <section id="gyik" aria-labelledby="faq-heading" className="space-y-3">
        <h2 id="faq-heading" className="text-lg font-bold">Gyakori kérdések</h2>
        <label className="glass rounded-2xl flex items-center gap-2 px-4 py-1">
          <Search className="w-5 h-5 text-[#7a1f2b] shrink-0" aria-hidden="true" />
          <span className="sr-only">Keresés a gyakori kérdésekben</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Keresés ékezet nélkül is, például: oneletrajz"
            className="min-h-[44px] w-full bg-transparent text-sm outline-none" />
        </label>
        <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Kérdés kategóriák">
          {CATEGORIES.map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}
              className={`min-h-[44px] shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${category === c ? 'bg-[#7a1f2b] text-white' : 'glass-pill'}`}>{c}</button>
          ))}
        </div>
        {faq.length === 0 ? (
          <p className="glass rounded-2xl p-5 text-sm text-zinc-400">Nincs találat. Próbálj rövidebb szót, vagy küldj üzenetet a „Hiba vagy ötlet?” gombbal.</p>
        ) : faq.map((item) => (
          <article key={item.q} className="glass rounded-2xl p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#7a1f2b]">{item.category}</p>
            <h3 className="font-semibold text-sm mt-1">{item.q}</h3>
            <p className="text-sm text-zinc-400 mt-2 leading-relaxed">{item.a}</p>
          </article>
        ))}
      </section>
      <div className="flex flex-wrap gap-3 justify-center pt-2">
        <Link to="/biztonsag" className="px-5 py-3 rounded-xl glass-pill text-sm font-medium inline-flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#7a1f2b]" aria-hidden="true" /> Biztonsági tippek
        </Link>
        <Link to="/rules" className="px-5 py-3 rounded-xl glass-pill text-sm font-medium">Szabályzat</Link>
        <Link to="/adatvedelem" className="px-5 py-3 rounded-xl glass-pill text-sm font-medium">Adatvédelem</Link>
        <Link to="/otletfal" className="px-5 py-3 rounded-xl glass-pill text-sm font-medium">Ötletfal</Link>
      </div>
    </div>
  );
}
