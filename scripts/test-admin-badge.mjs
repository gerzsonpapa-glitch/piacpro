import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const layout = readFileSync('src/components/Layout.tsx', 'utf8');
const admin = readFileSync('src/pages/AdminPage.tsx', 'utf8');
const lib = readFileSync('src/lib/adminBadge.ts', 'utf8');
// Összesített jelvény minden forrásból, nem csak termelői kérelemből
for (const table of ['profiles','producer_applications','local_business_applications','reports','listings','jobs','job_seeker_ads','bug_reports','feedback','auth_failure_log','site_error_log']) {
  assert.ok(layout.includes(`'${table}'`), `jelvény forrása hiányzik: ${table}`);
}
assert.ok(layout.includes("unseenIds('profiles', 'registration')"), 'ma új regisztráció számít, Láttam levonással');
assert.ok(layout.includes('adminBadgeTotal(adminBadge)'), 'összesített szám');
assert.ok(layout.includes('adminBadgeBreakdown(adminBadge)'), 'bontás aria/title-ben');
assert.ok(layout.includes("navigate('/admin')") && layout.includes('Admin vezérlő, összesen'), 'fejléc Admin gomb jelvénnyel');
assert.ok(layout.includes('-right-1.5 -top-1.5'), 'jelvény felül a gomb sarkán');
assert.ok(layout.includes('setInterval(schedulePending, 60000)'), 'percenkénti frissítés');
assert.ok(layout.includes('layoutCanModerate'), 'csak admin/moderátor látja');
// Nyitott bejelentés élő státuszokkal is
assert.ok(lib.includes("'pending', 'new', 'in_progress'"), 'nyitott bejelentés státuszok');
assert.ok(admin.includes('isOpenReportStatus(r.status)'), 'admin bejelentés-jelvény ugyanaz');
// Admin tetején mai bontás
for (const text of ['új regisztráció', 'új hirdetés', 'új kérelem', 'látogató', 'visszajelzés vár']) {
  assert.ok(admin.includes(text), `admin mai bontás hiányzik: ${text}`);
}
// Csak EGY admin vezérlő: a fejléc jelvényes gombja. A régi gyorsmenü-,
// profilmenü- és mobilmenü-pont nem jöhet vissza duplikátumként.
const quickNav = readFileSync('src/components/world/HomeHeaderQuickNav.tsx', 'utf8');
const identityMenu = readFileSync('src/components/world/SystemIdentityMenu.tsx', 'utf8');
assert.ok(!quickNav.includes('/admin'), 'gyorsmenüben nincs második Admin vezérlő');
assert.ok(!identityMenu.includes('/admin'), 'profilmenüben nincs második Admin vezérlő');
assert.ok(!layout.includes('Admin / moderálás'), 'mobil menüben nincs második Admin vezérlő');
assert.equal((layout.match(/navigate\('\/admin'\)/g) || []).length, 1, 'fejlécben pontosan egy Admin gomb');
console.log('test-admin-badge: PASS');

const adminPage = readFileSync(new URL('../src/pages/AdminPage.tsx', import.meta.url), 'utf8');
assert.ok(adminPage.includes('Ki mit tud? Tulajdonos · Admin · Moderátor'), 'szerepkör-kártya jogokkal');
assert.ok(adminPage.includes("isAdmin ? 'Admin vezérlő' : 'Moderátor vezérlő'"), 'moderátornak saját vezérlőcím');
assert.ok(adminPage.includes("'auditlog'].includes(t.id)"), 'moderátor látja a naplót');
assert.ok(adminPage.includes("group: '1 · Teendő'"), 'teendő csoport elöl');
assert.ok((adminPage.match(/\{isAdmin && !initialLoading/g)||[]).length >= 4, 'moderátornak nincs admin gyorsgomb');
