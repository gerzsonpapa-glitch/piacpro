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
const widget = read('src/components/ChatWidget.tsx');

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

check('szándék chipek tördelnek, 44px érintési cél', () => {
  assert.ok(intent.includes('flex flex-wrap gap-1.5'));
  assert.ok(intent.includes('min-h-[44px]'));
  assert.ok(intent.includes("chip = 'flex min-h-[44px]"));
});

check('aktív szándék gomb olvasható: kizáró háttér/szöveg osztályok', () => {
  // Regresszió: világos és bordó háttér egyszerre -> CSS-sorrend döntött,
  // fehér felirat maradt világos alapon telefonon.
  const chipLine = intent.split('\n').find((l) => l.includes("const chip = '"));
  assert.ok(chipLine && !chipLine.includes('bg-[') && !chipLine.includes('text-[#') && !chipLine.includes('text-white'),
    'chip alaposztály nem tartalmazhat háttér/szöveg színt');
  assert.ok(intent.includes("chipInactive = 'border-[#7a1f2b]/30 bg-[#fffdf8] text-[#7a1f2b]'"));
  assert.ok(intent.includes("chipActive = 'border-[#7a1f2b] bg-[#7a1f2b] text-white'"));
  assert.ok(intent.includes('active?.id === intent.id ? chipActive : chipInactive'));
  assert.ok(intent.includes('aria-pressed={active?.id === intent.id}'));
});

check('390px telefon: chip és panelgomb nem lóg ki', () => {
  // 390px - oldalpadding (2x10) - panelpadding (2x12) = ~346px hasznos.
  assert.ok(intent.includes('max-w-full shrink items-center'), 'chip zsugorodhat, nem lóg ki');
  assert.ok(intent.includes('whitespace-normal break-words'), 'chip felirat tördelhető');
  assert.ok(!intent.includes('shrink-0 items-center whitespace-nowrap'), 'nincs kilógó nowrap chip');
  assert.ok(intent.includes('basis-44 whitespace-normal break-words'), 'panel küldőgomb tördelhető');
  assert.ok(intent.includes('min-w-0 max-w-full space-y-2'), 'intent sáv nem szélesebb a chatnél');
});

check('csatolás chipek tördelnek, rövid felirattal, funkció megmarad', () => {
  assert.ok(attach.includes('flex flex-wrap gap-1.5'));
  assert.ok(attach.includes("'Fotót szeretnék küldeni'"));
  assert.ok(!attach.includes('Fotót szeretnék küldeni (cserefelajánláshoz)'));
  assert.ok(attach.includes('requestImagePermission'), 'képengedély-kérés funkció megmarad');
  assert.ok(attach.includes('Önéletrajz csatolása'), 'CV funkció megmarad');
});

check('egy görgetési terület: ajánlat/időpont panel üzenetfolyamban, composer nem görög külön', () => {
  assert.ok(!page.includes('max-h-[55dvh] overflow-y-auto'), 'composernek nincs külön görgetési területe');
  const scrollAt = page.indexOf('ref={messagesScrollRef}');
  const intentAt = page.indexOf('<MessageIntentBar', scrollAt);
  const formAt = page.indexOf('<form onSubmit={sendMessage}');
  assert.ok(scrollAt > -1 && intentAt > scrollAt && intentAt < formAt, 'panel az üzenetlista görgetési területén belül van');
  const wScrollAt = widget.indexOf('ref={messagesScrollRef}');
  const wIntentAt = widget.indexOf('<MessageIntentBar', wScrollAt);
  const wFormAt = widget.indexOf('<form onSubmit={sendMessage}');
  assert.ok(wScrollAt > -1 && wIntentAt > wScrollAt && wIntentAt < wFormAt, 'lebegő chatben is üzenetfolyamban a panel');
  assert.ok(page.includes('overflow-x-hidden overflow-y-auto'), 'vízszintes kilógás tiltva');
  assert.ok(css.includes('overflow-x: hidden'), 'lebegő chat vízszintes kilógás tiltva');
});

check('panel megnyitáskor láthatóvá görög, input nem lóg ki iOS-on', () => {
  // Csak a chat belső görgetési területe mozog, az oldal nem.
  assert.ok(!intent.includes('.scrollIntoView('), 'nincs oldalt is görgető scrollIntoView');
  assert.ok(intent.includes('scroller.scrollTo({ top: Math.max(0, target), behavior:'));
  assert.ok(intent.includes('getComputedStyle(scroller).overflowY'));
  assert.ok(intent.includes('min-w-0 max-w-full box-border appearance-none'), 'datetime-local intrinsic szélesség féken');
  assert.ok(intent.includes('text-base sm:text-sm'), 'iOS zoom ellen 16px mobilon');
});

check('composer rögzített alul, billentyűzetbiztos, 16px input', () => {
  assert.ok(page.includes('z-10 min-w-0 shrink-0 overflow-x-hidden bg-[#fffdf8]'));
  assert.ok(page.includes('text-base sm:text-sm'), 'iOS zoom ellen 16px mobilon');
  assert.ok(page.includes('env(safe-area-inset-bottom'), 'safe-area padding megmarad');
});

check('funkciók nem vesztek el: blokkolás, bejelentés, szándék, küldés', () => {
  for (const marker of ['toggleBlock', 'setReportTarget', 'MessageIntentBar', 'MessageAttachmentControls', 'sendMessage', 'recallMessage', 'saveEditedMessage']) {
    assert.ok(page.includes(marker), `hiányzó funkció: ${marker}`);
  }
});

check('PC-n egérrel beszélgetés fölött is görög az oldal, mobilon contain marad', () => {
  // Vörös 2026-12-21: egér a beszélgetésen -> oldal nem görög, csak oldalt kint.
  // Ok: overscroll-contain az üzenetlistán megfogta a scroll chaininget PC-n is.
  assert.ok(page.includes('overscroll-contain md:overscroll-auto'), 'üzenetoldal: mobil contain, md-től chaining');
  assert.ok(css.includes('@media(min-width:768px) and (hover:hover) and (pointer:fine)'), 'lebegő chat csak egérrel/PC-n enged');
  assert.ok(css.includes('.piac-chat-panel,.piac-chat-list,.piac-chat-thread,.piac-chat-messages{overscroll-behavior:auto}'), 'widget görgetés továbbadódik oldalnak');
  assert.ok(css.includes('.piac-chat-list,.piac-chat-thread,.piac-chat-messages{min-height:0;overscroll-behavior:contain'), 'mobil contain megmarad');
  assert.ok(css.includes('body.piac-chat-open{overflow:hidden}'), 'mobil body-zár megmarad');
});

console.log(`\n${passed} ellenőrzés PASS`);
