import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n); };

const lib = read('src/lib/siteVisitors.ts');
const app = read('src/App.tsx');
const admin = read('src/pages/AdminPage.tsx');
const mig = read('supabase/migrations/20261222080000_site_visitor_stats.sql');
const migAdmin = read('supabase/migrations/20261222090000_site_visitor_admin_group.sql');
const legal = read('src/lib/legalOperator.ts');
const rules = read('src/pages/RulesPage.tsx');

// Pure path-group logic, executed for real.
const start = lib.indexOf('export function siteVisitorPathGroup');
const end = lib.indexOf('export interface SiteVisitorDay');
const src = lib.slice(start, end)
  .replace('export function siteVisitorPathGroup(pathname: string): SiteVisitorPathGroup | null',
    'function siteVisitorPathGroup(pathname)');
const { siteVisitorPathGroup } = new Function(`${src}; return { siteVisitorPathGroup };`)();

ok(siteVisitorPathGroup('/') === 'fooldal', 'főoldal csoport');
ok(siteVisitorPathGroup('/search?q=titkos+kereses') === 'hirdetesek', 'keresőszó nem marad benne');
ok(siteVisitorPathGroup('/listing/6fd454e8-1caf-4169-aa3d-b3d0d55e78d2') === 'hirdetes', 'hirdetés-azonosító nem marad benne');
ok(siteVisitorPathGroup('/jobs/abc') === 'allasok', 'állás csoport');
ok(siteVisitorPathGroup('/producers/abc') === 'termelok', 'termelő csoport');
ok(siteVisitorPathGroup('/helyi-vallalkozasok/abc') === 'vallalkozasok', 'vállalkozás csoport');
ok(siteVisitorPathGroup('/admin') === 'admin', 'admin felület külön csoportként mérődik');
ok(siteVisitorPathGroup('/admin?tab=users') === 'admin', 'admin fül paramétere nem marad benne');
ok(siteVisitorPathGroup('/ismeretlen-oldal') === 'egyeb', 'ismeretlen oldal egyéb csoport');

ok(app.includes('recordSiteVisit(router.path)'), 'oldalváltáskor mér');
ok(lib.includes("p_path_group: pathGroup") && !lib.includes('document.referrer') && !lib.includes('navigator.userAgent'),
  'csak oldalcsoport megy ki, hivatkozó/böngészőazonosító nem');
ok(lib.includes('COUNTED_PREFIX') && lib.includes('viewDayKey(now)'),
  'munkamenet+nap dedupe frissítés ellen');

ok(mig.includes('md5(p_visitor_token || \':\' || v_day::text)'),
  'naponta változó token-lenyomat, napok között nem összeköthető');
ok(!/ip_address|user_agent|referrer|query_string/i.test(mig),
  'migráció nem tárol IP-t, böngészőt, hivatkozót, keresőszót');
ok(mig.includes('revoke all on table public.site_visitor_days from public, anon, authenticated')
  && mig.includes('revoke all on table public.site_pageview_days from public, anon, authenticated'),
  'táblák közvetlenül nem olvashatók');
ok(mig.includes('where public.is_admin()'), 'statisztika csak tulajdonos/admin');
ok(mig.includes("grant execute on function public.record_site_visit(text, text)")
  && mig.includes('to anon, authenticated'), 'rögzítés vendégnek is megy');
ok(mig.includes('site_visitor_stats_rpc = 2'), 'ellenőrző érték a migráció végén');
ok(mig.includes('v_day - 400'), '400 napos megőrzési korlát');

ok(admin.includes("supabase.rpc('get_site_visitor_stats')"), 'admin lekéri a látogatószámot');
ok(admin.includes('Látogató ma') && admin.includes('Látogató 30 nap alatt')
  && admin.includes('Legnézettebb oldalak (30 nap)'), 'admin kártyák és top oldalak');
ok(admin.includes('még nincs élesítve') && admin.includes('20261222090000_site_visitor_admin_group.sql'),
  'migráció előtt őszinte hiányjelzés, nem hamis 0');
