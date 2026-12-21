import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const r = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n += 1; };

// Egy forrás: a tisztázás a deliveryOptions-ban él, nem szétszórva.
const lib = r('src/lib/deliveryOptions.ts');
ok(lib.includes('export const DELIVERY_CLARIFICATION'), 'clarification constant exists');
ok(lib.includes('A PiacPro nem rendel futárt és nem szállít'), 'clarification says no courier ordering');
ok(lib.includes('az eladó adja fel maga a csomagot'), 'clarification says seller posts it');
ok(lib.includes('Szállítási díjat nem írunk ki'), 'clarification says no fee is shown');
ok(lib.includes('pontos díjat az eladó mondja meg'), 'clarification exact fee from seller');
ok(lib.includes('export const DELIVERY_CLARIFICATION_SHORT'), 'short clarification exists');

// Hirdetésfeladás + szerkesztés: tisztázó doboz és eladói feladat minden módnál.
for (const page of ['src/pages/CreateListingPage.tsx', 'src/pages/EditListingPage.tsx']) {
  const s = r(page);
  ok(s.includes('{DELIVERY_CLARIFICATION}'), `${page} shows clarification`);
  ok(s.includes('Te adod fel magad a GLS-nél — a PiacPro nem rendeli meg helyetted'), `${page} GLS seller task`);
  ok(s.includes('Te adod fel magad a Postán'), `${page} Posta seller task`);
  ok(s.includes('Te rendeled és adod fel magad a választott futárnál'), `${page} courier seller task`);
  ok(s.includes('Te adod fel magad a csomagautomatában'), `${page} locker seller task`);
}

// Átvétel-egyeztetés (checkout): vevő is látja, cím nem megy futárnak,
// az eladónak küldött üzenet is kimondja, ki intézi a feladást.
const checkout = r('src/pages/CheckoutPage.tsx');
ok(checkout.includes('Hogyan jut el hozzád?'), 'checkout heading asks how it reaches buyer');
ok(checkout.includes('{DELIVERY_CLARIFICATION}'), 'checkout shows clarification');
ok(checkout.includes('Az eladó adja fel maga a GLS-nél'), 'checkout GLS note');
ok(checkout.includes('futárnak a PiacPro nem továbbítja'), 'checkout address not forwarded to courier');
ok(checkout.includes('A feladást kérlek te intézd, a PiacPro nem rendel futárt'), 'seller message states who posts');
ok(checkout.includes('Szállítási díjat nem írunk ki'), 'checkout summary no fee shown');

// Aukció feladás + részletező: rövid tisztázás licit előtt is.
ok(r('src/pages/CreateAuctionPage.tsx').includes('DELIVERY_CLARIFICATION_SHORT'), 'auction create short clarification');
ok(r('src/pages/AuctionDetailPage.tsx').includes('DELIVERY_CLARIFICATION_SHORT'), 'auction detail short clarification');

// Szabályzat, biztonság, útmutató: ugyanaz az üzenet, nem csak hirdetésre hegyezve.
ok(r('src/pages/RulesPage.tsx').includes('nincs online fizetés és futárrendelés'), 'rules summary no courier ordering');
ok(r('src/pages/SafetyPage.tsx').includes('futárt sem rendelünk'), 'safety intro no courier ordering');
ok(r('src/pages/SafetyPage.tsx').includes('futárt sem rendel senki helyett'), 'safety scam link card');
ok(r('src/pages/HowItWorksPage.tsx').includes('futárt sem rendelünk senki helyett'), 'guide hero no courier ordering');


// Árat csak akkor írunk ki, ha tényleg annyi: bizonyítatlan tájékoztató
// szállítási díjak és szállítási idők nem szerepelhetnek a felületeken.
for (const page of ['src/pages/CreateListingPage.tsx', 'src/pages/EditListingPage.tsx', 'src/pages/CheckoutPage.tsx', 'src/lib/deliveryOptions.ts']) {
  const s = r(page);
  for (const bad of ['1790', '1490', '1990', '1290', 'tájékoztató díj', 'Tájékoztató összeg', 'opt.price', 'deliveryOption.price', '1–2 munkanap', '2–4 munkanap']) {
    ok(!s.includes(bad), `${page} has no unproven ${bad}`);
  }
  ok(s.includes('Díj') || s.includes('díjat'), `${page} fee agreed with other party`);
}
ok(r('src/pages/CheckoutPage.tsx').includes("feeLabel: 'Díj: egyeztetés szerint'"), 'checkout fee by agreement');
ok(r('src/pages/CreateListingPage.tsx').includes("feeLabel: 'Díját a vevővel egyeztetitek'"), 'create fee by agreement');
console.log(`test-delivery-clarification total: ${n} PASS`);
