export interface UserAuthSession {
  userId: string;
  email: string;
  rememberMe: boolean;
  loginTimestamp: number;
  expiresAt: number; // Unix timestamp in ms
}

const AUTH_USER_KEY = 'auraledger_user_id';
const AUTH_SESSION_KEY = 'auraledger_auth_session';
const SAVED_EMAIL_KEY = 'auraledger_remembered_email';
const AUTH_TOKEN_KEY = 'auraledger_auth_token';
export const AUTH_SESSION_EVENT = 'portaluang-auth-session-change';
// Plafon mutlak sesi lokal: pengaturan admin remember maks 90 hari.
const MAX_SESSION_DURATION_MS = 90 * 24 * 60 * 60 * 1000;

function notifyAuthSessionChange(): void {
  try { window.dispatchEvent(new Event(AUTH_SESSION_EVENT)); } catch { /* abaikan */ }
}

/** Dengarkan login/logout di tab ini maupun tab lain (storage event). */
export const onAuthSessionChange = (cb: () => void): (() => void) => {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === AUTH_USER_KEY || e.key === AUTH_SESSION_KEY || e.key === AUTH_TOKEN_KEY) cb();
  };
  try {
    window.addEventListener(AUTH_SESSION_EVENT, cb);
    window.addEventListener('storage', onStorage);
  } catch { /* abaikan */ }
  return () => {
    try {
      window.removeEventListener(AUTH_SESSION_EVENT, cb);
      window.removeEventListener('storage', onStorage);
    } catch { /* abaikan */ }
  };
};

// Identitas kanonis satu inbox: alias Gmail (titik/+tag/googlemail),
// fullwidth, zero-width, titik akhir domain, dan IDNA/punycode tidak
// boleh membuka profil/state/bahasa akun lain di browser bersama.
export const stripInvisibleChars = (v: string): string =>
  v.normalize('NFKC').replace(/[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFD]|\uDB40[\uDC00-\uDC7F]|\uDB40[\uDD00-\uDDEF]/g, '');
// Tempelan header kontak ("Nama <a@b.co>"), mailto ter-encode, dan
// kutip/kurung chat adalah inbox yang sama; dua alamat telanjang
// tetap ditolak (bukan ditebak salah satu).
export const extractAuthEmail = (email: unknown): string => {
  if (typeof email !== 'string') return '';
  let raw = stripInvisibleChars(email).trim();
  const mailto = raw.match(/^mailto:([^?\s]+)(?:\?.*)?$/i);
  if (mailto) {
    try { raw = decodeURIComponent(mailto[1]); } catch { raw = mailto[1]; }
  } else {
    const angle = raw.match(/<([^<>\s]+)>\s*[.,;:!?)]*$/);
    if (angle) raw = angle[1];
    else raw = raw.replace(/^[\s"'`([{<]+/, '').replace(/[\s"'`)\]}>,;:!?]+$/, '');
  }
  // Elipsis akhir kalimat diterima, titik akar tunggal FQDN diterima,
  // titik akar ganda tetap tidak valid (tidak dikupas diam-diam).
  return raw.trim().toLowerCase().replace(/\.{3,}$/, '').replace(/(?<!\.)\.$/, '');
};
export const canonicalEmailKey = (email: unknown): string => {
  const raw = extractAuthEmail(email);
  const at = raw.lastIndexOf('@');
  if (at <= 0) return '';
  let local = raw.slice(0, at);
  let domain = raw.slice(at + 1).replace(/(?<!\.)\.$/, '');
  if (!local || local.startsWith('.') || local.endsWith('.') || local.includes('..') ||
      /[\s"'<>()[\]\\,;:@]/.test(local)) return '';
  if (!domain || !domain.includes('.') || /[^a-z0-9.\-\u0080-\uFFFF]/.test(domain) ||
      domain.startsWith('.') || domain.startsWith('-') || domain.includes('..')) return '';
  try { domain = new URL(`https://${domain}`).hostname.replace(/\.+$/, ''); } catch { return ''; }
  if (!domain.includes('.')) return '';
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.split('+')[0].replace(/\./g, '');
    domain = 'gmail.com';
  }
  return local ? `${local}@${domain}` : '';
};
export const cleanAuthEmail = (email: unknown): string => extractAuthEmail(email);

// Token rusak dari payload/storage lama ("undefined", objek, ber-spasi)
// tidak boleh terkirim sebagai Bearer — header tampil login tetapi
// checkout/affiliate/WD menolak 401 membingungkan.
export const cleanAuthToken = (token: unknown): string => {
  if (typeof token !== 'string') return '';
  // Token tersimpan ter-encode sekali lagi ("\"abc\"") dan salinan
  // ber-zero-width adalah token yang sama; spasi di tengah tetap
  // menolak (bukan token utuh).
  let t = stripInvisibleChars(token).trim();
  if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) {
    t = t.slice(1, -1).trim();
  }
  if (!t || /[\s\u0000-\u001F\u007F]/.test(t) ||
      ['undefined', 'null', '[object object]'].includes(t.toLowerCase())) return '';
  return t;
};

// Epoch detik vs milidetik dan string numerik dari server/storage
// lama: detik (10 digit) dulu terbaca 1970 sehingga sesi sah langsung
// kedaluwarsa, atau expiry server diabaikan dan sesi diperpanjang.
export const authExpiryMs = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 0 && value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === 'string') {
    const raw = stripInvisibleChars(value).trim();
    if (/^\d+(\.\d+)?$/.test(raw)) return authExpiryMs(Number(raw));
    const parsed = new Date(raw).getTime();
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  return NaN;
};

