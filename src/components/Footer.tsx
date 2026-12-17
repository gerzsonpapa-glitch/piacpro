import { useState } from 'react';
import { useRouter } from '../lib/router';
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import PiacEditable from './PiacEditable';
import {
  ShoppingBag, ScrollText, Shield, Lightbulb, Mail, Heart, Phone, Users,
  ChevronDown, ChevronUp, Gavel, Briefcase, Store, Leaf,
  Star, Award, Zap, MessageCircle, Search, PlusCircle,
  TrendingUp, Lock, CheckCircle, Sparkles, Package, HandHeart,
} from 'lucide-react';

const RANK_LEVELS = [
  {
    level: 1, name: 'Kezdő', color: 'text-zinc-400', bg: 'bg-zinc-500/10 border-zinc-500/20',
    desc: 'Új regisztráció. Az első hirdetések és vásárlások megalapozzák a profilod.',
    req: 'Regisztráció után automatikusan',
  },
  {
    level: 2, name: 'Aktív', color: 'text-[#7a1f2b]', bg: 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
    desc: 'Rendszeres részvétel a piacon. Értékelések gyűjtése, sikeres tranzakciók.',
    req: '5+ tranzakció, 3+ értékelés',
  },
  {
    level: 3, name: 'Tapasztalt', color: 'text-[#7a1f2b]', bg: 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
    desc: 'Megbízható eladó/vevő. A közösség már ismeri és értékeli.',
    req: '20+ tranzakció, 4+ átlagos értékelés',
  },
  {
    level: 4, name: 'Megbízható', color: 'text-[#7a1f2b]', bg: 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
    desc: 'Kiemelkedő megbízhatóság. Zöld pecsét jelzi a profil hitelességét.',
    req: '50+ tranzakció, 4.5+ átlag, 3+ hónap aktivitás',
  },
  {
    level: 5, name: 'VIP', color: 'text-[#7a1f2b]', bg: 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
    desc: 'A platform legmegbízhatóbb tagjai. Prémium megjelenés és kiemelt láthatóság.',
    req: '100+ tranzakció, 4.8+ átlag, admin jóváhagyás',
  },
];

const FEATURES = [
  {
    icon: ShoppingBag,
    title: 'Hirdetések',
    color: 'text-[#7a1f2b]',
    points: [
      'Ingyen feladható apróhirdetések bármilyen kategóriában',
      'Max 8 kép + videó feltöltése hirdetésenként',
      'Alkuképes ár beállítása, szállítási opciók (GLS, Posta, személyes)',
      'Keresés szűrőkkel: kategória, hely, ár, állapot',
      'Kedvencek lista — mentsd el a neked tetsző hirdetéseket',
      'Hirdetés bump funkció: emeld vissza az elejére',
      'AI Asszisztens (3+ hónapos fiókoknak): automatikus szöveggenerálás',
    ],
  },
  {
    icon: Gavel,
    title: 'Licitalás',
    color: 'text-[#7a1f2b]',
    points: [
      'Online licit termékekre — valós idejű ajánlattétel',
      'Az első licit elindítja a visszaszámlálót',
      'Automatikus időhosszabbítás az utolsó percekben',
      'Ajánlattétel értesítések azonnal megjelennek',
      'Minimálajánlat és kikiáltási ár beállítható',
    ],
  },
  {
    icon: Briefcase,
    title: 'Álláskeresés',
    color: 'text-[#7a1f2b]',
    points: [
      'Álláshirdetések feladása cégeknek és vállalkozóknak',
      'Munkakeresési hirdetések — mutasd meg magad a munkáltatóknak',
      'Kategóriák: fizikai munka, IT, egészségügy, oktatás, stb.',
      'Helyszín, fizetési sáv, foglalkoztatás típusa megadható',
      'Elérhetőség csak bejelentkezett felhasználóknak látható',
    ],
  },
  {
    icon: Leaf,
    title: 'Termelők',
    color: 'text-[#7a1f2b]',
    points: [
      'Helyi termelők és kézművesek számára dedikált profil',
      'Termékek kategorizálása (bioélelmiszer, tejtermék, zöldség stb.)',
      'Rendelés leadása közvetlenül üzenetben',
      'Termelő profil megtekinthető bejelentkezés nélkül',
      'Elérhetőség és rendelés csak bejelentkezett felhasználóknak',
    ],
  },
  {
    icon: MessageCircle,
    title: 'Üzenetküldés',
    color: 'text-[#7a1f2b]',
    points: [
      'Valós idejű chat eladóval/vevővel',
      'Automatikus értesítés új üzenetnél',
      'Hirdetéshez és vállalkozáshoz kötött chat',
      'Olvasott visszaigazolás',
    ],
  },
];

