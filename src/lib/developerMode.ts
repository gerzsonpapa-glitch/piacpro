/**
 * Fejlesztői mód — a PiacPro tényleges funkcióinak regisztere.
 *
 * Csak olyan útvonal szerepelhet itt, amelyet az App.tsx valóban
 * kiszolgál (lásd src/lib/routes.ts APP_ROUTES és a paraméteres
 * minták). A rejtett modulok (adomány, fórum, bolt, PiacAI oldal,
 * védelem, ajánlat, felfedezés) külön, letiltott listában vannak:
 * a panel nem ígérheti élőnek őket, csak az átirányításuk célját
 * mutatja. A test-core ezt a regisztert a routes.ts-szel veti össze.
 */

export type DevFunctionStatus =
  | 'live-public' // vendégként is megnyitható
  | 'live-auth' // bejelentkezés kell hozzá
  | 'live-limited' // él, de feltételhez kötött (pl. AI-jog, regisztráció után)
  | 'live-admin' // csak admin / fejlesztői fiók
  | 'hidden'; // rejtett modul, átirányít

export interface DevFunctionItem {
  id: string;
  group: string;
  label: string;
  desc: string;
  /** Belső útvonal (query-vel együtt, ha a funkció paraméterrel érhető el). */
  path: string;
  status: DevFunctionStatus;
  /** Kézi ellenőrzési pont szövege (a pipa állapota böngészőben tárolódik). */
  check: string;
}

export const DEV_STATUS_LABEL: Record<DevFunctionStatus, string> = {
  'live-public': 'Élő · nyilvános',
  'live-auth': 'Élő · belépés kell',
  'live-limited': 'Élő · feltétellel',
  'live-admin': 'Élő · admin',
  hidden: 'Rejtve · átirányít',
};

