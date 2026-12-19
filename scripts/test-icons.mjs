/**
 * Ikon regressziós teszt (2026-12-19, Google zöld általános ikon hiba).
 * A Google keresés csak raszteres favicont fogad el (ICO/PNG/JPEG/GIF/
 * BMP/PPM/TIFF); SVG/WebP mellett általános ikon jelenik meg. Ezért:
 * - index.html ICO + PNG (16/32/48/96) + SVG + apple-touch PNG 180 linkek
 * - manifest PNG ikonok 192/512/maskable
 * - nincs PNG->SVG átirányítás vercel.json-ban
 * - build időben generált fájlok valódi PNG/ICO, pontos méretekkel
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

check('index.html: ICO + PNG favicon linkek, apple-touch PNG', () => {
  const index = read('index.html');
  for (const href of [
    '/favicon.ico?v=2',
    '/favicon-16x16.png?v=2',
    '/favicon-32x32.png?v=2',
    '/favicon-48x48.png?v=2',
    '/favicon-96x96.png?v=2',
    '/favicon.svg?v=2',
    '/apple-touch-icon.png?v=2',
    '/manifest.webmanifest?v=2',
  ]) {
    assert.ok(index.includes(`href="${href}"`), `hiányzó link: ${href}`);
  }
  assert.ok(!index.includes('apple-touch-icon.svg'), 'apple-touch nem SVG (iOS nem támogatja)');
  assert.ok(index.includes('"logo": "https://piacpro.hu/icon-512.png"'));
});

check('manifest: PNG ikonok 192/512/maskable, bordó theme', () => {
  const manifest = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(manifest.theme_color, '#5e1220');
  const bySize = (sizes, purpose) =>
    manifest.icons.find((i) => i.sizes === sizes && i.purpose === purpose);
  for (const [sizes, purpose] of [['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable']]) {
    const icon = bySize(sizes, purpose);
    assert.ok(icon, `hiányzó manifest ikon: ${sizes} ${purpose}`);
    assert.ok(icon.src.includes('.png') && icon.type === 'image/png');
  }
  assert.ok(!manifest.icons.some((i) => i.src.includes('.svg')), 'manifestben nincs SVG ikon');
});

check('vercel.json: nincs PNG->SVG átirányítás', () => {
  const vercel = JSON.parse(read('vercel.json'));
  assert.ok(!(vercel.redirects || []).some((r) => r.source.endsWith('.png')));
});

check('SVG források: tiszta vektor, nincs beágyazott WebP', () => {
  for (const f of ['favicon.svg', 'icon-192.svg', 'icon-512.svg', 'icon-maskable-512.svg', 'apple-touch-icon.svg']) {
    const body = read(`public/${f}`);
    assert.ok(body.includes('<svg') && body.includes('#5e1220'), `${f} bordó vektor`);
    assert.ok(!body.includes('data:image/'), `${f} nem tartalmaz beágyazott rasztert`);
  }
});

check('package.json: build generálja az ikonokat', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts.build.startsWith('node scripts/generate-icons.mjs &&'));
});

// Generálás és bináris ellenőrzés (sharp szükséges; nélküle kihagyjuk,
// a deklarációs ellenőrzések fent ettől függetlenül futnak).
let sharp = null;
try {
  sharp = (await import('sharp')).default;
} catch {
  console.log('skip - sharp nem elérhető, generálás-ellenőrzés kihagyva');
}

if (sharp) {
  const { generateIcons } = await import('./generate-icons.mjs');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'piacpro-icons-'));
  await generateIcons(out);

  const expected = {
    'favicon-16x16.png': 16,
    'favicon-32x32.png': 32,
    'favicon-48x48.png': 48,
    'favicon-96x96.png': 96,
    'apple-touch-icon.png': 180,
    'icon-192.png': 192,
    'icon-512.png': 512,
    'icon-maskable-512.png': 512,
  };
  for (const [name, size] of Object.entries(expected)) {
    const buf = fs.readFileSync(path.join(out, name));
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${name} PNG aláírás`);
    assert.equal(buf.readUInt32BE(16), size, `${name} szélesség`);
    assert.equal(buf.readUInt32BE(20), size, `${name} magasság`);
  }
  passed += 1;
  console.log('ok - generált PNG ikonok mérete és formátuma');

  const ico = fs.readFileSync(path.join(out, 'favicon.ico'));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1, 'ICO típus');
  assert.equal(ico.readUInt16LE(4), 3, 'ICO 3 méret (16/32/48)');
  assert.deepEqual([ico[6], ico[22], ico[38]], [16, 32, 48]);
  passed += 1;
  console.log('ok - favicon.ico 16/32/48 bejegyzésekkel');

  // Apple-touch/maskable: sarkokban nincs átlátszóság (teljes bordó alap).
  for (const name of ['apple-touch-icon.png', 'icon-maskable-512.png']) {
    const { data, info } = await sharp(path.join(out, name))
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.equal(data[3], 255, `${name} sarok nem átlátszó`);
    assert.ok(info.width === info.height);
  }
  passed += 1;
  console.log('ok - apple-touch/maskable átlátszóság nélkül');

  fs.rmSync(out, { recursive: true, force: true });
}

console.log(`test-icons: ${passed} ellenőrzés PASS`);
