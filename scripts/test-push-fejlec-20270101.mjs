import fs from 'node:fs';
const read = (p) => fs.readFileSync(p, 'utf8');
let n = 0;
const ok = (c, m) => { if (!c) throw new Error(m); n++; };
const card = read('src/components/MessageAlertCard.tsx');
ok(!card.includes('A tesztjelzés nem ment ki, mert a push nincs bekapcsolva.'), 'generic push-off message removed');
ok(card.includes('Ok: ${reason.reason}'), 'real reason shown');
ok(card.includes('Array.isArray(data)'), 'array RPC shape handled');
const layout = read('src/components/Layout.tsx');
ok(layout.includes('w-[116px] max-w-[32vw]'), 'logo unchanged');
ok(layout.includes('hidden md:inline-flex min-h-[44px] min-w-[44px]'), 'admin shield md+');
ok(layout.includes('max-[359px]:hidden'), 'search hidden under 360');
ok(layout.includes("label: 'Admin vezérlő'"), 'admin in mobile menu');
const mig = read('supabase/migrations/20270101233000_push_test_reason_repair.sql');
for (const need of ['no_push_enabled', 'no_push_consent', 'no_push_subscription', 'active_subscriptions', 'push_outbox_last_6h']) {
  ok(mig.includes(need), 'migration ' + need);
}
console.log(`PASS ${n}/${n}`);