// Sumber identitas akun yang sedang masuk. Profil lokal TIDAK dipakai:
// sesudah logout A lalu login B, profil A masih tertinggal dan tidak
// boleh menghidupkan nama/email/state A. Fail-closed: record sesi
// lengkap wajib ada, email kanonisnya wajib cocok dengan user_id,
// expiry wajib angka sah di masa depan dalam plafon 90 hari. Record
// hilang (legacy hanya user_id), JSON rusak, expiry NaN/absurd, atau
// email bertabrakan = anonim; user pra-record-sesi cukup login sekali
// lagi (login/legacy-claim menulis record sesi). Tanpa ini header
// tampil login selamanya padahal server menolak sesi (checkout
// 2026-12-22 "Sesi login sudah berakhir").
export const getCurrentAuthIdentity = (): { email: string; key: string } => {
  try {
    const rawSession = localStorage.getItem(AUTH_SESSION_KEY);
    const rawUserId = localStorage.getItem(AUTH_USER_KEY) || '';
    const userIdKey = canonicalEmailKey(rawUserId);
    if (!rawSession || !userIdKey) return { email: '', key: '' };
    let session = JSON.parse(rawSession);
    // Sesi ter-encode JSON dua kali dari storage lama dibuka sekali.
    if (typeof session === 'string') session = JSON.parse(session);
    const sessionEmail = typeof session?.email === 'string' && session.email
      ? session.email
      : (typeof session?.userId === 'string' ? session.userId : '');
    const sessionKey = canonicalEmailKey(sessionEmail);
    const now = Date.now();
    const expiresAt = authExpiryMs(session?.expiresAt);
    const loginTimestamp = authExpiryMs(session?.loginTimestamp);
    if (!sessionKey || sessionKey !== userIdKey ||
        !Number.isFinite(expiresAt) || expiresAt <= now ||
        expiresAt > now + MAX_SESSION_DURATION_MS + 60_000 ||
        (Number.isFinite(loginTimestamp) && loginTimestamp > now + 60_000)) {
      return { email: '', key: '' };
    }
    return { email: cleanAuthEmail(sessionEmail), key: sessionKey };
  } catch { /* identitas korup: fail-closed */ }
  return { email: '', key: '' };
};

// Default session without "remember me" is 24 hours (1 day), with "remember me" is 30 days
const DEFAULT_SESSION_DURATION_MS = 24 * 60 * 60 * 1000; // 1 day
const REMEMBER_ME_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * Creates and saves user authentication session with optional 30-day "Remember Me"
 */
const strictAuthBool = (v: unknown): boolean =>
  v === true || v === 1 || (typeof v === 'string' &&
    ['true', '1', 'ya', 'aktif', 'on'].includes(stripInvisibleChars(v).trim().toLowerCase()));
const authSettingNumber = (v: unknown): number => {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return NaN;
  // "30 hari", fullwidth, dan tergrup "1.000" dari admin/spreadsheet.
  const raw = stripInvisibleChars(v).trim().replace(/[^0-9.,-]/g, '');
  if (!raw) return NaN;
  const grouped = /^\d{1,3}([.,]\d{3})+$/.test(raw) ? raw.replace(/[.,]/g, '') : raw.replace(',', '.');
  return Number(grouped);
};

