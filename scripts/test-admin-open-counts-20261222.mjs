import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const admin = readFileSync('src/pages/AdminPage.tsx', 'utf8');
const layout = readFileSync('src/components/Layout.tsx', 'utf8');
const developer = readFileSync('src/components/DeveloperModeBar.tsx', 'utf8');
const feedback = readFileSync('src/lib/adminFeedback.ts', 'utf8');
const hu = readFileSync('src/lib/hu.ts', 'utf8');
const migration = readFileSync(
  'supabase/migrations/20261222180000_admin_open_counts_site_error_resolve.sql',
  'utf8',
);

let pass = 0;
const ok = (condition, message) => {
  assert.ok(condition, message);
  pass += 1;
};

// Bejelentés: new/in_progress nyitott, nem lezárt, és van magyar címke + művelet.
ok(admin.includes('const closedReports = reports.filter((r) => !isOpenReportStatus(r.status));'), 'lezárt bejelentés nem pending-ellentét');
ok(!admin.includes("reports.filter((r) => r.status !== 'pending')"), 'régi lezárt szűrő eltűnt');
ok(hu.includes("new: 'Új'"), 'new státusz magyar');
ok(admin.includes("new: 'Új', in_progress: 'Folyamatban'"), 'bejelentés címkék');
ok(admin.includes('isOpenReportStatus(report.status) && ('), 'nyitott bejelentés műveletei látszanak');
ok(admin.includes('value={pendingReportCount}'), 'áttekintés ugyanazt a nyitott bejelentésszámot mutatja');
ok(migration.includes("status in ('pending', 'new', 'in_progress')"), 'admin_stats nyitott bejelentés definíció');

// Visszajelzés: Vizsgáljuk nyitott teendő minden számlálóban.
ok(feedback.includes("'new', 'pending', 'open', 'reviewed', 'reviewing', 'in_progress'"), 'nyitott visszajelzés státuszok');
ok(admin.includes('const pendingFeedback = [...OPEN_ADMIN_FEEDBACK_STATUSES];'), 'admin exact count nyitott visszajelzés');
ok(layout.includes("head('feedback').in('status', [...OPEN_ADMIN_FEEDBACK_STATUSES])"), 'fejléc jelvény nyitott visszajelzés');
ok(layout.includes("head('bug_reports').in('status', [...OPEN_ADMIN_FEEDBACK_STATUSES])"), 'fejléc jelvény nyitott hibajelentés');
ok(developer.includes('OPEN_ADMIN_FEEDBACK_STATUSES'), 'fejlesztői sáv nyitott visszajelzés');
ok(developer.includes('OPEN_REPORT_STATUSES'), 'fejlesztői sáv nyitott bejelentés');

// Oldalhiba: státusz, egyedi és csoportos lezárás, törlés nélkül, audit.
for (const text of [
  "add column if not exists status text not null default 'open'",
  'resolved_at timestamptz',
  'resolved_by uuid references auth.users(id) on delete set null',
  'resolution_note text',
  'create or replace function public.resolve_site_error_ids',
  'create or replace function public.resolve_site_error_group',
  "if not public.is_moderator() then",
  "'site_errors_resolved'",
  'insert into public.moderation_audit_log',
  "where status = 'open'",
  'created_at <= coalesce(p_before, now())',
]) ok(migration.includes(text), `migráció: ${text}`);
ok(!/delete from public\.site_error_log/i.test(migration), 'migráció nem töröl oldalhibát');
ok(admin.includes("rpc('resolve_site_error_group'"), 'admin csoportos lezárás RPC');
ok(admin.includes("rpc('resolve_site_error_ids'"), 'admin egyedi lezárás RPC');
ok(admin.includes('Csoport megoldva ({group.count})'), 'csoportos lezárás gomb darabszámmal');
ok(admin.includes('Megoldva jelölöm'), 'egyedi lezárás gomb');
ok(admin.includes("['open', `Nyitott (${openSiteErrors.length})`]"), 'nyitott szűrő');
ok(admin.includes("['resolved', `Megoldott (${resolvedSiteErrors.length})`]"), 'megoldott szűrő');
ok(admin.includes("head('site_error_log').eq('status', 'open')"), 'admin csak nyitott mai oldalhibát számol teendőnek');
ok(layout.includes("head('site_error_log').eq('status', 'open')"), 'fejléc csak nyitott mai oldalhibát számol teendőnek');

// Két összesítő: ugyanaz a képlet, emberi bontással.
ok(admin.includes('const adminBadgeTotal = totalPending + todayRegistrations;'), 'jelvény képlet');
ok(admin.includes('Jelvény összesen {adminBadgeTotal} = {todayRegistrations} mai regisztráció + {totalPending} nyitott teendő'), 'jelvény bontás adminban');
ok(admin.includes('jelvény összesen ${adminBadgeTotal}: ${todayRegistrations} mai regisztráció + ${totalPending} nyitott teendő'), 'jelvény bontás fejléc alatt');
ok(admin.includes("['Oldalhiba összes előfordulás', daily.errors, 'siteerrors']"), 'napi összes előfordulás külön címke');

console.log(`test-admin-open-counts-20261222: ${pass} PASS`);
