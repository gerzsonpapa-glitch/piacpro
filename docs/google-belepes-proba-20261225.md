# PiacPro élő Google-belépés próba — előkészítés (2026-12-25)

Állapot: **előkészítve, élő bejelentkezés még nem történt.** Ez a dokumentum a
kódellenőrzést, a csak olvasó élő ellenőrzés eredményét és a böngészős próba
pontos lépéslistáját tartalmazza. Valódi adatot a próba előkészítése nem
módosított, felhasználó nem jött létre.

Automatikus, csak olvasó ellenőrzés (bármikor újrafuttatható, nem jelentkezik be):

```bash
node scripts/test-google-probe-20261225.mjs
```

## 1. Csak olvasó élő ellenőrzés eredménye (2026-12-25)

| Ellenőrzés | Eredmény |
|---|---|
| `GET /`, `/login`, `/register` | PASS — 200, SPA kiszolgálva |
| CSP `script-src` / `frame-src` / `connect-src` | PASS — `accounts.google.com` engedélyezve |
| CSP `img-src` | PASS — Google profilkép (`googleusercontent.com`) engedélyezve |
| COOP fejléc | PASS — nincs, a GIS popup kommunikációja nem vágott |
| `www.piacpro.hu` | PASS — 308 → `https://piacpro.hu`, egy origin van |
| Éles JS bundle + lazy chunkok (152 fájl) | PASS — letöltve, átvizsgálva |
| GIS script URL + `cancel_on_tap_outside` a bundle-ben | **FAIL — nincs benne** |
| Google client ID a bundle-ben | **FAIL — nincs benne** |
| OAuth fallback jele (`prompt=select_account`, gombfelirat, `?auth=google`) | PASS — benne van |
| Supabase Google provider (`/auth/v1/settings`) | PASS — `external.google = true` |
| Supabase regisztráció tiltása | PASS — `disable_signup` nem tilt |
| `accounts.google.com/gsi/client` szerveroldali GET | WARN — 403 automatizált kérésre; böngészőben külön ellenőrizendő, önmagában nem hiba |

### Fő megállapítás

**Az éles oldalon a GIS (Google Identity Services) gomb jelenleg nem aktív.**
A `VITE_GOOGLE_CLIENT_ID` buildkori értéke üres/hiányzó volt, ezért a bundler
a teljes GIS ágat kioptimalizálta az éles bundle-ből. Amit a felhasználó ma lát,
az a tartalék gomb („G” jel + „Bejelentkezés Google-fiókkal”), amely a régi
Supabase OAuth átirányítást indítja — ott a Google felületén a Supabase domain
is megjelenhet, és a visszatérés `/onboarding?auth=google` címre történik.
A Supabase oldalon a Google provider be van kapcsolva, tehát az OAuth út
elvileg működhet, de ez még nincs élő próbával igazolva.

A GIS aktiválásához (üzemeltetői feladat, értékeket nem chatbe):

1. Google Cloud → OAuth Web client → Authorized JavaScript origins:
   `https://piacpro.hu` (a www az apexre irányít, külön origin nem kell,
   amíg ez így marad).
2. Vercel env: `VITE_GOOGLE_CLIENT_ID` = a nyilvános Web Client ID
   (ugyanaz, ami a Supabase Google providerben szerepel). Client secret
   továbbra is csak a Supabase provider beállításban lehet.
3. Új deploy, majd `node scripts/test-google-probe-20261225.mjs` újrafuttatása:
   a három FAIL-nak PASS-ra kell váltania (a GIS script WARN megmaradhat).
4. Supabase Dashboard → Authentication → URL Configuration ellenőrzése:
   Site URL `https://piacpro.hu`, Redirect URLs között szerepeljen
   `https://piacpro.hu/onboarding**` (a `?auth=google&next=...` query miatt
   a wildcard kell az OAuth tartalék úthoz).

## 2. Kódellenőrzés

