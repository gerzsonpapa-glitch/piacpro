/* PiacPro boot watchdog: ha a fő JS chunk régi cache/deploy miatt nem indul,
   az oldal nem maradhat üres krém lap. Egyszer cache-bust újratöltés,
   utána érthető üzenet és kézi gomb. */
(function () {
  var KEY = 'piacpro-boot-reload-at';
  function rootBooted() {
    var root = document.getElementById('root');
    return root && !root.querySelector('[data-piac-boot]');
  }
  function cssLoaded() {
    var link = document.querySelector('link[rel="stylesheet"][href*="/assets/"]');
    if (!link) return true;
    try { return !!(link.sheet && link.sheet.cssRules && link.sheet.cssRules.length); }
    catch (e) { return false; }
  }
  function recover() {
    if (rootBooted() && cssLoaded()) return;
    var last = 0;
    try { last = Number(window.sessionStorage.getItem(KEY) || 0); } catch (e) { /* nincs tároló */ }
    if (Date.now() - last > 5 * 60 * 1000) {
      try { window.sessionStorage.setItem(KEY, String(Date.now())); } catch (e) { /* nincs tároló */ }
      var url = new URL(window.location.href);
      url.searchParams.set('friss', String(Date.now()));
      window.location.replace(url.toString());
      return;
    }
    var root = document.getElementById('root');
    if (root) {
      root.innerHTML = '<div style="font-family:Georgia,serif;text-align:center;padding:4rem 1.25rem;color:#211d1a;background:#f7f1e7;min-height:100dvh;box-sizing:border-box">'
        + '<p style="font-size:1.6rem;font-weight:700;margin:0 0 .75rem">A PiacPro most nem töltődött be.</p>'
        + '<p style="color:#6b5f52;margin:0 0 1.5rem">Valószínűleg régi változat maradt a böngészőben. Frissíts egyet:</p>'
        + '<button onclick="location.replace(location.pathname+\'?friss=\'+Date.now())" style="min-height:48px;padding:.8rem 1.6rem;border:0;border-radius:14px;background:#7a1f2b;color:#fff;font-size:1rem;font-weight:700">Újratöltés</button></div>';
    }
  }
  window.addEventListener('error', function (event) {
    var target = event && event.target;
    if (target && (target.tagName === 'SCRIPT' || target.tagName === 'LINK')) setTimeout(recover, 300);
  }, true);
  setTimeout(recover, 4000);
  setTimeout(recover, 7000);
})();
