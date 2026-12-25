/**
 * Jogi üzemeltetői adatok egyetlen forrása (szabályzat + adatvédelem).
 *
 * Vörös által megadva: név és levelezési cím (2026-12-17), valamint
 * 2026-12-18-án: magánszemély üzemeltető, nyilvános személyes
 * telefonszám nincs; 2026-12-25-től kapcsolati e-mail info@piacpro.hu
 * (ingyenes továbbítással az üzemeltető Gmail-címére), a szabályzat
 * és a tájékoztató 2026-12-20-tól hatályos. Kitalált adat (adószám,
 * telefon, nem valós postafiók) nem kerülhet ide. A szolgáltatók
 * listája ebből a fájlból jelenik meg minden jogi oldalon.
 */
export interface LegalField {
  label: string;
  value: string;
}

export const LEGAL_PENDING_MARKERS = ['[KITÖLTENDŐ', '[MEGERŐSÍTENDŐ'] as const;

export function isLegalPlaceholder(value: string): boolean {
  return LEGAL_PENDING_MARKERS.some((marker) => value.includes(marker));
}

export const LEGAL_EFFECTIVE_DATE = '2026. december 20.';
export const LEGAL_EFFECTIVE_FROM = '2026. december 20-tól';
export const LEGAL_CONTACT_EMAIL = 'info@piacpro.hu';
export const LEGAL_CONTACT_TEXT =
  'Kapcsolati e-mail-címünk: info@piacpro.hu. Nyilvános telefonszámunk nincs. Kapcsolat ezen kívül a weboldalon keresztül is lehetséges: a „Hiba vagy ötlet?” gombbal, az Ötletfalon, vagy postai úton a levelezési címen.';

export const OPERATOR_FIELDS: LegalField[] = [
  { label: 'Üzemeltető neve', value: 'Vörös Gergely' },
  // Csak levelezési címként írjuk ki: székhelyként nincs megerősítve.
  { label: 'Levelezési cím', value: '2517 Kesztölc, Széchenyi István 30' },
  { label: 'Üzemeltető típusa', value: 'Magánszemély' },
  { label: 'E-mail', value: LEGAL_CONTACT_EMAIL },
  {
    label: 'Kapcsolat',
    value: LEGAL_CONTACT_TEXT,
  },
  { label: 'Telefon', value: 'Nyilvános telefonszám nincs; személyes számot nem teszünk közzé.' },
  { label: 'Hatálybalépés', value: LEGAL_EFFECTIVE_DATE },
];

/**
 * Adatvédelmi tájékoztatóban megerősítésre váró szolgáltatói pontok.
 * Szövegük egy helyen él, hogy élesítéskor egy ponton lehessen cserélni.
 */
export const LEGAL_CONFIRMATIONS = {
  aiProvider:
    'OpenAI (AI hirdetéssegítő) — csak akkor használjuk, ha te indítod el: a feltöltött kép és a rövid leírás kerül át hozzá írássegítésre (cím és leírás megfogalmazása). Közzététel előtt mindent átnézhetsz és javíthatsz; enélkül az AI nem kapja meg a hirdetésed adatait.',
  googleProvider:
    'Google (Google-fiókos belépés) — csak akkor használjuk, ha te választod a Google belépést. A jelszavadat sosem látjuk; a Google a nevedet, e-mail-címedet és profilképedet adja át, ha engedélyezed. Első Google belépéskor nálunk is el kell fogadnod a szabályzatot és a 18 éves korhatárt.',
  systemEmailSender:
    'Resend (rendszer-e-mailek) — a jelszó-visszaállításhoz szükséges leveleket a Resend küldi ertesites@piacpro.hu feladóval, a Supabase Auth rendszerén keresztül. Ügyintézéshez írj az info@piacpro.hu kapcsolati címre; a rendszerlevelekre válaszolva nem tudunk ügyet intézni.',
  notificationSender:
    'Értesítési e-mailt és push üzenetet csak külön hozzájárulásoddal küldünk mentett keresésről, árfigyelésről, üzenetről és rendelésről. Hozzájárulásodat bármikor visszavonhatod; reklámot nem küldünk. E-mail küldő: Resend (ertesites@piacpro.hu); push a böngésződ szolgáltatóján (például Apple, Google vagy Mozilla) keresztül érkezik, feliratkozási végpontod és titkosítási kulcsaid kikapcsolásig vagy lejáratig tárolódnak.',
} as const;

/** Hány jogi pont vár még kitöltésre/megerősítésre (üzemeltető + szolgáltatók). */
export function legalPendingCount(): number {
  const operator = OPERATOR_FIELDS.filter((f) => isLegalPlaceholder(f.value)).length;
  const confirmations = Object.values(LEGAL_CONFIRMATIONS).filter(isLegalPlaceholder).length;
  return operator + confirmations;
}

