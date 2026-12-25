#!/usr/bin/env node
/**
 * EmailConfirmGate renderelés teszt (2026-12-25).
 * Hálózat és élő DB nélkül fut, valódi adatot nem módosít: a komponenst a
 * typescript devDependency-vel transzpilálja, a useAuth/supabase importokat
 * stubbal helyettesíti, és react-dom/server-rel ténylegesen rendereli.
 * A needsEmailConfirmation valódi implementációja fut (emailGate.ts).
 *
 * Amit ez NEM bizonyít: hogy a Supabase élesen kiküldi a levelet, vagy hogy
 * a gomb mobilon/PC-n vizuálisan rendben van. Azt élő, megerősítetlen
 * tesztfiókkal lehet igazolni.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const requireFromRoot = createRequire(join(root, 'package.json'));
const ts = requireFromRoot('typescript');
const React = requireFromRoot('react');
const { renderToString } = requireFromRoot('react-dom/server');

let pass = 0;
let fail = 0;
const check = (name, ok) => {
  if (ok) pass += 1;
  else fail += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
};

// ── Valódi emailGate logika ────────────────────────────────────────────────
function loadTsModule(rel, stubs) {
  const source = read(rel);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
    fileName: rel,
  });
  const module = { exports: {} };
  const localRequire = (id) => {
    if (Object.prototype.hasOwnProperty.call(stubs, id)) return stubs[id];
    return requireFromRoot(id);
  };
  new Function('module', 'exports', 'require', outputText)(module, module.exports, localRequire);
  return module.exports;
}

const emailGate = loadTsModule('src/lib/emailGate.ts', {});

function renderGate(user) {
  const gate = loadTsModule('src/components/EmailConfirmGate.tsx', {
    '../lib/supabase': { supabase: { auth: { resend: async () => ({ error: null }) } } },
    '../contexts/AuthContext': { useAuth: () => ({ user }) },
    '../lib/emailGate': emailGate,
  });
  return renderToString(React.createElement(gate.default));
}

const unconfirmed = {
  email: 'teszt@example.hu',
  email_confirmed_at: null,
  confirmed_at: null,
  app_metadata: { provider: 'email' },
};
const html = renderGate(unconfirmed);
check('render: megerősítetlen e-mailnél látszik a kapu címe',
  html.includes('Erősítsd meg az e-mail-címedet'));
check('render: magyar „Levél újraküldése” gomb megjelenik',
  html.includes('Levél újraküldése'));
check('render: gomb type="button" (nem küld be űrlapot)',
  /<button[^>]*type="button"/.test(html));
check('render: gomb legalább 44px magas érintőfelület',
  html.includes('min-h-[44px]'));
check('render: saját e-mail-cím kiírva, hova ment a levél',
  html.includes('teszt@example.hu'));

check('render: megerősített e-mailnél nincs kapu',
  renderGate({ ...unconfirmed, email_confirmed_at: '2026-12-25T00:00:00Z' }) === '');
check('render: Google-fióknál nincs kapu',
  renderGate({ ...unconfirmed, app_metadata: { provider: 'google' } }) === '');
check('render: vendégnél (nincs user) nincs kapu',
  renderGate(null) === '');

// ── Bekötés az oldalakra ───────────────────────────────────────────────────
const create = read('src/pages/CreateListingPage.tsx');
const messages = read('src/pages/MessagesPage.tsx');
const component = read('src/components/EmailConfirmGate.tsx');

check('bekötés: CreateListingPage ténylegesen rendereli <EmailConfirmGate />-et',
  create.includes('<EmailConfirmGate />'));
check('bekötés: CreateListingPage kapuja az űrlapon kívül van',
  create.indexOf('<EmailConfirmGate />') < create.indexOf('<form onSubmit={handleSubmit}'));
check('bekötés: MessagesPage importálja és rendereli <EmailConfirmGate />-et',
  messages.includes("import EmailConfirmGate from '../components/EmailConfirmGate'")
  && messages.includes('<EmailConfirmGate />'));

// ── Újraküldés viselkedés (forrás) ─────────────────────────────────────────
check('újraküldés: supabase.auth.resend signup típussal, saját címmel',
  component.includes("supabase.auth.resend({")
  && component.includes("type: 'signup'")
  && component.includes('email: user.email'));
check('újraküldés: emailRedirectTo a /login oldalra mutat',
  component.includes('emailRedirectTo: `${window.location.origin}/login`'));
check('újraküldés: dupla kattintás ellen resending + 60 mp várakozás',
  component.includes('disabled={resending || cooldown > 0}')
  && component.includes('setCooldown(60)'));
check('újraküldés: magyar küldés / siker / hiba szöveg',
  component.includes('Küldés folyamatban…')
  && component.includes('Megerősítő levelet küldtünk.')
  && component.includes('A megerősítő levél újraküldése most nem sikerült.'));
check('újraküldés: visszajelzés aria-live régióban',
  component.includes('aria-live="polite"'));

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail > 0 ? 1 : 0);
