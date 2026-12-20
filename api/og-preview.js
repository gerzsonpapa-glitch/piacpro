/**
 * Tartalomspecifikus megosztási előnézet (5/8) — Vercel serverless.
 *
 * A vercel.json csak crawler User-Agent (facebookexternalhit,
 * Twitterbot, WhatsApp, TelegramBot, LinkedInBot, Discordbot,
 * Slackbot, Googlebot, Bingbot) esetén irányítja ide a részletező
 * útvonalakat (/listing/:id, /auction/:id, /jobs/:id,
 * /jobs/seeker/:id, /producers/:id, /helyi-vallalkozasok/:id).
 * Valódi látogató továbbra is közvetlenül az index.html-t kapja,
 * plusz késleltetés és kockázat nélkül.
 *
 * A válasz ugyanaz az index.html tartalomspecifikus OG/Twitter
 * metával; bármely hiba esetén az eredeti index.html megy ki,
 * hogy a megosztás és az oldalbetöltés sosem törjön el emiatt.
 *
 * Env: a Vercel projektben már jelen lévő VITE_SUPABASE_URL /
 * VITE_SUPABASE_ANON_KEY (anon kulcs, RLS védi az adatot);
 * SUPABASE_URL / SUPABASE_ANON_KEY is elfogadott. Új secret nem kell.
 */
import { fetchShareMeta, injectShareMeta, parseSharePath } from './_lib/ogMeta.mjs';

export default async function handler(req, res) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'piacpro.hu';
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const origin = `${proto}://${host}`;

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
  const requestUrl = new URL(req.url, origin);
  const path = requestUrl.searchParams.get('path') || requestUrl.pathname;

  let meta = null;
  if (parseSharePath(path)) {
    meta = await fetchShareMeta(path, {
      supabaseUrl: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL,
      anonKey: process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY,
    });
  }

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    // Rövid CDN-gyorstár: árcsökkenés/lezárás után legfeljebb
    // percekig élhet régi előnézet; a Facebook saját gyorsítótára
    // ettől független (Sharing Debuggerrel frissíthető).
    'Cache-Control': meta
      ? 'public, s-maxage=120, stale-while-revalidate=600'
      : 'public, s-maxage=60, stale-while-revalidate=300',
    Vary: 'User-Agent',
  });
  res.end(injectShareMeta(indexHtml, meta));
}
