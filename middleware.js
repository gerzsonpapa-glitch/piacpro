/**
 * Főoldal prerender crawlernek.
 *
 * A vercel.json rewrite a filesystem után fut, ezért a "/" útvonalon
 * az index.html fájl nyer a crawler-rewrite felett (élőben igazolva
 * 2026-12-25: Googlebot UA-val nem volt data-piac-prerender a
 * főoldalon, minden más útvonalon igen). Ez a middleware csak a
 * főoldalra és csak crawler User-Agent esetén ír át az
 * /api/og-preview prerenderre; valódi látogató változatlanul az
 * index.html-t kapja.
 */
const CRAWLER_RE =
  /(facebookexternalhit|Facebot|Twitterbot|WhatsApp|TelegramBot|LinkedInBot|Discordbot|Slackbot|Googlebot|bingbot|Pinterest|Applebot)/i;

export const config = { matcher: '/' };

export default function middleware(request) {
  const ua = request.headers.get('user-agent') || '';
  if (!CRAWLER_RE.test(ua)) return;
  const url = new URL(request.url);
  url.pathname = '/api/og-preview';
  url.search = '?path=/';
  return fetch(url, { headers: request.headers });
}
