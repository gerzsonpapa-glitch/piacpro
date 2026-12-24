#!/usr/bin/env node
/**
 * Regisztráció: e-mail alakú felhasználónév automatikus átalakítása
 * (2026-12-24). Hálózat nélkül fut:
 * node scripts/test-register-email-username-20261224.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'piacpro-reg-email-'));
const ts = (await import('typescript')).default;
const read = (p) => readFileSync(join(root, p), 'utf8');

let src = read('src/lib/registration.ts');
src = src.replace(/^import[\s\S]*?;\s*$/gm, '');
const out = ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const file = join(tmp, 'registration.mjs');
writeFileSync(file, out);
const reg = await import(pathToFileURL(file).href);

let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed += 1; console.log(`PASS ${msg}`); };

// A képernyőképen látott esetek: e-mail a felhasználónév mezőben.
ok(reg.normalizeUsernameInput('pelda.nev78@gmail.com') === 'pelda.nev78', 'e-mailből felhasználónév: pelda.nev78');
ok(reg.normalizeUsernameInput('@pelda.nev78@gmail.com') === 'pelda.nev78', 'vezető @ + e-mailből felhasználónév');
ok(reg.normalizeUsernameInput('pelda.nev@hotmail.com') === 'pelda.nev', 'hotmail e-mailből felhasználónév');
ok(reg.usernameProblem('pelda.nev78@gmail.com') === null, 'e-mail alak nem érvénytelen felhasználónév');
ok(reg.usernameProblem('@pelda.nev78@gmail.com') === null, '@e-mail alak nem hiba');
ok(reg.usernameFromEmailInput('pelda.nev78@gmail.com') === 'pelda.nev78', 'átalakítás előre jelezhető a felületen');
ok(reg.usernameFromEmailInput('janos123') === null, 'sima felhasználónév nem e-mail alakú');
ok(reg.normalizeUsernameInput('  @janos123 ') === 'janos123', 'sima név normalizálása változatlan');

// Szélső esetek az e-mail helyi részében.
ok(reg.normalizeUsernameInput('gábor.kovács@gmail.com') === 'gabor.kovacs', 'ékezetes e-mail helyi rész ékezet nélkül');
ok(reg.normalizeUsernameInput('pelda+piacpro@gmail.com') === 'pelda.piacpro', 'pluszos e-mail címből pontozott név');
ok(reg.normalizeUsernameInput('pelda..nev--78@gmail.com') === 'pelda.nev-78', 'dupla írásjel összevonva');
ok(reg.normalizeUsernameInput('ab@gmail.com') === 'ab1', 'túl rövid helyi rész kiegészítve');
ok(reg.usernameProblem('ab@gmail.com') === null, 'kiegészített rövid név érvényes');
const long = reg.normalizeUsernameInput(`${'a'.repeat(40)}@gmail.com`);
ok(long.length === 30 && reg.usernameProblem(long) === null, 'hosszú helyi rész 30 karakterre vágva');
ok(reg.normalizeUsernameInput('pelda@') === 'pelda@', 'félkész e-mail nem alakul át idő előtt');

// Foglalt/fenntartott név: javaslat, nem zsákutca.
ok(reg.usernameProblem('admin@gmail.com')?.code === 'reserved', 'fenntartott név e-mailből is jelzett');
ok(reg.usernameProblem('admin@gmail.com')?.suggestion === 'admin1', 'fenntartott névre javaslat: admin1');
ok(reg.suggestAlternativeUsername('pelda.nev78') === 'pelda.nev781', 'foglalt névre javaslat számmal');
const alt30 = reg.suggestAlternativeUsername('a'.repeat(30));
ok(alt30.length === 30 && alt30 !== 'a'.repeat(30), '30 karakteres foglalt névre is eltérő javaslat');
ok(reg.usernameProblem('kovács')?.suggestion === 'kovacs', 'régi ékezetes javaslat változatlan');

// Felület: látható átalakítás + segítség szöveg + foglalt javaslat.
const register = read('src/pages/RegisterPage.tsx');
ok(register.includes('usernameFromEmailInput(username)'), 'regisztráció: e-mail alak felismerése a felületen');
ok(register.includes('E-mail-címet írtál ide. Ebből automatikusan'), 'regisztráció: átalakítás előre kiírva');
ok(register.includes('ide ne az e-mail-címedet írd'), 'regisztráció: segítség szöveg a mező alatt');
ok(register.includes('onBlur={() => { setUsername(cleanUsername);'), 'regisztráció: mezőelhagyáskor látható átírás');
ok(register.includes('if (cleanUsername && cleanUsername !== username) setUsername(cleanUsername);'),
  'regisztráció: beküldéskor látható átírás');
ok(register.includes('suggestAlternativeUsername(cleanUsername)'), 'regisztráció: foglalt névre javaslat');
ok(register.includes('signUp(email.trim().toLowerCase(), password, cleanUsername,'),
  'regisztráció: képzett névvel megy a signUp');
const onboarding = read('src/pages/OnboardingPage.tsx');
ok(onboarding.includes('normalizeUsernameInput(username)') && onboarding.includes('E-mail-címet írtál ide'),
  'onboarding: ugyanaz az átalakítás és segítség');

console.log(`\ntest-register-email-username-20261224: PASS (${passed} ellenőrzés)`);
