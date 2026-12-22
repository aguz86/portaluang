// Catat error client per halaman ke server (tanpa secret, dibatasi).
let sent = 0;
let installed = false;
const seen = new Set<string>();

// Pesan error bisa menyelipkan token/kata sandi dari URL atau header;
// samarkan pola mirip secret sebelum dikirim ke menu Log admin.
const sanitize = (message: string): string =>
  message
    .replace(/(bearer|token|password|kata sandi|otp|pin|secret|authorization)\s*[:=]?\s*\S+/gi, '$1=[disamarkan]')
    .replace(/[A-Za-z0-9_-]{32,}/g, '[disamarkan]')
    .slice(0, 500);

export function installClientErrorLog() {
  // Dipasang dua kali (StrictMode/HMR) sebelumnya menggandakan listener:
  // satu error terkirim berkali-kali dan jatah 20/sesi cepat habis.
  if (installed) return;
  installed = true;
  const send = (message: string) => {
    const clean = sanitize(String(message || 'window error'));
    // Error yang sama berulang (render loop) cukup dicatat sekali per sesi.
    if (sent >= 20 || seen.has(clean)) return;
    seen.add(clean);
    sent++;
    try {
      fetch('/api/client-error', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
        body: JSON.stringify({ page: location.pathname, message: clean }),
      }).catch(() => {});
    } catch { /* abaikan */ }
  };
  window.addEventListener('error', e => send(e.message || 'window error'));
  window.addEventListener('unhandledrejection', e => send(String((e as any)?.reason?.message || (e as any)?.reason || 'unhandled rejection')));
}