Vizsgált kód: `src/components/GoogleSignInButton.tsx`,
`src/lib/googleIdentity.ts`, `src/lib/authRedirect.ts`,
`src/pages/OnboardingPage.tsx`, `src/App.tsx` (elfogadás-őr),
`src/lib/registration.ts` (hibaszöveg), `vercel.json` (CSP).

### Ami rendben van

- **Nonce:** 32 bájtos kriptográfiai véletlen nyers nonce; Google felé a
  SHA-256 hash megy, Supabase `signInWithIdToken` felé a nyers érték.
  Ez a Supabase által előírt minta. Titok nincs a frontendben.
- **Céloldal GIS után:** nem fix onboarding. `resolveDestination` lekérdezi a
  `get_registration_state` és `get_my_profile` RPC-t; kész elfogadás + kész
  alapprofil (felhasználónév, név, település) esetén a kért `next` célra,
  annak hiányában a főoldalra megy. Bizonytalan állapotnál fail-closed
  onboardingra megy, ahol az őr újra lefut.
- **OAuth tartalék:** `signInWithOAuth`, `prompt: select_account`,
  `redirectTo` = saját origin + `/onboarding?auth=google[&next=...]`.
- **`next` védelem:** csak belső útvonal fogadható el; `//`, `/\` és az
  auth-oldalak (`/login`, `/register`, `/reset-password`, `/onboarding`)
  kizárva — open redirect ellen védett.
- **Elfogadás-kapu:** globális őr minden providerre; szabályzat + adatvédelem
  + 18+ rögzített elfogadás nélkül csak az onboarding és a jogi oldalak
  érhetők el, RPC-hiba/időtúllépés esetén is zár (fail-closed).
- **Profil létrejötte:** `handle_new_user` trigger az `auth.users` beszúrásra;
  felhasználónév az e-mail @ előtti részéből (ütközésnél utótaggal), név a
  Google metaadatból. Település Google-ből nem jön, ezért új felhasználónál
  az onboarding profil-lépése várható — ez nem hiba.
- **CSP/COOP/www:** lásd az 1. pont táblázatát, élő fejlécekkel igazolva.
- Statikus tesztek: `test-google-gis` 10 PASS,
  `test-google-onboarding-redirect` 24 PASS.

### Kockázatok és hiányok (javítás nem történt, csak rögzítés)

1. **GIS élesen inaktív** (lásd fent). Amíg a client ID nincs beégetve,
   minden „Google-belépés” valójában az OAuth tartalék út.
2. **Facebook-webview nincs kezelve.** Nincs user-agent felismerés a kódban.
   A Google beágyazott webview-ban mindkét utat elutasíthatja
   (`disallowed_useragent`, 403-as Google-oldal): az OAuth tartalék tehát
   **nem** oldja meg a Facebook-webview-t, a GIS popup pedig csendben
   elakadhat. Nincs „nyisd meg böngészőben” útmutató. Ez a promóciós
   forgalomnál a legvalószínűbb valós hibaforrás.
3. **A GIS gomb megjelenése nincs visszaellenőrizve.** `gisReady` akkor is
   igaz lesz, ha a `renderButton` valójában nem rajzolt gombot (pl. nem
   engedélyezett origin esetén a Google csak konzolhibát ad). Ilyenkor a
   tartalék gomb eltűnik, és üres terület maradhat. Nincs `error_callback`,
   és a GIS script betöltésének nincs időkorlátja (betöltés közben viszont
   a tartalék gomb látszik, ez jó).
4. **Hibaüzenet általános, hibakód nélkül.** A felhasználó csak annyit lát,
   hogy „A Google belépés most nem sikerült…”, a pontos Supabase/Google
   hibakód sehol nem jelenik meg és nem is naplózódik (a Google gomb nem
   hív `logAuthFailure`/`reportClientError` függvényt, ellentétben az
   e-mailes úttal). Próbánál ezért a konzol/Network rögzítése kötelező,
   különben a hiba oka nem állapítható meg.
5. **Nonce újrahasznosítás:** a nonce komponensenként egyszer készül;
   megszakított popup után ugyanazzal a nonce-szal próbál újra a gomb.
   Működést várhatóan nem tör, de a replay-védelem gyengébb. Oldalfrissítés
   új nonce-t ad.
6. **Onboarding profil-versenyhelyzet (OAuth út):** az onboarding első
   ellenőrzése egyszer fut le felhasználónként; ha a profil még nem töltődött
   be, visszatérő kész profilú felhasználó is a profil-varázslót láthatja
   új eszközön. Kihagyható, adat nem vész el, de a próbánál ne tekintsük
   automatikusan FAIL-nek — rögzítsük, melyik úton érkeztünk.
7. **Elfogadás-őr eldobja a `next` célt**, ha a felhasználó elfogadás nélkül
   nem az onboardingra, hanem máshová navigál. Kisebb kényelmi hiba.
8. **Duplikált fiók kockázata** nem a Google–Google ismétlésnél van (azonos
   Google-identitás = azonos Supabase felhasználó), hanem ha ugyanazzal az
   e-mail címmel előbb e-mailes fiók, majd Google-belépés történik:
   az összekapcsolás a Supabase beállításaitól és az e-mail igazoltságától
   függ. Ezt csak külön, dedikált teszt e-mail fiókkal szabad próbálni.

## 3. A böngészős próba előfeltételei

- [ ] Eldöntve: a próba a jelenlegi OAuth tartalék utat teszteli, vagy előbb
      aktiváljuk a GIS-t (1. pont), és azt. A kettő eredménye külön rögzítendő;
      GIS-aktiválás után a próba megismétlendő.
- [ ] **Teszt Google-fiók:** külön erre a célra használt fiók, ne Vörös valódi
      fiókja, és ne családtagé. Az onboardingon 18+ nyilatkozatot kell tenni,
      ezért a próbát felnőtt végezze a saját tesztfiókjával.
- [ ] A tesztfiók e-mail címe **előre** ellenőrizve az admin felhasználólistában:
      nem szerepelhet (különben nem „új felhasználó” a próba).
- [ ] Kiinduló felhasználószám rögzítve adminból (dátum, időponttal).
- [ ] Inkognitó/privát ablak, hogy ne legyen meglévő PiacPro- vagy
      Google-munkamenet. A tesztfiókkal **nem** adunk fel hirdetést, nem
      küldünk üzenetet, nem kedvencezünk — így a takarítás tiszta marad.
- [ ] Felismerhető, egyértelműen teszt jellegű felhasználónév és település
      az onboardingon; a fiók még aznap törlendő (6. pont).

## 4. Lépéslista

### A) Első belépés, új tesztfelhasználó (PC, Chrome, inkognitó)

1. Nyisd meg: `https://piacpro.hu/login?next=/search`
2. Rögzítsd, milyen Google gomb látszik:
   - hivatalos Google gomb (GIS) — csak aktiválás után várható;
   - „G” jelű saját gomb (OAuth tartalék) — jelenleg ez várható.
