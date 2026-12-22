import { useMemo, useState } from 'react';
import {
  ShoppingBag, Briefcase, Leaf, Search, Shield, Camera, Tag, MessagesSquare,
  Handshake, Star, Wallet, FileText, Eye, BadgeCheck, Sprout, Egg,
  ShoppingBasket, PackageCheck, QrCode, Gavel, Store, Users, MapPin, Timer, HeartHandshake, Lightbulb, type LucideIcon,
} from 'lucide-react';
import { Link } from '../lib/router';
import { SEO_PAGES, useSEO } from '../lib/seo';
import { HERO_IMAGE } from '../lib/heroImage';
import Breadcrumb from '../components/navigation/Breadcrumb';
import { GUIDE_TOPICS, FAQ_ITEMS, filterFaq, type GuideTopic } from '../lib/guideContent';

/* Képes útmutató (2026-12-19 javítás): az oldal saját, explicit
   elefántcsont/grafit/bordó színrendszert használ, nem a globális
   piac-card/text-zinc rétegeket — azok ütközése miatt volt a fejléc
   címe sötét alapon sötét és üres keret látszott. Minden lépés
   saját jelenetet kap (ikon + felirat + tónus), témánként eltérőt. */

const TOPIC_ICONS = { hirdetes: ShoppingBag, aukcio: Gavel, allas: Briefcase, termelo: Leaf, vallalkozas: Store, kozosseg: Users } as const;
const TOPIC_SHORT: Record<GuideTopic, string> = {
  hirdetes: 'Hirdetés',
  aukcio: 'Aukció',
  allas: 'Állás',
  termelo: 'Termelő',
  vallalkozas: 'Vállalkozás',
  kozosseg: 'Közösség',
};

