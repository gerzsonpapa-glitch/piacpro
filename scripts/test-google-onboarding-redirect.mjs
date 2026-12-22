import fs from 'node:fs';
const read = (p) => fs.readFileSync(p, 'utf8');
let n = 0;
const ok = (c, m) => { if (!c) throw new Error(m); n++; };

const helper = read('src/lib/authRedirect.ts');
const button = read('src/components/GoogleSignInButton.tsx');
const onboarding = read('src/pages/OnboardingPage.tsx');
const login = read('src/pages/LoginPage.tsx');
const register = read('src/pages/RegisterPage.tsx');
const userOnboarding = read('src/lib/userOnboarding.ts');

// Gyökérok-regresszió: Google-belépés nem dobhat feltétel nélkül onboardingra.
ok(!button.includes("navigate('/onboarding?auth=google'"), 'GIS út nem fix onboardingra megy');
ok(button.includes('resolveDestination(data.user?.id)'), 'GIS után állapot alapján dől el a cél');
ok(button.includes("supabase.rpc('get_registration_state')"), 'elfogadás ellenőrzése belépés után');
ok(button.includes("supabase.rpc('get_my_profile')"), 'saját profil ellenőrzése belépés után');
ok(button.includes('postLoginPath(state, profile, isOnboardingDoneForUser(userId)'), 'kész profil nem onboardingra megy');
ok(button.includes('onboardingPath(nextPath)'), 'OAuth tartalék őrzi a next célt');
ok(login.includes('nextPath={safeNext}'), 'login átadja a next célt Google-nak');
ok(register.includes('nextPath={safeNext}'), 'register átadja a next célt Google-nak');

// Csak alapadatok számítanak kötelezőnek; opcionális bio/kép/kapcsolat nem erőltet varázslót.
ok(helper.includes("filled(profile?.username, 3)"), 'felhasználónév alapadat');
ok(helper.includes("filled(profile?.full_name, 2)"), 'név alapadat');
ok(helper.includes('filled(profile?.settlement)'), 'település alapadat');
ok(!helper.includes('profile?.bio') && !helper.includes('profile?.avatar_url'), 'opcionális mezők nem blokkolnak');
ok(helper.includes('if (hasEssentialProfile(profile)) return false;'), 'kész alapprofil soha nem onboarding');
ok(helper.includes('return !onboardingDone;'), 'hiányos profil is csak egyszer onboarding');
ok(helper.includes("return safeNextPath(nextPath) ?? '/';"), 'kész profil next vagy főoldal');
ok(!helper.includes("?? '/profile'"), 'kész profil alapból nem profilra megy');
ok(helper.includes("value.startsWith('//')"), 'open redirect védelem megmarad');

// OAuth visszatérés és közvetlen onboarding URL is kilép kész profilnál.
ok(onboarding.includes('!needsProfileOnboarding(profile, getOnboardingState().onboardingDone)'), 'onboarding kész profilnál továbbenged');
ok(onboarding.includes("navigate(safeNext ?? '/', { replace: true })"), 'onboarding next vagy főoldal');
ok(!onboarding.includes("safeNext ?? '/profile'"), 'onboarding kész profilnál nem profilra megy');
ok(login.includes("navigate(safeNext ?? '/')") && register.includes("navigate(safeNext ?? '/')"), 'belépett user login/register oldalról főoldalra megy');
ok(onboarding.includes("completeOnboarding();\n    navigate(safeNext ?? '/', { replace: true });"), 'profil mentése után főoldal');
ok(onboarding.includes("if (skip || !user) { completeOnboarding(); navigate(safeNext ?? '/', { replace: true });"), 'profil kihagyása után főoldal');
ok(userOnboarding.includes('isOnboardingDoneForUser'), 'fiókhoz kötött onboarding állapot olvasható');

console.log(`test-google-onboarding-redirect: ${n} PASS`);
