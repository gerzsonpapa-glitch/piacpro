// 9. értesítési javítócsomag regresszió (2026-12-22):
// átmeneti hiba retry, digest összevonás, dedupe időablak, őszinte címkék,
// cron fejléc dokumentáció, linkvédelem.
import { readFileSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(root + p, 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) pass++; else { fail++; console.error('FAIL', name); } };

const sender = read('supabase/functions/notification-sender/index.ts');
check('prefs átmeneti hiba retry', sender.includes('preferences_fetch_failed'));
check('email átmeneti hiba retry', sender.includes('user_email_fetch_failed'));
check('megerősítetlen cím skipped', sender.includes('user_email_unconfirmed'));
check('push feliratkozás átmeneti hiba retry', sender.includes('push_subscriptions_fetch_failed'));
check('provider_message_id visszaírás', sender.includes('provider_message_id: result.providerMessageId'));
check('patch hiba számolva', sender.includes('patch_failed'));
check('hálózati időkorlát', (sender.match(/AbortSignal\.timeout/g) || []).length >= 2);
check('digest összevonás', sender.includes('PiacPro összefoglaló:') && sender.includes('digestLeader'));
check('push payload vágás és tag', sender.includes('row.body.slice(0, 500)') && sender.includes('tag:'));
check('részleges push hiba figyelmeztetés', sender.includes('partial_push_failure'));
check('sender éles állapot', sender.includes('éles (2026-12-21 óta'));

const migration = read('supabase/migrations/20261222210000_notification_digest_dedupe_window.sql');
check('digest ütemezés függvény', migration.includes('notification_digest_due'));
check('napi 08:00', migration.includes("time '08:00'"));
check('heti hétfő 08:00', migration.includes("date_trunc('week'"));
check('dedupe napi kulcs ár', migration.includes("'price:'") && migration.includes('YYYY-MM-DD'));
check('dedupe napi kulcs mentett keresés', migration.includes('saved:') && migration.includes('pricealert:'));
check('takarító függvény 90 nap', migration.includes('cleanup_notification_outbox') && migration.includes('90'));
check('url fordított perjel tiltás migrációban', migration.includes("in p_url_path) = 0"));
check('migráció élő outbox sémát használ', migration.includes('insert into public.notification_outbox') && migration.includes("table_name = 'notification_outbox'"));
check('migráció nem használ notifications dedupe_key-t', !/public\.notifications\b/.test(migration.replace(/--.*$/gm, '')));
check('migráció nem használ notification_deliveries táblát', !/public\.notification_deliveries\b/.test(migration.replace(/--.*$/gm, '')));
check('migráció nem hoz létre táblát/oszlopot', !/create table|add column/i.test(migration));
check('enqueue index nélkül is dedupe-ol', migration.includes('not exists (') && migration.includes('unique_violation'));
check('árcsökkenés seller_id-t használ', migration.includes('fav.user_id <> new.seller_id') && !migration.includes('fav.user_id <> new.user_id'));

const panel = read('src/components/NotificationsPanel.tsx');
check('panel őszinte digest szöveg', panel.includes('reggel 8-kor') && panel.includes('egy levélben összevonva'));
check('panel nem csak felületet ígér', !panel.includes('A felületen jelezzük'));

const saved = read('src/lib/savedSearch.ts');
check('mentett keresés címke őszinte', saved.includes('Azonnal (e-mail és push') && saved.includes('Másnap reggel (e-mail és push'));
check('régi félrevezető címke nincs', !saved.includes('Felületi jelzés'));

const docs = read('docs/ai-ertesites-aktivalas-4-8.md') + read('docs/notifications.md');
check('cron fejléc helyes', docs.includes('x-notification-cron-secret') && !/(?<!notification-)x-cron-secret/.test(docs));
check('docs éles állapot', docs.includes('éles 2026-12-21 óta') || docs.includes('élesítve 2026-12-21'));

const sw = read('public/sw.js');
check('sw fordított perjel tiltás', sw.includes('u0000'));
check('sw tag és navigáció hiba', sw.includes('data.tag') && sw.includes('.catch(() => self.clients.openWindow'));

console.log(`notification-fixpack-20261222: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
