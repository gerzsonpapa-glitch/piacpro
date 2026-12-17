#!/usr/bin/env node
/**
 * PiacPro alaplogika tesztek — függőség nélkül (node scripts/test-core.mjs).
 * A TS modulokat a meglévő typescript devDependency-vel transzpiláljuk
 * ideiglenes fájlba, így régebbi Node-on is fut.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'piacpro-test-'));

async function loadTs(rel) {
  const source = readFileSync(join(root, rel), 'utf8');
  let code;
  try {
    const ts = (await import('typescript')).default;
    code = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;
  } catch {
    code = source; // Node >=22 type-stripping fallback via .mjs copy may fail; typescript is a devDep
  }
  const file = join(tmp, rel.replace(/[/.]/g, '_') + '.mjs');
  writeFileSync(file, code);
  return import(pathToFileURL(file).href);
}

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const settlements = await loadTs('src/lib/settlements.ts');
const rank = await loadTs('src/lib/rank.ts');
const category = await loadTs('src/lib/categoryLabels.ts');
const upload = await loadTs('src/lib/uploadValidation.ts');

// ── settlements / distance ──────────────────────────────────────────────────
check('findSettlement ékezet- és kisbetű-független trim után', () => {
  assert.equal(settlements.findSettlement('  esztergom ')?.name, 'Esztergom');
  assert.equal(settlements.findSettlement('Kesztölc')?.county, 'Komárom-Esztergom');
  assert.equal(settlements.findSettlement('Nincsilyen'), undefined);
});
check('distanceKm: önmagától 0, Esztergom–Budapest ~35-45 km, szimmetrikus', () => {
  const e = settlements.findSettlement('Esztergom');
  const b = settlements.findSettlement('Budapest');
  assert.equal(settlements.distanceKm(e, e), 0);
  const d = settlements.distanceKm(e, b);
  assert.ok(d > 35 && d < 45, `távolság: ${d}`);
  assert.ok(Math.abs(d - settlements.distanceKm(b, e)) < 1e-9);
});
check('distanceKm: Esztergom–Dorog közelebb van, mint Esztergom–Győr', () => {
  const e = settlements.findSettlement('Esztergom');
  assert.ok(
    settlements.distanceKm(e, settlements.findSettlement('Dorog')) <
      settlements.distanceKm(e, settlements.findSettlement('Győr')),
  );
});

// ── rank ────────────────────────────────────────────────────────────────────
check('deriveRankLevel küszöbök (DB triggerrel egyezően)', () => {
  assert.equal(rank.deriveRankLevel({}), 1);
  assert.equal(rank.deriveRankLevel({ total_sales: 5, total_reviews: 4 }), 1);
  assert.equal(rank.deriveRankLevel({ total_sales: 5, total_reviews: 5 }), 2);
  assert.equal(rank.deriveRankLevel({ total_sales: 25 }), 3);
  assert.equal(rank.deriveRankLevel({ total_sales: 50, positive_ratio: 89 }), 4);
  assert.equal(rank.deriveRankLevel({ total_sales: 50, positive_ratio: 90 }), 5);
  assert.equal(rank.deriveRankLevel({ total_sales: -3, total_reviews: null }), 1);
});
check('clampRankLevel / resolveRank / nextRankHint', () => {
  assert.equal(rank.clampRankLevel(0), 1);
  assert.equal(rank.clampRankLevel(99), 5);
  assert.equal(rank.clampRankLevel(null), 1);
  assert.equal(rank.resolveRank(null).level, 1);
  assert.equal(rank.resolveRank({ rank_level: 3 }).title, 'Profi eladó');
  // statisztika felülírja az elavult tárolt rangot
  assert.equal(rank.resolveRank({ rank_level: 5, total_sales: 0, total_reviews: 0 }).level, 1);
  assert.equal(rank.nextRankHint({ total_sales: 50, total_reviews: 50, positive_ratio: 95 }), null);
  assert.match(rank.nextRankHint({ total_sales: 0, total_reviews: 0 }), /5 sikeres eladás/);
});

// ── categoryLabels ──────────────────────────────────────────────────────────
check('hungarianCategoryLabel fordít, ismeretlent változatlanul hagy', () => {
  assert.equal(category.hungarianCategoryLabel('Electronics'), 'Elektronika');
  assert.equal(category.hungarianCategoryLabel(' home & garden '), 'Otthon és kert');
  assert.equal(category.hungarianCategoryLabel('Elektronika'), 'Elektronika');
  assert.equal(category.hungarianCategoryLabel(''), '');
  assert.equal(category.hungarianCategoryLabel(null), '');
  assert.equal(category.hungarianCategoryLabel(undefined), '');
});

// ── uploadValidation ────────────────────────────────────────────────────────
const jpg = (name = 'kep.jpg', size = 1024) => ({ name, type: 'image/jpeg', size });
check('validateImageFile elfogad JPG/PNG/WebP képet', () => {
  assert.equal(upload.validateImageFile(jpg()), null);
  assert.equal(upload.validateImageFile({ name: 'a.png', type: 'image/png', size: 10 }), null);
  assert.equal(upload.validateImageFile({ name: 'a.webp', type: 'image/webp', size: 10 }), null);
});
check('validateImageFile elutasít SVG-t, nem képet, üres és túl nagy fájlt (magyarul)', () => {
  assert.match(upload.validateImageFile({ name: 'a.svg', type: 'image/svg+xml', size: 10 }), /SVG/);
  assert.match(upload.validateImageFile({ name: 'a.pdf', type: 'application/pdf', size: 10 }), /nem támogatott/);
  assert.match(upload.validateImageFile(jpg('a.jpg', 0)), /üres/);
  assert.match(upload.validateImageFile(jpg('a.jpg', 11 * upload.MB)), /túl nagy.*10 MB/);
  assert.match(upload.validateImageFile(jpg('a.jpg', 3 * upload.MB), { maxSizeBytes: 2 * upload.MB }), /2 MB/);
});
check('validateImageFile kiterjesztés–MIME eltérést elutasít', () => {
  assert.match(upload.validateImageFile({ name: 'kep.png', type: 'image/jpeg', size: 10 }), /kiterjesztése nem egyezik/);
});
check('validateImageFiles darabszám-korlát meglévőkkel, részleges elfogadás', () => {
  const many = Array.from({ length: 10 }, (_, i) => jpg(`k${i}.jpg`));
  const r1 = upload.validateImageFiles(many, { maxCount: 8 });
  assert.equal(r1.accepted.length, 8);
  assert.match(r1.errors[0], /Legfeljebb 8 kép/);
  const r2 = upload.validateImageFiles([jpg(), { name: 'x.svg', type: 'image/svg+xml', size: 5 }], { maxCount: 8, existingCount: 7 });
  assert.equal(r2.accepted.length, 1);
  assert.ok(r2.errors.length >= 1);
  const r3 = upload.validateImageFiles([jpg()], { maxCount: 8, existingCount: 8 });
  assert.equal(r3.accepted.length, 0);
  assert.match(r3.errors[0], /maximum/);
});
check('imageExtension MIME-ból, validateVideoFile', () => {
  assert.equal(upload.imageExtension({ name: 'x.png', type: 'image/jpeg', size: 1 }), 'jpg');
  assert.equal(upload.validateVideoFile({ name: 'v.mp4', type: 'video/mp4', size: 10 }), null);
  assert.match(upload.validateVideoFile({ name: 'v.avi', type: 'video/x-msvideo', size: 10 }), /nem támogatott/);
  assert.match(upload.validateVideoFile({ name: 'v.mp4', type: 'video/mp4', size: 101 * upload.MB }), /100 MB/);
});

console.log(`\n${passed} teszt rendben.`);
