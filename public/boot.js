/* PiacPro boot watchdog: ha a fő JS chunk régi cache/deploy miatt nem indul,
   az oldal nem maradhat üres krém lap. Egyszer cache-bust újratöltés,
   utána érthető üzenet és kézi gomb.
 *
 * CSP: script-src 'self' mellett inline onclick nem fut, ezért a gomb
 * eseménykezelőjét itt, külső fájlból kötjük be.
 *
 * Lassú háló: amíg a dokumentum erőforrásai még töltődnek
 * (readyState !== 'complete') és nem volt bizonyított chunk-hiba,
 * nem indítunk recoveryt — a régi 4 mp-es időzítő lassú mobilhálón
 * egészséges betöltést is újratöltött. Betűtípus-CSS (Google Fonts)
 * hibája önmagában sosem recovery-ok: az oldal rendszerfonttal működik. */
(function () {
  var KEY = 'piacpro-recovery-reload-at';
  var fatalAssetError = false;

  function rootBooted() {
    var root = document.getElementById('root');
    return root && !root.querySelector('[data-piac-boot]');
  }
  function appCssLoaded() {
    var link = document.querySelector('link[rel="stylesheet"][href*="/assets/"]');
    if (!link) return true;
    try { return !!(link.sheet && link.sheet.cssRules && link.sheet.cssRules.length); }
    catch (e) { return true; /* nem olvasható lap nem bizonyíték hibára */ }
  }
  function booted() {
    return rootBooted() && appCssLoaded();
  }
  function reloadFresh() {
    var url = new URL(window.location.href);
    url.searchParams.set('friss', String(Date.now()));
    window.location.replace(url.toString());
  }
  function showFallback() {
    var root = document.getElementById('root');
    if (!root || rootBooted()) return;
    root.innerHTML = '<div style="font-family:Georgia,serif;text-align:center;padding:4rem 1.25rem;color:#211d1a;background:#f7f1e7;min-height:100dvh;box-sizing:border-box">'
      + '<p style="font-size:1.6rem;font-weight:700;margin:0 0 .75rem">A PiacPro most nem töltődött be.</p>'
      + '<p style="color:#6b5f52;margin:0 0 1.5rem">Valószínűleg régi változat maradt a böngészőben, vagy nagyon lassú a kapcsolat. Frissíts egyet:</p>'
      + '<button id="piac-boot-reload" type="button" style="min-height:48px;padding:.8rem 1.6rem;border:0;border-radius:14px;background:#7a1f2b;color:#fff;font-size:1rem;font-weight:700;cursor:pointer">Újratöltés</button></div>';
    var button = document.getElementById('piac-boot-reload');
    if (button) button.addEventListener('click', reloadFresh);
  }
  function recover() {
    if (booted()) return;
    var last = 0;
    try { last = Number(window.sessionStorage.getItem(KEY) || 0); } catch (e) { /* nincs tároló */ }
    var alreadyFresh = new URLSearchParams(window.location.search).has('friss');
    if (Date.now() - last > 5 * 60 * 1000 && !(alreadyFresh && !last)) {
      try { window.sessionStorage.setItem(KEY, String(Date.now())); } catch (e) { /* nincs tároló */ }
      reloadFresh();
      return;
    }
    // Ha az app elindult, csak a CSS hiányzik, a működő felületet
    // nem írjuk felül fallbackkel.
    if (!rootBooted()) showFallback();
  }
  function check() {
    if (booted()) return;
    // Még töltődik és nincs bizonyított chunk-hiba: várunk, nem
    // szakítjuk meg egészséges, csak lassú betöltést.
    if (!fatalAssetError && document.readyState !== 'complete') return;
    recover();
  }
  window.addEventListener('error', function (event) {
    var target = event && event.target;
    if (!target || !target.tagName) return;
    var src = target.src || target.href || '';
    var isAppAsset = src.indexOf('/assets/') !== -1;
    if (target.tagName === 'SCRIPT' && isAppAsset) {
      // A fő chunk bizonyítottan nem töltődött be: azonnali recovery.
      fatalAssetError = true;
      setTimeout(check, 300);
    } else if (target.tagName === 'LINK' && isAppAsset) {
      // Csak az alkalmazás saját CSS-e számít; betűtípus-CSS hibája nem.
      fatalAssetError = true;
      setTimeout(check, 300);
    }
  }, true);
  // Ellenőrzések: betöltés után is, de recovery csak lezárt
  // betöltésnél vagy bizonyított chunk-hibánál. 25 mp után kézi
  // gombot mutatunk automatikus újratöltés helyett, hogy nagyon
  // lassú hálón se induljon reload-ciklus; ha az app közben mégis
  // elindul, felülírja a fallbacket.
  setTimeout(check, 6000);
  setTimeout(check, 12000);
  window.addEventListener('load', function () { setTimeout(check, 1500); });
  setTimeout(function () { if (!booted()) showFallback(); }, 25000);
})();
