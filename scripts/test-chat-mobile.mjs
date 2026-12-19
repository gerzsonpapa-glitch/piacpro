/**
 * Mobil chat átláthatóság regressziós teszt (2026-12-19).
 * Vörös képernyőképe: globális fejléc+szekciónavigáció+alsó nav sok hely,
 * lebegő értesítés/ötlet gomb takarta az üzenetmezőt, Szerkesztés/
 * Visszavonás mindig nagy gombként látszott, szándék gombok nagyok voltak.
 * Ezért nyitott beszélgetésben mobilon:
 * - globális szekció/alsó/lebegő/lábléc elemek rejtve, zónafejléc rejtve
 * - kompakt partnerfejléc, üzenetműveletek koppintós kis menüben
 * - szándék- és csatoláschipek egy vízszintes sorban, kisebbek
 * - composer ragadós, visualViewport-magassághoz igazodik, 16px input
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const page = read('src/pages/MessagesPage.tsx');
const css = read('src/index.css');
const intent = read('src/components/chat/MessageIntentBar.tsx');
const attach = read('src/components/chat/MessageAttachmentControls.tsx');

check('nyitott beszélgetés body osztályt kap, takarításkor leveszi', () => {
  assert.ok(page.includes("document.body.classList.toggle('piac-chat-conversation-open', !!activeConversation)"));
  assert.ok(page.includes("document.body.classList.remove('piac-chat-conversation-open')"));
});

check('mobilon globális chrome rejtve nyitott beszélgetésben', () => {
  for (const sel of [
    'body.piac-chat-conversation-open .piac-section-nav',
    'body.piac-chat-conversation-open .world-mobile-dock',
    'body.piac-chat-conversation-open .piac-floating-feedback',
    'body.piac-chat-conversation-open .piac-floating-bell',
    'body.piac-chat-conversation-open footer',
  ]) {
    assert.ok(css.includes(sel), `hiányzó CSS szabály: ${sel}`);
  }
  assert.ok(css.includes('@media(max-width:767px)'), 'csak mobilon rejtünk');
});

check('zónafejléc mobilon rejtve, chat visualViewport magasságú', () => {
  assert.ok(page.includes("activeConversation ? 'hidden md:block'"));
  assert.ok(page.includes('h-[calc(var(--piac-visual-height,100dvh)-var(--piac-sticky-header-h,6rem)-1rem)]'), 'chat magasság a mért ragadós fejléc alapján, csevegőfej nem csúszik alá');
  assert.ok(!page.includes('h-[calc(100dvh-14rem)]'), 'régi magas fejléc-levonás megszűnt');
});

check('üzenetműveletek koppintós menüben, nem mindig látszanak', () => {
  assert.ok(page.includes('openMessageMenuId === msg.id'));
  assert.ok(page.includes('aria-haspopup="menu"'));
  assert.ok(page.includes('aria-label="Üzenet műveletei"'));
  // A Szerkesztés/Visszavonás csak a nyitott menüben szerepelhet.
  const menuAt = page.indexOf('openMessageMenuId === msg.id && (');
  assert.ok(menuAt > -1 && page.indexOf('Szerkesztés', menuAt) > menuAt);
  assert.ok(page.indexOf('Visszavonás', menuAt) > menuAt);
});

check('szándék chipek egy sorban, kompaktak', () => {
  assert.ok(intent.includes('flex flex-nowrap gap-1.5 overflow-x-auto'));
  assert.ok(intent.includes('min-h-[36px]'));
  assert.ok(!intent.includes("chip = 'flex min-h-[44px]"), 'régi nagy chip megszűnt');
});

check('csatolás chipek egy sorban, rövid felirattal, funkció megmarad', () => {
  assert.ok(attach.includes('flex flex-nowrap gap-1.5 overflow-x-auto'));
  assert.ok(attach.includes("'Fotót szeretnék küldeni'"));
  assert.ok(!attach.includes('Fotót szeretnék küldeni (cserefelajánláshoz)'));
  assert.ok(attach.includes('requestImagePermission'), 'képengedély-kérés funkció megmarad');
  assert.ok(attach.includes('Önéletrajz csatolása'), 'CV funkció megmarad');
});

check('composer ragadós, billentyűzetbiztos, 16px input', () => {
  assert.ok(page.includes('sticky bottom-0 z-10 bg-[#fffdf8]'));
  assert.ok(page.includes('text-base sm:text-sm'), 'iOS zoom ellen 16px mobilon');
  assert.ok(page.includes('env(safe-area-inset-bottom'), 'safe-area padding megmarad');
});

check('funkciók nem vesztek el: blokkolás, bejelentés, szándék, küldés', () => {
  for (const marker of ['toggleBlock', 'setReportTarget', 'MessageIntentBar', 'MessageAttachmentControls', 'sendMessage', 'recallMessage', 'saveEditedMessage']) {
    assert.ok(page.includes(marker), `hiányzó funkció: ${marker}`);
  }
});

console.log(`\n${passed} ellenőrzés PASS`);
