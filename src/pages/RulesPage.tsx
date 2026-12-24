import { Link, useRouter } from '../lib/router';
import {
  ScrollText, Users, AlertTriangle, Gavel, Mail, Shield,
  CheckCircle, XCircle, ChevronRight,
  Tractor, Hammer, MessageCircle, Star, Trophy,
  BadgeCheck, Megaphone, Lightbulb, Eye, Info
} from 'lucide-react';
import { useSEO, SEO_PAGES } from '../lib/seo';
import { normalizeDisplayText } from '../lib/displayText';
import { OPERATOR_FIELDS, LEGAL_CONFIRMATIONS, LEGAL_EFFECTIVE_FROM, LEGAL_CONTACT_TEXT, DATA_PROCESSORS, DATA_RETENTION, ACCOUNT_DELETION, VIEW_AND_LOCATION_NOTES } from '../lib/legalOperator';

const sections = [
  {
    icon: Users,
    title: 'Regisztráció és fiókhasználat',
    color: 'text-[#7a1f2b]',
    items: [
      'A regisztrációhoz valós és érvényes adatok megadása szükséges.',
      'Egy személy csak egy fiókot hozhat létre. Duplikált fiókok törlésre kerülnek.',
      'Fiókodat nem ruházhatod át másra, és nem adhatod kölcsön.',
      'A jelszavad titkosságáért te felelsz. Illetéktelen hozzáférést azonnal jelezd.',
      'Fiókot csak 18 éves kor felett hozhatsz létre: a regisztrációnál ki kell jelentened, hogy elmúltál 18 éves. 18 év alattiak számára a PiacPro jelenleg nem érhető el, szülői hozzájárulással sem.',
    ],
  },
  {
    icon: Info,
    title: 'A PiacPro szerepe',
    color: 'text-[#7a1f2b]',
    items: [
      'A PiacPro hirdetési felületet biztosít: az adásvétel, csere vagy szolgáltatás szerződése a felhasználók között jön létre, a PiacPro annak nem részese.',
      'A PiacPrón nincs online fizetés: a vételárat és az átvételt a felek egymással egyeztetik, a PiacPro pénzt nem kezel és nem továbbít.',
      'A hirdetések tartalmáért, a termék állapotáért és a megállapodás teljesítéséért a hirdető felel.',
      'A saját értékesítésedre vonatkozó adózási és egyéb jogszabályi kötelezettségek teljesítése a te feladatod.',
    ],
  },
  {
    icon: ScrollText,
    title: 'Hirdetések szabályai',
    color: 'text-[#7a1f2b]',
    items: [
      'Csak valódi, saját tulajdonodban lévő tárgyakat hirdethetsz.',
      'A hirdetés szövege és képei pontosan kell tükrözzék az eladott terméket.',
      'Tilos tiltott, veszélyes, hamisított, vagy illegális termékek hirdetése.',
      'Egy termékhez csak egy aktív hirdetés adható fel.',
      'Eladó hirdetésnél legalább egy fotó, 0 Ft-nál nagyobb ár és kategória kötelező; rejtett díjak nem megengedettek. Ingyenes átadáshoz az „Ingyen elvihető” típust használd (ott az ár 0 Ft, fotó és kategória kötelező).',
      'Csere hirdetésnél fotó és kategória kötelező, az ár csak tájékoztató érték lehet. „Keresem” hirdetésnél a kategória kötelező, a fotó és a keret opcionális.',
      'Segítségkérés/felajánlás, elveszett–talált és helyi esemény hirdetésnél a fotó, az ár (jutalom/belépő) és a kategória opcionális. Eseménynél kezdési időpont kötelező, helyszínként nyilvános eseményhelyet adj meg.',
      'Sürgős segítség jelölés csak moderátori jóváhagyással jelenik meg, felhasználónként hetente legfeljebb egyszer kérhető. Visszaélésnél a jelölés elutasítható.',
      'Elkelt vagy már nem aktuális hirdetésedet jelöld eladottnak, vagy töröld. Közösségi hirdetést az Elvitték, Elcseréltük, Megtaláltam, Megoldódott, Megkerült vagy Lezajlott gombbal zárj le; a siker 24 óráig látszik.',
      'Tilos más hirdetők zavarása, illetve hirdetési spam.',
    ],
  },
  {
    icon: Hammer,
    title: 'Aukciók',
    color: 'text-[#7a1f2b]',
    items: [
      'Aukció indításához legalább egy fotó, kikiáltási ár és kategória kötelező. Időtartam: 1, 6, 24, 48 vagy 72 óra.',
      'A licitáló maximum összeget ad meg. A rendszer csak annyit léptet licitlépcsőnként, amennyi a vezetéshez kell; a maximum másnak nem látszik.',
      'Az árverésen tett ajánlat kötelező érvényű. Visszavonni csak az első, egyedüli licit 60 másodpercen belül lehet; más licitáló belépése után nem.',
      'Az árverés az első licit leadásakor indul el; a visszaszámlálás csak ekkor kezdődik. Utolsó 2 percben érkező licit a határidőt 2 perccel hosszabbítja, legfeljebb 30 alkalommal.',
      'Az eladó opcionális minimálárat adhat meg. Az összeg rejtett; ha a legmagasabb maximum nem éri el, a termék nem kel el.',
      'Licitálók neve nyilvánosan nem látszik, csak kezdőbetű. A nyertest az eladó és az admin láthatja kapcsolatfelvételhez.',
      'A nyertes vállalja az átvételt és a személyes fizetést. Az átadás vagy nem átvétel rögzítése után eladó és nyertes értékelheti egymást.',
      'Hamis ajánlat (saját árverésen való licitálás) szigorúan tilos.',
    ],
  },
  {
    icon: Tractor,
    title: 'Termelők',
    color: 'text-[#7a1f2b]',
    items: [
      'A Termelők modul helyi gazdálkodók, kézművesek számára érhető el.',
      'Termelői profil létrehozásához jóváhagyási folyamat szükséges.',
      'A termelő kezeli saját termékeit, képeit és leírásait.',
      'A vásárlók üzenetben vehetik fel a kapcsolatot a termelővel.',
    ],
  },
  {
    icon: Megaphone,
    title: 'Álláshirdetések és munkakeresők',
    color: 'text-[#7a1f2b]',
    items: [
      'Álláshirdetést bárki feladhat (munkáltató és magánszemély egyaránt).',
      'Álláskereső hirdetés (munkát kereső) szintén feladható.',
      'Az álláshirdetések automatikusan lejárnak a megadott határidőn.',
      'Hamis vagy megtévesztő álláshirdetést jelentés után vizsgálunk, és szükség esetén eltávolítunk.',
      'Tilos diszkriminatív, illetve jogszabályba ütköző feltételeket tartalmazó álláshirdetés.',
    ],
  },
  {
    icon: MessageCircle,
    title: 'Üzenetküldés és chat',
    color: 'text-[#7a1f2b]',
    items: [
      'Üzenetet hirdetéshez, vállalkozáshoz, termelőhöz vagy felhasználóhoz közvetlenül is lehet küldeni.',
      'Az új üzenetek az Üzenetek oldalon és a lebegő üzenetpanelben jelennek meg.',
      'Az olvasott/olvasatlan státusz nyomon követhető.',
      'Zaklatás, sértő üzenetek küldése szigorúan tilos és fiókfelfüggesztéssel jár.',
      'Képet chatben csak a partnered engedélyével küldhetsz: előbb fotóküldési kérést küldesz (pl. cserefelajánláshoz), és a partnered engedélyezi vagy elutasítja. Egy engedély egy képre szól.',
      'Önéletrajzot (PDF, DOC vagy DOCX, legfeljebb 5 MB) csak álláshirdetésnél vagy álláskeresésnél indított beszélgetésben csatolhatsz. Az önéletrajz nem nyilvános: csak a beszélgetés résztvevői érhetik el.',
    ],
  },
  {
    icon: Star,
    title: 'Értékelési és tranzakciós rendszer',
    color: 'text-[#7a1f2b]',
    items: [
      'Sikeres tranzakció lezárása után a vásárló értékelheti az eladót.',
      'Az értékelések 1–5 csillag skálán adhatók, szöveges megjegyzéssel.',
      'Az értékelések nyilvánosak és a felhasználói profilon láthatók.',
      'Hamis értékelés leadása szabálysértés.',
    ],
  },
  {
    icon: Trophy,
    title: 'Rangrendszer és szintek',
    color: 'text-[#7a1f2b]',
    items: [
      'A rangok: Újonc → Aktív PiacPro tag → Megbízható PiacPro tag → Profi PiacPro tag → Kiemelt PiacPro tag.',
      'A rang a sikeres eladások és az értékelések alapján emelkedik; a pontos küszöbök a profilodon láthatók.',
      'A rang tájékoztató jelzés, önmagában nem garantálja egy eladó megbízhatóságát.',
      'A rang manipulálása (pl. fiktív tranzakciók) tiltott és fiókfelfüggesztéssel jár.',
    ],
  },
  {
    icon: BadgeCheck,
    title: 'Biztonságos kereskedelem',
    color: 'text-[#7a1f2b]',
    items: [
      'Javasolt személyes átadás nyilvános helyen.',
      'Előre ne fizess ismeretlen személynek banki átutalással.',
      'A vásárló joga ellenőrizni a terméket átvétel előtt.',
      'Megtévesztő leírás esetén jogod van visszalépni az üzlettől.',
      'Gyanús hirdetést a Jelentés gombbal jelezz nekünk.',
      'Az „Ellenőrzött” jelvényt az adminisztrátor állítja be; a „Jóváhagyott termelő” a termelői kérelem jóváhagyását, a „Megbízható” az aktivitást és értékeléseket jelenti. Egyik sem garancia, a személyes átvételt javasoljuk.',
    ],
  },
  {
    icon: AlertTriangle,
    title: 'Tiltott tevékenységek',
    color: 'text-[#7a1f2b]',
    items: [
      'Csalás, megtévesztés, hamis identitás használata.',
      'Zaklatás, sértő üzenetek küldése más felhasználóknak.',
      'Automatizált eszközök (botok) használata.',
      'Fegyverek, kábítószerek, egyéb tiltott anyagok hirdetése.',
      'Szerzői jogot sértő tartalmak közzététele.',
      'Személyes adatok jogosulatlan gyűjtése vagy megosztása.',
      'Saját árverésen való licitálás.',
    ],
  },
  {
    icon: Gavel,
    title: 'Moderáció és szankciók',
    color: 'text-red-400',
    items: [
      'Szabálysértő tartalmat az adminisztrátorok eltávolíthatnak.',
      'Ismételt szabálysértés esetén a fiók korlátozásra, illetve tiltásra kerül.',
      'Súlyos esetben (pl. csalás) jogszabályi kötelezettség vagy hatósági megkeresés esetén adatot adhatunk át a hatóságnak.',
      'Jogellenes vagy szabálysértő tartalmat a tartalomnál lévő Jelentés gombbal jelezhetsz — add meg a kifogás okát.',
      'A moderációs döntés ellen a „Hiba vagy ötlet?” gombbal, illetve postai úton az üzemeltető címére küldött levélben tehetsz panaszt. Működő ügyfélszolgálati e-mail-címünk jelenleg nincs, ezért e-mailes panaszt nem tudunk fogadni.',
      'Súlyos vagy ismételt szabálysértés esetén a fiók korlátozható vagy megszüntethető.',
    ],
  },
  {
    icon: Mail,
    title: 'Adatvédelem és kapcsolat',
    color: 'text-[#6b5f52]',
    items: [
      'Adataidat bizalmasan kezeljük, harmadik félnek nem adjuk el.',
      'Adataid letöltését és fiókod törlését a Profil oldal „Adataid és fiókod” részében kezdeményezheted.',
      'Kérdést vagy panaszt a „Hiba vagy ötlet?” gombbal, az Ötletfalon vagy postai úton az üzemeltető címén jelezhetsz. Működő ügyfélszolgálati e-mail-címünk jelenleg nincs.',
      'A szabályzat változását ezen az oldalon tesszük közzé.',
    ],
  },
];

