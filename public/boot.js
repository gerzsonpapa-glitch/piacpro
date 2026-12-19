/* PiacPro boot watchdog: ha a fő JS chunk vagy a saját CSS régi
 * cache/deploy miatt nem indul, az oldal nem maradhat üres krém lap
 * vagy nyers, CSS nélküli felület.
 *
 * Gyökérok (2026-12-19): a hash-elt /assets/* fájlok immutable,
 * egyéves cache-t kapnak. Ha egy asset deploy közben egyszer 404-et
 * vagy hibás választ kapott, a böngésző azt az immutable bejegyzést
 * minden sima újratöltésnél újra felhasználta: a ?friss= paraméter
 * csak a dokumentumot bustolta, az assetet nem, ezért a
 * „Frissítés betöltése” többször sem oldotta meg. A recovery ezért
 * most Cache Storage-t ürít, és cache:'reload' lekéréssel írja felül
 * a dokumentum és az ismert assetek HTTP-cache bejegyzéseit, csak
 * utána tölt újra — így a HTML+CSS+JS egy verzióként, atomikusan
 * vált.
 *
 * CSS-verzió: a build a CSS elejére --piac-build változót ír, a HTML
 * meta piac-build értékével egyeznie kell. Eltérés/hiány esetén előbb
 * cache-bustolt stylesheet-csere (rescue), utána egyszeri purge-reload,
 * végül kézi gombos sáv — nyers oldal nem maradhat csendben.
 *
 * CSP: script-src 'self' mellett inline onclick nem fut, ezért a gomb
 * eseménykezelőjét itt, külső fájlból kötjük be.
 *
 * Lassú háló: amíg a dokumentum erőforrásai még töltődnek
 * (readyState !== 'complete') és nem volt bizonyított chunk-hiba,
 * nem indítunk recoveryt. Betűtípus-CSS (Google Fonts) hibája
 * önmagában sosem recovery-ok. */
