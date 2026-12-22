import crypto from 'crypto';

// Auth user server-side bertahap Portal Uang.
// - Kredensial disimpan di Supabase app_state kunci user_auth_<email>:
//   hash kata sandi scrypt, bukan kata sandi asli, bukan di profil publik.
// - Sesi adalah token bertanda tangan HMAC berisi email, masa berlaku, dan
//   tokenVersion. Mengganti kata sandi / logout semua perangkat menaikkan
//   tokenVersion sehingga token lama langsung tidak berlaku.
// - Migrasi aman: akun lama yang belum punya user_auth tetap bisa memakai
//   alur lama (legacy) agar tidak terputus. Begitu akun diklaim lewat OTP
//   email / reset kata sandi, endpoint data user wajib token yang cocok.
//   Sisa IDOR hanya pada akun legacy yang belum diklaim; lihat
//   docs/user-auth-migration.md.

export interface UserAuthRecord {
  email: string;
  name?: string;
  city?: string;
  passwordHash: string;
  emailVerified: boolean;
  tokenVersion: number;
  createdAt: string;
  updatedAt: string;
  legacyMigratedAt?: string;
  lastLoginAt?: string;
}

const authKey = (email: string) => `user_auth_${email}`;
const profileKey = (email: string) => `user_profile_${email}`;

export const normalizeEmail = (v: any) => String(v || '').trim().toLowerCase();
export const isValidEmail = (email: string) =>
  email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);

function parseData(raw: any): any {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return null; }
  }
  return raw;
}

async function readRow(pool: any, id: string): Promise<any> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [id]);
  return parseData(r.rows?.[0]?.data);
}

async function writeRow(pool: any, id: string, data: any) {
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [id, JSON.stringify(data)],
  );
}

export async function getUserAuth(pool: any, email: string): Promise<UserAuthRecord | null> {
  const rec = await readRow(pool, authKey(email));
  return rec && rec.passwordHash ? rec : null;
}

export async function saveUserAuth(pool: any, rec: UserAuthRecord) {
  rec.updatedAt = new Date().toISOString();
  await writeRow(pool, authKey(rec.email), rec);
}

// Buat record hanya bila belum ada (anti balapan daftar bersamaan).
export async function createUserAuth(pool: any, rec: UserAuthRecord): Promise<boolean> {
  const r = await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [authKey(rec.email), JSON.stringify(rec)],
  );
  // Shim memori lokal tidak mengembalikan RETURNING; pre-check pemanggil
  // sudah memastikan belum ada, jadi rowCount cukup di sana.
  return Array.isArray(r.rows) && r.rows.length > 0 ? true : Number(r.rowCount || 0) > 0;
}

export async function getLegacyProfile(pool: any, email: string): Promise<any> {
  return readRow(pool, profileKey(email));
}

// Akun lama = sudah ada profil atau data sync, tetapi belum ada kredensial
// server. Akun seperti ini tidak boleh diklaim orang lain tanpa bukti
// kepemilikan email (OTP/reset), karena data keuangannya sudah ada.
export async function legacyAccountExists(pool: any, email: string): Promise<boolean> {
  const [profile, sync] = await Promise.all([
    readRow(pool, profileKey(email)),
    readRow(pool, email),
  ]);
  return Boolean(profile || sync);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const parts = String(stored || '').split('$');
    let salt = '';
    let expected = '';
    if (parts.length === 3 && parts[0] === 'scrypt') {
      [, salt, expected] = parts;
    } else {
      // Format lama reset-password: salt:hash
      const legacy = String(stored || '').split(':');
      if (legacy.length !== 2) return false;
      [salt, expected] = legacy;
    }
    const candidate = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expected, 'hex');
    return candidate.length === expectedBuf.length && crypto.timingSafeEqual(candidate, expectedBuf);
  } catch {
    return false;
  }
}

function signingSecret(): string {
  const secret = (
    process.env.USER_AUTH_SECRET ||
    process.env.ADMIN_SESSION_SECRET ||
    process.env.ENCRYPTION_KEY ||
    ''
  ).trim();
  if (!secret) {
    throw new Error('USER_AUTH_SECRET/ADMIN_SESSION_SECRET/ENCRYPTION_KEY belum terpasang.');
  }
  return secret;
}

