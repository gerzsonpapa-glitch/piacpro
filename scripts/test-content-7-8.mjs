import { readFileSync } from 'node:fs';
let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : (fail++, console.error('FAIL', name)); };
const guide = readFileSync('src/lib/guideContent.ts', 'utf8');
const page = readFileSync('src/pages/HowItWorksPage.tsx', 'utf8');
const footer = readFileSync('src/components/Footer.tsx', 'utf8');
const seo = readFileSync('src/lib/seo.ts', 'utf8');
const index = readFileSync('index.html', 'utf8');
const doc = readFileSync('docs/tartalom-es-tiktok-7-8.md', 'utf8');

for (const t of ['hirdetes', 'aukcio', 'allas', 'termelo', 'vallalkozas', 'kozosseg']) {
  check(`guide topic ${t}`, guide.includes(`id: '${t}'`));
  check(`guide scene ${t}`, page.includes(`${t}: [`));
}
check('footer business box', footer.includes("title: 'Vállalkozások'"));
check('footer community box', footer.includes("title: 'Közösség'"));
check('footer producer order honest', footer.includes('Kosár és rendelés állapotkövetéssel'));
check('footer no stale producer text', !footer.includes('Rendelés leadása közvetlenül üzenetben'));
check('AI live honest', footer.includes('AI hirdetéssegítő kép és rövid leírás alapján') && !footer.includes('élesítés alatt'));
check('seo mentions business+community', seo.includes('szakembert és közösségi segítséget'));
check('index desc synced', index.includes('szakembert és közösségi segítséget'));
check('doc 10 scripts', (doc.match(/^\d+\. \*\*/gm) || []).length === 10);
check('doc no upload claim', doc.includes('Semmi nincs feltöltve'));
for (const bad of ['azonnali értesítés', 'offline app', 'csalásmentes']) {
  check(`doc bans ${bad}`, doc.includes(bad));
}
console.log(`test-content-7-8: ${pass} PASS${fail ? `, ${fail} FAIL` : ''}`);
process.exit(fail ? 1 : 0);
