# PiacPro 4/8 AI + e-mail/push aktiválás

Állapot: élesítve 2026-12-21 (tulajdonosi e-mail/push próba PASS). Push/SQL/secrets módosítás továbbra is jóváhagyáshoz kötött.

## AI
- Újratelepítendő Edge Function: `ai-listing-assistant` (trial SQL után).
- Secret igény: `OPENAI_API_KEY`; Supabase alap secret: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
- Teszt: Újonc 1 ingyen próba PASS, második elutasítás, hiba esetén keret-visszaadás, rangkeretek.

## E-mail/push
- Újratelepítendő: `notification-sender`.
- Supabase secrets: `RESEND_API_KEY`, `NOTIFICATION_FROM_EMAIL=PiacPro <ertesites@piacpro.hu>`, `NOTIFICATION_CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (valódi mailto/https, nem support@piacpro.hu), opcionális `SITE_URL=https://piacpro.hu`.
- Vercel env: `VITE_VAPID_PUBLIC_KEY` ugyanaz nyilvános kulcs.
- Ütemezés: 5 percenként sender hívás `x-notification-cron-secret` fejléccel; secret Vaultban/cronban, chatbe nem kerül.
- Push payload javítva: belső `url_path`, service worker kattintásra céloldalra visz.
- Prefs: panel nyitáskor szerverről tölt, localStorage csak gyorsítótár/fiókonkénti elkülönítés.
- Teszt csak tulajdonos/tesztfiók között: üzenet, rendelés, árcsökkenés; e-mail és push céloldal; kikapcsolás után nincs küldés; lejárt push feliratkozás visszavonása.

## Privacy élesítéskor
Csak tényleges aktiválás után cserélendő szöveg: „Értesítési e-mailt és push üzenetet csak külön hozzájárulásoddal küldünk mentett keresésről, árfigyelésről, üzenetről és rendelésről. Hozzájárulásodat bármikor visszavonhatod; reklámot nem küldünk. E-mail küldő: Resend; push a böngésződ szolgáltatóján keresztül érkezik, feliratkozási végpontod és titkosítási kulcsaid kikapcsolásig/lejáratig tárolódnak.”