const b64url = (buf: Buffer) => buf.toString('base64url');

function sign(payload: any): string {
  const body = b64url(Buffer.from(JSON.stringify(payload)));
  const sig = crypto.createHmac('sha256', signingSecret()).update(`v1.${body}`).digest();
  return `v1.${body}.${b64url(sig)}`;
}

function verifySigned(token: string): any {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const expected = crypto.createHmac('sha256', signingSecret()).update(`v1.${parts[1]}`).digest();
  let given: Buffer;
  try { given = Buffer.from(parts[2], 'base64url'); } catch { return null; }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function issueUserToken(rec: UserAuthRecord, durationMs: number): { token: string; expiresAt: string } {
  const exp = Date.now() + Math.max(60_000, durationMs);
  const token = sign({
    type: 'user',
    sub: rec.email,
    tv: rec.tokenVersion || 1,
    iat: Date.now(),
    exp,
  });
  return { token, expiresAt: new Date(exp).toISOString() };
}

// Bukti kepemilikan email sesudah OTP benar; dipakai mengklaim akun lama.
export function issueClaimToken(email: string, purpose: string): string {
  return sign({ type: 'claim', sub: email, purpose, iat: Date.now(), exp: Date.now() + 15 * 60_000 });
}

export function verifyClaimToken(token: string, email: string, purpose?: string): boolean {
  const p = verifySigned(token);
  // Token klaim terikat tujuan: OTP reset tidak bisa dipakai mendaftar
  // mengklaim akun lama, dan sebaliknya.
  return Boolean(p && p.type === 'claim' && p.sub === email && (!purpose || p.purpose === purpose));
}

export function bearerToken(req: any): string {
  return String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '').trim();
}

export type UserAccess =
  | { ok: true; legacy: boolean; email: string; record: UserAuthRecord | null }
  | { ok: false; status: number; error: string; code: string };

// Gerbang endpoint data user (sync, status langganan, PDF tagihan).
// Akun yang sudah punya kredensial server wajib token cocok; akun legacy
// belum diklaim dibiarkan lewat agar user lama tidak terputus (bertahap).
export async function checkUserAccess(pool: any, req: any, email: string, opts?: { allowUnclaimed?: boolean }): Promise<UserAccess> {
  const clean = normalizeEmail(email);
  const record = await getUserAuth(pool, clean);
  if (!record) {
    // IDOR legacy ditutup: tahu email saja tidak cukup untuk data user.
    // Hanya endpoint non-data (quote/me/logout) boleh allowUnclaimed, atau
    // owner sengaja membuka masa transisi lewat env eksplisit.
    if (opts?.allowUnclaimed || (process.env.ALLOW_LEGACY_USER_ACCESS === 'true' && process.env.NODE_ENV !== 'production')) {
      return { ok: true, legacy: true, email: clean, record: null };
    }
    // Kode/pesan sama dengan token tidak sah: endpoint data tidak boleh
    // membedakan email legacy, terdaftar, atau tidak dikenal.
    return {
      ok: false, status: 401, code: 'user_auth_required',
      error: 'Sesi login sudah berakhir atau tidak sah. Masuk lagi untuk melanjutkan.',
    };
  }
  const payload = verifySigned(bearerToken(req));
  if (!payload || payload.type !== 'user' || payload.sub !== clean || payload.tv !== (record.tokenVersion || 1)) {
    return {
      ok: false,
      status: 401,
      code: 'user_auth_required',
      error: 'Sesi login sudah berakhir atau tidak sah. Masuk lagi untuk melanjutkan.',
    };
  }
  return { ok: true, legacy: false, email: clean, record };
}

export function publicUser(rec: UserAuthRecord) {
  return {
    email: rec.email,
    name: rec.name || '',
    city: rec.city || '',
    emailVerified: Boolean(rec.emailVerified),
    createdAt: rec.createdAt,
  };
}
