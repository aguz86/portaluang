// Catat error client per halaman ke server (tanpa secret, dibatasi).
let sent = 0;
let installed = false;
const seen = new Set<string>();

const MASK = '[disamarkan]';

// Pesan error bisa menyelipkan token/kata sandi dari URL atau header;
// samarkan pola mirip secret sebelum dikirim ke menu Log admin.
export const sanitizeClientErrorMessage = (message: string): string => {
  // Cap dulu: regex di bawah tidak boleh jalan di string raksasa, dan
  // NFKC + buang karakter format agar kata kunci fullwidth/zero-width
  // (ｔｏｋｅｎ, tok<ZWSP>en) tidak lolos dari penyamaran.
  let text = String(message || '')
    .slice(0, 4000)
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '');
  text = text
    // Kredensial tertanam di URL: https://user:pass@host -> host saja.
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+(?::[^\s/@]*)?@/gi, '$1')
    // JWT utuh (segmen per segmen bisa <32 karakter, lolos aturan panjang).
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, MASK)
    // Email pengguna tidak perlu masuk Log admin.
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, MASK)
    // Bearer <token> selalu disamarkan.
    .replace(/\bbearer\s+\S+/gi, `bearer ${MASK}`)
    // kata-kunci=nilai / kata-kunci: nilai (termasuk code/key/session/cookie
    // di query URL yang dulu lolos). \b agar "shipping"/"tokenize" utuh.
    .replace(
      /\b(access[-_ ]?token|refresh[-_ ]?token|id[-_ ]?token|api[-_ ]?key|token|password|kata sandi|passwd|otp|pin|secret|authorization|auth|session|cookie|code|key)\s*[:=]\s*\S+/gi,
      `$1=${MASK}`,
    )
    // kata-kunci <nilai> hanya bila nilainya mirip secret (ada digit,
    // >=6 karakter): "otp 123456" disamarkan, "PIN salah" tetap terbaca.
    .replace(
      /\b(token|password|kata sandi|otp|pin|secret)\s+(\S+)/gi,
      (whole, keyword: string, value: string) =>
        value.length >= 6 && /\d/.test(value) ? `${keyword} ${MASK}` : whole,
    )
    // Nomor kartu tergrup 4-4-4-4.
    .replace(/\b(?:\d{4}[ -]){3}\d{4}\b/g, MASK)
    // String acak panjang (token/hex) yang berdiri sendiri.
    .replace(/[A-Za-z0-9_-]{32,}/g, MASK);
  // Cap per code point agar pasangan surrogate tidak terpotong separuh.
  return Array.from(text).slice(0, 500).join('');
};

// Path halaman bisa memuat token (mis. tautan verifikasi/reset);
// segmen panjang mirip token/id acak disamarkan, rute biasa utuh.
export const maskClientErrorPage = (pathname: string): string =>
  String(pathname || '/')
    .split('/')
    .map((segment) => {
      if (!segment) return segment;
      let decoded = segment;
      try { decoded = decodeURIComponent(segment); } catch { /* biarkan */ }
      const looksRandom =
        decoded.length >= 24 ||
        (/^[A-Za-z0-9_-]{20,}$/.test(decoded) && /\d/.test(decoded) && /[A-Za-z]/.test(decoded)) ||
        /^[0-9a-f]{16,}$/i.test(decoded);
      return looksRandom ? '[id]' : segment;
    })
    .join('/') || '/';

// Error jinak yang tidak menunjukkan halaman rusak; jangan habiskan
// jatah 20/sesi dan jangan penuhi menu Log admin.
const isBenign = (message: string): boolean =>
  /^ResizeObserver loop/i.test(message) || message === 'Script error.';

const reasonText = (reason: unknown): string => {
  if (reason == null) return 'unhandled rejection';
  if (typeof reason === 'string') return reason || 'unhandled rejection';
  const anyReason = reason as { name?: unknown; message?: unknown };
  if (typeof anyReason.message === 'string' && anyReason.message) {
    return typeof anyReason.name === 'string' && anyReason.name && anyReason.name !== 'Error'
      ? `${anyReason.name}: ${anyReason.message}`
      : anyReason.message;
  }
  try {
    const json = JSON.stringify(reason);
    if (json && json !== '{}') return json;
  } catch { /* sirkular: jatuh ke String() */ }
  return String(reason);
};

export function installClientErrorLog() {
  // Dipasang dua kali (StrictMode/HMR) sebelumnya menggandakan listener:
  // satu error terkirim berkali-kali dan jatah 20/sesi cepat habis.
  if (installed) return;
  installed = true;
  const send = (message: string) => {
    const clean = sanitizeClientErrorMessage(String(message || 'window error'));
    // Error yang sama berulang (render loop) cukup dicatat sekali per sesi.
    if (!clean || isBenign(clean) || sent >= 20 || seen.has(clean)) return;
    seen.add(clean);
    sent++;
    try {
      fetch('/api/client-error', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
        body: JSON.stringify({ page: maskClientErrorPage(location.pathname), message: clean }),
      }).catch(() => {});
    } catch { /* abaikan */ }
  };
  // Capture: error muat resource (img/script/link) tidak bubble ke window
  // dan message-nya kosong — dulu tercatat "window error" tanpa guna.
  // Sekarang tag + path asset saja (query dibuang, bisa memuat token).
  window.addEventListener('error', (e) => {
    const target = e.target as (HTMLElement & { src?: string; href?: string }) | null;
    if (target && target !== (window as unknown) && target.tagName) {
      const raw = target.src || target.href || '';
      let asset = '';
      try { asset = maskClientErrorPage(new URL(raw, location.href).pathname); } catch { asset = ''; }
      send(`resource ${target.tagName.toLowerCase()} gagal dimuat${asset ? `: ${asset}` : ''}`);
      return;
    }
    const err = e as ErrorEvent;
    let where = '';
    if (err.filename) {
      try {
        const path = maskClientErrorPage(new URL(err.filename, location.href).pathname);
        where = ` (${path}${err.lineno ? `:${err.lineno}` : ''}${err.colno ? `:${err.colno}` : ''})`;
      } catch { where = ''; }
    }
    send(`${err.message || 'window error'}${where}`);
  }, true);
  window.addEventListener('unhandledrejection', (e) => send(reasonText((e as PromiseRejectionEvent).reason)));
}
