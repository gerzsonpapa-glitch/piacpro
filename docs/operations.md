# PiacPro — üzemeltetési kézikönyv (operations)

Utolsó frissítés: 2026-12-17. Ez belső dokumentum, nem nyilvános oldal.
A `[KITÖLTENDŐ]` / `[MEGERŐSÍTENDŐ]` jelölések Vörös döntését igénylik —
kitalált adat nem kerülhet a helyükre.

## 1. Szolgáltatások és határidők

| Szolgáltatás | Mire való | Állapot / határidő |
|---|---|---|
| Domain `piacpro.hu` (Rackhost) | Domain + DNS | **2027-05-13-ig érvényes.** Megújítási emlékeztető: legkésőbb 2027-04-13 (30 nappal előtte), második 2027-05-06. Lejáratkor az oldal és az e-mail is elérhetetlenné válhat. |
| Vercel | Frontend tárhely, deploy, `vercel.json` átirányítások/fejlécek | Projekt: [KITÖLTENDŐ: Vercel projekt neve / csapat]. Env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` — Production **és** Preview környezetre is engedélyezve kell lenniük, különben a Preview üresen tölt. |
| Supabase | Postgres, Auth, Storage, Edge Functions (AI, sitemap) | Projekt-ref a `vercel.json` sitemap-átirányításában látható. Csomag: [KITÖLTENDŐ: free/pro]. |
| GitHub | Kód: `gerzsonpapa-glitch/piacpro` | A `main` ágra push = Vercel production deploy. Csak jóváhagyott csomag menjen fel. |
| Support postafiók | Nincs | A `support@piacpro.hu` cím **nem valós postafiók** (2026-12-17-i döntés: átugorva), ezért a Szabályzat/Adatvédelem nem írja ki kapcsolatként; helyette Bejelentés gomb, „Hiba vagy ötlet?” gomb, Ötletfal és postai cím szerepel. Ha később lesz postafiók, tesztelni kell, ki olvassa és milyen gyakran. |
| E-mail / push értesítés | Előkészítve, nem éles | Outbox + küldő váz kész, szolgáltató/titkok/cron nincsenek beállítva, küldés nem történik. Hiányzó/helykitöltő/hibás env esetén a küldő sorfoglalás nélkül no-op. Részletek és élesítési lépések: `docs/notifications.md`. A küldő feladó címe nem azonos a (nem létező) support postafiókkal; azt a kód el is utasítja. |

## 2. Rendszeres ellenőrzések

### Hetente (kb. 15 perc)
- [ ] `https://piacpro.hu` betölt, főoldal + `/search` + egy hirdetés megnyílik.
- [ ] Vercel → Deployments: nincs sikertelen production deploy; Analytics/Logs-ban nincs ismétlődő 5xx.
- [ ] Supabase → Reports/Logs: nincs kiugró hiba; Auth felhasználószám és adatbázisméret a csomaglimit alatt van.
- [ ] Admin felület: új jelentések (`reports`), visszajelzések (`feedback`, köztük az
      `[automatikus hibajelentés]` kezdetűek), termelői kérelmek átnézése.
- [ ] `https://piacpro.hu/sitemap.xml` és `/robots.txt` elérhető, a sitemap nem üres.

### Havonta
- [ ] Domain lejárat ellenőrzése a Rackhost felületen (2027-05-13).
- [ ] Supabase használat: adatbázis-, storage- és bandwidth-fogyasztás a limithez képest;
      Edge Function hívásszám (AI) és becsült költség (lásd 6. pont).
- [ ] Vercel használat és számlázás; GitHub: nyitott biztonsági (Dependabot) jelzések.
- [ ] Teszt-/spam-tartalmak takarítása — csak Vörös jóváhagyásával, tételesen.
- [ ] Mentés ellenőrzése (lásd 3. pont): van-e friss, visszaállítható mentés.

