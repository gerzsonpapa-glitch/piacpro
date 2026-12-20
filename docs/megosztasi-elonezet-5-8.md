# PiacPro 5/8 tartalomspecifikus megosztási előnézet

Állapot: előkészítve helyi csomagban, push jóváhagyáshoz kötött.
Élő bizonyíték csak push + deploy után adható (lásd ellenőrzés lent).

## Probléma

A kliensoldali `useSEO` már tartalomspecifikus címet/leírást/képet állít,
de a Facebook/Messenger/WhatsApp/X crawler nem futtat JavaScriptet,
ezért minden megosztott részletező link az általános `index.html`
OG-metáját (PiacPro cím + általános kép) kapta.

## Választott megoldás: Vercel serverless + crawler-rewrite

- `api/og-preview.js`: Vercel serverless function. Lekéri az
  `index.html`-t és a tartalmat Supabase REST-ből anon kulccsal
  (RLS érvényesül), majd a `<head>` OG/Twitter/canonical/robots
  metáját tartalomspecifikusra cseréli. A dokumentum többi része
  változatlan, az SPA ugyanúgy betölt.
- `api/_lib/ogMeta.mjs`: tiszta, tesztelt logika (útvonal, metaépítés,
  injektálás, escape, nyilvános kritériumok).
- `vercel.json`: a részletező útvonalak csak crawler User-Agent
  (facebookexternalhit, Facebot, Twitterbot, WhatsApp, TelegramBot,
  LinkedInBot, Discordbot, Slackbot, Googlebot, bingbot, Pinterest,
  Applebot) esetén irányulnak a functionre, a SPA catch-all előtt.
  Valódi látogató nem kap plusz késleltetést.
- Útvonalak: `/listing/:id`, `/auction/:id` (hirdetés- és
  aukció-azonosító is), `/jobs/:id`, `/jobs/seeker/:id`,
  `/producers/:id`, `/helyi-vallalkozasok/:id` (UUID és slug is).
- Csak nyilvános tartalom kap előnézetet: hirdetés/aukció aktív
  moderálással (elkelt/lezárult jelölve), állás/álláskereső aktív +
  nem lejárt, termelő aktív, vállalkozás aktív + jóváhagyott.
  Függő/elutasított/rejtett/törölt/lejárt tartalom általános
  előnézetet + `noindex`-et kap, cím/kép nem szivárog ki.
  Kapcsolattartási oszlopot a lekérdezés nem kér.
- Env: a Vercel projektben már meglévő `VITE_SUPABASE_URL` /
  `VITE_SUPABASE_ANON_KEY` elég (anon kulcs, nem secret);
  `SUPABASE_URL` / `SUPABASE_ANON_KEY` is elfogadott. Új secret,
  SQL és fizetős szolgáltatás nem kell.
- Gyorsítótár: `s-maxage=120` (talált tartalom), `60` (nem talált).
  A Facebook saját előnézet-gyorsítótára ettől független.
- Hiba esetén (Supabase/env/hálózat) általános előnézet megy ki,
  a megosztás és az oldalbetöltés nem törik el.
- Mellékjavítás: `src/lib/seo.ts` az alapértelmezett OG-kép méretét
  1920×1280-nak írta, a valós kép 1200×630 — javítva.

## Elvetett alternatívák

- **Edge Middleware** (`middleware.ts`): minden kérésen futna,
  nem-Next projektben a pass-through viselkedés kevésbé egyértelmű;
  a rewrite + function ugyanezt adja, csak crawlereknél.
- **Supabase Edge Function + rewrite**: működne (mint a sitemap),
  de plusz telepítési lépés és külön domain a válaszban;
  a Vercel function ugyanazzal a deployjal élesül.
- **Prerender szolgáltatás** (pl. prerender.io): fizetős, külső
  függőség; ekkora forgalomnál felesleges.
- **SSG/SSR migráció** (Next/Astro): a teljes app átírása,
  aránytalan kockázat egy meta-problémára.
- **Csak kliensoldali meta**: a crawler nem futtat JS-t, nem oldja meg.

## Ellenőrzés push + deploy után (élő bizonyíték)

1. `curl -A "facebookexternalhit/1.1" https://piacpro.hu/listing/<id>`
   — a hirdetés címe/ára/települése/képe szerepeljen `og:title`,
   `og:description`, `og:image` mezőben.
2. Ugyanez aukció, állás, termelő, vállalkozás linkkel.
3. Böngésző User-Agenttel ugyanaz a link változatlanul az SPA-t adja.
4. Nem létező azonosító: általános előnézet + `noindex`, nem hibaoldal.
5. Facebook Sharing Debugger: „Scrape Again" egy már megosztott
   linken, mert a Facebook a régi általános előnézetet gyorsítótárazza.
6. WhatsApp/Messenger tesztmegosztás saját fiókok között.

## Kockázat / visszaállítás

- A function hibája legfeljebb általános előnézetet ad; a látogatói
  útvonalat nem érinti (csak crawler-rewrite).
- Visszaállítás: a hat crawler-rewrite törlése a `vercel.json`-ból
  (az `api/` fájlok ártalmatlanul maradhatnak).
- Ismert korlát: a tartalomkép mérete/típusa nem ismert, ezért
  `og:image:width/height/type` ilyenkor kimarad (a crawler a képből
  olvassa ki); az alapértelmezett képnél 1200×630 szerepel.
- Következő lépés lehet JSON-LD (Product/JobPosting/LocalBusiness)
  injektálása ugyanebbe a functionbe, ha a Google rich result cél.
