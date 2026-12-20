import { readFileSync } from 'node:fs';

const confirmation = readFileSync('supabase/templates/confirmation.html', 'utf8');
const recovery = readFileSync('supabase/templates/recovery.html', 'utf8');
const doc = readFileSync('docs/email-sablonok-magyar.md', 'utf8');

let pass = 0;
const ok = (condition, name) => {
  if (!condition) {
    console.error('FAIL', name);
    process.exit(1);
  }
  pass++;
};

for (const [name, html] of [['confirmation', confirmation], ['recovery', recovery]]) {
  ok(html.includes('<html lang="hu">'), `${name}: magyar nyelv`);
  ok(html.includes('PiacPro'), `${name}: PiacPro név`);
  ok(html.includes('A magyarok piactere'), `${name}: magyar szlogen`);
  ok((html.match(/\{\{ \.ConfirmationURL \}\}/g) || []).length >= 2, `${name}: gomb és tartalék link változója`);
  ok(html.includes('https://piacpro.hu/icon-192.png'), `${name}: PiacPro logó`);
  ok(html.includes('soha nem kéri el e-mailben a jelszavadat'), `${name}: biztonsági figyelmeztetés`);
  ok(!/Confirm your|Reset your|Follow the link|supabase\.co/i.test(html), `${name}: nincs angol alapértelmezett szöveg vagy Supabase domain`);
  ok(!html.includes('support@piacpro.hu'), `${name}: nincs nem létező support postafiók`);
}

ok(confirmation.includes('Erősítsd meg a regisztrációdat'), 'confirmation: magyar cím');
ok(confirmation.includes('E-mail-cím megerősítése'), 'confirmation: magyar gomb');
ok(confirmation.includes('Ha nem te regisztráltál'), 'confirmation: téves levél kezelése');
ok(recovery.includes('Jelszó visszaállítása'), 'recovery: magyar cím');
ok(recovery.includes('Új jelszó beállítása'), 'recovery: magyar gomb');
ok(recovery.includes('Ha nem te kérted a jelszó visszaállítását'), 'recovery: téves kérés kezelése');
ok(doc.includes('Erősítsd meg a PiacPro-fiókodat'), 'docs: confirmation tárgy');
ok(doc.includes('Állítsd vissza a PiacPro-jelszavadat'), 'docs: recovery tárgy');
ok(doc.includes('Sender name: `PiacPro`'), 'docs: feladó neve');
ok(doc.includes('ertesites@piacpro.hu'), 'docs: feladó e-mail');
ok(doc.includes('Authentication → Emails → Templates'), 'docs: Dashboard lépés');
ok(doc.includes('pusholás önmagában **nem** változtatja meg'), 'docs: őszinte élesítési korlát');

console.log(`test-email-templates-hu: ${pass} PASS`);
