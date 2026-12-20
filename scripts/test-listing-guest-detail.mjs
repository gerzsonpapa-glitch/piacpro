import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const r = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n += 1; };

// Nyilvános láthatóság: moderáció is számít, nem csak státusz.
const vis = r('src/lib/closedVisibility.ts');
ok(vis.includes('moderation_status?: string | null'), 'listing like moderation field');
ok(vis.includes("l.moderation_status !== 'active'"), 'pending/hidden/rejected not public');
ok(vis.includes('or(moderation_status.is.null,moderation_status.eq.active)'), 'or-filter moderation clause');
ok((vis.match(/and\(\$\{moderation\}/g) || []).length === 4, 'every or-branch moderation-guarded');

// Core/minimal fokozat sem vak a moderációra.
const resilient = r('src/lib/resilientQuery.ts');
const core = resilient.match(/CORE_LISTING_COLUMNS =\s*'([^']+)'/)?.[1] ?? '';
const minimal = resilient.match(/MINIMAL_LISTING_COLUMNS = '([^']+)'/)?.[1] ?? '';
for (const [label, cols] of [['core', core], ['minimal', minimal]]) {
  ok(cols.includes('moderation_status'), `${label} moderation column`);
  ok(cols.includes('sold_at') && cols.includes('ended_at'), `${label} closed window columns`);
  ok(cols.includes('status') && cols.includes('images') && cols.includes('created_at'), `${label} display columns`);
}

// Részletező: függő hirdetésnél őszinte jelzés, vásárlás tiltva.
const detail = r('src/pages/ListingDetailPage.tsx');
ok(detail.includes('moderationPending'), 'detail pending state');
ok(detail.includes('még ellenőrzésre vár'), 'detail pending banner text');
ok(detail.includes('!moderationPending && user'), 'buy blocked while pending');
ok(detail.includes('MINIMAL_LISTING_DETAIL_COLUMNS'), 'detail minimal fallback kept');

// SQL: moderátor is megnyithatja a függő részletezőt, jogok biztosítva.
const sql = r('supabase/migrations/20261220080000_listing_detail_moderator_grants.sql');
ok(sql.includes('public.is_moderator()'), 'policy moderator branch');
ok(sql.includes("coalesce(moderation_status::text, 'active') = 'active'"), 'policy public moderation clause');
ok(sql.includes('seller_id = (select auth.uid())'), 'policy owner branch');
ok(sql.includes('grant select (%s) on public.listings to anon, authenticated'), 'guarded column grants');
ok(!sql.includes("'phone,contact_email'"), 'contact columns not granted');
ok(sql.includes('listing_detail_policy') && sql.includes('listing_detail_grants'), 'check values present');

console.log(`test-listing-guest-detail: ${n} PASS`);