export const DEV_FUNCTIONS: DevFunctionItem[] = [
  // ── Piac ────────────────────────────────────────────────────────────────
  { id: 'search', group: 'Piac', label: 'Hirdetések keresése', desc: 'Szűrés kategóriára, árra, településre; mentett keresés és árfigyelés', path: '/search', status: 'live-public', check: 'Hirdetéslista, szűrés és részletoldal tesztelve' },
  { id: 'community', group: 'Piac', label: 'Közösségi hirdetések', desc: 'Ingyen elvihető, csere, keresem, elveszett–talált, esemény', path: '/search?type=community', status: 'live-public', check: 'Közösségi típusok listája és árfelirata tesztelve' },
  { id: 'distance-map', group: 'Piac', label: 'Távolság- és térképkeresés', desc: 'Település + 5/10/25/50 km sugár, térképnézet', path: '/search?view=map', status: 'live-public', check: 'Közelben keresés és térkép tesztelve' },
  { id: 'create', group: 'Piac', label: 'Hirdetés feladása', desc: 'Kézi kitöltés, képfeltöltés, pontos hibaüzenet közzétételkor', path: '/create', status: 'live-auth', check: 'Közzététel pontos hibaüzenettel tesztelve' },
  { id: 'create-ai', group: 'Piac', label: 'AI írássegítés', desc: 'Kép + rövid leírás, csak a cím és leírás megfogalmazásában segít', path: '/create?mode=ai', status: 'live-limited', check: 'AI írássegítés képpel tesztelve (rangtól függő heti keret)' },
  { id: 'favorites', group: 'Piac', label: 'Kedvencek', desc: 'Mentett hirdetések egy helyen', path: '/favorites', status: 'live-auth', check: 'Kedvenc mentése és listája tesztelve' },
  { id: 'auctions', group: 'Piac', label: 'Aukciók', desc: 'Aktív licitek, licitálás, lezárult aukciók', path: '/auctions', status: 'live-public', check: 'Aukciólista, részletek és licit tesztelve' },
  { id: 'create-auction', group: 'Piac', label: 'Aukció indítása', desc: 'Kikiáltási ár, licitlépcső, zárási idő', path: '/create-auction', status: 'live-auth', check: 'Aukció létrehozása tesztelve' },

  // ── Munka és helyi szereplők ────────────────────────────────────────────
  { id: 'jobs', group: 'Munka és helyi szereplők', label: 'Álláshirdetések', desc: 'Állások böngészése, részletek, jelentkezés', path: '/jobs', status: 'live-public', check: 'Állások lista és részletek tesztelve' },
  { id: 'create-job', group: 'Munka és helyi szereplők', label: 'Álláshirdetés feladása', desc: 'Munkáltatói hirdetés jóváhagyással', path: '/jobs?create=1', status: 'live-auth', check: 'Álláshirdetés feladása tesztelve' },
  { id: 'create-seeker', group: 'Munka és helyi szereplők', label: 'Munkakereső hirdetés', desc: 'Álláskereső profil és hirdetés', path: '/jobs?create=seeker', status: 'live-auth', check: 'Munkakereső hirdetés feladása tesztelve' },
  { id: 'producers', group: 'Munka és helyi szereplők', label: 'Termelők', desc: 'Helyi termelők listája és profiljai', path: '/producers', status: 'live-public', check: 'Termelők lista és profil tesztelve' },
  { id: 'producers-apply', group: 'Munka és helyi szereplők', label: 'Termelői jelentkezés', desc: 'Jelentkezés, admin jóváhagyás után termelői profil', path: '/producers/apply', status: 'live-auth', check: 'Termelői jelentkezés és jóváhagyás tesztelve' },
  { id: 'business-hub', group: 'Munka és helyi szereplők', label: 'Üzleti központ', desc: 'Választó: vállalkozások, termelő, szolgáltató', path: '/uzleti', status: 'live-public', check: 'Üzleti központ mindhárom ága tesztelve' },
  { id: 'local-businesses', group: 'Munka és helyi szereplők', label: 'Helyi vállalkozások', desc: 'Szolgáltatók listája és profiljai', path: '/helyi-vallalkozasok', status: 'live-public', check: 'Vállalkozások lista és profil tesztelve' },
  { id: 'business-register', group: 'Munka és helyi szereplők', label: 'Vállalkozás regisztráció', desc: 'Új helyi vállalkozás felvétele', path: '/vallalkozas-regisztracio', status: 'live-auth', check: 'Vállalkozás regisztráció tesztelve' },
  { id: 'my-business', group: 'Munka és helyi szereplők', label: 'Vállalkozásom', desc: 'Saját vállalkozói profil szerkesztése', path: '/vallalkozasom', status: 'live-auth', check: 'Saját vállalkozás szerkesztése tesztelve' },

  // ── Közösség és fiók ────────────────────────────────────────────────────
  { id: 'messages', group: 'Közösség és fiók', label: 'Üzenetek', desc: 'Beszélgetések eladókkal és munkáltatókkal', path: '/messages', status: 'live-auth', check: 'Üzenetek bejelentkezve tesztelve' },
  { id: 'notifications', group: 'Közösség és fiók', label: 'Értesítések', desc: 'Üzenet-, aukció- és figyelési értesítések egy helyen', path: '/notifications', status: 'live-auth', check: 'Értesítések oldal hibaállapota és vendég CTA tesztelve' },
  { id: 'settings', group: 'Közösség és fiók', label: 'Beállítások', desc: 'Eszköz- és értesítési beállítások', path: '/settings', status: 'live-auth', check: 'Beállítások mentése tesztelve' },
  { id: 'idea-wall', group: 'Közösség és fiók', label: 'Ötletfal', desc: 'Ötletek, hibajelentések, visszajelzések', path: '/otletfal', status: 'live-public', check: 'Ötletfal navigáció és beküldés tesztelve' },
  { id: 'how-it-works', group: 'Közösség és fiók', label: 'Hogyan működik', desc: 'Útmutató új felhasználóknak', path: '/hogyan-mukodik', status: 'live-public', check: 'Útmutató csak valós funkciót ígér' },
  { id: 'safety', group: 'Közösség és fiók', label: 'Biztonsági tippek', desc: 'Csalásmegelőzés és biztonságos átvétel', path: '/biztonsag', status: 'live-public', check: 'Biztonsági tippek és jelentés útja tesztelve' },
  { id: 'profile-rank', group: 'Közösség és fiók', label: 'Profil és rangrendszer', desc: 'Újonc → Kiemelt PiacPro tag, eladás + értékelés alapján', path: '/profile', status: 'live-auth', check: 'Profil, üzenet, hirdetés és lábléc ugyanazt a rangot mutatja' },
  { id: 'login', group: 'Közösség és fiók', label: 'Bejelentkezés', desc: 'E-mail + jelszó, tiltott fiók jelzése', path: '/login', status: 'live-public', check: 'Bejelentkezés és hibás jelszó üzenete tesztelve' },
  { id: 'register', group: 'Közösség és fiók', label: 'Regisztráció', desc: 'Új fiók, megerősítő e-mail', path: '/register', status: 'live-public', check: 'Regisztráció és megerősítés tesztelve' },
  { id: 'onboarding', group: 'Közösség és fiók', label: 'Első lépések (onboarding)', desc: 'Regisztráció utáni bevezető', path: '/onboarding', status: 'live-limited', check: 'Onboarding regisztráció után tesztelve' },
  { id: 'reset-password', group: 'Közösség és fiók', label: 'Jelszó-visszaállítás', desc: 'Elfelejtett jelszó e-mailes linkkel', path: '/reset-password', status: 'live-public', check: 'Jelszó-visszaállítás tesztelve' },

  // ── Admin és moderálás ──────────────────────────────────────────────────
  { id: 'admin', group: 'Admin és moderálás', label: 'Admin áttekintés', desc: 'Felhasználók, tartalom, statisztika', path: '/admin', status: 'live-admin', check: 'Admin panel bejelentkezve tesztelve, vendégként zárva' },
  { id: 'admin-reports', group: 'Admin és moderálás', label: 'Bejelentések kezelése', desc: 'Függő jelentések, csalásfigyelő', path: '/admin?tab=reports', status: 'live-admin', check: 'Bejelentés kezelése tesztelve' },
  { id: 'admin-feedback', group: 'Admin és moderálás', label: 'Visszajelzések / Ötletfal admin', desc: 'Ötletek, hibajelentések, automatikus hibák', path: '/admin?tab=feedback', status: 'live-admin', check: 'Visszajelzések státuszváltása tesztelve' },
  { id: 'admin-producers', group: 'Admin és moderálás', label: 'Termelői kérelmek', desc: 'Jelentkezések jóváhagyása / elutasítása', path: '/admin?tab=producers', status: 'live-admin', check: 'Termelői kérelem elbírálása tesztelve' },
  { id: 'admin-developer', group: 'Admin és moderálás', label: 'Weboldal-szerkesztő', desc: 'Kinézet, szövegek, képek — csak fejlesztői fiókkal', path: '/admin?tab=developer', status: 'live-admin', check: 'Weboldal-szerkesztő mentése tesztelve' },

  // ── Jogi oldalak ────────────────────────────────────────────────────────
  { id: 'rules', group: 'Jogi oldalak', label: 'Szabályzat', desc: 'Használati szabályok, üzemeltetői adatok', path: '/rules', status: 'live-public', check: 'Szabályzat naprakész, kitöltendő mezők jelölve' },
  { id: 'privacy', group: 'Jogi oldalak', label: 'Adatvédelem', desc: 'Adatkezelési tájékoztató', path: '/adatvedelem', status: 'live-public', check: 'Adatvédelem link és tartalom tesztelve' },
];