### Negyedévente
- [ ] Visszaállítási próba nem éles környezetben (lásd 3. pont).
- [ ] Jogosultság-audit: admin/super-admin fiókok listája, régi hozzáférések visszavonása.
- [ ] Szabályzat/Adatvédelem átolvasása: a `[KITÖLTENDŐ]` mezők állapota, support postafiók.
- [ ] Függőségek frissítése külön csomagban, typecheck + build + kézi teszt után.

## 3. Mentés és visszaállítás

- A kód mentése a GitHub; minden élesítés commitból történik, így a frontend
  visszaállítása Vercelen egy korábbi deployment „Promote to Production” lépése.
- Adatbázis: a Supabase csomagjától függ a napi mentés / PITR. [KITÖLTENDŐ: csomag
  és mentési beállítás]. Free csomagnál **nincs** automatikus mentés-garancia:
  ilyenkor hetente kézi export kell (`pg_dump` vagy Supabase CLI `db dump`),
  a dumpot nem a repóba, hanem külön, biztonságos helyre téve.
- Storage (képek): külön mentendő; az adatbázis-dump a fájlokat nem tartalmazza.
- Edge Function titkok (AI kulcs stb.): értéküket ide **nem** írjuk; csak azt,
  hol vannak beállítva (Supabase → Edge Functions → Secrets): [KITÖLTENDŐ: kulcsnevek listája].
- Visszaállítási sorrend incidensnél: 1) frontend rollback Vercelen,
  2) adatbázis-visszaállítás a legutóbbi jó mentésből, 3) Storage ellenőrzése,
  4) smoke teszt (főoldal, keresés, bejelentkezés, hirdetésfeladás tesztfiókkal),
  5) felhasználói tájékoztatás, ha adatvesztés történt.
- Migrációk: `supabase/migrations/` fájljai sorrendben futnak; éles futtatás
  előtt mindig legyen friss mentés, és a migráció legyen újrafuttatható
  (`if not exists` / `drop policy if exists` minta).

## 4. Deploy-ellenőrzőlista (minden élesítés előtt)

- [ ] `npm run typecheck` és `npm run build` hibátlan.
- [ ] Vörös jóváhagyta a csomagot (egy jóváhagyás = egy csomag).
- [ ] Mobil + PC nézet bejelentkezve és vendégként is átnézve a módosított oldalakon.
- [ ] Nincs rejtett modulra utaló ígéret (fórum, adomány, webshop/bolt,
      vásárlóvédelem/escrow) a felületen, a Szabályzatban és a sitemapben.
- [ ] Új Supabase migráció esetén: mentés kész, RLS-policyk átnézve
      (vendég nem érhet el admint, nem hozhat létre más nevében tartalmat).
- [ ] Deploy után: főoldal, `/search`, `/auctions`, `/jobs`, `/producers`,
      `/otletfal`, `/rules`, `/adatvedelem` betölt; konzolban nincs piros hiba.

## 5. Moderáció

- Bejelentések és visszajelzések az admin felületen; cél: 48 órán belüli első reakció.
  [KITÖLTENDŐ: ki moderál, helyettesítés szabadság alatt].
- Egyértelmű spam/csalás/tiltott termék: eltávolítás. Bizonytalan tartalom: marad,
  amíg nincs egyértelmű ok — átnézés nélküli tömeges törlés nincs.
- Ismételt szabálysértés: korlátozás/tiltás a Szabályzat szerint; súlyos esetben
  (csalás) az adatok hatóságnak adhatók át.
- A moderációs döntés ellen a felhasználó a „Hiba vagy ötlet?” gombbal vagy
  postai úton tehet panaszt (ügyfélszolgálati e-mail jelenleg nincs).
- Az automatikus klienshibák (`[automatikus hibajelentés]`) nem moderációs ügyek:
  fejlesztési hibaként kezelendők, javítás után `done` státuszra állíthatók.

## 6. Költségek és AI-limitek