3. Kattints a Google gombra. Várható: fiókválasztó (GIS popup vagy Google
   oldal), rajta a PiacPro neve. Ha Supabase domain látszik a Google
   felületén, az az OAuth tartalék jele — rögzítsd, önmagában nem FAIL,
   de a GIS-cél szempontjából FAIL.
4. Válaszd a tesztfiókot, hagyd jóvá a hozzáférést.
5. **PASS jelek sorban:**
   - visszajutsz a `piacpro.hu` domainre, nem ragadsz Google/Supabase oldalon;
   - az onboarding „Még egy lépés” elfogadó lépése jelenik meg;
   - mindkét jelölőnégyzet bejelölése után az „Elfogadom, tovább” ment,
     hibakód nélkül;
   - a „Tedd teljessé a profilod” lépésben a név és a felhasználónév a
     Google-fiókból előtöltve látszik (település üres — ez várható);
   - település megadása és „Mentem és tovább” után a `next` célra
     (`/search`) érkezel, bejelentkezett állapotban;
   - oldalfrissítés után is bejelentkezve maradsz;
   - a profiloldalon a megadott adatok látszanak;
   - adminban pontosan **egy** új felhasználó jelent meg a teszt
     e-mail címmel, Google providerrel, a próba időpontjában.
6. Képernyőkép minden lépésről (gomb típusa, elfogadás, profil, érkezés).

