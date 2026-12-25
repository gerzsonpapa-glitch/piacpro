/** Képes útmutató és kereshető GYIK tartalma egyetlen forrásból. */
export type GuideTopic = 'hirdetes' | 'aukcio' | 'allas' | 'termelo' | 'vallalkozas' | 'kozosseg';
export interface GuideStep { title: string; text: string; }
export const GUIDE_TOPICS: { id: GuideTopic; title: string; intro: string; cta: string; path: string; steps: GuideStep[] }[] = [
  { id: 'hirdetes', title: 'Hirdetés feladása és vásárlás', intro: 'Fotó, ár, üzenet, személyes átvétel. Pénz nem megy át a PiacPrón.', cta: 'Hirdetés feladása', path: '/create', steps: [
    { title: 'Fotózz világosban', text: 'Tölts fel valódi fotót a tárgyról, hibával együtt. A borítókép legyen az első.' },
    { title: 'Add meg az árat és a települést', text: 'Válaszd ki a típust és kategóriát. Csak a típushoz tartozó mezőket kell kitöltened.' },
    { title: 'Beszéljetek üzenetben', text: 'A vevő szándék gombbal is írhat: megnézné, árajánlatot tesz vagy időpontot javasol.' },
    { title: 'Vedd át személyesen', text: 'Nyilvános helyen találkozzatok, nézd meg a terméket, és csak utána fizess.' },
    { title: 'Zárjátok le és értékeljetek', text: 'Eladás után jelöld eladottnak. Az értékelés és a rang bizalmat épít.' },
  ]},
  { id: 'allas', title: 'Állás és álláskeresés', intro: 'Munkaadó és munkavállaló közvetlenül, kereshető kategóriákkal.', cta: 'Állások megnyitása', path: '/jobs', steps: [
    { title: 'Válaszd ki a munkakört', text: '121 álláskategóriából választhatsz, például targoncavezető vagy raktáros.' },
    { title: 'Írd le őszintén a feltételeket', text: 'Bér vagy bérsáv nem kötelező, de bizalmat épít. Add meg a műszakot, munkaidőt és települést.' },
    { title: 'Jelentkezz üzenetben önéletrajzzal', text: 'Önéletrajz csak állásos beszélgetésben csatolható, nem nyilvános.' },
    { title: 'Kövesd az állapotot', text: 'Látszik, ha a jelentkezést megnézték, válaszoltak, elfogadták vagy nem választottak.' },
    { title: 'Siker után értékelj', text: 'Az elfogadott jelentkező értékelése számít. A hirdetés több ember felvételekor is maradhat.' },
  ]},
  { id: 'termelo', title: 'Termelő és rendelés', intro: 'Helyi termelő profilja, termékei, kosár és személyes átadás.', cta: 'Termelők megnyitása', path: '/producers', steps: [
    { title: 'Kérj termelői jogot', text: 'A profil jóváhagyás után jelenik meg, hogy valódi termelők legyenek az oldalon.' },
    { title: 'Töltsd fel a termékeket', text: 'Ár, készlet, szezon és átvételi idő is megadható, például „tojás pénteken”.' },
    { title: 'A vevő kosárból rendel', text: 'A rendelés üzenetben érkezik. Elfogadáskor a készlet csökken.' },
    { title: 'Adjátok át személyesen', text: 'Állapot látszik mindkét oldalon: elküldve, elfogadva, átadva.' },
    { title: 'Oszd meg a profilodat', text: 'Megosztás és QR kód segít, hogy saját vevőid is megtaláljanak.' },
  ]},
  { id: 'aukcio', title: 'Aukció és licitálás', intro: 'Település és átvételi mód előre látszik, hogy csak arra licitálj, amit át is tudsz venni.', cta: 'Aukciók megnyitása', path: '/auctions', steps: [
    { title: 'Nézd meg, hol van a termék', text: 'Minden aukción látszik a település és az átvételi mód: személyes átvétel, posta, futár vagy csomagautomata.' },
    { title: 'Szűrj távolságra és átvételre', text: 'Település, távolság és átvételi mód szerint is szűrhetsz, így nem licitálsz véletlenül távoli, csak személyesen átvehető termékre.' },
    { title: 'Licitálj', text: 'Az első licit indítja a visszaszámlálást. Maximumot is megadhatsz, a rendszer csak a vezetéshez szükséges lépést teszi meg.' },
    { title: 'Figyeld a lezárást', text: 'Utolsó percekben érkező licit hosszabbíthatja a határidőt. A lezárult aukciók külön fülön látszanak.' },
    { title: 'Egyeztess a nyertessel', text: 'Lezárás után üzenetben egyeztetitek az átadást. A pénz nem megy át a PiacPrón.' },
  ]},
  { id: 'vallalkozas', title: 'Vállalkozás és szakember', intro: 'Helyi szolgáltatók bemutatkozása referenciával, reklám nélkül.', cta: 'Vállalkozások megnyitása', path: '/helyi-vallalkozasok', steps: [
    { title: 'Kérj vállalkozói jogot', text: 'A profil jóváhagyás után jelenik meg, a termelői jogtól külön.' },
    { title: 'Mutasd be a szolgáltatásod', text: 'Szolgáltatás, referencia, nyitvatartás és weboldal is megadható a profilon.' },
    { title: 'Légy megtalálható helyben', text: 'A környékbeliek település és kategória szerint kereshetnek szakembert.' },
    { title: 'Beszéljetek üzenetben', text: 'Az érdeklődő üzenetben kérhet részleteket és egyeztethet veled.' },
    { title: 'Gyűjts értékelést', text: 'Az elvégzett munka utáni értékelés bizalmat épít a következő ügyfélnek.' },
  ]},
  { id: 'kozosseg', title: 'Segítség és csere', intro: 'Ingyen elvihető, csere, keresek és segítség — nem csak adásvétel.', cta: 'Segítség és csere megnyitása', path: '/kozosseg', steps: [
    { title: 'Válaszd ki a típust', text: 'Ingyen elvihető, csere, keresek, segítségkérés, elveszett–talált vagy helyi esemény is feladható.' },
    { title: 'Írd le röviden és őszintén', text: 'Településsel és valódi fotóval könnyebben találnak rád a környékbeliek.' },
    { title: 'Beszéljetek üzenetben', text: 'Átvételt és időpontot üzenetben egyeztetitek, személyesen.' },
    { title: 'Zárd le sikerrel', text: 'Egy gombbal jelezheted: elvitték, elcseréltük, megtaláltam vagy megoldódott.' },
    { title: 'Mondd el az ötleted', text: 'Az Ötletfalon elmondhatod, mit fejlesszünk, és szavazhatsz a jó ötletekre. Ötleted „Új”/„Vizsgáljuk” állapotban csak te látod, „Tervezve” állapotban lesz nyilvános.' },
  ]},
];
export type FaqCategory = 'Hirdetés' | 'Állás' | 'Termelő és vállalkozás' | 'Üzenet és biztonság' | 'Fiók';
export interface FaqItem { category: FaqCategory; q: string; a: string; }
export const FAQ_ITEMS: FaqItem[] = [
  { category: 'Hirdetés', q: 'Hogyan adok fel hirdetést?', a: 'Bejelentkezés után a Hirdetés feladása gombbal. Fotó és rövid leírás kell, a típushoz tartozó mezőket töltöd ki.' },
  { category: 'Hirdetés', q: 'Van online fizetés a PiacPrón?', a: 'Nincs. Átvételt és fizetést üzenetben egyeztetitek. Ismeretlennek ne utalj előre.' },
  { category: 'Hirdetés', q: 'Hogyan működik az aukció és az automatikus licit?', a: 'Megadhatod a maximumodat, a rendszer csak a vezetéshez szükséges lépést teszi meg. A visszaszámlálás az első licittel indul: az első licit határideje az indítástól számított választott időtartam (1, 6, 24, 48 vagy 72 óra), és a lezárás az első licittől számított ugyanennyi idő. Utolsó 2 percben érkező licit a határidőt 2 perccel hosszabbítja, legfeljebb 30 alkalommal.' },
  { category: 'Hirdetés', q: 'Mi történik az elkelt hirdetéssel?', a: 'Elkelt jelöléssel 24 óráig látszik, utána a profilod Piszkozatok részéből újra közzéteheted.' },
  { category: 'Hirdetés', q: 'Hogyan zárok le közösségi hirdetést?', a: 'A saját hirdetéseden egy gombbal: Elvitték, Elcseréltük, Megtaláltam, Megoldódott, Megkerült vagy Lezajlott. A siker 24 óráig látszik.' },
  { category: 'Hirdetés', q: 'Hogyan működik a helyi esemény és az Ott leszek?', a: 'Eseménynél kezdési időt és helyszínt adsz meg. Mások az Ott leszek gombbal jelezhetnek, a résztvevők száma látszik, a nevük nem.' },
  { category: 'Hirdetés', q: 'Mit jelent a sürgős segítség jelölés?', a: 'Segítségkérésnél kérheted, moderátor hagyja jóvá, hetente legfeljebb egyszer. Így nem lehet vele visszaélni.' },
  { category: 'Állás', q: 'Hogyan jelentkezem állásra önéletrajzzal?', a: 'Az állás oldalán üzenetet indítasz, és az állásos beszélgetésben csatolhatod az önéletrajzodat PDF, DOC vagy DOCX formátumban.' },
  { category: 'Állás', q: 'Kötelező bért írni az álláshirdetésbe?', a: 'Nem kötelező, de ajánlott: bér vagy bérsáv megadása bizalmat épít és több jelentkezőt hozhat.' },
  { category: 'Állás', q: 'Eltűnik az álláshirdetés egy ember felvétele után?', a: 'Nem. Több embert is fel lehet venni, a hirdetést a munkaadó zárja le, amikor betelt.' },
  { category: 'Termelő és vállalkozás', q: 'Mi a különbség termelő és vállalkozás között?', a: 'Termelő terméket készít vagy termel, kosárral és rendeléssel. Vállalkozás szolgáltatást ad, referenciával, nyitvatartással és weboldallal.' },
  { category: 'Termelő és vállalkozás', q: 'Hogyan lesz termelői vagy vállalkozói profilom?', a: 'Jogot igényelsz az oldalon, jóváhagyás után készítheted el a profilt. Ez a bizalom miatt van.' },
  { category: 'Termelő és vállalkozás', q: 'Hogyan rendelek termelőtől?', a: 'Kosárba teszed a terméket és elküldöd a rendelést. A termelő elfogadja, átadás személyesen történik.' },
  { category: 'Üzenet és biztonság', q: 'Küldhetek képet üzenetben?', a: 'Csak a partnered engedélyével. Előbb fotóküldési kérést küldesz, egy engedély egy képre szól.' },
  { category: 'Üzenet és biztonság', q: 'Mit tegyek gyanús hirdetésnél?', a: 'Ne utalj előre, ne kattints külső linkre, és használd a Jelentés gombot. Részletek a Biztonsági tippek oldalon.' },
  { category: 'Üzenet és biztonság', q: 'Hol találom az üzeneteimet?', a: 'A fejléc Üzenetek pontjában és a lebegő üzenetpanelben ugyanazok a beszélgetések látszanak.' },
  { category: 'Fiók', q: 'Be tudok lépni Google fiókkal?', a: 'Igen, ha választod. Jelszavadat sosem látjuk, első belépéskor a szabályzatot és a 18 éves korhatárt nálunk is el kell fogadnod.' },
  { category: 'Fiók', q: 'Facebook alkalmazásban miért nem működik a Google-belépés?', a: 'A Google a Facebook, Messenger és Instagram alkalmazáson belüli böngészőben nem engedi a belépést. Nyisd meg a PiacPrót külső böngészőben (Chrome vagy Safari): koppints a jobb felső sarokban a három pontra, és válaszd a Megnyitás böngészőben lehetőséget, vagy másold ki a piacpro.hu/login linket. E-mail címmel az alkalmazáson belül is be tudsz lépni.' },
  { category: 'Fiók', q: 'Nem érkezett meg a regisztrációs e-mail, mit tegyek?', a: 'Nézd meg a spam és Promóciók mappát. A levelet ertesites@piacpro.hu feladóval küldjük.' },
  { category: 'Fiók', q: 'Hogyan törlöm a fiókomat?', a: 'A Profil oldal Adataid és fiókod részében kezdeményezheted az adatletöltést és a fióktörlést.' },
];
export function normalizeGuideSearch(value: string): string {
  return value.toLocaleLowerCase('hu-HU').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}
export function filterFaq(query: string, category: string): FaqItem[] {
  const q = normalizeGuideSearch(query);
  return FAQ_ITEMS.filter((item) => (category === 'Összes' || item.category === category)
    && (!q || normalizeGuideSearch(`${item.category} ${item.q} ${item.a}`).includes(q)));
}