ok(admin.includes('Közelítő szám'), 'admin jelzi a szám közelítő jellegét');

ok(legal.includes('Látogatószám mérése') && legal.includes('400 napig'),
  'adatvédelem leírja a mérést és megőrzést');
ok(rules.includes('saját, adatvédelem-barát méréssel')
  && !rules.includes('látogatottságmérő követőkódot (például Google Analytics vagy Meta-pixel) jelenleg nem használunk'),
  'szabályzat nem állítja többé, hogy nincs mérés');


ok(/client\.rpc\(\s*'record_site_visit'/.test(lib) && mig.includes('function public.record_site_visit(')
  && admin.includes("supabase.rpc('get_site_visitor_stats')") && mig.includes('function public.get_site_visitor_stats()'),
  'frontend és migráció RPC-nevei pontosan egyeznek');
ok(!lib.includes('register_site_visit') && !admin.includes('register_site_visit') && !mig.includes('register_site_visit'),
  'rossz register_site_visit név sehol nincs');
const rpcArgsStart = lib.indexOf('export function recordSiteVisitArgs');
const rpcArgsEnd = lib.indexOf('function safeSessionStorage');
const rpcArgsSrc = lib.slice(rpcArgsStart, rpcArgsEnd)
  .replace(/export function recordSiteVisitArgs\(\s*visitorToken: string,\s*pathGroup: SiteVisitorPathGroup,\s*\): RecordSiteVisitArgs/,
    'function recordSiteVisitArgs(visitorToken, pathGroup)');
const { recordSiteVisitArgs } = new Function(`${rpcArgsSrc}; return { recordSiteVisitArgs };`)();
const rpcArgs = recordSiteVisitArgs('token-123', 'admin');
ok(Object.keys(rpcArgs).join(',') === 'p_visitor_token,p_path_group'
  && rpcArgs.p_visitor_token === 'token-123'
  && rpcArgs.p_path_group === 'admin',
  'RPC paraméterek pontos neve és sorrendje: p_visitor_token, p_path_group');
ok(lib.includes("recordSiteVisitArgs(getOrCreateViewerToken(), group)")
  && [mig, migAdmin].every((sql) => /create function public\.record_site_visit\(\s*p_visitor_token text,\s*p_path_group text\s*\)/.test(sql)),
  'frontend RPC és SQL függvény paramétersorrendje pontosan egyezik');
ok(!/p_path_group\s*:\s*group,\s*p_visitor_token/.test(lib),
  'fordított RPC paramétersorrend nincs a frontendben');
ok(lib.indexOf("session?.setItem(key, '1')") > lib.search(/client\.rpc\(\s*'record_site_visit'/),
  'dedupe jelölés csak sikeres RPC után, hiba után újrapróbálható');


ok(mig.includes("'admin', 'egyeb'") && migAdmin.includes("'admin', 'egyeb'"),
  'mindkét migráció engedi az admin oldalcsoportot');
ok(migAdmin.includes('create table if not exists public.site_visitor_days')
  && migAdmin.includes('function public.record_site_visit(')
  && migAdmin.includes('function public.get_site_visitor_stats()')
  && migAdmin.includes('site_visitor_stats_rpc = 2'),
  'admin-javító migráció önmagában is létrehozza a teljes mérést');
ok(admin.includes('saját adminmegnyitásod is számít'),
  'admin őszintén jelzi, hogy a saját megnyitás is számít');
ok([mig, migAdmin].every((sql) =>
  sql.includes('drop function if exists public.record_site_visit(text, text);')
  && sql.includes('drop function if exists public.get_site_visitor_stats();')
  && sql.includes('add column if not exists visited_on date')
  && sql.includes('add column if not exists viewed_on date')
  && sql.includes("notify pgrst, 'reload schema';")
  && sql.includes('has_admin_group')),
  'mindkét migráció idempotens: hiányzó tábla/oszlop pótlás és függvénycsere visszatérési típus változásakor is');
ok(lib.includes("piacpro_site_visit_v2_"), 'régi session-jelölés nem zárja ki az újrarögzítést migráció után');
ok(lib.includes('new Map<string, Promise<boolean>>()') && lib.includes('const existing = inFlightVisits.get(key)'),
  'párhuzamos App/Admin hívás ugyanazt a rögzítést várja meg');
ok(lib.includes("logFailedOperation(") && lib.includes("'Látogatószám rögzítése'") && lib.includes('attempt < 2'),
  'rögzítési hiba újrapróbálás után admin Oldalhibák naplóba kerül, nem csendben 0');
ok(admin.indexOf("await recordSiteVisit('/admin')") < admin.indexOf("supabase.rpc('get_site_visitor_stats')"),
  'admin előbb rögzíti a megnyitást, utána olvassa a statisztikát');
ok(admin.includes('visitorStatsError') && admin.includes('role="alert"')
  && admin.includes('Az adminmegnyitás rögzítése nem sikerült')
  && lib.includes("message: `${group}: ${detail.message || 'Ismeretlen hiba'}`"),
  'admin felületen és Oldalhibák naplóban látható a látogatószám hiba pontos oka');
ok(app.includes("window.addEventListener('online', retry)") && app.includes("window.addEventListener('focus', retry)"),
  'sikertelen rögzítés online/fókusz esetén újrapróbálható');
ok([mig, migAdmin].every((sql) =>
  sql.includes('PK(day, visitor_id)')
  && sql.includes('PK(day, path_group)')
  && sql.includes('coalesce(visited_on, day::date)')
  && sql.includes('coalesce(viewed_on, day::date)')
  && sql.includes("nullif(btrim(visitor_id::text), '''')")
  && sql.includes("'legacy-' || md5(ctid::text")
  && sql.includes("visitor_key = 'legacy-aggregate'")),
  'régi day/visitor_id sorok kitöltődnek, null kulcs sem vész el');
ok([mig, migAdmin].every((sql) =>
  sql.includes('add constraint site_visitor_days_visited_visitor_key_key\n      unique (visited_on, visitor_key)')
  && sql.includes('add constraint site_pageview_days_viewed_visitor_path_key\n      unique (viewed_on, visitor_key, path_group)')
  && sql.includes('has_visitor_unique')
  && sql.includes('has_pageview_unique')
  && sql.includes('as visitor_null_keys')
  && sql.includes('as pageview_null_keys')),
  'külön UNIQUE ad ON CONFLICT célt, ellenőrzéssel');
ok([mig, migAdmin].every((sql) =>
  sql.includes('sum(view_count) as total_count')
  && sql.includes('check (view_count >= 1)')
  && !sql.includes('check (view_count between 1 and 200)')
  && sql.includes('when public.site_pageview_days.view_count < 200')),
  'duplikált oldalnézés összeadódik, régi 200 fölötti összesítés sem vész el');
ok([mig, migAdmin].every((sql) =>
  sql.includes("column_name = 'visitor_id'")
  && sql.includes('alter column %I set default %s')
  && sql.includes("notify pgrst, 'reload schema';")),
  'régi kötelező oszlop alapértéket kap, PostgREST cache frissül');

ok([mig, migAdmin].every((sql) =>
  sql.indexOf('add constraint site_pageview_days_viewed_visitor_path_key')
    < sql.indexOf('Régi PK/UNIQUE eldobása')
  && sql.includes("con.contype in ('p', 'u')")
  && sql.includes("c.cols @> array['day', 'visitor_id']::name[]")
  && sql.includes("c.cols @> array['day', 'path_group']::name[]")
  && sql.includes('drop constraint %I')
  && sql.includes('külső kulcs hivatkozik rá')
  && sql.includes('drop index if exists %s')
  && sql.includes('alter column day drop not null')
  && sql.includes('alter column visitor_id drop not null')
  && sql.includes('as old_pk_removed')),
  'régi PK/unique csak új UNIQUE után dobódik el, FK-védelemmel, régi oszlop nem akadályoz');
console.log(`admin-csoport ellenőrzés kész`);
console.log(`\n${pass}/${pass + fail} PASS`);
if (fail) process.exit(1);
