/**
 * PiacPro Google-belépés élő, CSAK OLVASÓ próba (2026-12-25).
 *
 * Nem jelentkezik be, nem hoz létre felhasználót, nem módosít adatot:
 * kizárólag GET kéréseket küld az élő oldalra, a publikus JS bundle-ökre,
 * a Google GIS scriptre és a Supabase publikus auth-beállításokra.
 *
 * Futtatás: node scripts/test-google-probe-20261225.mjs
 * Opcionális felülírás: PIACPRO_BASE=https://www.piacpro.hu node scripts/...
 * Kilépési kód: 0, ha nincs FAIL (WARN lehet), 1, ha van FAIL.
 */
const BASE = (process.env.PIACPRO_BASE || 'https://piacpro.hu').replace(/\/$/, '');
const UA = 'PiacPro-google-probe-readonly/20261225';
let fail = 0;
let warn = 0;
const pass = (name, extra = '') => console.log(`PASS  ${name}${extra ? ` — ${extra}` : ''}`);
const failure = (name, extra = '') => { fail += 1; console.log(`FAIL  ${name}${extra ? ` — ${extra}` : ''}`); };
const warning = (name, extra = '') => { warn += 1; console.log(`WARN  ${name}${extra ? ` — ${extra}` : ''}`); };

