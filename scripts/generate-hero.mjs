/**
 * Hero kép generálása build időben base64 szövegforrásból.
 * Bináris WebP-t a GitHub-connector snapshot-push nem tud feltölteni,
 * ezért a kép szövegként van a repóban, a build készíti el a valódi
 * public/hero-piaci.webp fájlt, amit a Vite a dist-be másol.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(__dirname, 'hero-piaci.webp.b64'), 'utf8');
const image = Buffer.from(source.replace(/\s+/g, ''), 'base64');
if (image.length < 50000 || image.subarray(0, 4).toString() !== 'RIFF') {
  throw new Error('Érvénytelen hero képforrás');
}
fs.writeFileSync(path.join(ROOT, 'public', 'hero-piaci.webp'), image);
console.log(`Hero kép kész (${image.length} bájt)`);
