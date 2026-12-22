// P0 regresszió (2026-12-19): elfogadás-kapu minden providerre,
// onboarding fail-closed, open_conversation blokk/kontextus SQL,
// ötletszerkesztés paraméternév, aukció lezárt fül/időzítő szemantika.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const app = read('src/App.tsx');
const onboarding = read('src/pages/OnboardingPage.tsx');
const idea = read('src/lib/ideaWall.ts');
const closed = read('src/lib/closedVisibility.ts');
const auctions = read('src/pages/AuctionsPage.tsx');
const detail = read('src/pages/AuctionDetailPage.tsx');
const sql = read('supabase/migrations/20261219431000_p0_conversation_block_context_auction_timer.sql');
const ideaSql = read('supabase/migrations/20261219390000_idea_edit_image_send_producer_text.sql');

const checks = [
  // Elfogadás-kapu: nincs provider-szűrés, mindhárom elfogadás kell,
  // hiba/időtúllépés is onboardingra irányít (fail-closed).
  [!app.includes("provider === 'google'") && !app.includes('isGoogle'),
    'kapu nem csak Google-felhasználóra vonatkozik'],
  [app.includes('privacy_acknowledged_at') && app.includes("navigate('/onboarding'"),
    'kapu mindhárom elfogadást ellenőriz és onboardingra irányít'],
  [app.includes("reject(new Error('timeout'))") && app.includes('Elfogadás ellenőrzése') && app.includes('piac-acceptance-gate'),
    'kapu időtúllépésnél is zárva marad, ellenőrzés alatt nem használható az oldal'],
  [!onboarding.includes('isGoogleUser') && onboarding.includes('if (!accepted) setStep'),
    'onboarding minden providernél elfogadó lépést mutat hiányzó elfogadásnál'],
  [onboarding.includes('hasRegistrationAcceptance(row)')
    && !onboarding.includes('e-mailes belépéssel is használhatod'),
    'onboarding fail-closed, nincs kerülőút mentési hibánál'],
  // Ötletszerkesztés: kliens paraméternév = SQL paraméternév.
  [idea.includes("{ p_feedback_id: id, p_message: message.trim() }")
    && !idea.includes('p_idea_id')
    && ideaSql.includes('update_own_idea(p_feedback_id uuid, p_message text)'),
    'update_own_idea p_feedback_id paraméter egyezik'],
  // open_conversation SQL: blokk + kontextus-tulajdonos + fail-closed hiba.
  [sql.includes('is_blocked_between(v_buyer_id, p_seller_id)'),
    'RPC blokk mindkét irányban tilt'],
  [sql.includes('v_owner <> p_seller_id') && sql.includes('business_quote')
    && sql.includes('producer_contact') && sql.includes("v_kind = 'job'"),
    'RPC kontextus-tulajdonos egyezés minden kontextustípusra'],
  [sql.includes('Érvénytelen beszélgetési kontextus')
    && !sql.includes("'error', SQLERRM"),
    'RPC ismeretlen kontextus elutasítva, hiba nem szivárog és nem fallbackel'],
  [sql.includes('p0_conversation_auction = 5'), 'SQL ellenőrző érték dokumentálva'],
  // Aukció időzítő: el nem indult óra nem lejárat, sehol.
  [closed.includes('isAuctionTimerExpired') && closed.includes('activeAuctionOrFilter')
    && closed.includes('ended_at.gte') && closed.includes('timer_started.eq.false,updated_at.gte'),
    'lezárt/aktív szűrő időzítő-szemantikával és valódi zárási idővel'],
  [auctions.includes("listingTabFilter") && auctions.includes("['active', 'sold', 'ended']")
    && !auctions.includes("query.eq('status', 'ended').gte('ends_at'"),
    'lezárult fül nem szűrődik üresre listing.status=active miatt, core sem tér el'],
  [detail.includes('isAuctionTimerExpired({ status: auctionStatus, ends_at: auctionEndsAt, timer_started: auctionTimerStarted })') && detail.includes('isAuctionTimerExpired(listing.auction)')
    && detail.includes('const timerExpired = isAuctionTimerExpired(auction)'),
    'részletező: el nem indult időzítő nem lejárt, nem zár le, licitálható'],
  [sql.includes('v_auction.timer_started and v_auction.ends_at <= now()')
    && sql.includes('not coalesce(v_auction.timer_started, false)')
    && sql.includes('timer_started = true and ends_at is not null'),
    'SQL place_bid/finalize/auto_end időzítő-szemantika'],
];

let failed = 0;
for (const [ok, label] of checks) {
  if (!ok) { console.error('FAIL:', label); failed += 1; }
}
if (failed) process.exit(1);
console.log('test-p0-2107 PASS (' + checks.length + ' ellenőrzés)');