### B) Második belépés, visszatérő felhasználó (duplikáció-ellenőrzés)

1. Jelentkezz ki a PiacPróról.
2. `https://piacpro.hu/login` → Google gomb → ugyanaz a tesztfiók.
3. **PASS:** közvetlenül a főoldalra érkezel (nem onboardingra), ugyanazzal a
   felhasználónévvel; adminban a felhasználószám nem nőtt, nincs második
   sor a teszt e-mail címmel.
4. Ismételd meg `/register` oldalról is a Google gombbal: **PASS**, ha ez is
   ugyanabba a fiókba visz, nem hoz létre újat.

### C) Megszakítás és hibautak

1. Google gomb → fiókválasztó bezárása/megszakítás. **PASS:** a login oldalon
   maradsz, az e-mailes belépés és a Google gomb újra használható, nincs
   végtelen „folyamatban” állapot.
2. `https://piacpro.hu/login?next=https://example.com` → Google belépés.
   **PASS:** nem külső oldalra, hanem főoldalra/onboardingra érkezel
   (open-redirect védelem).
3. Ha bármelyik lépésben hibaüzenet jelenik meg, a pontos szövegét és az
   5. pont szerinti adatokat rögzítsd — a felület általános üzenete önmagában
   nem elég a diagnózishoz.

### D) Eszközmátrix (visszatérő tesztfiókkal, az A–B után)

Az első létrehozás csak egyszer, PC-n történjen. A többi eszközön már
visszatérő felhasználóként lépünk be; az elfogadás szerveroldalon rögzített,
kész alapprofillal minden eszközön a főoldal a várható érkezés.

| Eszköz / környezet | Indulás | PASS | Megjegyzés |
|---|---|---|---|
| PC Chrome (inkognitó) | `/login?next=/search` | A + B + C teljesül | elsődleges próba |
| PC Firefox vagy Edge | `/login` | főoldal, nincs onboarding, nincs duplikáció | popup-blokkoló viselkedés rögzítendő |
| Android Chrome | `/login` | főoldal, gomb koppintható, popup/átirányítás visszaér | |
| iPhone Safari | `/login` | főoldal, nincs elakadás | privát mód külön rögzítendő, ha használjuk |
| Facebook app webview, Android | FB-posztból megnyitott `piacpro.hu/login` | **jelenleg várhatóan FAIL** (Google `disallowed_useragent`) | PASS csak akkor, ha érthető üzenet/„nyisd meg böngészőben” útmutató jelenik meg — ez ma nincs meg, ismert hiányként rögzítendő |
| Facebook app webview, iPhone | ugyanaz | ugyanaz, mint Androidon | kerülőút: link másolása, megnyitás Safariban/Chrome-ban, ott belépés |

Facebook-webview-ban ne próbálkozz többször egymás után: egyszer rögzítsd a
Google hibaoldal pontos szövegét/kódját, majd a kerülőutat ellenőrizd.

### E) Opcionális, külön jóváhagyással: e-mailes fiók összekapcsolása

Csak dedikált teszt e-mail címmel, külön döntés után: előbb e-mailes
regisztráció, kijelentkezés, majd Google-belépés ugyanazzal az e-mail
címmel. Rögzítendő: ugyanabba a profilba érkezünk-e, vagy hiba/duplikáció
történik. Valódi felhasználó e-mail címével ezt nem próbáljuk.

## 5. FAIL jelek és hibakód rögzítése

