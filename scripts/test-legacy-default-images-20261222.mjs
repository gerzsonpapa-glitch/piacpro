import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

let pass = 0;
const ok = (cond, name) => { if (!cond) throw new Error(`FAIL: ${name}`); pass++; };
const read = (path) => readFileSync(path, 'utf8');

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const sourceFiles = [...walk('src'), ...walk('api')].filter((path) => /\.(ts|tsx|css|mjs|js)$/.test(path));
const legacyRef = /\/zones\/[a-z-]+\.(?:jpg|jpeg|png|webp|gif)\b/;
for (const path of sourceFiles) {
  ok(!legacyRef.test(read(path)), `${path} régi zónaképre hivatkozik`);
}

const jobs = read('src/pages/JobsPage.tsx');
ok(jobs.includes('PageArtwork variant="jobs"'), 'állás alapkép kategóriaikonnal');
ok(jobs.includes('category={d.category}'), 'állásfeladás kategóriát ad alapképnek');
ok(jobs.includes('initials={initialsOf(d.company'), 'állásfeladás iniciálét ad alapképnek');
ok(!jobs.includes('/zones/jobs.jpg'), 'kék állás-alapkép eltűnt');
ok(jobs.includes('/zones/jobs-hero.svg'), 'új állás-hero megmaradt');

for (const id of ['hub','marketplace','auction','jobs','community','business','donations','producers','admin','messages','piac-ai']) {
  const path = `public/placeholders/${id}.svg`;
  ok(existsSync(path), `${id} új alapkép létezik`);
  const svg = read(path);
  ok(svg.includes('#f7f1e7') && svg.includes('#7a1f2b'), `${id} PiacPro színek`);
}

const artwork = read('src/components/PageArtwork.tsx');
for (const label of ['Hirdetések','Aukciók','Állások','Helyi vállalkozások','Termelők','Üzenetek']) {
  ok(artwork.includes(label), `oldalhoz illő alapkép: ${label}`);
}
ok(artwork.includes('jobCategoryIcon'), 'álláskategória-ikon választás');

const customization = read('src/lib/siteCustomization.ts');
ok(customization.includes('isLegacyZoneImage(merged.hero.imageUrl)'), 'mentett régi hero nem tér vissza');
ok(customization.includes("ogImageUrl: '/og-image.jpg"), 'megosztási alapkép új PiacPro kép');

const og = read('api/_lib/ogMeta.mjs');
ok(og.includes("JOB_DEFAULT_IMAGE = '/placeholders/jobs.svg'"), 'állás megosztási alapkép új');
ok(og.includes('firstRealImage(row.cover_url, row.logo_url)'), 'régi megosztási borító kiszűrve');

console.log(`legacy-default-images: ${pass} PASS`);
