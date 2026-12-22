// Catat error client per halaman ke server (tanpa secret, dibatasi).
let sent = 0;
export function installClientErrorLog() {
  const send = (message: string) => {
    if (sent >= 20) return; sent++;
    try {
      fetch('/api/client-error', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
        body: JSON.stringify({ page: location.pathname, message: String(message).slice(0, 500) }),
      }).catch(() => {});
    } catch { /* abaikan */ }
  };
  window.addEventListener('error', e => send(e.message || 'window error'));
  window.addEventListener('unhandledrejection', e => send(String((e as any)?.reason?.message || (e as any)?.reason || 'unhandled rejection')));
}
