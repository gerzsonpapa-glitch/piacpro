import { readFileSync } from 'node:fs';
let pass = 0;
const ok = (cond, name) => { if (!cond) { console.error('FAIL', name); process.exit(1); } pass += 1; };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// 1 onboarding
const onboarding = read('src/pages/OnboardingPage.tsx');
ok(!onboarding.includes('Google-fiókkal léptél be'), 'onboarding semleges szöveg');
ok(onboarding.includes('disabled={saving || !acceptedTerms || !ageConfirmed}'), 'elfogadás gomb jelöléshez kötve');

// 2 admin hibalista + ötletfal
const admin = read('src/pages/AdminPage.tsx');
ok(admin.includes('const feedbackBugs = feedbackItems.filter((f) => isBugFeedback(f.category, f.type))'), 'egységes hibahalmaz');
ok(admin.includes('badge: pendingBugCount || undefined'), 'jelvény csak függő hiba');
ok(admin.includes('{pendingBugCount} függő · {totalBugCount} db összesen'), 'fejléc/lista egy halmaz');
ok(admin.includes('nonBugFeedback.map'), 'feedback fül bug nélkül');
const adminFeedback = read('src/lib/adminFeedback.ts');
ok(adminFeedback.includes("[category, type].some"), 'bármelyik mező bug = bug');
const ideaWall = read('src/lib/ideaWall.ts');
ok(ideaWall.includes(".eq('category', 'idea').eq('type', 'idea')"), 'ötletfal AND szűrő');
ok(!ideaWall.includes("category.eq.idea,type.eq.idea"), 'ötletfal OR megszűnt');
const feedback = read('src/lib/feedback.ts');
ok(feedback.indexOf('category: input.type, type: input.type') < feedback.indexOf('{ ...base, category: input.type, title'), 'mindkét mező az első változat');
ok(feedback.includes("input.type === 'idea'"), 'kategória nélküli minimál csak ötlet');
const sql = read('supabase/migrations/20261219350000_fix5_package.sql');
ok(sql.includes("'bug' in (new.category, new.type)"), 'SQL bug precedencia');
ok(sql.includes('as fix5_package'), 'SQL ellenőrző érték');

// 3 számlálók
const counts = read('src/lib/publicCounts.ts');
for (const frag of ["timer_started.eq.false,timer_started.is.null,ends_at.is.null,and(timer_started.eq.true,ends_at.gt.", ".eq('listing.moderation_status', 'active')",
  ".eq('moderation_status', 'active').gt('expires_at'", ".eq('is_active', true).eq('is_approved', true)",
  "from('producers')"]) ok(counts.includes(frag), `kanonikus számláló: ${frag}`);
ok(!admin.includes('Math.max(prev.businesses'), 'admin stat felülírás megszűnt');
ok(read('src/hooks/useLiveWorldStats.ts').includes('countPublicAuctions()'), 'élő stat kanonikus aukció');
ok(!read('src/hooks/useLiveWorldStats.ts').includes("from('jobs').select('id', { count: 'exact', head: true })\n        if (!retry.error) jobsCount"), 'élő stat szűrő nélküli retry megszűnt');
ok(read('src/components/DeveloperModeBar.tsx').includes('countPublicBusinesses()'), 'dev sáv kanonikus vállalkozás');
ok(sql.includes('not a.timer_started or a.ends_at > now()'), 'admin_stats aukció definíció');
ok(sql.includes('is_active and is_approved'), 'admin_stats vállalkozás definíció');

// 4 chunk/React
const chunk = read('src/lib/chunkError.ts');
for (const frag of ['Failed to load module script', 'valid JavaScript MIME type', 'Unable to preload CSS']) {
  ok(chunk.includes(frag), `chunk minta: ${frag}`);
}
ok(read('src/lib/siteErrorLog.ts').includes('isChunkLoadError(text)'), 'siteError közös chunk felismerő');
ok(read('src/lib/errorReport.ts').includes('if (reloadOnceForChunkError()) event.preventDefault()'), 'preloadError csak reloadnál preventDefault');
const lazy = read('src/lib/lazyWithRetry.ts');
ok(!lazy.includes('clearChunkReloadMark();\n    return loaded'), 'siker nem törli reload jelölést');
ok(lazy.includes("searchParams.set('friss'"), 'friss cache-bust reload');
ok(lazy.includes('alreadyFresh'), 'URL loop-védelem tároló nélkül');
const boundary = read('src/components/ErrorBoundary.tsx');
ok(boundary.indexOf('this.props.fallback !== undefined') < boundary.indexOf('this.state.isChunkError'), 'fallback chunk-hibánál is érvényes');
ok(read('src/components/Layout.tsx').includes('<ErrorBoundary fallback={null}><Suspense fallback={null}><FeedbackButton />'), 'opcionális widget boundary');
ok(read('public/boot.js').includes("piacpro-recovery-reload-at"), 'boot+chunk közös reload kulcs');
ok(read('vercel.json').includes('no-cache, no-store, must-revalidate'), 'dokumentum no-store');

// 5 elutasított termelő
ok(read('src/pages/home/HomePageClean.tsx').includes("q.eq('is_active', true)"), 'kezdőlap termelő is_active szűrő');
ok(read('src/pages/home/HomePageClean.tsx').includes('found?.is_active === false ? null : found'), 'kezdőlap kliens védelem');
ok(read('src/lib/publicColumns.ts').includes("HOME_PRODUCER_COLUMNS = 'id,name,location,bio,is_verified,avg_rating,review_count,is_active'"), 'home oszlop is_active');
ok(read('src/pages/ProducersPage.tsx').includes("q = q.eq('is_active', true)"), 'termelőlista is_active');
ok(read('src/lib/globalSearch.ts').includes(".eq('is_active', true)"), 'globális kereső termelő szűrő');
ok(read('src/pages/DiscoverPage.tsx').includes(".eq('is_active', true)"), 'felfedező termelő szűrő');

console.log(`fix5: ${pass} PASS`);