interface StepScene { icon: LucideIcon; chip: string; tone: string; ring: string }
const STEP_SCENES: Record<GuideTopic, StepScene[]> = {
  hirdetes: [
    { icon: Camera, chip: 'Valódi fotó', tone: 'linear-gradient(135deg,#f3e7cf,#e8d5ae)', ring: '#a9824b' },
    { icon: Tag, chip: 'Ár + település', tone: 'linear-gradient(135deg,#f7e8e4,#eecfc4)', ring: '#7a1f2b' },
    { icon: MessagesSquare, chip: 'Üzenetben egyeztetés', tone: 'linear-gradient(135deg,#efe6d8,#ddcdb2)', ring: '#5f1620' },
    { icon: Handshake, chip: 'Személyes átvétel', tone: 'linear-gradient(135deg,#f3e7cf,#e2cfa4)', ring: '#8a6d3b' },
    { icon: Star, chip: 'Értékelés és rang', tone: 'linear-gradient(135deg,#f7e8e4,#e9c9bd)', ring: '#7a1f2b' },
  ],
  allas: [
    { icon: Search, chip: '121 munkakör', tone: 'linear-gradient(135deg,#ece7db,#d8cfba)', ring: '#4a4239' },
    { icon: Wallet, chip: 'Bér, műszak, hely', tone: 'linear-gradient(135deg,#f3e7cf,#e8d5ae)', ring: '#a9824b' },
    { icon: FileText, chip: 'Önéletrajz csatolva', tone: 'linear-gradient(135deg,#f7e8e4,#eecfc4)', ring: '#7a1f2b' },
    { icon: Eye, chip: 'Jelentkezés állapota', tone: 'linear-gradient(135deg,#efe6d8,#ddcdb2)', ring: '#5f1620' },
    { icon: BadgeCheck, chip: 'Siker és értékelés', tone: 'linear-gradient(135deg,#f3e7cf,#e2cfa4)', ring: '#8a6d3b' },
  ],
  termelo: [
    { icon: Sprout, chip: 'Jóváhagyott termelő', tone: 'linear-gradient(135deg,#eef0e2,#d9dfc2)', ring: '#5c6b3c' },
    { icon: Egg, chip: 'Termék, ár, készlet', tone: 'linear-gradient(135deg,#f7ecd4,#eed9ac)', ring: '#a9824b' },
    { icon: ShoppingBasket, chip: 'Kosár és rendelés', tone: 'linear-gradient(135deg,#f7e8e4,#eecfc4)', ring: '#7a1f2b' },
    { icon: PackageCheck, chip: 'Átadás személyesen', tone: 'linear-gradient(135deg,#efe6d8,#ddcdb2)', ring: '#5f1620' },
    { icon: QrCode, chip: 'Megosztás, QR kód', tone: 'linear-gradient(135deg,#ece7db,#d8cfba)', ring: '#4a4239' },
  ],
  aukcio: [
    { icon: MapPin, chip: 'Település látszik', tone: 'linear-gradient(135deg,#f3e7cf,#e8d5ae)', ring: '#a9824b' },
    { icon: Search, chip: 'Távolság szűrő', tone: 'linear-gradient(135deg,#ece7db,#d8cfba)', ring: '#4a4239' },
    { icon: Gavel, chip: 'Licit', tone: 'linear-gradient(135deg,#f7e8e4,#eecfc4)', ring: '#7a1f2b' },
    { icon: Timer, chip: 'Visszaszámlálás', tone: 'linear-gradient(135deg,#efe6d8,#ddcdb2)', ring: '#5f1620' },
    { icon: Handshake, chip: 'Átadás egyeztetve', tone: 'linear-gradient(135deg,#f3e7cf,#e2cfa4)', ring: '#8a6d3b' },
  ],
  vallalkozas: [
    { icon: BadgeCheck, chip: 'Jóváhagyott profil', tone: 'linear-gradient(135deg,#ece7db,#d8cfba)', ring: '#4a4239' },
    { icon: Store, chip: 'Szolgáltatás', tone: 'linear-gradient(135deg,#f3e7cf,#e8d5ae)', ring: '#a9824b' },
    { icon: MapPin, chip: 'Helyben kereshető', tone: 'linear-gradient(135deg,#f7e8e4,#eecfc4)', ring: '#7a1f2b' },
    { icon: MessagesSquare, chip: 'Üzenetben egyeztetés', tone: 'linear-gradient(135deg,#efe6d8,#ddcdb2)', ring: '#5f1620' },
    { icon: Star, chip: 'Értékelés', tone: 'linear-gradient(135deg,#f3e7cf,#e2cfa4)', ring: '#8a6d3b' },
  ],
  kozosseg: [
    { icon: HeartHandshake, chip: 'Segítség helyben', tone: 'linear-gradient(135deg,#f7e8e4,#eecfc4)', ring: '#7a1f2b' },
    { icon: Camera, chip: 'Valódi fotó', tone: 'linear-gradient(135deg,#f3e7cf,#e8d5ae)', ring: '#a9824b' },
    { icon: MessagesSquare, chip: 'Üzenetben egyeztetés', tone: 'linear-gradient(135deg,#efe6d8,#ddcdb2)', ring: '#5f1620' },
    { icon: PackageCheck, chip: 'Sikeres lezárás', tone: 'linear-gradient(135deg,#eef0e2,#d9dfc2)', ring: '#5c6b3c' },
    { icon: Lightbulb, chip: 'Ötletfal', tone: 'linear-gradient(135deg,#ece7db,#d8cfba)', ring: '#4a4239' },
  ],
};

const CATEGORIES = ['Összes', ...Array.from(new Set(FAQ_ITEMS.map((i) => i.category)))];
const SERIF = "Georgia, 'Times New Roman', serif";

function StepIllustration({ scene, index }: { scene: StepScene; index: number }) {
  const Icon = scene.icon;
  return (
    <div
      aria-hidden="true"
      className="relative overflow-hidden rounded-2xl"
      style={{ background: scene.tone, aspectRatio: '16 / 9' }}
    >
      {/* magyar gyémántminta-sarok, dekoráció */}
      <span className="absolute -right-4 -top-4 block h-20 w-20 rotate-45 rounded-[1.4rem] border-2 opacity-25" style={{ borderColor: scene.ring }} />
      <span className="absolute -right-1 -top-1 block h-10 w-10 rotate-45 rounded-xl border-2 opacity-30" style={{ borderColor: scene.ring }} />
      <span className="absolute -bottom-6 -left-6 block h-24 w-24 rounded-full opacity-20" style={{ background: scene.ring }} />
      <span
        className="absolute left-1/2 top-1/2 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full shadow-lg"
        style={{ background: '#fffdf8', border: `2px solid ${scene.ring}` }}
      >
        <Icon className="h-10 w-10" style={{ color: scene.ring }} strokeWidth={1.6} />
      </span>
      <span
        className="absolute bottom-3 left-3 rounded-full px-3 py-1 text-xs font-bold"
        style={{ background: '#211d1a', color: '#f7f1e7' }}
      >
        {scene.chip}
      </span>
      <span
        className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-sm font-black text-white shadow"
        style={{ background: '#7a1f2b' }}
      >
        {index + 1}
      </span>
    </div>
  );
}

