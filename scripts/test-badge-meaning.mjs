import fs from 'node:fs';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
let n = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } n++; console.log('PASS', m); };
const community = read('src/lib/community.ts');
const bell = read('src/components/NotificationsPanel.tsx');
const rules = read('src/pages/RulesPage.tsx');
// „Ellenőrzött” csak admin-jelre
ok(/if \(profile\.verified \|\| profile\.is_verified\)/.test(community), 'Ellenőrzött csak verified/is_verified alapján');
ok(!community.includes('profile.is_verified || profile.is_producer_approved'), 'termelői jóváhagyás nem mosódik az Ellenőrzöttbe');
ok(community.includes("label: 'Jóváhagyott termelő'"), 'jóváhagyott termelő külön jelvény');
ok(community.includes("label: 'Megbízható eladó'"), 'aktivitás Megbízható eladó, nem Ellenőrzött');
ok(!community.includes("label: 'Ellenőrzött eladó'"), 'nincs Ellenőrzött eladó felirat');
// Harang: nincs hamis számjelvény aktív keresésekből
ok(!bell.includes('badgeCount'), 'harangon nincs számjelvény');
ok(!/searches\.filter\(\(s\) => s\.notify\)\.length \+/.test(bell), 'aktív keresés nem számolódik jelvénynek');
ok(bell.includes('aria-label="Értesítések és mentett keresések"'), 'harang aria felirat szám nélkül');
// Szabályzat ugyanazt mondja
ok(rules.includes('„Jóváhagyott termelő” a termelői kérelem jóváhagyását'), 'szabályzat szétválasztja a jelvényeket');
console.log(`badge-meaning: ${n} PASS, 0 FAIL`);
