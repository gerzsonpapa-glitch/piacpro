import { useId, useState } from 'react';
import { Link } from '../lib/router';
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import { useAuth } from '../contexts/AuthContext';
import PiacEditable from './PiacEditable';
import PiacLogo from './PiacLogo';
import TikTokProfileLink from './TikTokProfileLink';
import { RANK_LEVELS } from '../lib/rank';
import { PIACPRO_FEELING_LINE } from '../lib/motto';
import {
  ShoppingBag, ScrollText, Shield, Lightbulb, Heart, Users,
  ChevronDown, ChevronUp, Gavel, Briefcase, Store, Leaf,
  Star, Award, Zap, MessageCircle, Search, PlusCircle,
  TrendingUp, Lock, CheckCircle, Sparkles, Package,
} from 'lucide-react';


const FEATURES = [
  {
    icon: ShoppingBag,
    title: 'Hirdetések',
    color: 'text-[#7a1f2b]',
    points: [
      'Ingyen feladható apróhirdetések a megengedett kategóriákban',
      'Max 5 kép + videó feltöltése hirdetésenként',
      'Alkuképes ár beállítása, szállítási opciók (GLS, Posta, személyes)',
      'Keresés szűrőkkel: kategória, hely, ár, állapot',
      'Kedvencek lista — mentsd el a neked tetsző hirdetéseket',
      'Hirdetés frissítése naponta egyszer, hogy újra előrébb kerüljön',
    ],
  },
  {
    icon: Gavel,
    title: 'Aukciók',
    color: 'text-[#7a1f2b]',
    points: [
      'Online aukciók licitálással',
      'Az első licit elindítja a visszaszámlálót',
      'Automatikus időhosszabbítás az utolsó percekben',
      'Új ajánlatról értesítés jelenhet meg az oldalon',
      'Minimálajánlat és kikiáltási ár beállítható',
      'Település és átvételi mód minden aukción látszik, távolságra is szűrhetsz',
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
      'Jelentkezés állapota követhető, önéletrajz az állásos beszélgetésben csatolható',
      'Álláskeresői bemutatkozás készségekkel és kezdési idővel',
    ],
  },
  {
    icon: Leaf,
    title: 'Termelők',
    color: 'text-[#7a1f2b]',
    points: [
      'Helyi termelők és kézművesek számára dedikált profil',
      'Termékek kategorizálása (bioélelmiszer, tejtermék, zöldség stb.)',
      'Kosár és rendelés állapotkövetéssel: elküldve, elfogadva, átadva',
      'Készlet, szezon és átvételi idő a profilon',
      'Termelő profil megtekinthető bejelentkezés nélkül',
      'A termelő által megadott elérhetőség a profilon megjelenhet',
    ],
  },
  {
    icon: MessageCircle,
    title: 'Üzenetküldés',
    color: 'text-[#7a1f2b]',
    points: [
      'Üzenetváltás eladóval és vevővel',
      'Új üzenet jelzése az oldalon',
      'Hirdetéshez és vállalkozáshoz kötött beszélgetés',
      'Olvasott visszaigazolás',
      'Kép csak a partnered engedélyével küldhető, egy engedély egy képre szól',
      'Szándék gombok: megnézném, ajánlatot teszek, időpontot javaslok',
    ],
  },
  {
    icon: Store,
    title: 'Vállalkozások',
    color: 'text-[#7a1f2b]',
    points: [
      'Helyi vállalkozók és szakemberek jóváhagyott profilja',
      'Szolgáltatás, referencia, nyitvatartás és weboldal a profilon',
      'Település és kategória szerint kereshető szakember',
      'Egyeztetés üzenetben, értékelés elvégzett munka után',
    ],
  },
  {
    icon: Users,
    title: 'Közösség',
    color: 'text-[#7a1f2b]',
    points: [
      'Ingyen elvihető, csere, keresek és segítségkérés',
      'Elveszett–talált és helyi esemény',
      'Sikeres lezárás egy gombbal: elvitték, megoldódott, megkerült',
      'Ötletfal: mondd el, mit fejlesszünk, és szavazz',
    ],
  },
];

