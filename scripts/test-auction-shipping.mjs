import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n += 1; };

const lib = read('src/lib/deliveryOptions.ts');
for (const id of ['personal', 'magyar-posta', 'gls', 'courier', 'parcel-locker'])
  ok(lib.includes(`id: '${id}'`), `option ${id}`);
ok(lib.includes('Csak személyes átvétel'), 'personal only label');

const create = read('src/pages/CreateAuctionPage.tsx');
ok(create.includes('Település (kötelező)'), 'settlement required label');
ok(create.includes('Hogyan juttatod el a nyertesnek? (kötelező'), 'delivery required label');
ok(create.includes('!settlement.trim()') && create.includes('!selectedDelivery.length'), 'submit gated');
ok(create.includes('settlement: knownSettlement?.name') && create.includes('delivery_options: selectedDelivery'), 'payload fields');
ok(create.includes('lat: knownSettlement?.lat') && create.includes('lng: knownSettlement?.lng'), 'coords for distance');

const list = read('src/pages/AuctionsPage.tsx');
ok(list.includes('listing.settlement || listing.location'), 'card settlement');
ok(list.includes('deliverySummary(listing.delivery_options)'), 'card delivery');
ok(list.includes("contains('listing.delivery_options'"), 'delivery filter server');
ok(list.includes('boundingBox(center.lat') && list.includes('distanceKm(radiusCenter'), 'distance filter');
ok(list.includes('Szűrés település szerint') && list.includes('Szűrés szállítási mód szerint'), 'filter UI');

const detail = read('src/pages/AuctionDetailPage.tsx');
ok(detail.includes('Hol van + hogyan jut el a nyerteshez'), 'detail box');
ok(detail.includes('Csak személyes átvétel'), 'detail personal warning');
ok(detail.includes('listing.delivery_options.map(deliveryLabel)'), 'detail delivery labels');

const sql = read('supabase/migrations/20261219380000_auction_place_delivery.sql');
ok(sql.includes('require_auction_place_delivery'), 'sql trigger fn');
ok(sql.includes("'parcel-locker'"), 'sql locker allowed');
ok(sql.includes('as auction_place_delivery'), 'sql check value');

console.log(`test-auction-shipping: ${n} PASS`);
