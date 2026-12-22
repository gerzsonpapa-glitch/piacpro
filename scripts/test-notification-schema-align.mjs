import fs from "node:fs";
const read = (p) => fs.readFileSync(p, "utf8");
let n = 0;
const ok = (c, m) => { if (!c) throw new Error(m); n++; };

// Repo gyökeréből futtatva (push előtt a csomag fájljai bemásolva):
const mig = read("supabase/migrations/20261221130000_notification_outbox_live_schema_align.sql");
const sender = read("supabase/functions/notification-sender/index.ts");

ok(mig.includes("status = case when status = 'pending' then 'queued'"), "pending->queued backfill");
ok(mig.includes("alter column status set default 'queued'"), "queued default");
ok(mig.includes("'queued', 'pending', 'sending', 'sent', 'failed', 'skipped'"), "status check bővítve");
ok(mig.includes("'community', 'system', 'auction'"), "auction kind engedélyezve");
ok(mig.includes("add column if not exists title text"), "title oszlop pótolva");
ok(mig.includes("payload ->> 'title'"), "payload backfill");
ok(mig.includes("create function public.claim_notification_outbox"), "claim RPC létrejön");
ok(mig.includes("for update skip locked"), "claim SKIP LOCKED");
ok(mig.includes("o.status in ('queued', 'pending')"), "claim queued+pending");
ok(mig.includes("locked_at < now() - interval '15 minutes'"), "stale lock újra-foglalható");
ok(mig.includes("grant execute on function public.claim_notification_outbox"), "claim service_role grant");
ok(mig.includes("p_dedupe_key, 'queued', v_when, v_when"), "enqueue queued státusszal ír");
ok(!/delete\s+from\s+public\.notification_outbox/i.test(mig), "migráció nem töröl outbox sort");

ok(!sender.includes('status: "pending"'), "sender nem ír pending státuszt");
ok(sender.includes('status: "queued"'), "sender retry queued státuszt ír");
ok(!sender.includes("locked_by: null"), "sender nem ír locked_by-t patchben");
ok(sender.includes("provider_message_id: result.providerMessageId"), "sender visszaírja provider_message_id-t (oszlop migrációval pótolva)");
ok(sender.includes("normalizeRow"), "sender payload-normalizálás");
ok(sender.includes("rpc/claim_notification_outbox"), "sender claim RPC-t hív");
ok(sender.indexOf("emailConfigured") < sender.indexOf("rpc/claim_notification_outbox"),
  "konfiguráció-ellenőrzés sorfoglalás előtt");

console.log(`test-notification-schema-align: ${n} PASS`);