const privacySections = [
  { icon: Shield, title: 'Milyen adatokat kezelünk?', color: 'text-[#7a1f2b]', items: [
    'Fiókadatok: e-mail-cím, felhasználónév és a profilodban megadott adatok.',
    'Tartalmak: hirdetések, aukciók, álláshirdetések, vállalkozói és termelői profilok, képek, üzenetek, valamint a „Hiba vagy ötlet?” gombbal küldött visszajelzések.',
    'Használati adatok: bejelentkezések, kedvencek, értékelések, jelentések és technikai naplók a biztonságos működéshez. Technikai hiba esetén automatikus hibajelentés is készülhet a hibaüzenetről és az oldal címéről (lekérdezési paraméterek nélkül), hogy a hibát javítani tudjuk.',
    ...VIEW_AND_LOCATION_NOTES,
  ]},
  { icon: Users, title: 'Miért kezeljük az adatokat?', color: 'text-[#7a1f2b]', items: [
    'A fiók létrehozásához és a PiacPro funkcióinak működtetéséhez.',
    'A felhasználók közötti kapcsolatfelvétel és üzenetváltás biztosításához.',
    'Csalás, spam és visszaélés megelőzéséhez, valamint jelentések kivizsgálásához.',
  ]},
  { icon: Eye, title: 'Mi látható mások számára?', color: 'text-[#7a1f2b]', items: [
    'A nyilvános profilod, hirdetéseid, értékeléseid és rangod más felhasználók számára is látható lehet.',
    'A telefonszámod és kapcsolati e-mail-címed csak akkor oszd meg, ha azt valóban nyilvánossá szeretnéd tenni.',
    'Üzeneteidet csak a beszélgetés résztvevői és szükség esetén a moderátorok láthatják.',
  ]},
  { icon: ScrollText, title: 'Az adatkezelés jogalapja és időtartama', color: 'text-[#7a1f2b]', items: [
    'A fiók és a funkciók működtetéséhez szükséges adatokat a köztünk létrejött megállapodás teljesítése érdekében kezeljük.',
    'A csalás- és visszaélés-megelőzéshez, valamint a jelentések kivizsgálásához fűződő jogos érdekünk alapján is kezelhetünk adatokat.',
    'Ahol hozzájárulást kérünk, azt bármikor visszavonhatod; a visszavonás a korábbi adatkezelés jogszerűségét nem érinti.',
    'Adataidat főszabályként a fiókod fennállásáig őrizzük meg; fióktörlés után csak jogszabályi kötelezettség vagy jogvita esetén, a szükséges ideig tárolunk adatot.',
    ...DATA_RETENTION,
    ...ACCOUNT_DELETION,
  ]},
  { icon: Info, title: 'Adatfeldolgozók és tárhely', color: 'text-[#7a1f2b]', items: [
    'A működéshez az alábbi szolgáltatókat vesszük igénybe; ők az adatokat csak a PiacPro működtetése érdekében kezelhetik.',
    ...DATA_PROCESSORS,
    'Adataidat nem adjuk el, és reklámcélú profilalkotásra nem használjuk.',
  ]},
  { icon: Eye, title: 'Sütik és helyi tárolás', color: 'text-[#7a1f2b]', items: [
    'Saját sütit (cookie) a PiacPro jelenleg nem helyez el. A bejelentkezés és a beállításaid a böngésződ helyi tárolójában (localStorage / sessionStorage) maradnak, ezen az eszközön.',
    'Helyben tárolódik például: a bejelentkezési munkamenet, a mentett kereséseid, a nemrég nézett hirdetések, az értesítési beállításaid, az útmutató állapota, a telepítési emlékeztető elutasítása, a termelői kosár, a megtekintésszám anon néző-tokenje és a legutóbbi technikai hibák helyi naplója. A személyes helyi adatok fiókonként elkülönítve tárolódnak: másik fiókkal bejelentkezve vagy kijelentkezve nem látszanak, és az eszköz push-feliratkozását kijelentkezéskor visszavonjuk.',
    'Hirdetési követőkódot (például Google Analytics vagy Meta-pixel) nem használunk. A látogatószámot saját, adatvédelem-barát méréssel számoljuk: csak napi látogatószámot és oldalcsoportot (például főoldal, hirdetések), IP-cím, keresőszó és teljes oldalcím tárolása nélkül, naponta változó token-lenyomattal.',
    'A böngésződben a tárolt adatokat bármikor törölheted; ekkor újra be kell jelentkezned, és az eszközön mentett keresések, beállítások is elveszhetnek.',
  ]},
  { icon: Megaphone, title: 'Értesítések (e-mail és push)', color: 'text-[#7a1f2b]', items: [
    'Alkalmazáson belüli jelzést (például új üzenetről) csak akkor kapsz, ha az oldal nyitva van; ennek beállításait a Profil oldalon kapcsolhatod ki és be.',
    'E-mail összefoglalót és böngésző-push értesítést csak külön hozzájárulásoddal küldünk. Ha a Profil oldalon e-mail összefoglalót kapcsolsz be, azzal hozzájárulsz ahhoz, hogy a választott gyakorisággal (naponta vagy hetente) értesítést küldjünk a mentett kereséseidről, árfigyeléseidről és üzeneteidről — a bekapcsolás időpontját rögzítjük.',
    'A hozzájárulásodat bármikor visszavonhatod a Profil oldalon; kikapcsolás után nem küldünk e-mail vagy push értesítést. A rendszerüzenetek (például jelszó-visszaállítás) ettől függetlenül érkeznek, mert azok a fiók működéséhez szükségesek.',
    'Push értesítés csak akkor működhet, ha azt külön bekapcsolod, és a böngésződben is engedélyezed; ilyenkor az eszközöd push-feliratkozása (a böngésző által adott végpont és titkosítási kulcsok) tárolódik nálunk, amíg ki nem kapcsolod vagy a feliratkozás le nem jár.',
    LEGAL_CONFIRMATIONS.notificationSender,
  ]},
  { icon: Mail, title: 'Jogaid és kapcsolat', color: 'text-[#7a1f2b]', items: [
    'Kérheted adataidhoz való hozzáférést, azok helyesbítését, törlését vagy kezelésének korlátozását, tiltakozhatsz bizonyos adatkezelések ellen, és kérheted adataid hordozhatóságát.',
    'Kérelmedet a Profil oldal „Adataid és fiókod” részében (letöltés, törlés), a „Hiba vagy ötlet?” gombbal, vagy postai úton az üzemeltető címére küldött levélben jelezheted. Működő ügyfélszolgálati e-mail-címünk jelenleg nincs, ezért e-mailben kérelmet nem tudunk fogadni.',
    'Ha úgy érzed, adataid kezelése jogsértő, panaszt tehetsz a Nemzeti Adatvédelmi és Információszabadság Hatóságnál (NAIH), illetve bírósághoz fordulhatsz.',
    'A tájékoztató változását ezen az oldalon tesszük közzé.',
  ]},
];

