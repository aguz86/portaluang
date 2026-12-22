// Capture install prompt early, before the lazy dashboard mounts.
window.__deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault();
  window.__deferredInstallPrompt = e;
});
if ('serviceWorker' in navigator) {
  let swReloaded = false;
  // Anti reload-loop berbasis waktu: reload paling cepat sekali per
  // 10 detik, deploy berikutnya di tab sama tetap boleh reload.
  // Storage diblokir (mode privat) tidak boleh melempar error.
  const swMark = () => {
    try {
      const last = Number(sessionStorage.getItem('pu-sw-reloaded-at'));
      if (Number.isFinite(last) && Date.now() - last < 10000) return false;
      sessionStorage.setItem('pu-sw-reloaded-at', String(Date.now()));
      return true;
    } catch (e) {
      const m = /(?:^|;)pu-sw-reloaded-at=(\d+)/.exec(window.name || '');
      if (m && Date.now() - Number(m[1]) < 10000) return false;
      try { window.name = 'pu-sw-reloaded-at=' + Date.now(); } catch (e2) {}
      return true;
    }
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swReloaded || !swMark()) return;
    swReloaded = true;
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => { reg.update().catch(() => {}); })
      .catch(() => {});
  });
}
