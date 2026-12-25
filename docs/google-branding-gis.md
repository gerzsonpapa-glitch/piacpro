# Google PiacPro név és bejelentkezés (ingyenes irány)

## Kód
- Elsődleges út: Google Identity Services gomb a piacpro.hu oldalon, ID token átadása Supabase `signInWithIdToken` hívásnak, nonce SHA-256 hashelve Google felé, nyers nonce Supabase felé.
- Tartalék: régi Supabase OAuth redirect, ha `VITE_GOOGLE_CLIENT_ID` hiányzik vagy GIS nem tölthető (pl. egyes Facebook-webview). Ilyenkor Supabase domain még látszhat.
- Onboarding megőrizve: siker után `/onboarding?auth=google`, globális elfogadás-őr szabályzat + adatvédelem + 18+ nélkül nem enged tovább.
- CSP: `accounts.google.com` engedélyezve script/frame/connect forrásként.

## Aktiváláshoz kell (értékeket nem chatbe)
1. Google Cloud meglévő PiacPro projekt: OAuth Web client Authorized JavaScript origins: `https://piacpro.hu`, `https://www.piacpro.hu` (és helyi teszt origin, ha kell).
2. Vercel env: `VITE_GOOGLE_CLIENT_ID` = nyilvános Web Client ID. Client secret továbbra is csak Supabase provider beállításban.
3. Supabase Auth Google provider marad bekapcsolva, ugyanazzal a Client ID-val.
4. Deploy után élő teszt: Chrome PC/mobil, Safari, Android/iPhone Facebook webview, új és visszatérő Google-felhasználó, meglévő e-mailes fiók összekapcsolása, onboarding kapu.

## Google branding lépések
1. Google Auth Platform → Branding: App name `PiacPro`, PiacPro logó.
2. Authorized domain: `piacpro.hu`; homepage `https://piacpro.hu`; privacy `https://piacpro.hu/adatvedelem`; terms `https://piacpro.hu/rules`.
3. Audience External, Published; scope csak openid, email, profile.
4. `piacpro.hu` tulajdonjog igazolása Google Search Console-ban DNS TXT rekorddal (Rackhost).
5. Valódi, fogadásra alkalmas support e-mail megadása (`support@piacpro.hu` jelenleg nem valódi postafiók, ne ezt).
6. Verify branding benyújtása, jóváhagyás után branding publikálása. Ellenőrzés néhány munkanap lehet.
7. Ha Google a Supabase redirect URI miatt elutasít: GIS út ettől még működik saját domainen; fizetős `auth.piacpro.hu` csak később, ha bevétel indokolja (~35 USD/hó).

## Költség
0 Ft havidíj. Fizetős custom domain nem része ennek a csomagnak.

## Facebook/Messenger/Instagram webview (2026-12-25)
- A Google beágyazott webview-ban `disallowed_useragent` hibával blokkolja az OAuth belépést, ezért ott sem a GIS gomb, sem az OAuth tartalék nem indul el.
- Felismerés: `src/lib/embeddedBrowser.ts` (FBAN/FBAV/FB_IAB, Messenger, Instagram user-agent).
- Felület: a Google gomb felett magyar figyelmeztetés jelenik meg, külső böngésző (Chrome/Safari) használatát kérve, belépési link másolásával. E-mailes belépés webview-ban is működik.
- GYIK: a Fiók kategóriában külön kérdés magyarázza ugyanezt (`src/lib/guideContent.ts`).

## Hivatalos Google gomb aktiválása VITE_GOOGLE_CLIENT_ID nélkül
- Amíg a `VITE_GOOGLE_CLIENT_ID` nincs beállítva a Vercelben, a hivatalos GIS gomb nem jelenik meg, helyette a Supabase OAuth tartalék gomb működik (élőben igazolva 2026-12-25-én, normál böngészőben PASS). Ez nem hiba, hanem tervezett tartalék; a felhasználó ilyenkor a Supabase domaint is láthatja a Google képernyőn.
- Aktiválás lépései (értékeket nem chatbe):
  1. Google Cloud PiacPro projekt, OAuth Web client: Authorized JavaScript origins `https://piacpro.hu` és `https://www.piacpro.hu`.
  2. Vercel projekt env: `VITE_GOOGLE_CLIENT_ID` = nyilvános Web Client ID (ugyanaz, mint a Supabase Google providerben). Client secret csak Supabase-ben marad.
  3. Új deploy, mert a Vite env buildkor épül be.
  4. Ellenőrzés: éles bundle-ben megjelenik a GIS script és a Client ID; belépés oldalon hivatalos Google gomb látszik; új és visszatérő Google-felhasználó, onboarding kapu, Facebook webview figyelmeztetés külön tesztelendő.
- Minta: `.env.example` a repó gyökerében (valódi érték nélkül).
