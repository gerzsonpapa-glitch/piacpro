/**
 * Megosztási kép generálása build időben base64 szövegforrásból.
 * Bináris JPG-t a GitHub-connector snapshot-push nem tud feltölteni,
 * ezért a kép szövegként van a repóban, a build készíti el a valódi
 * public/og-image.jpg fájlt, amit a Vite a dist-be másol.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(__dirname, 'og-image.jpg.b64'), 'utf8');
const image = Buffer.from(source.replace(/\s+/g, ''), 'base64');
if (image.length < 50000 || image[0] !== 0xff || image[1] !== 0xd8) {
  throw new Error('Érvénytelen megosztási képforrás');
}
fs.writeFileSync(path.join(ROOT, 'public', 'og-image.jpg'), image);
console.log(`Megosztási kép kész (${image.length} bájt)`);
