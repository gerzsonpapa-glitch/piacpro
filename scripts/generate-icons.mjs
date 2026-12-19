/**
 * PiacPro ikonok generálása build időben.
 *
 * Miért: a Google keresési favicon csak raszteres formátumot fogad el
 * (ICO/PNG/JPEG/GIF/BMP/PPM/TIFF) — SVG-t és WebP-t nem, ezért jelent meg
 * általános zöld ikon a piacpro.hu mellett. Bináris PNG/ICO fájlt a
 * GitHub-connector snapshot-push nem tud feltölteni (csak UTF-8 szöveg),
 * ezért a vektoros forrásból a Vercel-build (sharp) készíti el a valódi
 * PNG/ICO fájlokat a public/ mappába, amit a Vite a dist-be másol.
 *
 * Futtatás: node scripts/generate-icons.mjs [kimeneti-mappa]
 * Alapértelmezett kimenet: public/
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'public');

// PiacPro színek: mély bordó alap, elefántcsont P, arany gyémánt
// (a logó magyar gyémántmotívuma). Betűtípus-függés nincs: a P útvonal.
const BURGUNDY = '#5e1220';
const IVORY = '#f7f1e7';
const GOLD = '#c9a227';

function motif(scale = 1) {
  // 512-as vászonra tervezett motívum, középpont körül skálázva.
  const t = `translate(256 256) scale(${scale}) translate(-256 -256)`;
  return `<g transform="${t}">
    <polygon points="256,52 278,84 256,116 234,84" fill="${GOLD}"/>
    <path fill="${IVORY}" fill-rule="evenodd" d="M168 396 V140 H280 a64 64 0 0 1 0 128 H216 V396 Z M216 188 H280 a16 16 0 0 1 0 32 H216 Z"/>
    <polygon points="256,424 270,444 256,464 242,444" fill="${GOLD}"/>
  </g>`;
}

// Lekerekített sarkú változat (favicon / PWA "any"): átlátszó sarkok.
export const ICON_SVG_ROUNDED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="${BURGUNDY}"/>${motif(0.94)}</svg>`;

// Teljes felületű változat (apple-touch-icon, maskable): nincs átlátszóság,
// a motívum a biztonságos zónán belül marad.
export const ICON_SVG_FULL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${BURGUNDY}"/>${motif(0.78)}</svg>`;

const PNG_TARGETS = [
  // [fájlnév, méret, svg]
  ['favicon-16x16.png', 16, ICON_SVG_ROUNDED],
  ['favicon-32x32.png', 32, ICON_SVG_ROUNDED],
  ['favicon-48x48.png', 48, ICON_SVG_ROUNDED],
  ['favicon-96x96.png', 96, ICON_SVG_ROUNDED],
  ['apple-touch-icon.png', 180, ICON_SVG_FULL],
  ['icon-192.png', 192, ICON_SVG_ROUNDED],
  ['icon-512.png', 512, ICON_SVG_ROUNDED],
  ['icon-maskable-512.png', 512, ICON_SVG_FULL],
];

async function renderPng(svg, size) {
  return sharp(Buffer.from(svg), { density: 288 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();
}

// ICO konténer PNG-beágyazással (16/32/48) — a /favicon.ico kérésekhez.
function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  entries.forEach(({ size, png }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o);
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2); // palette
    dir.writeUInt8(0, o + 3); // reserved
    dir.writeUInt16LE(1, o + 4); // color planes
    dir.writeUInt16LE(32, o + 6); // bits per pixel
    dir.writeUInt32LE(png.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

export async function generateIcons(outDir = OUT) {
  fs.mkdirSync(outDir, { recursive: true });
  const written = [];
  const icoEntries = [];
  for (const [name, size, svg] of PNG_TARGETS) {
    const png = await renderPng(svg, size);
    fs.writeFileSync(path.join(outDir, name), png);
    written.push(name);
    if ([16, 32, 48].includes(size) && name.startsWith('favicon-')) {
      icoEntries.push({ size, png });
    }
  }
  fs.writeFileSync(path.join(outDir, 'favicon.ico'), buildIco(icoEntries));
  written.push('favicon.ico');
  return written;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const written = await generateIcons();
  console.log(`Ikonok kész (${OUT}): ${written.join(', ')}`);
}