const GUIDE_SECTIONS = [
  {
    title: 'Hogyan adjak fel hirdetést?',
    content: '1. Regisztrálj vagy lépj be. 2. Kattints a "Hirdetés feladása" gombra. 3. Töltsd ki a termék nevét, leírást, árat. 4. Tölts fel képeket (max 5). 5. Adj meg elérhetőséget és szállítási módot. 6. Kattints a "Hirdetés közzététele" gombra, és ellenőrizd a megjelenő hirdetést.',
  },
  {
    title: 'Hogyan működik az aukció?',
    content: 'Az eladó kikiáltási árat és lejárati időt ad meg. A legmagasabb ajánlatot tevő nyeri az aukciót a lejáratkor, és üzenetben egyeztet az eladóval a fizetésről és átvételről.',
  },
  {
    title: 'Mi a rangrendszer?',
    content: 'A rang automatikusan emelkedik a sikeres eladások és értékelések alapján: Újonc → Aktív PiacPro tag (5 eladás + 5 értékelés) → Megbízható PiacPro tag (25 eladás) → Profi PiacPro tag (50 eladás) → Kiemelt PiacPro tag (50 eladás és legalább 90% pozitív értékelés).',
  },
  {
    title: 'Mikor érhető el az AI hirdetéssegítő?',
    content: 'Az AI hirdetéssegítő csak írássegítés: kép és rövid leírás alapján segít szépen megfogalmazni a címet és a leírást, rangtól függő heti kerettel (újoncként egy ingyenes próba jár). Kategóriát és árat nem állít be helyetted. Közzététel előtt mindent átnézhetsz és javíthatsz; az AI javaslata nem kötelező.',
  },
  {
    title: 'Hogyan leszek Termelő?',
    content: 'A Termelők oldalon kattints a "Termelői profil" gombra, és küldj rövid bemutatkozást kérelemként. Az admin elbírálja: jóváhagyás után ugyanazon az oldalon (/producers/apply) töltheted ki a profilod adatait (név, kategóriák, telephely, bemutatkozás), és a "Profil létrehozása" gombbal mentheted. A jóváhagyás önmagában még nem hoz létre profilt; terméket a létrehozott profilodon tudsz feltölteni.',
  },
];