async function get(url, { redirect = 'follow', headers = {} } = {}) {
  const res = await fetch(url, {
    method: 'GET',
    redirect,
    headers: { 'user-agent': UA, ...headers },
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  return { res, text };
}

function cspDirectives(csp) {
  const map = new Map();
  for (const part of (csp || '').split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length) map.set(tokens[0], tokens.slice(1));
  }
  return map;
}

console.log(`Élő Google-próba (csak olvasás): ${BASE}`);

// 1) Főoldal + login oldal elérhető, SPA shell kiszolgálva.
let loginHtml = '';
let loginHeaders = null;
for (const path of ['/', '/login', '/register']) {
  try {
    const { res, text } = await get(`${BASE}${path}`);
    if (res.status === 200 && text.includes('<div id="root"')) {
      pass(`GET ${path}`, `200, végső URL: ${res.url}`);
    } else {
      failure(`GET ${path}`, `státusz ${res.status}, root elem: ${text.includes('<div id="root"')}`);
    }
    if (path === '/login') { loginHtml = text; loginHeaders = res.headers; }
  } catch (e) {
    failure(`GET ${path}`, e.message);
  }
}

// 2) CSP: GIS script/frame/connect engedélyezett-e accounts.google.com felé.
const csp = loginHeaders?.get('content-security-policy') || '';
const dirs = cspDirectives(csp);
if (!csp) {
  warning('CSP fejléc', 'nincs Content-Security-Policy a /login válaszon');
} else {
  for (const dir of ['script-src', 'frame-src', 'connect-src']) {
    const values = dirs.get(dir) || dirs.get('default-src') || [];
    if (values.some((v) => v.includes('accounts.google.com'))) pass(`CSP ${dir}`, 'accounts.google.com engedélyezve');
    else failure(`CSP ${dir}`, `accounts.google.com hiányzik (${values.join(' ') || 'üres'})`);
  }
  const img = dirs.get('img-src') || [];
  if (img.some((v) => v.includes('googleusercontent.com'))) pass('CSP img-src', 'Google profilkép (lh3) engedélyezve');
  else warning('CSP img-src', 'googleusercontent.com hiányzik, Google profilkép nem töltődhet be');
}

// 3) COOP: szigorú same-origin elvágná a GIS popup kommunikációját.
const coop = loginHeaders?.get('cross-origin-opener-policy');
if (!coop || coop.includes('allow-popups') || coop === 'unsafe-none') {
  pass('COOP fejléc', coop ? coop : 'nincs (popup kommunikáció nem vágott)');
} else {
  failure('COOP fejléc', `${coop} — GIS popup válasz elveszhet`);
}

// 4) www viselkedés (külön origin: GIS authorized origin + Supabase redirect lista kell hozzá).
try {
  const { res } = await get('https://www.piacpro.hu/login', { redirect: 'manual' });
  const loc = res.headers.get('location') || '';
  if (res.status >= 300 && res.status < 400 && loc.startsWith('https://piacpro.hu')) {
    pass('www.piacpro.hu', `${res.status} → ${loc} (egy origin, egyszerűbb GIS beállítás)`);
  } else if (res.status === 200) {
    warning('www.piacpro.hu', '200 külön originként szolgál ki: GIS Authorized JavaScript origins + Supabase redirect listában a www-nek is szerepelnie kell');
  } else {
    warning('www.piacpro.hu', `státusz ${res.status}, location: ${loc || '-'}`);
  }
} catch (e) {
  warning('www.piacpro.hu', e.message);
}

// 5) Publikus JS bundle-ök: GIS kód és beégetett client ID jelenléte.
//    A client ID nyilvános érték; itt csak a jelenlétét jelezzük, maszkolva.
const assetUrls = [...loginHtml.matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map((m) => new URL(m[1], BASE).href);
let bundle = '';
// A login oldal lazy chunkban van: a belépő bundle-ből hivatkozott
// /assets/*.js chunkokat is követjük (csak GET, ugyanaz az origin).
const seen = new Set();
let queue = [...new Set(assetUrls)];
while (queue.length && seen.size < 250) {
  const batch = queue.splice(0, 8).filter((u) => !seen.has(u));
  if (!batch.length) break;
  const results = await Promise.all(batch.map(async (url) => {
    seen.add(url);
    try {
      const { res, text } = await get(url);
      return res.status === 200 ? text : '';
    } catch { return ''; }
  }));
  for (const text of results) {
    if (!text) continue;
    bundle += `\n${text}`;
    for (const m of text.matchAll(/["'`](\/?assets\/[A-Za-z0-9_.-]+\.js)["'`]/g)) {
      const url = new URL(`/${m[1].replace(/^\//, '')}`, BASE).href;
      if (!seen.has(url)) queue.push(url);
    }
  }
}
if (bundle) pass('JS bundle + lazy chunkok letöltve', `${seen.size} fájl, ${Math.round(bundle.length / 1024)} KB`);
if (!bundle) {
  failure('JS bundle', 'nem sikerült egyetlen bundle-t sem letölteni a /login HTML-ből');
} else {
  // Figyelem: a signInWithIdToken/signInWithOAuth nevek a supabase-js
  // könyvtárban is szerepelnek, ezért alkalmazás-specifikus jeleket nézünk.
  // Ha VITE_GOOGLE_CLIENT_ID üres volt buildkor, a bundler a teljes GIS
  // ágat kioptimalizálja (nincs gsi/client, nincs cancel_on_tap_outside).
  const checks = [
    ['GIS script URL a bundle-ben', 'accounts.google.com/gsi/client'],
    ['GIS initialize config a bundle-ben', 'cancel_on_tap_outside'],
    ['OAuth fallback jele (prompt=select_account) a bundle-ben', 'select_account'],
    ['Google gomb felirata a bundle-ben', 'Google-fiókkal'],
    ['Onboarding cél (?auth=google) a bundle-ben', 'auth=google'],
  ];
  for (const [name, needle] of checks) {
    if (bundle.includes(needle)) pass(name);
    else failure(name, `"${needle}" nem található — éles bundle eltérhet a vizsgált kódtól`);
  }
  const clientIds = [...new Set(bundle.match(/\d{6,}-[a-z0-9]+\.apps\.googleusercontent\.com/g) || [])];
  if (clientIds.length === 1) {
    const id = clientIds[0];
    pass('VITE_GOOGLE_CLIENT_ID beégetve az éles bundle-be', `${id.slice(0, 6)}…${id.slice(-30)} (nyilvános ID, maszkolva)`);
  } else if (clientIds.length > 1) {
    warning('Google client ID', `${clientIds.length} különböző client ID a bundle-ben`);
  } else {
    failure('VITE_GOOGLE_CLIENT_ID', 'nincs client ID az éles bundle-ben: GIS gomb nem jelenik meg, csak az OAuth fallback él');
  }
}

// 6) Google GIS script elérhető-e (csak GET, bejelentkezés nélkül).
try {
  const { res, text } = await get('https://accounts.google.com/gsi/client', {
    headers: { referer: `${BASE}/login` },
  });
  if (res.status === 200 && text.length > 1000) pass('GIS script elérhető', `accounts.google.com/gsi/client 200, ${text.length} bájt`);
  // A Google szerveroldali/automatizált kérést 403-mal is elutasíthat;
  // ez önmagában nem bizonyítja, hogy böngészőben nem töltődik be.
  else warning('GIS script elérhető', `szerveroldali GET státusz ${res.status} — böngészőben külön ellenőrizendő (DevTools Network: gsi/client)`);
} catch (e) {
  warning('GIS script elérhető', `${e.message} — böngészőben külön ellenőrizendő`);
}

// 7) Supabase publikus auth beállítások: Google provider be van-e kapcsolva.
//    A bundle-ben lévő publikus (anon/publishable) kulcsot használjuk, nem írjuk ki.
const supabaseUrl = (bundle.match(/https:\/\/[a-z0-9]+\.supabase\.co/) || [])[0];
const publicKey = (bundle.match(/sb_publishable_[A-Za-z0-9_-]+/) || bundle.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/) || [])[0];
if (!supabaseUrl || !publicKey) {
  warning('Supabase auth beállítások', 'publikus URL/kulcs nem található a bundle-ben, provider-állapot nem ellenőrizhető így');
} else {
  try {
    const { res, text } = await get(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: publicKey } });
    if (res.status !== 200) {
      warning('Supabase auth beállítások', `státusz ${res.status}`);
    } else {
      const settings = JSON.parse(text);
      if (settings?.external?.google === true) pass('Supabase Google provider', 'external.google = true (bekapcsolva)');
      else failure('Supabase Google provider', `external.google = ${settings?.external?.google} — Google belépés Supabase oldalon kikapcsolva lehet`);
      if (settings?.disable_signup === true) warning('Supabase regisztráció', 'disable_signup = true: új Google-felhasználó nem jöhet létre');
      else pass('Supabase regisztráció', 'disable_signup nem tiltja az új felhasználót');
    }
  } catch (e) {
    warning('Supabase auth beállítások', e.message);
  }
}

console.log(`\nÖsszesítés: ${fail} FAIL, ${warn} WARN`);
console.log('Megjegyzés: maga az élő Google-bejelentkezés (popup, nonce, onboarding, duplikáció) böngészős próbát igényel tesztfiókkal — lásd docs/google-belepes-proba-20261225.md');
process.exit(fail ? 1 : 0);