| Jel | Valószínű ok | Mit rögzíts |
|---|---|---|
| Üres terület a Google gomb helyén, tartalék gomb sincs | GIS renderhiba / nem engedélyezett origin | konzolhiba szövege (`origin` említéssel), Network: `gsi/client` státusz |
| Google: „Error 403: disallowed_useragent” | beágyazott webview (Facebook/Messenger) | eszköz, app, pontos szöveg, képernyőkép |
| Google: `redirect_uri_mismatch` | OAuth redirect URI hiányzik a Google Cloud kliensben | teljes hibaoldal-szöveg (token nélkül) |
| Visszatérés után hibaüzenet a login oldalon | Supabase elutasította a tokent (pl. nonce-eltérés, provider-beállítás) | látható üzenet + DevTools Network: `auth/v1/token` vagy `callback` kérés státusza és a válasz `error`/`error_code` mezője |
| „A Google belépés még nincs bekapcsolva” | provider hiba a Supabase oldalon | időpont, út (GIS/OAuth), Network státusz |
| Onboarding hurok: elfogadás után újra elfogadás | `record_registration_acceptance` / `get_registration_state` hiba | felületen megjelenő hibakód (pl. `PGRST202`), időpont |
| Profil-varázsló visszatérő felhasználónál új eszközön | ismert versenyhelyzet (2. pont, 6.) | eszköz, út; kihagyás után főoldal-e |
| Két felhasználó ugyanazzal a teszt e-mail címmel adminban | duplikáció / összekapcsolási hiba | mindkét sor provider + létrehozási idő, felhasználónév |
| Végtelen betöltés / „folyamatban” | popup-válasz elveszett, hálózati elakadás | mennyi ideig vártál, konzolhibák, eszköz/böngésző |

Minden FAIL esetén rögzítendő: dátum és pontos időpont, eszköz + böngésző +
verzió, induló URL, gomb típusa (GIS/OAuth), látható üzenet szó szerint,
képernyőkép, végső URL **token nélkül**, konzolhibák, a hibás hálózati kérés
státusza és hibakód-mezője, admin felhasználószám előtte/utána.

**Biztonság:** jelszót, access tokent és a teljes visszairányítási URL-t
(a `#access_token=...` részt) soha ne másolj jelentésbe vagy chatbe.
Csak a hibakód és az üzenet kell.

## 6. Takarítás

A PiacPro adminfelületén felhasználó-törlés nincs (csak tiltás — a tiltás
nem takarítás). A tesztfiók törlése így történjen, még a próba napján:

1. A tesztfiókkal bejelentkezve: Profil → fiók törlése, a megerősítéshez
   `TÖRLÉS` beírása (`delete_my_account` RPC). **Vagy** üzemeltetőként
   Supabase Dashboard → Authentication → Users → tesztfelhasználó törlése
   (a profil sor `ON DELETE CASCADE` miatt vele törlődik).
2. Ellenőrzés adminban: a teszt e-mail cím nem szerepel, a felhasználószám
   visszaállt a kiinduló értékre.
3. **Ne** ellenőrizd újabb Google-belépéssel, hogy „tényleg törlődött-e” —
   az azonnal újra létrehozná a fiókot.
4. Opcionális: a teszt Google-fiókban a PiacPro hozzáférésének visszavonása
   (Google-fiók → Biztonság → Harmadik felek hozzáférése). A teszt
   Google-fiók magát a jövőbeli próbákhoz meg lehet tartani; ez külön döntés.

## 7. Ami ellenőrizetlen maradt

- Maga az élő Google-bejelentkezés (popup/átirányítás, nonce-ellenőrzés
  Supabase oldalon, onboarding élesben, duplikáció-mentesség) — böngészős
  próbát igényel tesztfiókkal, a 4. pont szerint.
- A Supabase Dashboard URL-beállításai (Site URL, Redirect URLs wildcard)
  és a Google Cloud kliens origin/redirect beállításai — üzemeltetői
  hozzáféréssel ellenőrizendők, kívülről nem látszanak.
- Facebook-webview viselkedése valós eszközön (a kód alapján FAIL várható,
  de élő rögzítés még nincs).
- E-mailes fiók és Google-fiók összekapcsolása azonos e-mail címmel
  (4/E pont, külön döntés).
