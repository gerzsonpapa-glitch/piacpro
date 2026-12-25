#!/usr/bin/env node
/**
 * Szerveroldali e-mail kapu statikus + viselkedési teszt (2026-12-25).
 * Hálózat és élő DB nélkül fut: a migrációt szövegként ellenőrzi, az
 * emailGate tiszta függvényeit a typescript devDependency-vel
 * transzpilálva ténylegesen lefuttatja.
 *
 * Amit ez NEM bizonyít: hogy a migráció élesen lefutott vagy a trigger
 * élő DB-ben dob. Azt csak a migráció Supabase-ben való futtatása után,
 * megerősítetlen tesztfiókkal lehet igazolni.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

let pass = 0;
let fail = 0;
const check = (name, ok) => {
  if (ok) pass += 1;
  else fail += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
};

// ── Migráció ────────────────────────────────────────────────────────────────
const mig = read('supabase/migrations/20261225170000_email_gate_server.sql');
const migCode = mig.replace(/--.*$/gm, '');

check('migráció: piacpro_email_confirmed(uid) security definer',
  /create or replace function public\.piacpro_email_confirmed\(uid uuid\)[\s\S]*?security definer/.test(mig));
check('migráció: auth.users email_confirmed_at alapján dönt',
  mig.includes('from auth.users') && mig.includes('email_confirmed_at'));
check('migráció: Google/OAuth provider kivétel (provider + providers lista)',
  mig.includes("raw_app_meta_data ->> 'provider'") && mig.includes("v_provider <> 'email'")
  && mig.includes('jsonb_array_elements_text'));
check('migráció: owner/admin/moderator kivétel profiles.role alapján',
  (mig.match(/role in \('owner', 'admin', 'moderator'\)/g) || []).length >= 2);
check('migráció: service_role / auth.uid() null kivétel',
  mig.includes('v_actor is null') && mig.includes("'service_role'"));
check('migráció: BEFORE INSERT trigger listings-en, seller_id kapuzva',
  mig.includes('before insert on public.listings') && mig.includes('new.seller_id'));
check('migráció: BEFORE INSERT trigger messages-en, sender_id kapuzva',
  mig.includes('before insert on public.messages') && mig.includes('new.sender_id'));
check('migráció: pontos magyar hibaüzenet EMAIL_NOT_CONFIRMED előtaggal',
  mig.includes("raise exception 'EMAIL_NOT_CONFIRMED: Az első hirdetés vagy üzenet előtt erősítsd meg az e-mail-címedet.'"));
check('migráció: errcode P0001, nem 42501 (fallback/maszkolás ellen)',
  mig.includes("using errcode = 'P0001'") && !migCode.includes('42501'));
check('migráció: újrafuttatható (create or replace + drop trigger if exists)',
  (migCode.match(/create or replace function/g) || []).length === 3
  && (migCode.match(/drop trigger if exists/g) || []).length === 2);
check('migráció: piacpro_my_email_gate RPC {confirmed, provider}, authenticated grant',
  mig.includes('public.piacpro_my_email_gate()')
  && mig.includes("'confirmed'") && mig.includes("'provider'")
  && /grant execute on function public\.piacpro_my_email_gate\(\)\s+to authenticated/.test(mig));
check('migráció: piacpro_email_confirmed nem kérdezhető le authenticatedként (más uid védelme)',
  /revoke all on function public\.piacpro_email_confirmed\(uuid\)\s+from public, anon, authenticated/.test(mig));
check('migráció: meglévő adatot nem módosít (nincs insert/update/delete)',
  !/\b(insert\s+into|update\s+public\.|delete\s+from)\b/i.test(migCode));
check('migráció: ellenőrző select várt értéke szerepel',
  mig.includes('email_gate_server = 5') && mig.includes('as email_gate_server'));
check('migráció: őszinte megjegyzés a kikapcsolt Confirm email korlátozott hatásáról',
  mig.includes('Confirm email') && mig.includes('KI van'));

// ── Kliens bekötés ──────────────────────────────────────────────────────────
const gate = read('src/lib/emailGate.ts');
const conv = read('src/lib/conversations.ts');
const create = read('src/pages/CreateListingPage.tsx');
const messages = read('src/pages/MessagesPage.tsx');
const widget = read('src/components/ChatWidget.tsx');

check('kliens: emailGate isEmailGateError + emailGateMessage exportálva',
  gate.includes('export function isEmailGateError') && gate.includes('export function emailGateMessage'));
check('kliens: needsEmailConfirmation logika változatlan (email + nincs megerősítés)',
  gate.includes("provider === 'email'") && gate.includes('!user.email_confirmed_at'));
check('kliens: CreateListingPage szerverkapu-hibát magyarul mutat',
  create.includes('emailGateMessage(error)') && create.includes('needsEmailConfirmation'));
check('kliens: MessagesPage szerverkapu-hibát magyarul mutat',
  messages.includes('isEmailGateError(error)') && messages.includes('emailGateMessage'));
check('kliens: MessagesPage draft előtt szerverkapu-ellenőrzés (nincs üres szál)',
  messages.includes('fetchServerEmailGateBlocked'));
check('kliens: ChatWidget kliens- és szerverkapu-hibát is kezel',
  widget.includes('needsEmailConfirmation') && widget.includes('isEmailGateError(error)'));
check('kliens: conversations kapuhiba sosem RPC-fallback',
  conv.indexOf('isEmailGateError(error)') > -1
  && conv.indexOf('isEmailGateError(error)') < conv.indexOf("'42501'"));
check('kliens: conversations sendConversationMessage kapuüzenetet ad vissza',
  conv.includes('isEmailGateError(msgError) ? EMAIL_GATE_MESSAGE'));
check('kliens: conversations generikus RPC-hiba után kapuállapotot kérdez (fail-open)',
  conv.includes("supabase.rpc('piacpro_my_email_gate')")
  && conv.includes('data?.confirmed === false'));

// ── Viselkedés: emailGate tiszta függvények ─────────────────────────────────
const ts = (await import('typescript')).default;
const tmp = mkdtempSync(join(tmpdir(), 'piacpro-email-gate-'));
const out = join(tmp, 'emailGate.mjs');
writeFileSync(out, ts.transpileModule(gate, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText);
const { needsEmailConfirmation, isEmailGateError, emailGateMessage, EMAIL_GATE_MESSAGE } =
  await import(pathToFileURL(out).href);

check('viselkedés: email provider megerősítés nélkül kapuzott',
  needsEmailConfirmation({ app_metadata: { provider: 'email' }, email_confirmed_at: null }) === true);
check('viselkedés: email provider megerősítve nem kapuzott',
  needsEmailConfirmation({ app_metadata: { provider: 'email' }, email_confirmed_at: '2026-12-25T00:00:00Z' }) === false);
check('viselkedés: Google provider nem kapuzott',
  needsEmailConfirmation({ app_metadata: { provider: 'google' }, email_confirmed_at: null }) === false);
check('viselkedés: nincs felhasználó, nincs kapu',
  needsEmailConfirmation(null) === false && needsEmailConfirmation(undefined) === false);
check('viselkedés: triggerhiba előtag alapján felismerve',
  isEmailGateError({ code: 'P0001', message: 'EMAIL_NOT_CONFIRMED: Az első hirdetés vagy üzenet előtt erősítsd meg az e-mail-címedet.' }) === true);
check('viselkedés: triggerhiba details mezőben is felismerve',
  isEmailGateError({ code: 'P0001', message: 'hiba', details: 'EMAIL_NOT_CONFIRMED: …' }) === true);
check('viselkedés: P0001 önmagában nem kapuhiba',
  isEmailGateError({ code: 'P0001', message: 'Fiókod le van tiltva.' }) === false);
check('viselkedés: 42501 RLS-hiba nem kapuhiba',
  isEmailGateError({ code: '42501', message: 'new row violates row-level security policy' }) === false);
check('viselkedés: null/üres hiba nem kapuhiba',
  isEmailGateError(null) === false && isEmailGateError('') === false && isEmailGateError({}) === false);
check('viselkedés: emailGateMessage magyar üzenetet ad, különben null',
  emailGateMessage('EMAIL_NOT_CONFIRMED: x') === EMAIL_GATE_MESSAGE
  && EMAIL_GATE_MESSAGE.includes('erősítsd meg az e-mail-címedet')
  && emailGateMessage({ message: 'network error' }) === null);

console.log(`email-gate-server-20261225: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
