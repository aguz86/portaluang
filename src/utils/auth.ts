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
export const canonicalEmailKey = (email: unknown): string => {
  if (typeof email !== 'string') return '';
  const raw = stripInvisibleChars(email).trim().toLowerCase();
  const at = raw.lastIndexOf('@');
  if (at <= 0) return '';
  let local = raw.slice(0, at);
  let domain = raw.slice(at + 1).replace(/\.+$/, '');
  if (!local || /[\s"'<>()[\]\\,;:@]/.test(local)) return '';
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
export const cleanAuthEmail = (email: unknown): string =>
  stripInvisibleChars(typeof email === 'string' ? email : '').trim().toLowerCase().replace(/\.+$/, '');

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
    const session = JSON.parse(rawSession);
    const sessionEmail = typeof session?.email === 'string' && session.email
      ? session.email
      : (typeof session?.userId === 'string' ? session.userId : '');
    const sessionKey = canonicalEmailKey(sessionEmail);
    const now = Date.now();
    const expiresAt = Number(session?.expiresAt);
    const loginTimestamp = Number(session?.loginTimestamp);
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
export const setUserAuthSession = async (email: string, rememberMe: boolean, token?: string, serverExpiresAt?: string): Promise<void> => {
  const cleanEmail = cleanAuthEmail(email);
  const now = Date.now();
  // Durasi sesi diatur admin di dashboard (Supabase), berlaku login berikutnya.
  let duration = rememberMe ? REMEMBER_ME_DURATION_MS : DEFAULT_SESSION_DURATION_MS;
  try {
    const r = await fetch('/api/session-settings');
    const d = await r.json();
    if (d.success) {
      duration = rememberMe
        ? Math.min(90, Math.max(1, Number(d.userRememberDays) || 30)) * 24 * 3600e3
        : Math.min(720, Math.max(1, Number(d.userHours) || 24)) * 3600e3;
    }
  } catch { /* pakai bawaan */ }
  // Expiry server hanya diterima bila tanggal sah, di masa depan, dan
  // tidak melewati plafon 90 hari. Nilai rusak/NaN dulu membuat sesi
  // tidak pernah kedaluwarsa di UI padahal server sudah menolak.
  const serverExpiry = serverExpiresAt ? new Date(serverExpiresAt).getTime() : NaN;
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
    localStorage.setItem(AUTH_USER_KEY, cleanEmail);
    localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
    else localStorage.removeItem(AUTH_TOKEN_KEY);

    if (rememberMe) {
      localStorage.setItem(SAVED_EMAIL_KEY, cleanEmail);
    } else {
      localStorage.removeItem(SAVED_EMAIL_KEY);
    }
    notifyAuthSessionChange();

    // Also update lastLoginAt in backend
    fetch('/api/admin/track-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ email: cleanEmail, lastLoginAt: new Date(now).toISOString() })
    }).catch(e => console.error('Failed to sync login', e));
    
  } catch (e) {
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
    return localStorage.getItem(SAVED_EMAIL_KEY) || '';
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
  try { return localStorage.getItem(AUTH_TOKEN_KEY) || ''; } catch { return ''; }
};

export const userAuthHeaders = (): Record<string, string> => {
  const token = getUserAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};