- A PiacPro reklámmentes; a működési költség (domain, Vercel, Supabase, AI)
  jelenleg az üzemeltetőt terheli. Havi keret: [KITÖLTENDŐ: Ft/hó].
- AI hirdetéssegítő: csak legalább 90 napos fiók vagy admin által adott AI-jog
  használhatja — ez egyben költségfék is. További fékek, amiket érdemes
  bevezetni/ellenőrizni az Edge Functionben: felhasználónkénti napi híváslimit,
  kép méret-/darabszám-limit, szolgáltatói oldali havi költési plafon és riasztás.
  [KITÖLTENDŐ: szolgáltató, modell, jelenlegi limitértékek].
- Ha az AI-költség a keretet közelíti: először a napi limit szigorítása,
  nem a funkció kikapcsolása; kikapcsoláskor a felületen is jelezni kell.
- Ingyenes csomagok limitjei (Supabase/Vercel) elérésekor az oldal leállhat
  vagy lassulhat: a havi ellenőrzés (2. pont) ezt hivatott megelőzni.

## 7. SEO / indexelés emlékeztető

- Indexelhető: `/`, `/search`, `/auctions`, `/jobs`, `/uzleti`, `/producers`,
  `/helyi-vallalkozasok`, `/otletfal`, `/hogyan-mukodik`, `/rules`, `/adatvedelem`
  és a nyilvános részletező oldalak (hirdetés, aukció, termelő, vállalkozás).
- `noindex` + robots `Disallow`: admin, üzenetek, kedvencek, profil, űrlapok,
  bejelentkezés/regisztráció, és minden rejtett modul
  (`/shops`, `/donations`, `/forum`, `/discover`, `/vedelem`, `/offers/*`, `/piac-ai`).
- A per-útvonal cím/leírás/OG a `src/lib/seo.ts`-ben van (`SEO_PAGES`);
  új nyilvános oldal felvételekor oda is kerüljön bejegyzés, és a sitemap
  statikus listáiba is (`public/sitemap.xml` + a sitemap Edge Function).
- SPA korlát: a keresőrobotok egy része nem futtat JavaScriptet, ezért a
  megosztási előnézet (OG) részletező oldalakon az `index.html` alapértékeit
  mutathatja. Ha ez fontossá válik: prerender/SSR vagy OG-proxy kell hozzá —
  külön döntés, nem gyorsjavítás.

## 8. Ismert nyitott pontok (2026-12-17)

- Jogi üzemeltetői adatok: az üzemeltető neve (Vörös Gergely) és
  levelezési címe (2517 Kesztölc, Széchenyi István 30) szerepel a
  Szabályzat „Üzemeltetői adatok” blokkjában; az adószám, az
  ügyfélszolgálati postafiók, a telefon és a hatálybalépés dátuma továbbra
  is `[KITÖLTENDŐ]` (lásd 9. pont) — kitalált adat nem került a helyükre.
  Ugyanott megerősítendő: az AI-szolgáltató (a kód OpenAI-t hív) és a
  rendszer-e-mailek küldője.
- Régi, engedékeny Supabase-policyk szigorítása és bejelentkezett újrateszt.
- A `feedback` tábla sémaegyeztetése: a migráció `type`/`reviewing` értékeket
  használ; minden kliensnek (visszajelzés-gomb, Ötletfal, admin, hibajelentő)
  ehhez kell igazodnia, különben a beküldés/olvasás csendben hibázik.
- Teljesítmény: a hero- és logókép base64-ként a JS-bundle-ben van
  (`src/lib/heroImage.ts`, `src/lib/logoImage.ts`); fájlként kiszolgálva
  cache-elhető lenne és csökkentené a kezdeti JS-méretet.
- Nincs service worker: a manifest telepíthetőséget ad, offline működést nem
  ígérünk. Service worker bevezetése csak frissítési stratégiával együtt.
