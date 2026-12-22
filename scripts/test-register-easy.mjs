import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
let failed = 0;
const ok = (cond, label) => { if (!cond) { failed += 1; console.error('FAIL', label); } };

const register = read('src/pages/RegisterPage.tsx');
const login = read('src/pages/LoginPage.tsx');

// Google elöl, hangsúlyosan, mindkét oldalon: a Google gomb a form előtt van.
for (const [name, src] of [['RegisterPage', register], ['LoginPage', login]]) {
  ok(src.indexOf('GoogleSignInButton') > -1 && src.indexOf('GoogleSignInButton') < src.indexOf('<form'),
    `${name}: Google gomb az e-mailes form előtt`);
  ok(src.includes('Leggyorsabb'), `${name}: Leggyorsabb jelzés a Google úton`);
}
ok(register.includes('nincs visszaigazoló levél'), 'regisztráció: Google úton nincs visszaigazoló levél');
ok(register.includes('Nincs visszaigazoló levél: regisztráció után azonnal bent vagy'), 'regisztráció: megerősítés kikapcsolva, azonnali belépés őszintén kiírva');
ok(!register.includes('megerősítő linket küldünk'), 'regisztráció: nem ígér megerősítő levelet');

// Megerősítő képernyő: nem zsákutca — újraküldés + nézelődés közben.
ok(register.includes("supabase.auth.resend") && register.includes("type: 'signup'"),
  'megerősítő levél újraküldése bekötve');
ok(register.includes('Addig is nézelődök') && register.includes("navigate('/search')"),
  'megerősítés közben nézelődés');
ok(register.includes('Már majdnem kész vagy'), 'megerősítő képernyő barátságos cím');
// Confirm email kikapcsolva (2026-12-22, Vörös döntése): az azonnali
// belépés ígérete csak ezzel a beállítással igaz — ha visszakapcsoljuk,
// ezt a tesztet és a szöveget együtt kell visszaírni.

if (failed) { console.error(`${failed} register-easy teszt bukott`); process.exit(1); }
console.log('test-register-easy: PASS');
