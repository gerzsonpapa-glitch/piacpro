import fs from 'node:fs';
import assert from 'node:assert';
const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log('PASS', m); };

const utils = read('src/lib/utils.ts');
const seg = utils.slice(utils.indexOf('JOB_CATEGORY_GROUPS'), utils.indexOf('JOB_CATEGORIES ='));
const groups = [...seg.matchAll(/label: '([^']+)', categories: \[([^\]]+)\]/g)];
ok(groups.length === 12, `12 főcsoport (${groups.length})`);
const subs = groups.flatMap((g) => [...g[2].matchAll(/'([^']+)'/g)].map((m) => m[1]));
ok(subs.length === 121, `121 alkategória megmaradt (${subs.length})`);
ok(new Set(subs).size === subs.length, 'nincs duplikált alkategória');
for (const c of ['Targoncavezető', 'Kertész / Parkfenntartó', 'Szoftverfejlesztő / Programozó', 'Egyéb'])
  ok(subs.includes(c), `meglévő kategórianév változatlan: ${c}`);
ok(utils.includes('jobCategoryGroupOf') && utils.includes('jobCategoriesOfGroup'), 'főcsoport segédfüggvények');

const jobs = read('src/pages/JobsPage.tsx');
ok(!jobs.includes('JOB_CATEGORIES.map'), 'nincs 121 elemes lapos kategóriasor');
ok((jobs.match(/<JobCategoryChips/g) || []).length >= 3, 'kétszintű szűrő állásnál, szűrőpanelben és álláskeresőnél');
ok(jobs.includes("query.in('category', [...jobCategoriesOfGroup(categoryGroup)])"), 'főcsoport szűrés alkategóriákra');
ok(jobs.includes("query.in('category', [...jobCategoriesOfGroup(seekerCategoryGroup)])"), 'álláskereső főcsoport szűrés');
ok(jobs.includes('<optgroup'), 'feladásnál csoportos választó marad');

const types = read('src/lib/types.ts');
ok(types.includes('BUSINESS_TYPE_DESCRIPTIONS'), 'központi vállalkozó típusmagyarázat');
ok(types.includes('Kerti munka') || types.includes('kerti munka'), 'kerti munka példa a magyarázatban');
ok(types.includes('Csak ha saját üzleted'), 'Helyi bolt csak üzlet esetén');

const setup = read('src/pages/BusinessSetupPage.tsx');
ok(!setup.includes("businessType: 'shop'"), 'alapértelmezett típus nem Helyi bolt');
ok(setup.includes("businessType: 'service'"), 'alapértelmezett típus Szolgáltató');
ok(setup.includes('Milyen vállalkozásként jelensz meg?'), 'jogosultság-kérésnél típusválasztó magyarázattal');
ok(setup.includes('szerkesztéskor is módosítható'), 'meglévő vállalkozás típusa javítható');
ok(setup.includes('Ha korábban rossz típus került be'), 'rossz típus javítására segítség');

const local = read('src/pages/LocalBusinessesPage.tsx');
ok(local.includes('BUSINESS_TYPE_DESCRIPTIONS'), 'vállalkozás listán típusmagyarázat');
ok(local.includes('Kerti munka és más szolgáltatás a Szolgáltató'), 'listán félreértés elleni segítség');

console.log(`\n${n} PASS`);