const GUIDE_SECTIONS = [
  {
    title: 'Hogyan adjak fel hirdetést?',
    content: '1. Regisztrálj vagy lépj be. 2. Kattints a "Hirdetés feladása" gombra. 3. Töltsd ki a termék nevét, leírást, árat. 4. Tölts fel képeket (max 8). 5. Adj meg elérhetőséget és szállítási módot. 6. Kattints a "Közzétenni" gombra. A hirdetés azonnal aktív lesz.',
  },
  {
    title: 'Hogyan működik a licit?',
    content: 'Az eladó minimálajánlatot és kikiáltási árat ad meg. Az első licit elindítja a visszaszámlálót. Minden új ajánlat után az időszámláló visszaáll. A legmagasabb ajánlatot tevő nyeri a licitálást és értesítést kap.',
  },
  {
    title: 'Mi a Rank rendszer?',
    content: 'A rang automatikusan emelkedik a tranzakciók és értékelések alapján. 1-es szint az alapértelmezett regisztrációnál. Minél magasabb a szinted, annál hitelesebb a profilod mások szemében. Az 5-ös (VIP) szint admin jóváhagyáshoz kötött.',
  },
  {
    title: 'Mikor érhető el az AI Asszisztens?',
    content: 'Az AI Hirdetés Asszisztens csak legalább 3 hónapos fiókkal rendelkező felhasználóknak elérhető. Ez a funkció képek alapján automatikusan generálja a hirdetés szövegét, árát és kategóriáját.',
  },
  {
    title: 'Hogyan leszek Termelő?',
    content: 'A Termelők oldalon kattints a "Jelentkezés termelőnek" gombra. Töltsd ki az adatokat (név, kategóriák, telephely, bemutatkozás). Az admin jóváhagyja a kérelmet. Jóváhagyás után saját termelői profilod lesz termékek feltöltésével.',
  },
];

function GuideAccordion({ title, content }: { title: string; content: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-white/5 last:border-0">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between py-3 text-left text-sm text-zinc-300 hover:text-zinc-100 transition-colors"
      >
        <span className="font-medium pr-4">{title}</span>
        {open ? <ChevronUp className="w-4 h-4 text-zinc-500 flex-shrink-0" /> : <ChevronDown className="w-4 h-4 text-zinc-500 flex-shrink-0" />}
      </button>
      {open && (
        <p className="pb-4 text-xs text-zinc-500 leading-relaxed">{content}</p>
      )}
    </div>
  );
}

