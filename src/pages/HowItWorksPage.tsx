import { HelpCircle, MessageCircle, Shield, CreditCard, Store, Leaf, Briefcase, ShoppingBag, Gavel, Heart, Lightbulb } from 'lucide-react';
import { Link } from '../lib/router';
import { SEO_PAGES, useSEO } from '../lib/seo';
import Breadcrumb from '../components/navigation/Breadcrumb';

const FAQ = [
  {
    q: 'Van online fizetés a PiacPrón?',
    a: 'Nincs. A vásárlást, átvételt és fizetést üzenetben egyeztetitek egymással. Ismeretlennek ne utalj előre — találkozzatok nyilvános helyen, és nézd meg a terméket fizetés előtt.',
    icon: CreditCard,
  },
  {
    q: 'Hogyan vásárolok hirdetésből?',
    a: 'Megnyitod a hirdetést, majd az „Átvétel egyeztetése” vagy „Üzenet írása” gombbal írsz az eladónak. A válasz az Üzenetek oldalon és a lebegő üzenetpanelben is megjelenik.',
    icon: ShoppingBag,
  },
  {
    q: 'Hogyan adok fel hirdetést?',
    a: 'Bejelentkezés után a „Hirdetés feladása” gombbal. Fotó és rövid leírás alapján AI-segítség is kérhető a mezők kitöltéséhez, rangtól függő heti kerettel: Újonc ranggal még nem, Megbízható eladóként (5 sikeres eladás és 5 értékelés) heti 1, Profi eladóként heti 10, Kiemelt eladóként és PiacPro Partnerként heti 30 alkalommal; adminnak és tulajdonosnak korlátlan — közzététel előtt mindent átnézhetsz és javíthatsz.',
    icon: ShoppingBag,
  },
  {
    q: 'Hogyan működik az aukció?',
    a: 'Az aukciónál az első licit indítja el a visszaszámlálást. Minden új ajánlatnak magasabbnak kell lennie az aktuálisnál, a lejáratkor a legmagasabb ajánlat nyer. Saját aukciódra nem licitálhatsz.',
    icon: Gavel,
  },
  {
    q: 'Hogyan érek el egy vállalkozást vagy termelőt?',
    a: 'A Vállalkozások és Termelők oldalon megnyitod a profilt, és üzenetben egyeztetsz velük a termékről, átvételről és fizetésről.',
    icon: Store,
  },
  {
    q: 'Hogyan jelentkezem állásra, vagy keresek munkát?',
    a: 'Az Állások oldalon álláshirdetést és álláskereső hirdetést is feladhatsz. A kapcsolatfelvétel üzenetben történik a hirdetővel.',
    icon: Briefcase,
  },
  {
    q: 'Mire jó a Kedvencek és az Ötletfal?',
    a: 'A hirdetésen lévő szívvel mentheted a kedvenceid közé, amit később a Kedvencek oldalon találsz meg. Hibát vagy ötletet a „Hiba vagy ötlet?” gombbal küldhetsz; a jóváhagyott ötletek az Ötletfalon jelennek meg.',
    icon: Heart,
  },
  {
    q: 'Biztonságos a platform?',
    a: 'A PiacPro nem garantálja az ügyletek biztonságát. Az értékelések és a profilok segítenek tájékozódni. Gyanús hirdetést a hirdetés oldalán lévő „Jelentés” gombbal jelezhetsz.',
    icon: Shield,
  },
  {
    q: 'Hol találom az üzeneteimet?',
    a: 'A fejléc „Üzenetek” pontjában, mobilon az alsó navigációból, vagy a jobb alsó Üzenetek gombbal — mindhárom ugyanazokat a beszélgetéseket mutatja.',
    icon: MessageCircle,
  },
];

const STEPS = [
  { icon: ShoppingBag, title: 'Böngéssz vagy keress', text: 'Hirdetések, aukciók, állások, vállalkozások és termelők egy helyen; a hirdetések település és távolság szerint is szűrhetők.' },
  { icon: MessageCircle, title: 'Írj üzenetet', text: 'A hirdetővel, vállalkozással vagy termelővel közvetlenül egyeztetsz — nincs köztes fizetési rendszer.' },
  { icon: Leaf, title: 'Vedd át személyesen', text: 'Találkozzatok nyilvános helyen, ellenőrizd a terméket, és csak utána fizess.' },
];

export default function HowItWorksPage() {
  useSEO(SEO_PAGES.howItWorks);

  return (
    <div className="max-w-2xl mx-auto space-y-8 pb-8">
      <Breadcrumb items={[
        { label: 'Főoldal', path: '/' },
        { label: 'Hogyan működik?' },
      ]} />

      <div className="text-center space-y-3">
        <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center bg-[#7a1f2b]/10 border border-[#7a1f2b]/25">
          <HelpCircle className="w-7 h-7 text-[#7a1f2b]" aria-hidden="true" />
        </div>
        <h1 className="text-2xl md:text-3xl font-black" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>Hogyan működik a PiacPro?</h1>
        <p className="text-sm text-zinc-400 leading-relaxed max-w-lg mx-auto">
          Reklámmentes magyar közösségi piactér: hirdetések, aukciók, állások, helyi vállalkozások
          és termelők. A kapcsolatfelvétel jellemzően üzenetben történik; egyes profilokon telefonszám vagy e-mail-cím is szerepelhet.
        </p>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {STEPS.map((step, i) => {
          const Icon = step.icon;
          return (
            <div key={step.title} className="glass rounded-3xl p-5 space-y-2">
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="w-6 h-6 rounded-lg bg-[#7a1f2b] text-white text-xs font-bold flex items-center justify-center">{i + 1}</span>
                <Icon className="w-5 h-5 text-[#7a1f2b]" aria-hidden="true" />
              </div>
              <h2 className="font-bold text-sm">{step.title}</h2>
              <p className="text-sm text-zinc-400 leading-relaxed">{step.text}</p>
            </div>
          );
        })}
      </section>

      <section aria-labelledby="faq-heading" className="space-y-3">
        <h2 id="faq-heading" className="text-sm font-bold uppercase tracking-wider text-zinc-500 px-1">Gyakori kérdések</h2>
        {FAQ.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.q} className="glass rounded-2xl p-5">
              <div className="flex items-start gap-3">
                <Icon className="w-5 h-5 text-[#7a1f2b] flex-shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="font-semibold text-sm">{item.q}</h3>
                  <p className="text-sm text-zinc-400 mt-2 leading-relaxed">{item.a}</p>
                </div>
              </div>
            </div>
          );
        })}
      </section>

      <div className="flex flex-wrap gap-3 justify-center pt-4">
        <Link to="/search"
          className="px-5 py-3 rounded-xl text-white text-sm font-medium" style={{ background: '#7a1f2b' }}>
          Hirdetések böngészése
        </Link>
        <Link to="/otletfal"
          className="px-5 py-3 rounded-xl glass-pill text-sm font-medium inline-flex items-center gap-2">
          <Lightbulb className="w-4 h-4 text-[#7a1f2b]" aria-hidden="true" /> Ötletfal
        </Link>
        <Link to="/rules"
          className="px-5 py-3 rounded-xl glass-pill text-sm font-medium">
          Szabályzat
        </Link>
        <Link to="/adatvedelem"
          className="px-5 py-3 rounded-xl glass-pill text-sm font-medium">
          Adatvédelem
        </Link>
      </div>
      <p className="text-center text-sm text-zinc-400">
        Nem találtad a választ? Küldj üzenetet a „Hiba vagy ötlet?” gombbal — az ötletek az Ötletfalon is megjelenhetnek.
      </p>
    </div>
  );
}
