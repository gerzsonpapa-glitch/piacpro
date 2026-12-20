import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const r = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n += 1; };

const counts = r('src/lib/publicCounts.ts');
ok(counts.includes('applyPublicJobCriteria'), 'canonical criteria helper');
ok(counts.includes("status: 'active'") && counts.includes("moderationStatus: 'active'"), 'real status fields');
ok(counts.includes('expires_at.is.null,expires_at.gt.'), 'null expiry public');
ok(counts.includes('isPublicJobRow'), 'client visibility guard');

const jobs = r('src/pages/JobsPage.tsx');
ok(jobs.includes('applyPublicJobCriteria(supabase.from(\'jobs\')'), 'jobs list canonical');
ok(jobs.includes('applyPublicJobCriteria(supabase.from(\'job_seeker_ads\')'), 'seekers list canonical');
ok(!jobs.includes("minimal\n          ? supabase.from('jobs').select(select)"), 'minimal jobs does not broaden');
ok(!jobs.includes("minimal\n          ? supabase.from('job_seeker_ads')"), 'minimal seekers does not broaden');
ok(jobs.includes('filter((row) => isPublicJobRow(row))'), 'list client guard');

const resilient = r('src/lib/resilientQuery.ts');
for (const col of ['poster_id','company','category','location','status','moderation_status','expires_at','created_at']) {
  ok(resilient.includes(col), `minimal job column ${col}`);
}
ok(!resilient.includes("MINIMAL_JOB_COLUMNS = 'id,title'"), 'minimal job not id/title only');

const admin = r('src/pages/AdminPage.tsx');
ok(admin.includes('posterIds') && admin.includes("select('id,username,full_name').in('id', posterIds)"), 'admin poster enrichment');
ok(admin.includes('MINIMAL_SEEKER_COLUMNS'), 'admin seeker minimal rich');
ok(admin.includes("j.moderation_status === 'pending' ? 'Ellenőrzésre vár'"), 'admin pending label');
ok(admin.includes('countPublicJobs()'), 'admin active count canonical');

for (const [file, label] of [
  ['src/lib/globalSearch.ts','global search'],
  ['src/hooks/useLiveWorldStats.ts','live stats'],
  ['src/pages/home/HomePageClean.tsx','home'],
  ['src/pages/DiscoverPage.tsx','discover'],
  ['src/hooks/usePinPreview.ts','pin preview'],
]) ok(r(file).includes('applyPublicJobCriteria'), `${label} canonical`);

const sql = r('supabase/migrations/20261220070000_jobs_public_criteria_grants.sql');
ok(sql.includes('grant select (') && sql.includes('shift') && sql.includes('work_hours'), 'job grants');
ok(sql.includes("moderation_status = 'pending'"), 'empty moderation stays pending');
ok(sql.includes('jobs_public_columns = 10'), 'sql check value');

console.log(`test-jobs-public-criteria: ${n} PASS`);