(function () {
  var KEY = 'piacpro-recovery-reload-at';
  var fatalAssetError = false;
  var reloading = false;
  var cssRescueTried = false;

  function rootBooted() {
    var root = document.getElementById('root');
    return root && !root.querySelector('[data-piac-boot]');
  }
  function appCssLink() {
    return document.querySelector('link[rel="stylesheet"][href*="/assets/"]');
  }
  function appCssLoaded() {
    var link = appCssLink();
    if (!link) return true;
    try { return !!(link.sheet && link.sheet.cssRules && link.sheet.cssRules.length); }
    catch (e) { return true; /* nem olvasható lap nem bizonyíték hibára */ }
  }
  function cssBuildMatches() {
    var meta = document.querySelector('meta[name="piac-build"]');
    if (!meta || !meta.content) return true;
    var value = '';
    try {
      value = window.getComputedStyle(document.documentElement)
        .getPropertyValue('--piac-build').replace(/["'\s]/g, '');
    } catch (e) { return true; }
    return value === meta.content.replace(/\s/g, '');
  }
  function cssOk() {
    return appCssLoaded() && cssBuildMatches();
  }
  function booted() {
    return rootBooted() && cssOk();
  }

  function knownAssetUrls() {
    var urls = [window.location.href];
    var nodes = document.querySelectorAll(
      'link[rel="stylesheet"][href*="/assets/"], script[src*="/assets/"]');
    for (var i = 0; i < nodes.length; i += 1) {
      urls.push(nodes[i].href || nodes[i].src);
    }
    try {
      var entries = window.performance.getEntriesByType('resource');
      for (var j = 0; j < entries.length; j += 1) {
        if (entries[j].name.indexOf(window.location.origin + '/assets/') === 0) {
          urls.push(entries[j].name);
        }
      }
    } catch (e) { /* performance API nélkül is megy a recovery */ }
    return urls.filter(function (url, index) { return url && urls.indexOf(url) === index; });
  }

  function purgeCaches() {
    var jobs = [];
    if (window.caches && window.caches.keys) {
      jobs.push(window.caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (key) { return window.caches.delete(key); }));
      }).catch(function () { /* Cache Storage ürítés best-effort */ }));
    }
    knownAssetUrls().forEach(function (url) {
      // cache:'reload' a szerverről kér és felülírja a mérgezett
      // immutable HTTP-cache bejegyzést is.
      jobs.push(fetch(url, { cache: 'reload', credentials: 'same-origin' })
        .then(function () { return null; }, function () { return null; }));
    });
    return Promise.race([
      Promise.all(jobs),
      new Promise(function (resolve) { setTimeout(resolve, 3000); }),
    ]);
  }

  function reloadFresh() {
    if (reloading) return;
    reloading = true;
    var go = function () {
      var url = new URL(window.location.href);
      url.searchParams.set('friss', String(Date.now()));
      window.location.replace(url.toString());
    };
    purgeCaches().then(go, go);
  }

  function showBanner() {
    if (document.getElementById('piac-css-banner')) return;
    var bar = document.createElement('div');
    bar.id = 'piac-css-banner';
    bar.setAttribute('role', 'alert');
    bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;'
      + 'background:#fffdf8;color:#211d1a;border:1px solid #e3d5bd;border-radius:16px;'
      + 'padding:14px 16px;font-family:Georgia,serif;box-shadow:0 12px 32px rgba(33,29,26,.22);'
      + 'display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap';
    bar.innerHTML = '<span>Az oldal frissítése nem töltődött be teljesen.</span>'
      + '<button id="piac-css-reload" type="button" style="min-height:44px;padding:.6rem 1.2rem;'
      + 'border:0;border-radius:999px;background:#7a1f2b;color:#fff;font-weight:700;cursor:pointer">'
      + 'Újratöltés</button>';
    document.body.appendChild(bar);
    var button = document.getElementById('piac-css-reload');
    if (button) button.addEventListener('click', reloadFresh);
  }

  function rescueCss() {
    var link = appCssLink();
    if (!link || cssRescueTried) return false;
    cssRescueTried = true;
    var url = new URL(link.href);
    url.searchParams.set('friss', String(Date.now()));
    var fresh = document.createElement('link');
    fresh.rel = 'stylesheet';
    fresh.href = url.toString();
    fresh.onload = function () {
      if (cssOk()) {
        if (link.parentNode) link.parentNode.removeChild(link);
        var bar = document.getElementById('piac-css-banner');
        if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
      } else {
        showBanner();
      }
    };
    fresh.onerror = function () { showBanner(); };
    link.parentNode.insertBefore(fresh, link.nextSibling);
    return true;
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
    // App fut, csak CSS hiányzik/rossz verzió: előbb stylesheet-csere
    // újratöltés nélkül, hogy a működő felület ne vesszen el.
    if (rootBooted() && !cssOk() && rescueCss()) {
      setTimeout(function () { if (!cssOk()) recover(); }, 2500);
      return;
    }
    var last = 0;
    try { last = Number(window.sessionStorage.getItem(KEY) || 0); } catch (e) { /* nincs tároló */ }
    var alreadyFresh = new URLSearchParams(window.location.search).has('friss');
    if (Date.now() - last > 5 * 60 * 1000 && !(alreadyFresh && !last)) {
      try { window.sessionStorage.setItem(KEY, String(Date.now())); } catch (e) { /* nincs tároló */ }
      reloadFresh();
      return;
    }
    // Egyszeri automatikus recovery már megvolt: nyers oldal helyett
    // kézi gombos sáv, üres oldal helyett fallback.
    if (rootBooted()) showBanner();
    else showFallback();
  }
  function check() {
    if (booted()) return;
    if (!fatalAssetError && document.readyState !== 'complete') return;
    recover();
  }
  window.addEventListener('error', function (event) {
    var target = event && event.target;
    if (!target || !target.tagName) return;
    var src = target.src || target.href || '';
    var isAppAsset = src.indexOf('/assets/') !== -1;
    if (target.tagName === 'SCRIPT' && isAppAsset) {
      fatalAssetError = true;
      setTimeout(check, 300);
    } else if (target.tagName === 'LINK' && isAppAsset) {
      // Csak az alkalmazás saját CSS-e számít; betűtípus-CSS hibája nem.
      fatalAssetError = true;
      rescueCss();
      setTimeout(check, 300);
    }
  }, true);
  setTimeout(check, 6000);
  setTimeout(check, 12000);
  window.addEventListener('load', function () { setTimeout(check, 1500); });
  setTimeout(function () { if (!booted()) recover(); }, 25000);
})();
