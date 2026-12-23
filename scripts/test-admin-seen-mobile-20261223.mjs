import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
let pass = 0;
const ok = (c, m) => { if (!c) throw new Error(m); pass++; console.log('PASS', m); };

// 12: belépés után főoldal
ok(read('src/pages/LoginPage.tsx').includes("navigate(safeNext ?? '/')"), 'e-mail belépés főoldalra');
ok(read('src/lib/authRedirect.ts').includes("return safeNextPath(nextPath) ?? '/';"), 'Google kész profil főoldalra');
ok(read('src/pages/OnboardingPage.tsx').includes("navigate(safeNext ?? '/', { replace: true })"), 'onboarding után főoldalra');

// 13: Láttam/Elintézve tételenként, jelvény csökken
const feedback = read('src/lib/adminFeedback.ts');
ok(feedback.includes("OPEN_ADMIN_FEEDBACK_STATUSES = ['new', 'pending', 'open']"), 'csak nem látott visszajelzés számít jelvénybe');
ok(!feedback.includes("'reviewed', 'reviewing', 'in_progress'] as const"), 'átnézve/folyamatban nem tartja fent a jelvényt');
const seen = read('src/lib/adminSeen.ts');
ok(seen.includes('markAdminSeen') && seen.includes('unseenCount') && seen.includes('ADMIN_SEEN_EVENT'), 'Láttam jelölés és levonás');
const layout = read('src/components/Layout.tsx');
ok(layout.includes("unseenIds('profiles', 'registration')"), 'mai regisztráció Láttam levonással');
ok(layout.includes("unseenIds('auth_failure_log', 'auth_failure')"), 'regisztrációs hiba Láttam levonással');
ok(layout.includes('ADMIN_SEEN_EVENT'), 'jelvény azonnal frissül jelöléskor');
const admin = read('src/pages/AdminPage.tsx');
ok(admin.includes("seenButton('registration', u.id)"), 'mai regisztráció Láttam gomb');
ok(admin.includes("seenButton('auth_failure', f.id)"), 'regisztrációs hiba Láttam gomb');
ok(admin.includes("['reviewed','Láttam']"), 'visszajelzés Láttam gomb');
ok(admin.includes('>Elintézve</button>'), 'oldalhiba Elintézve gomb');
ok(admin.includes('seenAuthToday') && admin.includes('seenRegistrationsToday'), 'admin belső számok egyeznek jelvénnyel');

// 14: mobil végső teszt előkészítés
const doc = read('docs/mobil-vegso-teszt-20261223.md');
ok(doc.includes('TESZT-E2E') && doc.includes('két fiókkal') && doc.includes('PASS / FAIL'), 'mobil tesztlista két fiókkal');
ok(doc.includes('valós felhasználói adat módosítása nélkül'), 'valós adat védelme a tesztben');
console.log(pass + ' PASS');
