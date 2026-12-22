import crypto from 'crypto';

// Sesi admin persisten lintas restart/deploy Altare.
//
// Akar masalah lama: kunci tanda tangan token diturunkan dari env, dan
// bila tidak ada env seed sama sekali kunci dibuat ACAK tiap proses
// start — setiap restart/deploy membuat semua sesi admin tidak valid
// dan Sam terlempar ke login dengan banner "sesi berakhir / server
// restart". Sekarang:
// 1. ADMIN_SESSION_SECRET env (bila Sam mengisinya) tetap menang.
// 2. Tanpa env, secret dibuat SEKALI lalu disimpan di Supabase
//    app_state 'admin_session_secret' dan dipakai ulang selamanya,
//    jadi restart/deploy tidak meng-logout admin.
// 3. Token membawa jti; logout mencabut jti di app_state
//    'admin_session_revocations' (persisten, dibersihkan saat kedaluwarsa).
// 4. Cookie httpOnly Secure SameSite=Strict menyertai token Bearer lama
//    (halaman admin lama tetap jalan), middleware menerima keduanya.
// Secret tidak pernah dicatat ke log / dikembalikan ke UI, dan kunci
// app_state ini dikecualikan dari backup database (dbBackup.ts).

export const ADMIN_SESSION_COOKIE = 'portal_admin_session';
const SECRET_KEY = 'admin_session_secret';
const REVOCATIONS_KEY = 'admin_session_revocations';

type Pool = { query: (sql: string, params?: any[]) => Promise<any> };

let cachedSecret = '';
let secretPromise: Promise<string> | null = null;

const readState = async (pool: Pool, id: string): Promise<any> => {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [id]);
  let data = r.rows.length > 0 ? r.rows[0].data : null;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
  return data;
};

