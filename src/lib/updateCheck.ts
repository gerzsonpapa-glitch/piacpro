import { reloadFresh } from './lazyWithRetry';

/**
 * Új verzió ellenőrzése nyitott SPA-munkamenetben.
 *
 * Gyökérok (2026-12-19 este): deploy után az élő újrateszt és a
 * felhasználó böngészője is a régi JS-t futtatta tovább, mert a
 * nyitott oldal magától sosem kérdezte meg, van-e újabb build.
 * A HTML no-cache fejlécet kap, ezért egy cache:'no-store'
 * lekérés piac-build metája megbízhatóan az éles verziót mutatja.
 * Eltérésnél nem töltünk újra automatikusan (űrlapot szakítana
 * félbe), hanem sávot mutatunk frissítés gombbal.
 */
const CHECK_INTERVAL_MS = 5 * 60_000;
const BANNER_ID = 'piac-update-banner';

let started = false;
let bannerShownFor = '';

export function parseBuildMarker(html: string): string {
  const match = html.match(/<meta[^>]+name="piac-build"[^>]+content="([^"]+)"/);
  return match ? match[1].trim() : '';
}

function showUpdateBanner(liveBuild: string): void {
  if (bannerShownFor === liveBuild || document.getElementById(BANNER_ID)) return;
  bannerShownFor = liveBuild;
  const bar = document.createElement('div');
  bar.id = BANNER_ID;
  bar.setAttribute('role', 'status');
  bar.style.cssText =
    'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:2147483646;'
    + 'background:#fffdf8;color:#211d1a;border:1px solid #e3d5bd;border-radius:16px;'
    + 'padding:12px 14px;font-family:Georgia,serif;box-shadow:0 12px 32px rgba(33,29,26,.22);'
    + 'display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap';
  bar.innerHTML =
    '<span>Új PiacPro-verzió érhető el.</span>'
    + '<span style="display:flex;gap:8px">'
    + '<button id="piac-update-later" type="button" style="min-height:44px;padding:.6rem 1rem;'
    + 'border:1px solid #e3d5bd;border-radius:999px;background:transparent;color:#211d1a;font-weight:600;cursor:pointer">Később</button>'
    + '<button id="piac-update-reload" type="button" style="min-height:44px;padding:.6rem 1.2rem;'
    + 'border:0;border-radius:999px;background:#7a1f2b;color:#fff;font-weight:700;cursor:pointer">Frissítés</button>'
    + '</span>';
  document.body.appendChild(bar);
  document.getElementById('piac-update-reload')?.addEventListener('click', () => {
    void reloadFresh();
  });
  document.getElementById('piac-update-later')?.addEventListener('click', () => {
    bar.remove();
  });
}

async function checkForUpdate(currentBuild: string): Promise<void> {
  try {
    const response = await fetch('/', { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) return;
    const liveBuild = parseBuildMarker(await response.text());
    if (liveBuild && liveBuild !== currentBuild) showUpdateBanner(liveBuild);
  } catch {
    /* Hálózati hiba nem bizonyíték új verzióra: csendben kihagyjuk. */
  }
}

export function startUpdateCheck(currentBuild: string): void {
  if (started || !currentBuild || typeof window === 'undefined') return;
  started = true;
  const run = () => {
    if (document.visibilityState === 'visible') void checkForUpdate(currentBuild);
  };
  window.setInterval(run, CHECK_INTERVAL_MS);
  document.addEventListener('visibilitychange', run);
  window.addEventListener('focus', run);
}