/**
 * Rejtett modulok: a felület sehol nem ígérheti őket. A panelben
 * letiltott sorként jelennek meg az átirányítás céljával, hogy
 * fejlesztéskor látszódjon, mi van kikapcsolva és hová fut a régi link.
 */
export const DEV_HIDDEN_MODULES: DevFunctionItem[] = [
  { id: 'hidden-donations', group: 'Rejtett modulok', label: 'Adományok', desc: 'Kikapcsolva — régi link a főoldalra irányít', path: '/', status: 'hidden', check: '' },
  { id: 'hidden-forum', group: 'Rejtett modulok', label: 'Fórum', desc: 'Kikapcsolva — régi link az Ötletfalra irányít', path: '/otletfal', status: 'hidden', check: '' },
  { id: 'hidden-shops', group: 'Rejtett modulok', label: 'Boltok / webshop', desc: 'Kikapcsolva — régi link a helyi vállalkozásokra irányít', path: '/helyi-vallalkozasok', status: 'hidden', check: '' },
  { id: 'hidden-piac-ai', group: 'Rejtett modulok', label: 'PiacAI csevegőoldal', desc: 'Kikapcsolva — az AI csak hirdetésfeladásnál él', path: '/', status: 'hidden', check: '' },
  { id: 'hidden-protection', group: 'Rejtett modulok', label: 'Vásárlóvédelem', desc: 'Kikapcsolva — escrow/védelem nem ígérhető', path: '/', status: 'hidden', check: '' },
  { id: 'hidden-offers', group: 'Rejtett modulok', label: 'Ajánlatok', desc: 'Kikapcsolva — régi link a hirdetésfeladásra irányít', path: '/create', status: 'hidden', check: '' },
  { id: 'hidden-discover', group: 'Rejtett modulok', label: 'Felfedezés', desc: 'Kikapcsolva — régi link a keresésre irányít', path: '/search', status: 'hidden', check: '' },
];

/** Ellenőrzési pontok (csak élő funkciókhoz tartozik pipa). */
export const DEV_CHECK_ITEMS = DEV_FUNCTIONS.filter((f) => f.check.length > 0);

export function devFunctionGroups(): { group: string; items: DevFunctionItem[] }[] {
  const groups: { group: string; items: DevFunctionItem[] }[] = [];
  for (const item of DEV_FUNCTIONS) {
    const existing = groups.find((g) => g.group === item.group);
    if (existing) existing.items.push(item);
    else groups.push({ group: item.group, items: [item] });
  }
  return groups;
}
