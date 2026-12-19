import { readFileSync, existsSync } from 'node:fs';

let pass = 0;
const ok = (cond, name) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  pass++;
};

const html = readFileSync('index.html', 'utf8');
const seo = readFileSync('src/lib/seo.ts', 'utf8');

ok(existsSync('scripts/og-image.jpg.b64'), 'og-image base64 source exists');
ok(readFileSync('package.json','utf8').includes('generate-og.mjs'), 'build generates og-image.jpg');
ok(html.includes('property="og:image" content="https://piacpro.hu/og-image.jpg?v=20261219"'), 'og:image set');
ok(html.includes('property="og:image:secure_url" content="https://piacpro.hu/og-image.jpg?v=20261219"'), 'og:image:secure_url set');
ok(html.includes('name="twitter:image" content="https://piacpro.hu/og-image.jpg?v=20261219"'), 'twitter:image set');
ok(html.includes('property="og:image:width" content="1200"'), 'og width 1200');
ok(html.includes('property="og:image:height" content="630"'), 'og height 630');
ok(!html.includes('zones/hub.jpg'), 'neon hub image not in index meta');
ok(seo.includes("const DEFAULT_IMAGE = '/og-image.jpg?v=20261219';"), 'seo default image matches');

// JPEG dimensions from SOF0/SOF2 marker
const buf = Buffer.from(readFileSync('scripts/og-image.jpg.b64','utf8').replace(/\s+/g,''), 'base64');
ok(buf[0] === 0xff && buf[1] === 0xd8, 'jpeg signature');
let i = 2, w = 0, h = 0;
while (i < buf.length - 9) {
  if (buf[i] !== 0xff) { i++; continue; }
  const marker = buf[i + 1];
  if (marker === 0xc0 || marker === 0xc2) {
    h = buf.readUInt16BE(i + 5);
    w = buf.readUInt16BE(i + 7);
    break;
  }
  const len = buf.readUInt16BE(i + 2);
  i += 2 + len;
}
ok(w === 1200 && h === 630, `jpeg is 1200x630 (got ${w}x${h})`);
ok(buf.length < 300_000, `jpeg under 300KB (got ${buf.length})`);

console.log(`test-og-image: ${pass} PASS`);
