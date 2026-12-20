import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const r = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n += 1; };

// Átvétel egyeztetése gomb -> /checkout/:id, csak aktív, jóváhagyott,
// nem saját hirdetésnél, bejelentkezve.
const detail = r('src/pages/ListingDetailPage.tsx');
ok(detail.includes("navigate(`/checkout/${listing.id}`)"), 'pickup button routes to checkout');
ok(detail.includes("const canBuy = !isOwner && listing.status === 'active' && !moderationPending && user;"), 'pickup button guard');

// Checkout: ellenálló lekérdezés, mint a részletezőn (teljes/core/minimális),
// nem egyetlen törékeny teljes lekérdezés.
const checkout = r('src/pages/CheckoutPage.tsx');
ok(checkout.includes('runResilient('), 'checkout resilient query');
ok(checkout.includes('CORE_LISTING_DETAIL_COLUMNS'), 'checkout core tier');
ok(checkout.includes('MINIMAL_LISTING_DETAIL_COLUMNS'), 'checkout minimal tier');
ok(checkout.includes('seller:profiles(${CORE_PROFILE_COLUMNS})'), 'checkout core seller join');
ok(!checkout.includes(".select(`${PUBLIC_LISTING_COLUMNS}, seller:profiles("), 'no single fragile full query');

// Minimális fokozaton is megvan minden, ami a checkouthoz kell:
// eladó (beszélgetés-kontextus), szállítási módok, kép, ár, moderáció.
const resilient = r('src/lib/resilientQuery.ts');
const minimal = resilient.match(/MINIMAL_LISTING_DETAIL_COLUMNS =\s*'([^']+)'/)?.[1] ?? '';
for (const col of ['seller_id', 'delivery_options', 'images', 'price', 'title', 'status', 'moderation_status']) {
  ok(minimal.split(',').includes(col), `minimal detail column ${col}`);
}

// Betöltési hiba != nem elérhető hirdetés: külön állapot újrapróbálással.
ok(checkout.includes('setLoadError(true)'), 'load error state set on query error');
ok(checkout.includes('A hirdetést most nem sikerült betölteni.'), 'honest load error text');
ok(checkout.includes('Újrapróbálom'), 'retry button');
ok(checkout.includes('if (error) { setLoadError(true); return; }'), 'error does not become unavailable');

// Függő moderáció és érvénytelen azonosító kezelése.
ok(checkout.includes("row.moderation_status !== 'active'"), 'pending moderation blocked at checkout');
ok(checkout.includes('[0-9a-f]{8}-[0-9a-f]{4}'), 'uuid guard');

// Beszélgetés hirdetés-kontextussal jön létre, üzenettel együtt.
ok(checkout.includes("context: { kind: 'listing', listingId: listing.id }"), 'conversation listing context');
ok(checkout.includes('sendConversationMessage({'), 'message sent after conversation create');

console.log(`test-checkout-pickup: ${n} PASS`);