/** Adatfeldolgozók / szolgáltatók egyetlen listában (adatvédelem). */
export const DATA_PROCESSORS: string[] = [
  'Vercel — a weboldal tárhelye és kiszolgálása (hosting). A biztonságos működéshez technikai naplók (például IP-cím, böngészőtípus) keletkezhetnek nála.',
  'Supabase — adatbázis, bejelentkezés, képtárolás és szerveroldali funkciók. A fiók-, hirdetés-, kép- és üzenetadatok itt tárolódnak.',
  'Rackhost — a piacpro.hu domain és a DNS szolgáltatója; felhasználói tartalmat nem tárol.',
  'Forward Email — az info@piacpro.hu kapcsolati címre érkező leveleket továbbítja az üzemeltető Gmail-címére; a kapcsolati címre írt leveleid tartalma és feladói adatai technikailag áthaladnak a szolgáltatón.',
  LEGAL_CONFIRMATIONS.aiProvider,
  'Google Fonts — a betűtípust a Google Fonts szolgáltatásból töltjük be, ezért a böngésződ közvetlenül a Google-től kéri le; az IP-címed technikailag látható számára.',
  LEGAL_CONFIRMATIONS.googleProvider,
  'Nominatim / OpenStreetMap — cím- és településkeresésnél a beírt keresőszót (például település- vagy címrészletet) a böngésződ közvetlenül a Nominatim szolgáltatásnak (OpenStreetMap) küldi el a találatokért; az IP-címed technikailag látható számára. Csak akkor történik ilyen kérés, ha címkeresést használsz. Térképnézetben a térképképeket (csempéket) is az OpenStreetMap szerveréről tölti be a böngésződ, ezért IP-címed és a nézett térképrészlet technikailag látható számára; csak akkor, ha térképnézetet nyitsz.',
  LEGAL_CONFIRMATIONS.systemEmailSender,
  LEGAL_CONFIRMATIONS.notificationSender,
];

/** Megtekintésszám és helymeghatározás — nevesítve, ahogy működik. */
export const VIEW_AND_LOCATION_NOTES: string[] = [
  'Látogatószám mérése: saját, adatvédelem-barát mérést használunk, külső követőkód (például Google Analytics vagy Meta-pixel) nélkül. Csak azt számoljuk, hány böngésző nézte meg az oldalt naponta, és melyik oldalcsoportot (például főoldal, hirdetések, állások) nézték meg. Ehhez a böngésződ helyi tárolójában lévő véletlen anon néző-tokent használjuk; a szerver a tokenből naponta változó lenyomatot (hash) képez és csak azt tárolja, ezért a látogatásaid napok között nem köthetők össze. IP-címet, böngészőtípust, hivatkozó oldalt, keresőszót és teljes oldalcímet ehhez nem tárolunk, reklámcélú profilalkotásra nem használjuk. A napi mérési sorokat legfeljebb 400 napig őrizzük meg. A tokent a böngésződ adatainak törlésével bármikor eltávolíthatod.',
  'Hirdetés-megtekintés számolása: bejelentkezve a fiókod azonosítójával, vendégként egy véletlen, személyes adatot nem tartalmazó böngésző-tokennel (anon néző-token, a böngésződ helyi tárolójában) számoljuk, hogy ugyanaz a hirdetés egy nap csak egyszer számítson. A szerver a tokennek csak a lenyomatát (hash) tárolja, IP-címet ehhez nem tárolunk. A tokent a böngésződ adatainak törlésével bármikor eltávolíthatod.',
  'Helymeghatározás (GPS): csak akkor kérjük, ha te kattintasz a helymeghatározás gombra, és a böngésződben engedélyezed. A koordinátát a legközelebbi település megállapítására és a közeli termelők távolságának számítására használjuk; közeli keresésnél a helyzeted körüli keresési terület határai a lekérdezéssel a Supabase-hez is eljutnak. Pontos helyzetedet a profilodban nem tároljuk, és engedély nélkül sosem kérjük le.',
];

/** Adatmegőrzés érthetően, kitalált határidők nélkül. */
export const DATA_RETENTION: string[] = [
  'Fiókadatok és tartalmak (hirdetések, képek, üzenetek, értékelések): főszabályként a fiókod fennállásáig őrizzük meg.',
  'Lezárt vagy törölt hirdetések: a nyilvános felületről lekerülnek; a visszaélés- és jogvitakezeléshez szükséges adatok csak a szükséges ideig maradhatnak meg.',
  'Jelentések és moderációs adatok: a kivizsgáláshoz és az ismételt visszaélés megelőzéséhez szükséges ideig őrizzük meg.',
  'Technikai naplók: a biztonságos működéshez szükséges ideig, a szolgáltatók (Vercel, Supabase) beállításai szerint keletkeznek és törlődnek.',
  'Látogatószám-mérés napi sorai: legfeljebb 400 napig, utána törlődnek; a token naponta változó lenyomata miatt napok között nem összeköthetők.',
  'Jogszabályi kötelezettség vagy jogvita esetén az érintett adatot csak a kötelezettség, illetve a jogvita rendezéséhez szükséges ideig tároljuk tovább.',
];

/** Fiók- és adattörlés menete. */
export const ACCOUNT_DELETION: string[] = [
  'Adataid letöltését és fiókod törlését a Profil oldal „Adataid és fiókod” részében kezdeményezheted.',
  'Fióktörléskor a profilod és a nyilvános tartalmaid lekerülnek a felületről, és a fiókhoz kötött személyes adatokat töröljük vagy anonimizáljuk.',
  'Amit jogszabályi kötelezettség, folyamatban lévő jogvita vagy visszaélés kivizsgálása miatt meg kell őriznünk, azt csak a szükséges ideig és mértékben tartjuk meg.',
  'Ha a felületen nem tudsz törlést kezdeményezni, jelezd az info@piacpro.hu címen, a „Hiba vagy ötlet?” gombbal vagy postai úton az üzemeltető levelezési címén.',
];
