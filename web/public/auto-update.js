/* OnlineBanoCRM auto-update guard.
   Detects when a newer build is deployed and reloads the page automatically,
   so users never get stuck on stale cached code (no manual cache clearing). */
(function () {
  try {
    var el = document.querySelector('script[type="module"][src*="/assets/index-"]');
    if (!el) return;
    var loaded = new URL(el.getAttribute('src'), location.href).pathname;
    var reloading = false;
    function check() {
      if (reloading) return;
      fetch('/version.json', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (v) {
          if (v && v.entry && v.entry !== loaded) {
            reloading = true;
            location.reload();
          }
        })
        .catch(function () { /* offline / transient — try again next tick */ });
    }
    // Check shortly after load, then every 45s while the tab is open.
    setTimeout(check, 3000);
    setInterval(check, 45000);
  } catch (e) { /* never break the app */ }
})();