- E-mail/push értesítés előkészítve (`20261217200000_notification_outbox_push.sql`
  migráció + `notification-sender` Edge Function váz), de nem éles: migráció
  nem futott, küldő szolgáltató, VAPID kulcs, cron és digest-illesztő job
  nincs. Élesítés csak a `docs/notifications.md` lépései szerint, az
  Adatvédelem előzetes frissítésével.

## 9. Jogi adatok és support — kitöltési ellenőrzőlista

Ezeket csak Vörös tudja megadni/megerősíteni; kitalált adat nem kerülhet be.

- [x] Üzemeltető neve: Vörös Gergely. Levelezési cím: 2517 Kesztölc,
      Széchenyi István 30. (Székhelyként nincs megerősítve, ezért a
      Szabályzat csak levelezési címként írja ki.)
- [ ] Adószám (cég esetén cégjegyzékszám is): `[KITÖLTENDŐ]`.
- [ ] Nyilvános telefon: `[KITÖLTENDŐ]`, vagy a sor törlése, ha nincs
      nyilvános telefonszám.
      Helyük: `src/pages/RulesPage.tsx`, `OPERATOR_PLACEHOLDERS` — csak a
      `[KITÖLTENDŐ]` értékeket kell lecserélni, a címkék maradhatnak.
- [ ] Support postafiók létrehozása (jelenleg nincs; a `support@piacpro.hu`
      nem valós cím): létrehozás után külső címről tesztelni, rögzíteni, ki
      olvassa és milyen gyakran (1. pont táblázata), és csak ezután beírni a
      Szabályzatba/Adatvédelembe és az `index.html` strukturált adataiba
      (Organization `contactPoint`), és ugyanebben a körben feloldani a
      `notification-sender` címvédelmét. Addig e-mail-címet kapcsolatként
      kiírni tilos, és a küldő is elutasítja ezt a címet.
- [ ] Hatálybalépés dátuma: az a nap, amikor a kitöltött adatok és a
      megerősített postafiók élesbe kerülnek. Visszadátumozni nem szabad;
      ugyanekkor frissül a Szabályzat/Adatvédelem tetején az „Utolsó
      frissítés” sor is.
- [ ] Adatfeldolgozók megerősítése a tájékoztatóban: Vercel (hosting),
      Supabase (adatbázis/auth/storage/Edge Functions), Rackhost
      (domain/DNS) — ezek ismertek. Megerősítendő: az AI hirdetéssegítő
      szolgáltatója (a kód az OpenAI API-t hívja; élesben van-e kulcs
      beállítva) és a rendszer-e-mailek küldője (Supabase alapértelmezett
      vagy külön SMTP-szolgáltató). A Google Fonts betöltése szerepel a
      tájékoztatóban; ha a betűtípus később saját tárhelyről jön, a sor
      törlendő.
- [ ] Süti-nyilatkozat érvényessége: 2026-12-17-én a kódban nincs saját
      cookie, analitika vagy hirdetési követőkód; csak localStorage/
      sessionStorage van (munkamenet, mentett keresés, beállítások stb.).
      Ha bármilyen analitika bekapcsol (akár Vercel Analytics a
      dashboardon, kód nélkül), a tájékoztató sütis részét **előbb**
      frissíteni kell, és hozzájárulás-kezelés is kellhet.
- [ ] SEO-szinkronpontok módosításkor: `index.html` alapértékei =
      `src/lib/seo.ts` `DEFAULT_DESC` / `DEFAULT_IMAGE` /
      `DEFAULT_IMAGE_ALT`; új nyilvános oldal → `SEO_PAGES` bejegyzés +
      sitemap statikus listák (`public/sitemap.xml` és a sitemap Edge
      Function `STATIC_PAGES`); új zárt oldal → `noindex` a `seo.ts`-ben
      **és** `Disallow` a `public/robots.txt`-ben. A canonical, OG,
      Twitter és hreflang címeket a `useSEO` oldalanként szinkronban
      tartja; kézzel csak az `index.html` főoldali alapértékeit kell
      karbantartani.
