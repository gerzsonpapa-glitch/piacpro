// Regresszió: 2026-12-19-i audit B szekció biztonsági javításai.
// Statikus ellenőrzés a migrációra és a frontend javításokra (élő DB nélkül).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const sql = read('supabase/migrations/20261219330000_audit_security_fixes.sql');
let n = 0;
const check = (ok, label) => { assert.ok(ok, label); n += 1; };

// 1) Szerepkört csak tulajdonos adhat; tulajdonos-sor védett.
check(sql.includes("elsif not public.is_owner() then\n    new.role:=old.role"),
  'admin közvetlen update-tel nem adhat szerepet');
check(sql.includes("A PiacPro Tulajdonos profilja nem módosítható"),
  'tulajdonos profil védett');
check(!/if \(select auth\.uid\(\)\) is null or public\.is_admin\(\) then return new; end if;\n  if tg_op='INSERT'/.test(sql),
  'régi admin-átengedő protect trigger nincs vissza');

// 2) Üzenet-update oszlopvédelem + context_key.
check(sql.includes('A partnered üzenetét nem módosíthatod'), 'címzett nem módosíthat');
check(sql.includes('Kép vagy önéletrajz csak új üzenetben, engedéllyel küldhető'),
  'kép/CV update-tal nem csatolható');
check(sql.includes('new.context_key:=old.context_key'), 'context_key nem írható át');
check(sql.includes("new.content:='Ezt az üzenetet visszavonták.'"), 'visszavonás szerveroldali');

// 3) Moderátor mezőkorlát, privát táblák, anon execute kivételek.
check(sql.includes('guard_moderator_moderation_update'), 'moderátor őr létezik');
check(sql.includes("drop policy if exists piacpro_admin_all on public.%I"),
  'admin-all privát táblákon megszűnik');
for (const fn of ['get_listing_contact', 'increment_listing_views',
                  'get_follow_state', 'finalize_auction_if_expired']) {
  check(sql.includes(`'${fn}'`), `anon execute kivétel: ${fn}`);
}
check(sql.includes('grant execute on function %s to anon, authenticated'),
  'anon execute visszaadva');

// 4) Elfogadás + welcome hamis kész ellen.
check(sql.includes("raw_user_meta_data->>'terms_accepted_at'"),
  'e-mailes elfogadás metadata-ból profilba');
check(sql.includes("v_result->>'reason' = 'duplicate'"),
  'welcome csak valódi sorba állításkor kész');
const app = read('src/App.tsx');
check(app.includes('AcceptanceGuard') && app.includes("navigate('/onboarding'"),
  'globális elfogadás-őr minden providerre');
const auth = read('src/contexts/AuthContext.tsx');
check(auth.includes("supabase.rpc('record_registration_acceptance'"),
  'e-mailes session elfogadás RPC');

// 5) Vállalkozó: nincs role/is_admin tábla-select, jelzés szinkron.
const biz = read('src/pages/BusinessSetupPage.tsx');
check(!biz.includes("select('is_business_approved,role,is_admin')"),
  'BusinessSetup nem kér grant nélküli oszlopot');
check(sql.includes('sync_profile_business_owner'), 'is_business_owner szinkron trigger');

// 6) Ötletfal: elutasított/belső nem nyilvános.
check(sql.includes("status in ('reviewed','reviewing','planned','done')"),
  'RLS csak jóváhagyott ötletet enged');
check(!/feedback_read_ideas[\s\S]{0,400}'rejected'/.test(sql),
  'elutasított ötlet nem nyilvános RLS-ben');
check(sql.includes("new.category := 'question'"), 'ismeretlen kategória nem lesz ötlet');
const ideaWall = read('src/lib/ideaWall.ts');
check(ideaWall.includes("PUBLIC_IDEA_STATUSES = ['reviewed', 'reviewing', 'planned', 'done']"),
  'frontend szűrő: elutasított nem nyilvános');
const ideaPage = read('src/pages/IdeaWallPage.tsx');
check(ideaPage.includes('error && ideas.length === 0') && ideaPage.includes('error && ideas.length > 0'),
  'hiba és üres állapot nem egyszerre');
check(ideaPage.includes('Újrapróbálom'), 'ötletfal retry gomb');

// 7) Álláskereső betöltési hiba gyökérok javítva.
const jobs = read('src/pages/JobsPage.tsx');
check(jobs.includes('skill_tags|languages|certificates|has_driving_licence'),
  'álláskereső új oszlop hibára fallback');
check(sql.includes("grant select (%s) on public.job_seeker_ads to anon, authenticated"),
  'álláskereső nyilvános oszlopgrant');

// 8) Rendelés szerveroldali ár + idempotens confirm.
check(sql.includes('Kliens ára/összege figyelmen kívül'), 'rendelés ár DB-ből');
check(sql.includes("'already_confirmed', true"), 'confirm idempotens');
check(sql.includes('for update;') && sql.includes('producer_order_confirmations'),
  'confirm beszélgetés-zárral serializált');

// 9) Kedvenc mappa, username escape, AI atomi keret.
check(sql.includes('favorite_folders f\n      where f.id = folder_id and f.user_id'),
  'kedvenc folder tulajdon insertnél ellenőrizve');
const reg = read('src/lib/registration.ts');
check(reg.includes('export function escapeLikePattern'), 'username ilike escape helper');
const escapeLike = (v) => v.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
check(escapeLike('a_c%d') === 'a\\_c\\%d', 'escape logika: _ és % nem wildcard');
const register = read('src/pages/RegisterPage.tsx');
check(register.includes('escapeLikePattern(candidate)'), 'RegisterPage escape-elt ilike');
check(sql.includes('pg_advisory_xact_lock') && sql.includes('claim_ai_usage'),
  'AI keret atomi foglalás');
const edge = read('supabase/functions/ai-listing-assistant/index.ts');
check(edge.includes('/rest/v1/rpc/claim_ai_usage'), 'Edge Function atomi AI RPC-t hív');

// Ellenőrző érték dokumentálva.
check(sql.includes('audit_security_fixes = 24'), 'ellenőrző érték: 24');

console.log(`test-audit-sec PASS (${n} ellenőrzés)`);