export default function Footer() {
  const { navigate: routerNavigate } = useRouter();
  const { config } = useSiteCustomization();
  const [showGuide, setShowGuide] = useState(false);

  function navigate(path: string) {
    setShowGuide(false);
    routerNavigate(path);
  }

  return (
    <footer className="relative z-10 border-t border-[#e3d5bd] mt-0">

      {/* Guide section toggle banner */}
      <div className="border-b border-[#e3d5bd] bg-[#f7f1e7]">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start sm:items-center gap-2 text-zinc-400 text-sm min-w-0">
            <ScrollText className="w-4 h-4 text-[#7a1f2b] flex-shrink-0 mt-0.5 sm:mt-0" />
            <span className="leading-snug">Útmutató és funkciók — hogyan használd a PiacPro-t?</span>
          </div>
          <button
            onClick={() => setShowGuide(!showGuide)}
            className="flex items-center justify-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-300 transition-colors min-h-[44px] sm:min-h-0 self-start sm:self-auto"
          >
            {showGuide ? 'Bezárás' : 'Megnyitás'}
            {showGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Guide expanded section */}
      {showGuide && (
        <div className="border-b border-[#e3d5bd] bg-[#fffdf8]">
          <div className="max-w-7xl mx-auto px-4 py-10 space-y-10">

            {/* Feature overview */}
            <div>
              <h2 className="text-base font-bold text-zinc-100 mb-6 flex items-center gap-2">
                <Zap className="w-5 h-5 text-[#7a1f2b]" />
                Platform funkciók
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {FEATURES.map((f) => (
                  <div key={f.title} className="glass rounded-2xl p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 glass-bubble rounded-xl flex items-center justify-center flex-shrink-0">
                        <f.icon className={`w-4 h-4 ${f.color}`} />
                      </div>
                      <h3 className={`font-semibold text-sm ${f.color}`}>{f.title}</h3>
                    </div>
                    <ul className="space-y-1.5">
                      {f.points.map((p) => (
                        <li key={p} className="flex items-start gap-2 text-xs text-zinc-500">
                          <CheckCircle className="w-3 h-3 text-zinc-600 mt-0.5 flex-shrink-0" />
                          {p}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>

            {/* Rank system */}
            <div>
              <h2 className="text-base font-bold text-zinc-100 mb-2 flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-[#7a1f2b]" />
                Rang rendszer
              </h2>
              <p className="text-zinc-500 text-xs mb-5">A rangod tükrözi a megbízhatóságodat a közösségben. Minél több sikeres tranzakciód és jó értékelésed van, annál magasabb szintre jutsz.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {RANK_LEVELS.map((r) => (
                  <div key={r.level} className={`rounded-2xl p-4 border ${r.bg} space-y-2`}>
                    <div className="flex items-center gap-2">
                      <span className={`text-lg font-bold ${r.color}`}>{r.level}</span>
                      <span className={`text-sm font-semibold ${r.color}`}>{r.name}</span>
                    </div>
                    <p className="text-xs text-zinc-500 leading-relaxed">{r.desc}</p>
                    <p className={`text-[10px] font-medium ${r.color} opacity-70`}>{r.req}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* AI feature note */}
            <div className="flex items-start gap-4 glass rounded-2xl p-5">
              <div className="w-10 h-10 bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 rounded-xl flex items-center justify-center flex-shrink-0">
                <Sparkles className="w-5 h-5 text-[#7a1f2b]" />
              </div>
              <div>
                <h3 className="font-semibold text-zinc-100 text-sm mb-1">AI Hirdetés Asszisztens</h3>
                <p className="text-zinc-500 text-xs leading-relaxed">
                  Tölts fel képeket vagy írj pár szót a termékről — az AI automatikusan megírja a hirdetés szövegét, becsüli az árat és ajánl kategóriát.
                  Ez a funkció legalább <span className="text-[#7a1f2b] font-medium">3 hónapos</span> fiókhoz kötött a visszaélések elkerülése érdekében.
                </p>
              </div>
              <div className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 rounded-xl">
                <Lock className="w-3.5 h-3.5 text-[#7a1f2b]" />
                <span className="text-[#7a1f2b] text-xs font-medium">3 hónap+</span>
              </div>
            </div>

            {/* FAQ */}
            <div>
              <h2 className="text-base font-bold text-zinc-100 mb-4 flex items-center gap-2">
                <Package className="w-5 h-5 text-[#7a1f2b]" />
                Gyakran ismételt kérdések
              </h2>
              <div className="glass rounded-2xl px-5">
                {GUIDE_SECTIONS.map((s) => (
                  <GuideAccordion key={s.title} title={s.title} content={s.content} />
                ))}
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Main footer */}
      <div className="max-w-7xl mx-auto px-3 sm:px-4 py-8 sm:py-10">
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 mb-8">
          {/* Brand */}
          <div className="col-span-2 sm:col-span-1">
            <button onClick={() => navigate('/')} className="flex items-center gap-2.5 mb-3 hover:opacity-80 transition-opacity">
              <div className="w-8 h-8 glass-bubble rounded-xl flex items-center justify-center">
                <ShoppingBag className="w-4 h-4 text-[#7a1f2b]" />
              </div>
              <span className="text-lg font-bold tracking-tight">
                Piac<span className="text-[#7a1f2b]">Pro</span>
              </span>
            </button>
            <PiacEditable editKey="footer.tagline" as="p" className="text-zinc-500 text-sm leading-relaxed">
              {config.footer.tagline}
            </PiacEditable>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[
                { icon: Star, text: 'Értékelések' },
                { icon: Award, text: 'Rangok' },
                { icon: Shield, text: 'Moderálás' },
              ].map(({ icon: Icon, text }) => (
                <span key={text} className="flex items-center gap-1 text-[10px] text-zinc-600 bg-white/4 px-2 py-1 rounded-lg">
                  <Icon className="w-2.5 h-2.5 text-[#7a1f2b]" />{text}
                </span>
              ))}
            </div>
          </div>

          {/* Platform */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-zinc-600 mb-3">Platform</p>
            <ul className="space-y-2">
              {[
                { label: 'Hirdetések', path: '/search', icon: Search },
                { label: 'Aukciók', path: '/auctions', icon: Gavel },
                { label: 'Állások', path: '/jobs', icon: Briefcase },
                { label: 'Termelők', path: '/producers', icon: Leaf },
                { label: 'Hirdetés feladása', path: '/create', icon: PlusCircle },
                { label: 'Regisztráció', path: '/register', icon: Users },
              ].map((item) => (
                <li key={item.path}>
                  <button onClick={() => navigate(item.path)}
                    aria-label={`Ugrás: ${item.label}`}
                    className="flex w-full items-center gap-1.5 text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors">
                    <item.icon className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal & Info */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-zinc-600 mb-3">Információ</p>
            <ul className="space-y-2">
              <li>
                <button onClick={() => navigate('/rules')}
                  className="flex w-full items-center gap-1.5 text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors">
                  <ScrollText className="w-3.5 h-3.5" aria-hidden="true" />Felhasználási szabályzat
                </button>
              </li>
              <li>
                <button onClick={() => navigate('/adatvedelem')}
                  className="flex w-full items-center gap-1.5 text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors">
                  <Shield className="w-3.5 h-3.5" aria-hidden="true" />Adatvédelem
                </button>
              </li>
              <li>
                <button onClick={() => navigate('/hogyan-mukodik')}
                  className="flex w-full items-center gap-1.5 text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors">
                  <ScrollText className="w-3.5 h-3.5" aria-hidden="true" />Hogyan működik?
                </button>
              </li>
              <li>
                <button onClick={() => navigate('/otletfal')}
                  className="flex w-full items-center gap-1.5 text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors">
                  <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />Ötletfal
                </button>
              </li>
              <li>
                <button onClick={() => setShowGuide(true)}
                  className="flex w-full items-center gap-1.5 text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors">
                  <ScrollText className="w-3.5 h-3.5" aria-hidden="true" />Használati útmutató
                </button>
              </li>
            </ul>

            {/* Rank mini overview */}
            <div className="mt-4">
              <p className="text-xs font-semibold uppercase tracking-widest text-zinc-600 mb-2">Rang szintek</p>
              <div className="space-y-1">
                {RANK_LEVELS.map((r) => (
                  <div key={r.level} className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold w-4 text-center ${r.color}`}>{r.level}</span>
                    <span className={`text-xs ${r.color}`}>{r.name}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Contact */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-zinc-600 mb-3">Kapcsolat</p>
            <ul className="space-y-2.5">
              <li>
                <a href="mailto:support@piacpro.hu"
                  className="flex items-center gap-1.5 text-zinc-500 hover:text-zinc-300 text-sm transition-colors">
                  <Mail className="w-3.5 h-3.5 flex-shrink-0" />support@piacpro.hu
                </a>
              </li>
              <li className="pt-1">
                <p className="text-xs font-semibold uppercase tracking-widest text-zinc-600 mb-2">Facebook csoportok</p>
                <ul className="space-y-1.5">
                  <li>
                    <a href="https://www.facebook.com/groups/391889140975247" target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-zinc-500 hover:text-[#7a1f2b] text-sm transition-colors">
                      <Users className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>Adok-veszek <span className="text-zinc-600">(19 ezer tag)</span></span>
                    </a>
                  </li>
                  <li>
                    <a href="https://www.facebook.com/groups/175432696584567" target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-zinc-500 hover:text-[#7a1f2b] text-sm transition-colors">
                      <Users className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>Állás hirdetések <span className="text-zinc-600">(40 ezer tag)</span></span>
                    </a>
                  </li>
                </ul>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-white/5 pt-6 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-zinc-600 text-xs">© 2026 PiacPro. Minden jog fenntartva.</p>
          <p className="text-zinc-700 text-xs flex items-center gap-1">
            Készült <Heart className="w-3 h-3 text-red-500/60" /> Magyarországon
          </p>
        </div>
      </div>
    </footer>
  );
}
