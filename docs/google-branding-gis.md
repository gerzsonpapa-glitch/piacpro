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
