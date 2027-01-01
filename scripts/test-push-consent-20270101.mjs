import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let fail = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) fail += 1; };

const push = read('src/lib/pushClient.ts');
check('enablePush push_consent_at-ot is ír', /push_enabled: true, push_consent_at: nowIso/.test(push));
check('disablePush consentet töröl', /push_enabled: false, push_consent_at: null/.test(push));

const card = read('src/components/MessageAlertCard.tsx');
check('kártya consentet is lekérdez', card.includes("select('push_enabled,push_consent_at,messages')"));
check('kártya on csak consenttel', card.includes('Boolean(data?.push_consent_at)'));
check('no_push_consent külön üzenet + off', card.includes("reason?.reason === 'no_push_consent'"));

const panel = read('src/components/NotificationsPanel.tsx');
check('panel on csak consenttel', panel.includes('Boolean(data?.push_consent_at) && subscribed'));

const sql = read('supabase/migrations/20270101220000_push_consent_trigger_repair.sql');
check('migráció trigger', sql.includes('create trigger notification_preferences_consent_stamp'));
check('migráció backfill csak enabled+consent nélküli', /where push_enabled = true\s+and push_consent_at is null/.test(sql));
check('migráció ellenőrző select', sql.includes('enabled_without_consent_must_be_0'));

process.exit(fail ? 1 : 0);