export const setUserAuthSession = async (email: string, rememberMe: boolean, token?: string, serverExpiresAt?: string): Promise<void> => {
  rememberMe = strictAuthBool(rememberMe);
  const cleanEmail = cleanAuthEmail(email);
  // Email tidak sah: jangan simpan sesi/token setengah jadi (header
  // anonim tetapi token tetap terkirim). Fail-closed.
  if (!canonicalEmailKey(cleanEmail)) return;
  const cleanToken = cleanAuthToken(token);
  const now = Date.now();
  // Durasi sesi diatur admin di dashboard (Supabase), berlaku login berikutnya.
  let duration = rememberMe ? REMEMBER_ME_DURATION_MS : DEFAULT_SESSION_DURATION_MS;
  try {
    // Timeout: jaringan menggantung tidak boleh membuat login/register
    // loading selamanya hanya untuk membaca durasi sesi admin.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    let r: Response;
    try { r = await fetch('/api/session-settings', { signal: ctrl.signal }); }
    finally { clearTimeout(timer); }
    let d = r.ok ? await r.json().catch(() => null) : null;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
    // success:"false" dulu truthy sehingga durasi admin yang gagal
    // dimuat tetap diterapkan.
    if (strictAuthBool(d?.success)) {
      duration = rememberMe
        ? Math.min(90, Math.max(1, authSettingNumber(d.userRememberDays) || 30)) * 24 * 3600e3
        : Math.min(720, Math.max(1, authSettingNumber(d.userHours) || 24)) * 3600e3;
    }
  } catch { /* pakai bawaan */ }
  // serverExpiresAt rusak/kedaluwarsa sebelumnya jadi NaN -> JSON null ->
  // sesi lokal tidak pernah kedaluwarsa. Sekarang jatuh ke durasi admin,
  // dan expiry server sah dibatasi maksimal 90 hari.
  const serverExpiry = authExpiryMs(serverExpiresAt);
  const expiresAt = Number.isFinite(serverExpiry) && serverExpiry > now
    ? Math.min(serverExpiry, now + MAX_SESSION_DURATION_MS)
    : now + Math.min(duration, MAX_SESSION_DURATION_MS);

  const session: UserAuthSession = {
    userId: cleanEmail,
    email: cleanEmail,
    rememberMe,
    loginTimestamp: now,
    expiresAt
  };

  try {
    // Sesi ditulis dulu dan kegagalan storage di tengah (kuota/mode
    // privat) di-rollback: user_id sendirian dulu menghidupkan
    // identitas legacy tanpa expiry/token sesudah login gagal simpan.
    localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
    localStorage.setItem(AUTH_USER_KEY, cleanEmail);
    if (cleanToken) localStorage.setItem(AUTH_TOKEN_KEY, cleanToken);
    else localStorage.removeItem(AUTH_TOKEN_KEY);

    // Email teringat hanya prefill form: gagal menyimpannya tidak
    // boleh membatalkan sesi yang sudah tertulis utuh.
    try {
      if (rememberMe) localStorage.setItem(SAVED_EMAIL_KEY, cleanEmail);
      else localStorage.removeItem(SAVED_EMAIL_KEY);
    } catch { /* prefill saja */ }
    notifyAuthSessionChange();

    // Also update lastLoginAt in backend
    fetch('/api/admin/track-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(cleanToken ? { Authorization: `Bearer ${cleanToken}` } : {}) },
      body: JSON.stringify({ email: cleanEmail, lastLoginAt: new Date(now).toISOString() }),
      keepalive: true
    }).catch(e => console.error('Failed to sync login', e));

  } catch (e) {
    try {
      localStorage.removeItem(AUTH_SESSION_KEY);
      localStorage.removeItem(AUTH_USER_KEY);
      localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch { /* storage tidak bisa diakses sama sekali */ }
    console.error('Error saving user auth session:', e);
  }
};

/**
 * Checks if current user has an active and non-expired authentication session
 */
export const checkIsAuthenticated = (): boolean => {
  try {
    const identity = getCurrentAuthIdentity();
    if (identity.key) return true;
    // Sesi/user_id basi, korup, kedaluwarsa, atau bertabrakan:
    // bersihkan kunci auth saja (profil/state akun lama tidak dihapus,
    // hanya tidak ditampilkan) agar UI tidak tampil login padahal
    // server menolak.
    if (localStorage.getItem(AUTH_SESSION_KEY) || localStorage.getItem(AUTH_USER_KEY)) clearUserAuthSession();
    return false;
  } catch {
    try { clearUserAuthSession(); } catch { /* abaikan */ }
    return false;
  }
};

/**
 * Gets remembered email for prefilling the login form
 */
export const getRememberedEmail = (): string => {
  try {
    const saved = cleanAuthEmail(localStorage.getItem(SAVED_EMAIL_KEY) || '');
    return canonicalEmailKey(saved) ? saved : '';
  } catch (e) {
    return '';
  }
};

/**
 * Clears user authentication session (e.g. on manual logout)
 */
export const clearUserAuthSession = (): void => {
  try {
    localStorage.removeItem(AUTH_USER_KEY);
    localStorage.removeItem(AUTH_SESSION_KEY);
    localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch (e) {
    console.error('Error clearing auth session:', e);
  }
  notifyAuthSessionChange();
};

export const getUserAuthToken = (): string => {
  try { return cleanAuthToken(localStorage.getItem(AUTH_TOKEN_KEY)); } catch { return ''; }
};

export const userAuthHeaders = (): Record<string, string> => {
  const token = getUserAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};
