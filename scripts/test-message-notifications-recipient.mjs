import { readFileSync } from 'node:fs';

// Vörös pontosítása (2026-12-31): ne a tulajdonos kapjon jelzést arról,
// hogy mások beszélgetnek, hanem mindenki kapjon jelzést, ha írtak neki.
const ownerMig = readFileSync('supabase/migrations/20261230231500_owner_phone_alerts.sql', 'utf8');
const mig = readFileSync('supabase/migrations/20261231100000_message_notifications_recipient.sql', 'utf8');
const card = readFileSync('src/components/MessageAlertCard.tsx', 'utf8');
const page = readFileSync('src/pages/NotificationsPage.tsx', 'utf8');

// 1. Tulajdonosi csomagban nincs üzenetjelzés a tulajdonosnak.
if (ownerMig.includes('Üzenetváltás a PiacPrón')) throw new Error('owner still alerted on messages');
if (!ownerMig.includes('drop trigger if exists notify_owner_event_trg on public.messages')) {
  throw new Error('owner migration does not drop owner trigger from messages');
}

// 2. Címzett kap jelzést: másik résztvevő, feladó magának nem.
for (const need of [
  'drop trigger if exists notify_owner_event_trg on public.messages',
  'create trigger notify_on_message_trg',
  'recipient := case when conv.buyer_id = new.sender_id',
  'recipient = new.sender_id',
  "'/chat/' || new.conversation_id::text",
  'send_my_message_test_alert',
]) {
  if (!mig.includes(need)) throw new Error('missing ' + need);
}

// 3. Jelzésben nincs üzenettartalom, csak feladó neve.
if (mig.includes('left(coalesce(new.content')) throw new Error('message content leaked into alert');
if (!mig.includes('írt neked')) throw new Error('sender name missing from alert');

// 4. Üzenetsorozat: csak első olvasatlan jelez.
if (!mig.includes('m.sender_id = new.sender_id') || !mig.includes('coalesce(m.is_read, false) = false')) {
  throw new Error('first-unread dedupe missing');
}

// 5. Bekapcsoló kártya minden bejelentkezettnek az Értesítések oldalon.
for (const need of ['Csipogjon, ha írnak neked?', 'Jelzés bekapcsolása ezen az eszközön', 'Tesztjelzés küldése', 'send_my_message_test_alert']) {
  if (!card.includes(need)) throw new Error('card missing ' + need);
}
if (!page.includes('<MessageAlertCard />')) throw new Error('card not on notifications page');

console.log('message notifications recipient PASS');
