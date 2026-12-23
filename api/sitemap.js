/**
 * /sitemap.xml — Vercel serverless (3. javítás, 2026-12-23).
 * Korábban Supabase Edge Function adta, amelynek éles változata régi
 * /hirdetes, /kategoria, /impresszum címeket sorolt. Most ugyanaz a
 * deploy adja a sitemapet, mint az oldalt, így push után mindig friss.
 * Anon kulcs + RLS: csak vendégként is látható tartalom kerülhet bele.
 */
import { buildSitemapXml, fetchSitemapData } from './_lib/sitemap.mjs';

export default async function handler(req, res) {
  try {
    const data = await fetchSitemapData({
      supabaseUrl: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL,
      anonKey: process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY,
    });
    res.writeHead(200, {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    });
    res.end(buildSitemapXml(data));
  } catch (error) {
    console.error('sitemap hiba', error);
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'A sitemap jelenleg nem elérhető.' }));
  }
}