function GuideAccordion({ title, content }: { title: string; content: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="border-b border-[#e3d5bd] last:border-0">
      <h3>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex min-h-[44px] lg:min-h-[34px] w-full items-center justify-between rounded-lg py-3 text-left text-sm text-[#4a4239] hover:text-[#7a1f2b] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
        >
          <span className="font-medium pr-4">{title}</span>
          {open
            ? <ChevronUp className="w-4 h-4 text-[#6b5f52] flex-shrink-0" aria-hidden="true" />
            : <ChevronDown className="w-4 h-4 text-[#6b5f52] flex-shrink-0" aria-hidden="true" />}
        </button>
      </h3>
      {open && (
        <p id={panelId} className="pb-4 text-xs text-[#6b5f52] leading-relaxed">{content}</p>
      )}
    </div>
  );
}

export default function Footer() {
  const { config } = useSiteCustomization();
  const { user } = useAuth();
  const [showGuide, setShowGuide] = useState(false);
  const guideId = useId();
  // Navigációs linkre kattintva az útmutató bezárul (a Link maga navigál).
  const closeGuide = () => setShowGuide(false);

  return (
    <footer className="relative z-10 border-t border-[#e3d5bd] mt-0">

      {/* Guide section toggle banner */}
      <div className="border-b border-[#e3d5bd] bg-[#f7f1e7]">
        <div className="w-full px-4 lg:px-10 xl:px-14 2xl:px-20 py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start sm:items-center gap-2 text-[#5c5145] text-sm min-w-0">
            <ScrollText aria-hidden="true" className="w-4 h-4 text-[#7a1f2b] flex-shrink-0 mt-0.5 sm:mt-0" />
            <span className="leading-snug">Útmutató és funkciók — hogyan használd a PiacPrót?</span>
          </div>
          <button
            type="button"
            onClick={() => setShowGuide(!showGuide)}
            aria-expanded={showGuide}
            aria-controls={guideId}
            className="flex min-h-[44px] lg:min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-[#5c5145] hover:text-[#7a1f2b] transition-colors self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
          >
            {showGuide ? 'Útmutató bezárása' : 'Útmutató megnyitása'}
            {showGuide
              ? <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              : <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* Guide expanded section */}
      {showGuide && (
        <div id={guideId} className="border-b border-[#e3d5bd] bg-[#fffdf8]">
          <div className="w-full px-4 lg:px-10 xl:px-14 2xl:px-20 py-10 space-y-10">

            {/* Feature overview */}
            <div>
              <h2 className="text-base font-bold text-[#211d1a] mb-6 flex items-center gap-2">
                <Zap aria-hidden="true" className="w-5 h-5 text-[#7a1f2b]" />
                A platform funkciói
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {FEATURES.map((f) => (
                  <div key={f.title} className="piac-card rounded-2xl p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 piac-bubble rounded-xl flex items-center justify-center flex-shrink-0">
                        <f.icon aria-hidden="true" className={`w-4 h-4 ${f.color}`} />
                      </div>
                      <h3 className={`font-semibold text-sm ${f.color}`}>{f.title}</h3>
                    </div>
                    <ul className="space-y-1.5">
                      {f.points.map((p) => (
                        <li key={p} className="flex items-start gap-2 text-xs text-[#6b5f52]">
                          <CheckCircle aria-hidden="true" className="w-3 h-3 text-[#5c5145] mt-0.5 flex-shrink-0" />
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
              <h2 className="text-base font-bold text-[#211d1a] mb-2 flex items-center gap-2">
                <TrendingUp aria-hidden="true" className="w-5 h-5 text-[#7a1f2b]" />
                Rangrendszer
              </h2>
              <p className="text-[#6b5f52] text-xs mb-5">A nyilvános rang a sikeres eladások és értékelések alapján számolódik, és mindenhol ugyanaz látszik.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {RANK_LEVELS.map((r) => (
                  <div key={r.level} className={`rounded-2xl p-4 border ${r.bg} ${r.border} space-y-2`}>
                    <div className="flex items-center gap-2">
                      <span className={`text-lg font-bold ${r.color}`}>{r.level}</span>
                      <span className={`text-sm font-semibold ${r.color}`}>{r.title}</span>
                    </div>
                    <p className="text-xs text-[#6b5f52] leading-relaxed">{r.desc}</p>
                    <p className={`text-[10px] font-medium ${r.color} opacity-70`}>{r.req}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* AI feature note */}
            <div className="flex flex-wrap items-start gap-4 piac-card rounded-2xl p-5">
              <div className="w-10 h-10 bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 rounded-xl flex items-center justify-center flex-shrink-0">
                <Sparkles aria-hidden="true" className="w-5 h-5 text-[#7a1f2b]" />
              </div>
              <div className="min-w-0 flex-1 basis-56">
                <h3 className="font-semibold text-[#211d1a] text-sm mb-1">AI-hirdetésasszisztens</h3>
                <p className="text-[#6b5f52] text-xs leading-relaxed">
                  Kép és pár szó alapján segít szépen megfogalmazni a címet és a leírást, rangtól függő heti kerettel. Kategóriát és árat te állítasz be.
                </p>
              </div>
              <div className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 rounded-xl">
                <Lock aria-hidden="true" className="w-3.5 h-3.5 text-[#7a1f2b]" />
                <span className="text-[#7a1f2b] text-xs font-medium">Rangtól</span>
              </div>
            </div>

            {/* FAQ */}
            <div>
              <h2 className="text-base font-bold text-[#211d1a] mb-4 flex items-center gap-2">
                <Package aria-hidden="true" className="w-5 h-5 text-[#7a1f2b]" />
                Gyakran ismételt kérdések
              </h2>
              <div className="piac-card rounded-2xl px-5">
                {GUIDE_SECTIONS.map((s) => (
                  <GuideAccordion key={s.title} title={s.title} content={s.content} />
                ))}
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Main footer */}
      <div className="w-full px-3 sm:px-4 lg:px-10 xl:px-14 2xl:px-20 py-8 sm:py-10 lg:py-7">
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 lg:gap-8 mb-8 lg:mb-5">
          {/* Brand */}
          <div className="col-span-2 sm:col-span-1">
            <Link to="/" onClick={closeGuide} aria-label="PiacPro főoldal" className="mb-3 inline-block rounded-xl hover:opacity-80 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
              <PiacLogo alt="" loading="lazy" className="h-14 w-auto max-w-[170px] object-contain" />
            </Link>
            <PiacEditable editKey="footer.tagline" as="p" className="text-[#6b5f52] text-sm leading-relaxed">
              {config.footer.tagline}
            </PiacEditable>
            <p className="mt-3 text-xs leading-relaxed text-[#6b5f52]">{PIACPRO_FEELING_LINE}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[
                { icon: Star, text: 'Értékelések' },
                { icon: Award, text: 'Rangok' },
                { icon: Shield, text: 'Moderálás' },
              ].map(({ icon: Icon, text }) => (
                <span key={text} className="flex items-center gap-1 text-[10px] text-[#5c5145] bg-[#f3e7cf] px-2 py-1 rounded-lg">
                  <Icon aria-hidden="true" className="w-2.5 h-2.5 text-[#7a1f2b]" />{text}
                </span>
              ))}
            </div>
          </div>

          {/* Platform */}
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-widest text-[#5c5145] mb-3">Platform</h2>
            <ul className="space-y-2">
              {[
                { label: 'Hirdetések', path: '/search', icon: Search },
                { label: 'Aukciók', path: '/auctions', icon: Gavel },
                { label: 'Állások', path: '/jobs', icon: Briefcase },
                { label: 'Termelők', path: '/producers', icon: Leaf },
                { label: 'Helyi vállalkozások', path: '/helyi-vallalkozasok', icon: Store },
                { label: 'Üzenetek', path: '/messages', icon: MessageCircle },
                { label: 'Hirdetés feladása', path: '/create', icon: PlusCircle },
                user ? { label: 'Profilom', path: '/profile', icon: Users } : { label: 'Regisztráció', path: '/register', icon: Users },
              ].map((item) => (
                <li key={item.path}>
                  <Link to={item.path} onClick={closeGuide}
                    className="flex min-h-[44px] lg:min-h-[34px] w-full items-center gap-1.5 rounded-lg text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                    <item.icon className="w-3.5 h-3.5 shrink-0 text-[#6b5f52]" aria-hidden="true" />
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal & Info */}
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-widest text-[#5c5145] mb-3">Információ</h2>
            <ul className="space-y-2">
              <li>
                <Link to="/rules" onClick={closeGuide}
                  className="flex min-h-[44px] lg:min-h-[34px] w-full items-center gap-1.5 rounded-lg text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                  <ScrollText className="w-3.5 h-3.5" aria-hidden="true" />Felhasználási szabályzat
                </Link>
              </li>
              <li>
                <Link to="/adatvedelem" onClick={closeGuide}
                  className="flex min-h-[44px] lg:min-h-[34px] w-full items-center gap-1.5 rounded-lg text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                  <Shield className="w-3.5 h-3.5" aria-hidden="true" />Adatvédelem
                </Link>
              </li>
              <li>
                <Link to="/hogyan-mukodik" onClick={closeGuide}
                  className="flex min-h-[44px] lg:min-h-[34px] w-full items-center gap-1.5 rounded-lg text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                  <ScrollText className="w-3.5 h-3.5" aria-hidden="true" />Hogyan működik?
                </Link>
              </li>
              <li>
                <Link to="/biztonsag" onClick={closeGuide}
                  className="flex min-h-[44px] lg:min-h-[34px] w-full items-center gap-1.5 rounded-lg text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                  <Shield className="w-3.5 h-3.5" aria-hidden="true" />Biztonsági tippek
                </Link>
              </li>
              <li>
                <Link to="/otletfal" onClick={closeGuide}
                  className="flex min-h-[44px] lg:min-h-[34px] w-full items-center gap-1.5 rounded-lg text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                  <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />Ötletfal
                </Link>
              </li>
              <li>
                <button type="button" onClick={() => setShowGuide(true)} aria-expanded={showGuide} aria-controls={guideId}
                  className="flex min-h-[44px] lg:min-h-[34px] w-full items-center gap-1.5 rounded-lg text-left text-[#4a4239] hover:text-[#7a1f2b] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                  <ScrollText className="w-3.5 h-3.5" aria-hidden="true" />Használati útmutató
                </button>
              </li>
            </ul>

            {/* Rank mini overview */}
            <div className="mt-4">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#5c5145] mb-2">Rangok</p>
              <div className="space-y-1">
                {RANK_LEVELS.map((r) => (
                  <div key={r.level} className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold w-4 text-center ${r.color}`}>{r.level}</span>
                    <span className={`text-xs ${r.color}`}>{r.title}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Contact */}
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-widest text-[#5c5145] mb-3">Kapcsolat</h2>
            <ul className="space-y-2.5">
              <li>
                <p className="text-sm text-[#5c5145] leading-relaxed">
                  <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('piacpro:open-feedback'))} className="mb-2 flex min-h-[44px] lg:min-h-[34px] items-center gap-2 rounded-xl bg-[#7a1f2b] px-4 py-2 font-bold text-white">Hiba vagy ötlet?</button> Kérdés, panasz vagy bejelentés esetén írj az <a href="mailto:info@piacpro.hu" className="font-semibold text-[#7a1f2b] underline underline-offset-2">info@piacpro.hu</a> címre, vagy használd ezt a gombot, illetve az Ötletfalat. Írd le röviden, miről van szó, hirdetésnél add meg a címét vagy linkjét is.
                </p>
              </li>
              <li className="pt-1">
                <p className="text-xs font-semibold uppercase tracking-widest text-[#5c5145] mb-2">Közösségi oldalunk</p>
                <TikTokProfileLink variant="compact" />
              </li>
              <li className="pt-1">
                <p className="text-xs font-semibold uppercase tracking-widest text-[#5c5145] mb-2">Facebook csoportok</p>
                <ul className="space-y-1.5">
                  <li>
                    <a href="https://www.facebook.com/groups/391889140975247" target="_blank" rel="noopener noreferrer"
                      className="flex min-h-[44px] lg:min-h-[34px] items-center gap-1.5 rounded-lg text-[#5c5145] hover:text-[#7a1f2b] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                      <Users className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
                      <span>Esztergom és környéke adok-veszek<span className="sr-only"> (új lapon nyílik)</span></span>
                    </a>
                  </li>
                  <li>
                    <a href="https://www.facebook.com/groups/175432696584567" target="_blank" rel="noopener noreferrer"
                      className="flex min-h-[44px] lg:min-h-[34px] items-center gap-1.5 rounded-lg text-[#5c5145] hover:text-[#7a1f2b] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                      <Users className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
                      <span>Állás hirdetés (Komárom-Esztergom)<span className="sr-only"> (új lapon nyílik)</span></span>
                    </a>
                  </li>
                </ul>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-[#e3d5bd] pt-6 lg:pt-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-[#5c5145] text-xs">{`© ${new Date().getFullYear()} PiacPro. Minden jog fenntartva.`}</p>
          <p className="text-[#5c5145] text-xs flex items-center gap-1">
            Készült{' '}<Heart className="w-3 h-3 text-[#7a1f2b]" aria-hidden="true" />{' '}Magyarországon
          </p>
        </div>
      </div>
    </footer>
  );
}