export default function HowItWorksPage() {
  useSEO(SEO_PAGES.howItWorks);
  const [topic, setTopic] = useState<GuideTopic>('hirdetes');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Összes');
  const active = GUIDE_TOPICS.find((t) => t.id === topic) ?? GUIDE_TOPICS[0];
  const faq = useMemo(() => filterFaq(query, category), [query, category]);

  return (
    /* pb-32 + mobil jobb térköz: a lebegő gombok nem takarnak tartalmat */
    <div className="mx-auto w-full max-w-5xl space-y-8 px-4 pb-32 pt-2 sm:px-6">
      <Breadcrumb items={[{ label: 'Főoldal', path: '/' }, { label: 'Hogyan működik?' }]} />

      {/* Fejléc: fotó + sötét bordó fátyol, elefántcsont cím — kontraszt garantált */}
      <section className="relative overflow-hidden rounded-[2rem] shadow-xl" style={{ background: '#3d1119' }}>
        <img
          src={HERO_IMAGE}
          alt=""
          aria-hidden="true"
          width={1600}
          height={700}
          className="absolute inset-0 h-full w-full object-cover"
          style={{ borderRadius: 0, background: 'transparent' }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{ background: 'linear-gradient(100deg, rgba(61,17,25,.94) 0%, rgba(95,22,32,.88) 55%, rgba(122,31,43,.55) 100%)' }}
        />
        <div className="relative space-y-3 px-6 py-10 sm:px-10 sm:py-14">
          <p className="text-xs font-black uppercase tracking-[.22em]" style={{ color: '#e8cfa0' }}>
            Képes útmutató
          </p>
          <h1
            className="max-w-xl text-3xl font-black leading-tight sm:text-4xl"
            style={{ fontFamily: SERIF, color: '#f7f1e7' }}
          >
            Hogyan működik a PiacPro?
          </h1>
          <p className="max-w-lg text-sm leading-relaxed sm:text-base" style={{ color: '#f0e3cb' }}>
            Lépésenként: hirdetés, aukció, állás, termelő, vállalkozás és közösség. Reklám nélkül, jó szándékkal,
            átvétellel és feladással egymás között — a pénz sosem megy át a PiacPrón, futárt sem rendelünk senki helyett.
          </p>
        </div>
      </section>

      {/* Témafülek: mobilon 2 oszlop (a hosszú címkék nem vágnak le),
          sm-től 3 oszlop; a felirat törhet, nem nowrap túlcsordulással. */}
      <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-3" role="tablist" aria-label="Útmutató témák">
        {GUIDE_TOPICS.map((t) => {
          const Icon = TOPIC_ICONS[t.id];
          const selected = t.id === topic;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setTopic(t.id)}
              className="flex min-h-[52px] min-w-0 items-center justify-center gap-2 rounded-2xl px-2 py-2 text-center text-[13px] font-bold leading-tight shadow-sm transition-colors sm:text-sm"
              style={selected
                ? { background: '#7a1f2b', color: '#ffffff', border: '2px solid #7a1f2b' }
                : { background: '#fffdf8', color: '#211d1a', border: '2px solid #e3d5bd' }}
            >
              <Icon className="hidden h-5 w-5 shrink-0 min-[390px]:block" aria-hidden="true" style={{ color: selected ? '#ffffff' : '#7a1f2b' }} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{TOPIC_SHORT[t.id]}</span>
            </button>
          );
        })}
      </div>

      <section aria-labelledby="guide-heading" className="space-y-5">
        <div>
          <h2 id="guide-heading" className="text-2xl font-black" style={{ fontFamily: SERIF, color: '#211d1a' }}>
            {active.title}
          </h2>
          <p className="mt-1 text-sm leading-relaxed sm:text-base" style={{ color: '#5c5145' }}>{active.intro}</p>
        </div>
        <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {active.steps.map((step, i) => (
            <li
              key={step.title}
              className="space-y-3 rounded-[1.6rem] p-4 shadow-md"
              style={{ background: '#fffdf8', border: '1px solid #e3d5bd' }}
            >
              <StepIllustration scene={STEP_SCENES[active.id][i]} index={i} />
              <h3 className="text-base font-black" style={{ color: '#211d1a' }}>
                {i + 1}. {step.title}
              </h3>
              <p className="text-sm leading-relaxed" style={{ color: '#5c5145' }}>{step.text}</p>
            </li>
          ))}
          {/* Záró kártya: következő lépés, nem üres keret */}
          <li
            className="flex flex-col justify-between gap-4 rounded-[1.6rem] p-6 shadow-md"
            style={{ background: 'linear-gradient(150deg,#7a1f2b,#5f1620)', border: '1px solid #5f1620' }}
          >
            <div className="space-y-2">
              <p className="text-xs font-black uppercase tracking-[.2em]" style={{ color: '#e8cfa0' }}>Készen állsz?</p>
              <p className="text-lg font-black leading-snug" style={{ fontFamily: SERIF, color: '#f7f1e7' }}>
                {active.cta} — ingyenes, reklám nélkül.
              </p>
            </div>
            <Link
              to={active.path}
              className="inline-flex min-h-[48px] items-center justify-center rounded-xl px-5 py-3 text-sm font-black"
              style={{ background: '#f7f1e7', color: '#5f1620' }}
            >
              {active.cta}
            </Link>
          </li>
        </ol>
      </section>

      <section id="gyik" aria-labelledby="faq-heading" className="space-y-4">
        <h2 id="faq-heading" className="text-2xl font-black" style={{ fontFamily: SERIF, color: '#211d1a' }}>
          Gyakori kérdések
        </h2>
        <label
          className="flex items-center gap-2 rounded-2xl px-4 shadow-sm"
          style={{ background: '#ffffff', border: '2px solid #e3d5bd' }}
        >
          <Search className="h-5 w-5 shrink-0" aria-hidden="true" style={{ color: '#7a1f2b' }} />
          <span className="sr-only">Keresés a gyakori kérdésekben</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Keresés ékezet nélkül is, például: oneletrajz"
            className="min-h-[52px] w-full bg-transparent text-base outline-none"
            style={{ color: '#211d1a', border: 'none' }}
          />
        </label>
        <div className="flex flex-wrap gap-2" aria-label="Kérdés kategóriák">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className="min-h-[44px] rounded-full px-4 py-2 text-sm font-bold shadow-sm transition-colors"
              style={category === c
                ? { background: '#7a1f2b', color: '#ffffff', border: '2px solid #7a1f2b' }
                : { background: '#fffdf8', color: '#211d1a', border: '2px solid #e3d5bd' }}
            >
              {c}
            </button>
          ))}
        </div>
        {faq.length === 0 ? (
          <p
            className="rounded-2xl p-5 text-sm leading-relaxed"
            style={{ background: '#fffdf8', border: '1px solid #e3d5bd', color: '#5c5145' }}
          >
            Nincs találat. Próbálj rövidebb szót, vagy küldj üzenetet a „Hiba vagy ötlet?” gombbal.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {faq.map((item) => (
              <article
                key={item.q}
                className="rounded-2xl p-5 shadow-sm"
                style={{ background: '#fffdf8', border: '1px solid #e3d5bd' }}
              >
                <p className="text-xs font-black uppercase tracking-wider" style={{ color: '#7a1f2b' }}>{item.category}</p>
                <h3 className="mt-1 text-base font-black" style={{ color: '#211d1a' }}>{item.q}</h3>
                <p className="mt-2 text-sm leading-relaxed" style={{ color: '#5c5145' }}>{item.a}</p>
              </article>
            ))}
          </div>
        )}
      </section>

      <nav className="flex flex-wrap gap-3" aria-label="További információk">
        {[
          { to: '/biztonsag', label: 'Biztonsági tippek', icon: true },
          { to: '/rules', label: 'Szabályzat', icon: false },
          { to: '/adatvedelem', label: 'Adatvédelem', icon: false },
          { to: '/otletfal', label: 'Ötletfal', icon: false },
        ].map((l) => (
          <Link
            key={l.to}
            to={l.to}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold shadow-sm"
            style={{ background: '#fffdf8', color: '#211d1a', border: '2px solid #e3d5bd' }}
          >
            {l.icon && <Shield className="h-4 w-4" aria-hidden="true" style={{ color: '#7a1f2b' }} />}
            {l.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
