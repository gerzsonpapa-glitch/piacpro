// Regressziós ellenőrzés: kicsi kezdőképernyős telepítési sáv mobilon.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pwa = readFileSync(join(root, 'src/components/PwaInstallPrompt.tsx'), 'utf8');
const manifest = readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

check('Android valódi telepítés beforeinstallprompttal', () => {
  assert.ok(pwa.includes("window.addEventListener('beforeinstallprompt'"));
  assert.ok(pwa.includes('event.preventDefault()'));
  assert.ok(pwa.includes('await installEvent.prompt()'));
  assert.ok(pwa.includes('installEvent.userChoice'));
  assert.ok(pwa.includes("window.addEventListener('appinstalled'"));
});

check('iOS útmutató Megosztás → Főképernyőhöz adás', () => {
  assert.ok(pwa.includes('isIosDevice'));
  assert.ok(pwa.includes('maxTouchPoints'));
  assert.ok(pwa.includes('Főképernyőhöz adás'));
  assert.ok(pwa.includes('Megosztás'));
});

check('standalone módban nem jelenik meg', () => {
  assert.ok(pwa.includes("'(display-mode: standalone)'"));
  assert.ok(pwa.includes('navigator as Navigator & { standalone?: boolean }'));
  assert.ok(pwa.includes('isStandalone() || recentlyDismissed()'));
});

check('bezárás emlékezik, telepítés után nem zavar', () => {
  assert.ok(pwa.includes("const DISMISS_KEY = 'piacpro:pwa-install-dismissed-at'"));
  assert.ok(pwa.includes('localStorage.setItem(DISMISS_KEY'));
  assert.ok(pwa.includes('const DISMISS_DAYS = 30'));
  assert.ok(pwa.includes("localStorage.setItem(INSTALLED_KEY, '1')"));
});

check('kicsi mobil sáv alul, nem nagy kártya', () => {
  assert.ok(pwa.includes('md:hidden'));
  assert.ok(pwa.includes('bottom-[calc(9.75rem+env(safe-area-inset-bottom,0px))]'), 'PWA sáv a chat-indító fölött, átfedés nélkül');
  assert.ok(pwa.includes('max-w-[min(calc(100vw-7rem),320px)]'));
  assert.ok(pwa.includes('rounded-full'));
  assert.ok(!pwa.includes('rounded-3xl p-5'));
});

check('chatet és billentyűzetet nem takar', () => {
  assert.ok(pwa.includes("path === '/messages'"));
  assert.ok(pwa.includes("path.startsWith('/chat/')"));
  assert.ok(pwa.includes('onChatRoute'));
  assert.ok(pwa.includes('visualViewport'));
  assert.ok(pwa.includes('keyboardOpen'));
});

check('manifest PNG ikonokkal telepíthető', () => {
  assert.ok(manifest.includes('"display": "standalone"'));
  assert.ok(manifest.includes('icon-192.png'));
  assert.ok(manifest.includes('icon-512.png'));
});

console.log(`test-pwa: ${passed} ellenőrzés PASS`);
