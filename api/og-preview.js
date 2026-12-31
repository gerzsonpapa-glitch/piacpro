/**
 * Crawler-prerender + tartalomspecifikus megosztási előnézet — Vercel serverless.
 *
 * A vercel.json csak crawler User-Agent (facebookexternalhit,
 * Twitterbot, WhatsApp, TelegramBot, LinkedInBot, Discordbot,
 * Slackbot, Googlebot, Bingbot, Pinterest, Applebot) esetén irányítja
 * ide a nyilvános útvonalakat: főoldal, listaoldalak (/search,
 * /auctions, /jobs, /producers, /helyi-vallalkozasok), statikus
 * oldalak (/hogyan-mukodik, /rules, /adatvedelem) és részletezők
 * (/listing/:id, /auction/:id, /jobs/:id, /jobs/seeker/:id,
 * /producers/:id, /helyi-vallalkozasok/:id). Valódi látogató továbbra
 * is közvetlenül az index.html-t kapja, plusz késleltetés és kockázat
 * nélkül.
 *
 * A válasz ugyanaz az index.html, oldalspecifikus OG/Twitter metával
 * (api/_lib/ogMeta.mjs) és szerveroldali body-tartalommal
 * (api/_lib/prerender.mjs): cím, leírás, navigáció és a nyilvános
 * tételek linkekkel, hogy a JavaScriptet nem futtató kereső is lássa
 * az oldal valódi tartalmát. Bármely hiba esetén az eredeti
 * index.html megy ki, hogy a megosztás és az oldalbetöltés sosem
 * törjön el emiatt.
 *
 * Env: a Vercel projektben már jelen lévő VITE_SUPABASE_URL /
 * VITE_SUPABASE_ANON_KEY (anon kulcs, RLS védi az adatot);
 * SUPABASE_URL / SUPABASE_ANON_KEY is elfogadott. Új secret nem kell.
 */
import { injectShareMeta } from './_lib/ogMeta.mjs';
import { buildPrerenderPage, injectPrerenderBody, parsePrerenderPath } from './_lib/prerender.mjs';

export default async function handler(req, res) {
  // Fix origin, nem a Host / X-Forwarded-Host fejléc: hamisított
  // hosttal a függvény idegen szerver index.html-jét töltené le és
  // adná ki a piacpro.hu alatt (SSRF / tartalom-injektálás, CDN-
  // gyorsítótár mérgezés). Mellékhatás: preview deploymenten is az
  // éles index.html a prerender alapja.
  const origin = 'https://piacpro.hu';

  let indexHtml = null;
  try {
    const indexRes = await fetch(`${origin}/index.html`, {
      headers: { 'user-agent': 'PiacPro-OG-Preview/1.0' },
      signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined,
    });
    if (indexRes.ok) indexHtml = await indexRes.text();
  } catch {
    indexHtml = null;
  }
  if (!indexHtml) {
    // Index nélkül nincs mit injektálni: a crawler a főoldalra
    // irányítva legalább általános előnézetet kap.
    res.writeHead(302, { Location: `${origin}/` });
    res.end();
    return;
  }

  // Eredeti útvonal: a rewrite query paraméterben adja át, tartalék
  // a kérés URL-je (közvetlen /api/og-preview hívás teszteléshez).
  // Az eredeti lekérdezés (pl. /search?q=...) a rewrite mellett is
  // megmarad, a prerender a keresőszót figyelembe veszi.
  const requestUrl = new URL(req.url, origin);
  const path = requestUrl.searchParams.get('path') || requestUrl.pathname;

  let html = indexHtml;
  let cacheControl = 'public, s-maxage=60, stale-while-revalidate=300';
  try {
    if (parsePrerenderPath(path)) {
      const page = await buildPrerenderPage(path, {
        supabaseUrl: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL,
        anonKey: process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY,
        query: { q: requestUrl.searchParams.get('q') || '' },
      });
      if (page) {
        html = injectPrerenderBody(injectShareMeta(indexHtml, page.meta), page.bodyHtml);
        cacheControl = page.cacheControl;
      } else {
        html = injectShareMeta(indexHtml, null);
      }
    } else {
      // Nem nyilvános útvonal (közvetlen hívás): általános előnézet
      // noindexszel, a korábbi viselkedéssel egyezően.
      html = injectShareMeta(indexHtml, null);
    }
  } catch {
    // Prerender-hiba: az eredeti index.html megy ki változatlanul.
    html = indexHtml;
    cacheControl = 'public, s-maxage=60, stale-while-revalidate=300';
  }

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    // Rövid CDN-gyorstár: árcsökkenés/lezárás után legfeljebb
    // percekig élhet régi előnézet; a Facebook saját gyorsítótára
    // ettől független (Sharing Debuggerrel frissíthető). Statikus
    // oldalaknál hosszabb (prerender.mjs adja).
    'Cache-Control': cacheControl,
    Vary: 'User-Agent',
  });
  res.end(html);
}
