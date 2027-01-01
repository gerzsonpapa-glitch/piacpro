import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const migration = read('supabase/migrations/20270101193000_notification_repair.sql');
const page = read('src/pages/NotificationsPage.tsx');
const ownerCard = read('src/components/OwnerAlertCard.tsx');
const messageCard = read('src/components/MessageAlertCard.tsx');

// Migráció: hiányzó RPC-k pótlása, címzett-logika, index-független enqueue.
for (const needle of [
  'create or replace function public.send_my_message_test_alert()',
  'create or replace function public.get_my_auction_outcomes()',
  'create or replace function public.notify_on_message()',
  'create or replace function public.enqueue_notification(',
  'create or replace function public.enqueue_notification_both(',
  "notify pgrst, 'reload schema'",
  'drop trigger if exists notify_owner_event_trg on public.messages',
  'recipient := case when conv.buyer_id = new.sender_id',
  "'/chat/' || new.conversation_id::text",
]) assert.ok(migration.includes(needle), `migráció tartalmazza: ${needle}`);
const migrationCode = migration.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
assert.ok(!/on conflict/i.test(migrationCode),
  'enqueue nem függ ON CONFLICT indexre');
assert.ok(!/drop table|delete from|truncate/i.test(migration),
  'migráció nem töröl adatot');
// Jelzésben nincs üzenettartalom.
assert.ok(!migration.includes('new.content ||'), 'jelzés nem tartalmaz üzenettartalmat');

// Értesítések oldal: forrásenkénti hiba, részleges hiba nem viszi el az oldalt.
assert.ok(page.includes('serverFailures === serverSources'),
  'betöltési hiba csak teljes szerverhiba esetén');
assert.ok(!page.includes('if (auctionError) throw auctionError;\n          if (Array.isArray(auctions))') ||
  page.includes('serverFailures += 1'), 'aukció-RPC hiba külön kezelve');
assert.ok(page.includes('10_000'), 'lekérdezés időkorlátos, nem akad be örökre');

// Kártyák: valós hibakód látszik, tulajdonosi szöveg címzett-logikát mond.
assert.ok(ownerCard.includes('Hibakód:'), 'tulajdonosi teszt hibakódot mutat');
assert.ok(messageCard.includes('Hibakód:'), 'saját teszt hibakódot mutat');
assert.ok(ownerCard.includes('Mások beszélgetéséről nem kapsz jelzést'),
  'tulajdonosi kártya nem ígér jelzést mások beszélgetéséről');
assert.ok(!ownerCard.includes('felhasználók írnak egymásnak'),
  'régi tulajdonosi szöveg eltűnt');

console.log('PASS test-notification-repair-20270101');
