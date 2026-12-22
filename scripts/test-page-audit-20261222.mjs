// Oldalankénti PC/mobil audit javításai (2026-12-22): regresszióőr.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const has = (src, needle, msg) => assert.ok(src.includes(needle), msg);

// Kosársáv mobil dock fölött
assert.ok(read('src/pages/ProducerProfilePage.tsx').includes('bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))]'), 'kosársáv dock fölött');
// Térkép nem csapdázza a görgetést
assert.ok(read('src/components/RealMap.tsx').includes('touch-pan-y'), 'térkép touch-pan-y');
// Kereső lapozás nyers szerver-offsettel
assert.ok(read('src/pages/SearchPage.tsx').includes('serverOffset'), 'kereső szerver-offset');
// Hirdetésváltás remount
assert.ok(read('src/App.tsx').includes('ListingDetailPage key='), 'részletező key id-ra');
// Aukció háttérfrissítés nem skeletonozik
assert.ok(!read('src/pages/AuctionsPage.tsx').includes('setInterval(() => { void fetchPage(0); }'), 'aukció silent frissítés');
// Ötlet hozzászólás ötlet-ID szerint
assert.ok(read('src/pages/IdeaWallPage.tsx').includes('commentTextByIdea') || read('src/pages/IdeaWallPage.tsx').includes('[idea.id]'), 'ötlet hozzászólás ID szerint');
// Reset csak recovery
assert.ok(read('src/pages/ResetPasswordPage.tsx').includes('PASSWORD_RECOVERY'), 'reset csak recovery');
// Onboarding nem ragad betöltésben
assert.ok(read('src/pages/OnboardingPage.tsx').includes('catch'), 'onboarding catch');
// Admin exact count
assert.ok(read('src/pages/AdminPage.tsx').includes("count: 'exact'"), 'admin exact count');
// Vállalkozás készletmező + jóváhagyott kérelem
assert.ok(read('src/pages/BusinessProfilePage.tsx').includes('stockQty'), 'készletmező');
assert.ok(read('src/pages/BusinessSetupPage.tsx').includes("application?.status === 'approved'") || read('src/pages/BusinessSetupPage.tsx').includes("app?.status === 'approved'") || read('src/pages/BusinessSetupPage.tsx').includes("status === 'approved'"), 'jóváhagyott kérelem');
// Checkout fallback + hiánylista
assert.ok(read('src/pages/CheckoutPage.tsx').includes('Még hiányzik'), 'checkout hiánylista');
// Edit opcionális ár
assert.ok(read('src/pages/EditListingPage.tsx').includes("fields.price === 'positive'"), 'opcionális ár menthető');
console.log('test-page-audit-20261222: PASS');
