import fs from 'node:fs';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
let n = 0;
const ok = (cond, msg) => {
  if (!cond) { console.error('FAIL', msg); process.exit(1); }
  n++; console.log('PASS', msg);
};

const details = read('src/lib/errorDetails.ts');
ok(details.includes('error instanceof Error') && details.includes('record.code') && details.includes('record.status'),
  'hiba neve, üzenete, kódja és stackje külön megőrződik');
ok(details.includes('Komponensverem:') && details.includes('details.name}: ${details.message}'),
  'detail tartalmazza a pontos hibaüzenetet és komponensvermet');

const boundary = read('src/components/ErrorBoundary.tsx');
ok(boundary.includes("reportClientError(error, 'boundary', info.componentStack)"),
  'ErrorBoundary eredeti hibaobjektumot ad tovább, nem mesterséges errort');

const report = read('src/lib/errorReport.ts');
ok(report.includes('describeClientError(error)') && report.includes('errorCode: entry.code ?? null'),
  'hibajelentés error_code mezőt is küld admin naplóba');
ok(report.includes('detail: truncate(formatClientErrorDetail(details, componentStack), 3000)'),
  'hibajelentés detail mezőben őrzi a pontos okot');

const siteLog = read('src/lib/siteErrorLog.ts');
ok(siteLog.includes('fallbackMessage') && siteLog.includes('p_message: fallbackMessage'),
  'régi RPC esetén is megmarad a pontos ok az üzenetben');

const admin = read('src/pages/AdminPage.tsx');
ok(admin.includes("f.error_code ? ` · ${f.error_code}` : ''") && admin.includes("(f.detail || f.message || '').split('\\n')[0]"),
  'admin összefoglalóban kód és pontos üzenet is látszik, nem csak Ismeretlen hiba');

const safe = read('src/components/SafeGoogleSignInButton.tsx');
ok(safe.includes('<ErrorBoundary') && safe.includes('e-mail címmel'),
  'Google GIS hiba csak gombot ejt ki, e-mailes login marad');
for (const file of ['src/pages/LoginPage.tsx', 'src/pages/RegisterPage.tsx']) {
  ok(read(file).includes('<SafeGoogleSignInButton '), `${file}: izolált Google-gomb`);
}

const google = read('src/components/GoogleSignInButton.tsx');
ok(google.includes('if (cancelled || !buttonRef.current?.isConnected) return;'),
  'GIS hash után unmountolt loginba nem renderel');
ok(google.includes('buttonHost.replaceChildren()') && google.includes('google.accounts.id.renderButton(buttonHost'),
  'GIS render előtt tiszta, csatlakoztatott hostot használ');
ok(google.includes('try {\n              const { data, error: idError } = await supabase.auth.signInWithIdToken'),
  'GIS callback Supabase dobása kezelt, loading nem ragad be');
ok(google.includes('if (!cancelled) navigate(await resolveDestination'),
  'GIS callback unmount után nem navigál');


const chunk = read('src/lib/chunkError.ts');
ok(chunk.includes("reading ['\"]default['\"]") && chunk.includes('_result\\.default'),
  'Chrome és Safari lazy default hiba chunk-loadként felismerve');
ok(chunk.includes('assertLazyModule') && chunk.includes('throw new ChunkLoadError()'),
  'undefined/default nélküli lazy modul chunk-hibává alakul React összeomlás előtt');
ok(read('src/lib/lazyWithRetry.ts').includes('importComponentWithRetry(load, 3, reloadOnceForChunkError)'),
  'minden lazy route retry + cache-bust frissítést kap default-hibára');
ok(read('src/lib/routePrefetch.ts').includes('assertLazyModule(moduleValue)'),
  'route előtöltés sem fogad el default nélküli chunkot');
ok(read('src/lib/siteErrorLog.ts').includes("if (isChunkLoadError(text)) return 'chunk_load';"),
  'admin reason chunk_load, nem Ismeretlen hiba');
ok(boundary.includes('logChunkError: true'),
  'ismételt chunk-hiba adminban chunk_load okkal naplózódik');

console.log(`guest-login-boundary: ${n} PASS, 0 FAIL`);