export const resolveAdminSessionSecret = async (
  pool: Pool,
  envSecret = (process.env.ADMIN_SESSION_SECRET || '').trim(),
): Promise<string> => {
  if (envSecret) return envSecret;
  if (cachedSecret) return cachedSecret;
  if (!secretPromise) {
    secretPromise = (async () => {
      const existing = await readState(pool, SECRET_KEY);
      const stored = String(existing?.secret || '').trim();
      if (stored.length >= 32) {
        cachedSecret = stored;
        return stored;
      }
      const fresh = crypto.randomBytes(32).toString('hex');
      // Baris belum ada -> insert; baris ada tapi secret korup/pendek
      // (<32) -> perbaiki atomik; secret sah instance lain tidak ditimpa.
      // Tanpa perbaikan ini, secret korup membuat tiap restart memakai
      // kunci acak baru dan sesi admin berakhir terus.
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
         WHERE length(coalesce(app_state.data->>'secret', '')) < 32`,
        [SECRET_KEY, JSON.stringify({ secret: fresh, createdAt: new Date().toISOString() })],
      );
      const after = await readState(pool, SECRET_KEY);
      const winner = String(after?.secret || '').trim();
      if (winner.length < 32) {
        // Jangan cache kunci yang tidak terbukti tersimpan: sesi yang
        // diterbitkan dengannya pasti mati saat restart berikutnya.
        throw new Error('admin_session_secret tidak tersimpan persisten');
      }
      cachedSecret = winner;
      return cachedSecret;
    })().catch((err) => {
      // DB sesaat tidak terjangkau: jangan kunci secret acak ke cache,
      // percobaan berikutnya wajib membaca Supabase lagi.
      secretPromise = null;
      throw err;
    });
  }
  return secretPromise;
};

// Hanya untuk uji unit: lupakan cache proses (simulasi restart).
export const __resetAdminSessionCacheForTest = () => {
  cachedSecret = '';
  secretPromise = null;
  revocationCache = null;
};

export interface AdminSessionPayload {
  email: string;
  exp: number;
  jti: string;
}

export const signAdminToken = (secret: string, email: string, ttlMs: number): { token: string; expiresAt: string; jti: string } => {
  const exp = Date.now() + ttlMs;
  const jti = crypto.randomBytes(16).toString('hex');
  const payload = Buffer.from(
    JSON.stringify({ scope: 'admin', email, iat: Date.now(), exp, twoFactor: true, jti }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`admin-session:${payload}`).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt: new Date(exp).toISOString(), jti };
};

export const verifyAdminTokenWithSecret = (secret: string, raw: string): AdminSessionPayload | null => {
  const [payload, sig] = String(raw || '').split('.');
  if (!payload || !sig || !secret) return null;
  const expected = crypto.createHmac('sha256', secret).update(`admin-session:${payload}`).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (d.scope !== 'admin' || d.twoFactor !== true || !Number.isFinite(d.exp) || Date.now() > d.exp) return null;
    if (!String(d.email || '').trim()) return null;
    if (Number.isFinite(d.iat) && d.iat > Date.now() + 5 * 60_000) return null;
    // Token lama tanpa jti (sebelum patch ini) tetap diterima sampai
    // kedaluwarsa alaminya; token baru selalu ber-jti dan bisa dicabut.
    return { email: String(d.email || ''), exp: d.exp, jti: String(d.jti || '') };
  } catch {
    return null;
  }
};

interface Revocation { jti: string; exp: number }
let revocationCache: { at: number; items: Revocation[] } | null = null;

const loadRevocations = async (pool: Pool, force = false): Promise<Revocation[]> => {
  if (!force && revocationCache && Date.now() - revocationCache.at < 15_000) {
    return revocationCache.items;
  }
  let data: any;
  try {
    data = await readState(pool, REVOCATIONS_KEY);
  } catch (err) {
    // DB hiccup sesaat: pakai cache revocation terakhir yang diketahui
    // daripada 503 untuk semua sesi sah; tanpa cache sama sekali,
    // lempar agar middleware membalas 503 retryable (fail-closed).
    if (revocationCache) return revocationCache.items;
    throw err;
  }
  const now = Date.now();
  const items: Revocation[] = (Array.isArray(data?.items) ? data.items : [])
    .filter((i: any) => i?.jti && Number(i.exp) > now)
    .map((i: any) => ({ jti: String(i.jti), exp: Number(i.exp) }));
  revocationCache = { at: now, items };
  return items;
};

export const isAdminTokenRevoked = async (pool: Pool, jti: string): Promise<boolean> => {
  if (!jti) return false;
  const items = await loadRevocations(pool);
  return items.some((i) => i.jti === jti);
};

export const revokeAdminToken = async (pool: Pool, jti: string, exp: number): Promise<void> => {
  if (!jti) return;
  const items = await loadRevocations(pool, true);
  const next = [...items.filter((i) => i.jti !== jti), { jti, exp }]
    .sort((x, y) => y.exp - x.exp).slice(0, 5000);
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [REVOCATIONS_KEY, JSON.stringify({ items: next })],
  );
  revocationCache = { at: Date.now(), items: next };
};

export const adminSessionCookieHeader = (token: string, ttlMs: number): string =>
  `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.max(60, Math.floor(ttlMs / 1000))}`;

export const clearAdminSessionCookieHeader = (): string =>
  `${ADMIN_SESSION_COOKIE}=; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export const readAdminSessionCookie = (cookieHeader: string | undefined): string => {
  for (const part of String(cookieHeader || '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === ADMIN_SESSION_COOKIE) {
      try { return decodeURIComponent(rest.join('=')); } catch { return rest.join('='); }
    }
  }
  return '';
};

// Whitelist yang isinya hanya IP privat/loopback (alamat proxy ingress
// yang pernah tercatat) tidak akan pernah cocok dengan IP publik Sam
// dan hanya mengunci pemiliknya. Aturan seperti itu diabaikan dengan
// peringatan log; aturan publik/CIDR publik tetap ditegakkan penuh.
export const isPrivateOrLoopbackRule = (rule: string): boolean => {
  const addr = String(rule || '').trim().toLowerCase().split('/')[0];
  const bare = addr.replace(/^::ffff:/, '');
  if (bare === 'localhost' || bare === '::1' || bare === '::' || bare === '0.0.0.0') return true;
  if (/^127\./.test(bare) || /^10\./.test(bare) || /^192\.168\./.test(bare) || /^0\./.test(bare)) return true;
  const m = bare.match(/^172\.(\d+)\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  const cg = bare.match(/^100\.(\d+)\./); // CGNAT 100.64.0.0/10
  if (cg && Number(cg[1]) >= 64 && Number(cg[1]) <= 127) return true;
  if (/^169\.254\./.test(bare) || bare.startsWith('fe80:') || /^f[cd][0-9a-f]{0,2}:/.test(bare)) return true;
  return false;
};

export const effectiveWhitelistRules = (rules: string[]): { rules: string[]; ignoredPrivateOnly: boolean } => {
  const clean = rules.filter(Boolean);
  if (clean.length > 0 && clean.every(isPrivateOrLoopbackRule)) {
    return { rules: [], ignoredPrivateOnly: true };
  }
  return { rules: clean, ignoredPrivateOnly: false };
};