// Üzemeltetői adatok és megerősítendő pontok: src/lib/legalOperator.ts
// (egyetlen forrás; kitalált adat nem kerülhet bele).

function renderItem(item: string) {
  // Szóközhiba (dupla szóköz, írásjel előtti szóköz) megjelenítéskor
  // javul; a jogi szöveg tárolt forrása nem változik.
  return normalizeDisplayText(item);
}

export default function RulesPage() {
  const { path } = useRouter();
  useSEO(path === '/adatvedelem' ? SEO_PAGES.privacy : SEO_PAGES.rules);
  const isPrivacy = path === '/adatvedelem';

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      {/* Header */}
      <div className="piac-card rounded-3xl p-8 relative overflow-hidden">
        <div className="absolute -top-20 -right-20 w-60 h-60 bg-[#7a1f2b]/5 rounded-full blur-[80px] pointer-events-none" />
        <div className="relative flex items-start gap-5">
          <div className="w-14 h-14 piac-bubble rounded-2xl flex items-center justify-center flex-shrink-0">
            <ScrollText className="w-7 h-7 text-[#7a1f2b]" aria-hidden="true" />
          </div>
          <div>
            <p className="text-[#7a1f2b] text-xs font-semibold uppercase tracking-widest mb-1">PiacPro</p>
            <h1 className="text-2xl font-bold text-[#211d1a]">{isPrivacy ? 'Adatvédelem' : 'Felhasználási szabályzat'}</h1>
            <p className="text-[#6b5f52] text-sm mt-2 leading-relaxed">
{isPrivacy
                ? 'Ez a tájékoztató összefoglalja, milyen személyes adatokat kezel a PiacPro, milyen célból, és milyen jogaid vannak.'
                : 'A PiacPro reklámmentes magyar közösségi piactér: hirdetések, aukciók, helyi vállalkozások, termelők, állások, üzenetek és ötletfal egy helyen. Kérjük, olvasd el az alábbi szabályokat.'}
            </p>
            <p className="text-[#5c5145] text-xs mt-3">{`Hatályos: ${LEGAL_EFFECTIVE_FROM}`}</p>
          </div>
        </div>
      </div>

      <section aria-labelledby="plain-summary" className="piac-bubble rounded-3xl p-6">
        <h2 id="plain-summary" className="font-semibold text-[#211d1a] mb-3 flex items-center gap-2">
          <Info className="w-4 h-4 text-[#7a1f2b]" aria-hidden="true" /> Röviden, egyszerűen
        </h2>
        <ul className="space-y-2 text-sm text-[#6b5f52] leading-relaxed">
          {(isPrivacy ? [
            'Adataidat nem adjuk el, reklámra nem használjuk.',
            'Google belépésnél a jelszavadat sosem látjuk; csak nevet, e-mailt és profilképet kapunk, ha engedélyezed.',
            'Regisztrációs és jelszó levelet a Resend küld ertesites@piacpro.hu feladóval.',
            'Értesítési e-mailt és push üzenetet csak külön hozzájárulásoddal küldünk; bármikor kikapcsolhatod.',
            'Adataidat a Profil oldalon letöltheted, fiókodat törölheted.',
          ] : [
            'Csak valódi hirdetést tegyél fel, pontos leírással és saját fotóval.',
            'A PiacPrón nincs online fizetés és futárrendelés: az átvétel, a csomag feladása és a fizetés egymás között történik — szállításnál az eladó adja fel maga a csomagot.',
            'Ismeretlennek ne utalj előre, kódot és jelszót senkinek ne adj meg.',
            'Kép chatben csak engedéllyel, önéletrajz csak állásos beszélgetésben küldhető.',
            'Gyanús tartalmat jelents a Jelentés gombbal; ember dönt, nem automatikus törlés.',
          ]).map((line) => <li key={line} className="flex gap-2"><CheckCircle className="w-4 h-4 text-[#7a1f2b] shrink-0 mt-0.5" aria-hidden="true" /><span>{normalizeDisplayText(line)}</span></li>)}
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link to="/biztonsag" className="inline-flex min-h-[44px] items-center px-4 py-2 piac-pill text-sm font-medium rounded-xl">Biztonsági tippek</Link>
          <Link to="/hogyan-mukodik" className="inline-flex min-h-[44px] items-center px-4 py-2 piac-pill text-sm font-medium rounded-xl">Képes útmutató és GYIK</Link>
        </div>
        <p className="mt-3 text-xs text-[#6b5f52]">Ez rövid összefoglaló, a részletes szabályok és adatkezelési pontok alatta olvashatók.</p>
      </section>

      {!isPrivacy && (<>
      {/* Platform modules quick overview */}
      <div className="piac-bubble rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold text-[#211d1a] flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-[#7a1f2b]" aria-hidden="true" />
          Mit találsz a PiacPrón?
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {[
            { icon: ScrollText,  label: 'Hirdetések',        color: 'text-[#7a1f2b]',    bg: 'bg-[#7a1f2b]/8' },
            { icon: Hammer,      label: 'Aukciók',         color: 'text-[#7a1f2b]',   bg: 'bg-[#7a1f2b]/8' },
            { icon: Tractor,     label: 'Termelők',          color: 'text-[#7a1f2b]',    bg: 'bg-[#7a1f2b]/8' },
            { icon: Megaphone,   label: 'Állások',         color: 'text-[#7a1f2b]',     bg: 'bg-[#7a1f2b]/8' },
            { icon: MessageCircle, label: 'Üzenetek',            color: 'text-[#7a1f2b]',    bg: 'bg-[#7a1f2b]/8' },
            { icon: Lightbulb,   label: 'Ötletfal',          color: 'text-[#7a1f2b]',    bg: 'bg-[#7a1f2b]/8' },
          ].map(({ icon: Icon, label, color, bg }) => (
            <div key={label} className={`flex items-center gap-2 px-3 py-2.5 rounded-xl ${bg}`}>
              <Icon className={`w-4 h-4 ${color} flex-shrink-0`} aria-hidden="true" />
              <span className="text-[#211d1a] text-sm">{label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Quick summary */}
      <div className="piac-bubble rounded-3xl p-6">
        <h2 className="font-semibold text-[#211d1a] mb-4 flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-[#7a1f2b]" aria-hidden="true" />
          Rövid összefoglaló
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            { ok: true,  text: 'Valódi termékek és valós hirdetések' },
            { ok: true,  text: 'Pontos és valódi leírások' },
            { ok: true,  text: 'Tisztességes kereskedelem' },
            { ok: true,  text: 'Más felhasználók tisztelete' },
            { ok: true,  text: 'Üzenetváltás a hirdetésen, termelőn vagy vállalkozáson keresztül' },
            { ok: false, text: 'Tiltott termékek hirdetése' },
            { ok: false, text: 'Hamis adatok megadása' },
            { ok: false, text: 'Zaklatás, sértő üzenetek' },
            { ok: false, text: 'Több fiók használata' },
            { ok: false, text: 'Félrevezető hirdetés' },
            { ok: false, text: 'Saját árverésen való licitálás' },
          ].map((item) => (
            <div key={item.text} className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm ${item.ok ? 'bg-[#7a1f2b]/5' : 'bg-red-500/5'}`}>
              {item.ok
                ? <CheckCircle className="w-4 h-4 text-[#7a1f2b] flex-shrink-0" aria-hidden="true" />
                : <XCircle className="w-4 h-4 text-red-400 flex-shrink-0" aria-hidden="true" />}
              <span className={item.ok ? 'text-[#211d1a]' : 'text-[#6b5f52]'}>{item.text}</span>
            </div>
          ))}
        </div>
      </div>

      </>)}
      {/* Sections */}
      <div className="space-y-4">
        <nav aria-label="Tartalomjegyzék" className="piac-card rounded-3xl p-5"><h2 className="font-serif text-xl font-bold mb-3">Tartalomjegyzék</h2><ol className="grid gap-2 sm:grid-cols-2 text-sm">{(isPrivacy ? privacySections : sections).map((section, i)=><li key={section.title}><a className="underline decoration-[#c9a86a] underline-offset-4" href={`#legal-section-${i}`}>{i+1}. {section.title}</a></li>)}</ol></nav>
      {(isPrivacy ? privacySections : sections).map((section, sectionIndex) => (
          <section
            key={section.title}
            aria-labelledby={`legal-section-${sectionIndex}`}
            className="piac-card rounded-2xl overflow-hidden"
          >
            <div className="flex items-center gap-3 px-6 py-4 border-b border-white/5">
              <section.icon className={`w-5 h-5 ${section.color}`} aria-hidden="true" />
              <h2 id={`legal-section-${sectionIndex}`} className="font-semibold text-[#211d1a]">{section.title}</h2>
            </div>
            <ul className="px-6 py-4 space-y-2.5">
              {section.items.map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-sm text-[#6b5f52] leading-relaxed">
                  <ChevronRight className="w-3.5 h-3.5 text-[#5c5145] mt-0.5 flex-shrink-0" aria-hidden="true" />
                  <span>{renderItem(item)}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {/* Üzemeltetői adatok */}
      <section aria-labelledby="operator-heading" className="piac-card rounded-3xl p-6">
        <h2 id="operator-heading" className="font-semibold text-[#211d1a] flex items-center gap-2">
          <Info className="w-5 h-5 text-[#7a1f2b]" aria-hidden="true" />
          Üzemeltetői adatok
        </h2>
        <p className="mt-3 text-sm text-[#6b5f52] leading-relaxed">
          A PiacPrót magánszemély üzemelteti. {normalizeDisplayText(LEGAL_CONTACT_TEXT)}
        </p>
        <dl className="mt-4 space-y-2.5">
          {OPERATOR_FIELDS.map((item) => (
            <div key={item.label} className="flex flex-col gap-0.5 text-sm leading-relaxed sm:flex-row sm:gap-3">
              <dt className="font-medium text-[#211d1a] sm:w-48 sm:flex-shrink-0">{item.label}</dt>
              <dd className="text-[#6b5f52]">{renderItem(item.value)}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-[#6b5f52] leading-relaxed">
          Ez a szabályzat és az adatvédelmi tájékoztató {LEGAL_EFFECTIVE_FROM} hatályos. Ha később ügyfélszolgálati e-mail-cím vagy más
          kapcsolati lehetőség indul, azt ezen az oldalon tüntetjük fel.
        </p>
      </section>

      {/* Footer CTA */}
      <div className="piac-card rounded-3xl p-6 text-center">
        <p className="text-[#6b5f52] text-sm leading-relaxed mb-4">
          {isPrivacy
            ? 'Ha adatvédelmi kérdésed van, jelezd a „Hiba vagy ötlet?” gombbal vagy postai úton az üzemeltető címén.'
            : 'A PiacPro használatával elfogadod a fenti szabályzatot. Kérdést az Ötletfalon vagy a „Hiba vagy ötlet?” gombbal jelezhetsz.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link to="/"
            className="inline-flex min-h-[44px] items-center px-5 py-2.5 piac-pill text-[#211d1a] text-sm font-medium rounded-xl hover:text-[#211d1a] transition-colors">
            Vissza a főoldalra
          </Link>
          <Link to={isPrivacy ? '/rules' : '/adatvedelem'}
            className="inline-flex min-h-[44px] items-center px-5 py-2.5 piac-pill text-[#211d1a] text-sm font-medium rounded-xl hover:text-[#211d1a] transition-colors">
            {isPrivacy ? 'Felhasználási szabályzat' : 'Adatvédelem'}
          </Link>
          <Link to="/otletfal"
            className="inline-flex min-h-[44px] items-center px-5 py-2.5 piac-pill-active text-white text-sm font-medium rounded-xl transition-all hover:scale-[1.02]">
            Ötletfal megnyitása
          </Link>
        </div>
      </div>
    </div>
  );
}
