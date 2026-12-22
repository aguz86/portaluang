import crypto from 'crypto';
import { domainToASCII } from 'url';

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

// Normalisasi identitas email: NFC (é gabungan vs terpisah = akun sama),
// domain IDNA ke punycode (unicode vs xn-- = domain sama), dan titik
// akhir domain dibuang (user@gmail.com. terkirim ke inbox yang sama
// dengan user@gmail.com, dulu jadi akun/bucket OTP terpisah).
export const normalizeEmail = (v: any) => {
  // NFKC + buang zero-width: ejaan fullwidth (ｕｓｅｒ@) dan sisipan
  // U+200B..U+200D/U+FEFF terkirim ke inbox yang sama di provider
  // besar, dulu jadi akun/bucket OTP/limiter terpisah dari ejaan ASCII.
  const clean = String(v || '').trim().toLowerCase().normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff]/g, '');
  const at = clean.lastIndexOf('@');
  if (at < 1) return clean;
  const local = clean.slice(0, at);
  let domain = clean.slice(at + 1).replace(/\.+$/, '');
  try { domain = domainToASCII(domain) || domain; } catch { /* biarkan apa adanya, validasi menolak */ }
  return `${local}@${domain}`;
};
// Ketat secukupnya: local tanpa titik awal/akhir/beruntun dan tidak
// kosong sesudah +tag dibuang (+tag@x.com / .@gmail.com dulu berbagi
// bucket kanonis '@gmail.com' dengan orang lain), label domain sah.
export const isValidEmail = (email: string) => {
  if (!email || email.length > 254) return false;
  const at = email.lastIndexOf('@');
  if (at < 1 || at !== email.indexOf('@')) return false;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!local.split('+')[0].replace(/\./g, '')) return false;
  // Charset local ketat: spasi/kontrol/quote/backslash/kurung dulu
  // lolos (a b@x.com) dan membuat akun yang tidak bisa dikirimi OTP.
  if (!/^[\p{L}\p{N}!#$%&'*+\-/=?^_`{|}~.]+$/u.test(local)) return false;
  if (domain.length > 253) return false;
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain)) return false;
  if (domain.split('.').some((label) => label.length > 63)) return false;
  const tld = domain.split('.').pop()!;
  return /^[a-z]{2,}$/.test(tld) || /^xn--[a-z0-9-]+$/.test(tld);
};

// Email kanonis untuk bucket bersama (OTP/cooldown/cap/firewall/trial/
// kupon/indeks akun): buang +tag semua domain, titik local Gmail +
// googlemail=gmail. Satu-satunya definisi; subscriptionEnforcement
// mengimpor dari sini agar tidak drift.
export function canonicalEmail(email: string): string {
  const clean = normalizeEmail(email);
  const at = clean.lastIndexOf('@');
  if (at < 1) return clean;
  let local = clean.slice(0, at).split('+')[0];
  let domain = clean.slice(at + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.replace(/\./g, '');
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
}
// Indeks akun kanonis: satu baris per inbox kanonis, insert-once.
// Tanpa ini dua register alias bersamaan (user@ vs u.ser+tag@) sama-
// sama lolos cek canonicalAuthExists lalu membuat dua akun.
export const authCanonKey = (email: string) => `user_auth_canon_${canonicalEmail(email)}`;

// Identitas OTP: hanya Gmail/googlemail yang ejaan aliasnya (titik/+tag)
// TERBUKTI inbox yang sama, jadi kode yang dikirim ke satu ejaan sah
// diverifikasi dengan ejaan Gmail lain. Domain lain tetap ejaan persis:
// +tag di provider yang tidak mendukung plus-addressing bisa jadi
// mailbox orang lain, dan kode ke mailbox itu tidak boleh mengklaim
// akun ejaan dasar. Tanpa ini, minta OTP ke ejaan alias Gmail duluan
// mengunci ejaan persis korban sampai 10 menit (record bersama tidak
// boleh ditimpa ejaan lain) padahal kodenya masuk inbox yang sama.
export function otpIdentityEmail(email: string): string {
  const clean = normalizeEmail(email);
  const domain = clean.slice(clean.lastIndexOf('@') + 1);
  return domain === 'gmail.com' || domain === 'googlemail.com'
    ? canonicalEmail(clean)
    : clean;
}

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

// Patch per-field atomik (merge jsonb satu statement): login/profile/
// verify-email tidak lagi read-modify-write seluruh record, jadi tidak
// bisa menimpa passwordHash/tokenVersion hasil ganti kata sandi yang
// berjalan bersamaan (revokasi sesi tidak bisa di-undo race).
export async function patchUserAuth(
  pool: any,
  email: string,
  fields: Partial<UserAuthRecord>,
): Promise<boolean> {
  const patch: any = { ...fields, updatedAt: new Date().toISOString() };
  delete patch.email;
  const r = await pool.query(
    `UPDATE app_state SET data = data || $2::jsonb, updated_at = NOW()
     WHERE id = $1 RETURNING id`,
    [authKey(email), JSON.stringify(patch)],
  );
  return Array.isArray(r.rows) && r.rows.length > 0;
}

// Ganti kata sandi / logout semua perangkat: CAS tokenVersion atomik.
// Hanya menang bila tokenVersion masih yang dibaca pemanggil; race dua
// perubahan kredensial tidak saling menimpa, yang kalah dapat null.
export async function casUserAuth(
  pool: any,
  email: string,
  expectedTokenVersion: number,
  fields: Partial<UserAuthRecord>,
): Promise<number | null> {
  const nextTv = (expectedTokenVersion || 1) + 1;
  const patch: any = {
    ...fields,
    tokenVersion: nextTv,
    updatedAt: new Date().toISOString(),
  };
  delete patch.email;
  const r = await pool.query(
    `UPDATE app_state SET data = data || $2::jsonb, updated_at = NOW()
     WHERE id = $1
       AND COALESCE((data->>'tokenVersion')::int, 1) = $3
     RETURNING id`,
    [authKey(email), JSON.stringify(patch), expectedTokenVersion || 1],
  );
  return Array.isArray(r.rows) && r.rows.length > 0 ? nextTv : null;
}

// Buat record hanya bila belum ada (anti balapan daftar bersamaan),
// sekaligus reservasi indeks kanonis atomik: register/reset/migrasi
// alias bersamaan hanya satu yang menang, yang kalah dapat false
// (pemanggil membalas generik + memulihkan claim/OTP-nya).
export async function createUserAuth(pool: any, rec: UserAuthRecord): Promise<boolean> {
  // Kunci auth/indeks selalu ejaan ternormalisasi walau pemanggil
  // membawa ejaan legacy mentah (huruf besar/titik akhir/fullwidth).
  rec.email = normalizeEmail(rec.email);
  const canonKey = authCanonKey(rec.email);
  const canon = await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [canonKey, JSON.stringify({ email: rec.email, createdAt: new Date().toISOString() })],
  );
  const createdCanon = (Array.isArray(canon.rows) && canon.rows.length > 0) || Number(canon.rowCount || 0) > 0;
  if (!createdCanon) {
    const existing = await readRow(pool, canonKey);
    const existingEmail = existing?.email ? normalizeEmail(existing.email) : '';
    if (existingEmail && existingEmail !== rec.email) {
      // Indeks menunjuk inbox kanonis LAIN tidak pernah reservasi sah
      // untuk kunci ini (reservasi menulis ejaan berkanonis = kunci):
      // baris rusak itu tidak boleh memblokir create selamanya hanya
      // karena akun orang lain benar ada. Adopsi CAS di bawah.
      const mismatch = canonicalEmail(existingEmail) !== canonicalEmail(rec.email);
      if (!mismatch) {
        // Indeks menunjuk ejaan lain yang akunnya benar ada / profil
        // legacy-nya ada = akun alias sudah ada/baru menang race.
        const otherAuth = await readRow(pool, authKey(existingEmail));
        if (otherAuth?.passwordHash) return false;
        const otherProfile = await readRow(pool, profileKey(existingEmail));
        if (otherProfile) return false;
      }
      // Indeks yatim (create ejaan lain gagal DB sesudah reservasi,
      // v7 tidak pernah menghapus indeks): ejaan alias tertahan
      // selamanya walau tidak ada akun. Adopsi hanya bila yatim sudah
      // basi >15 menit (create yang sedang jalan tidak diganggu) dan
      // lewat CAS atas email+createdAt lama, jadi dua adopsi alias
      // bersamaan hanya satu yang menang; yang kalah dapat false.
      const createdMs = Date.parse(String(existing?.createdAt || ''));
      // createdAt masa depan jauh = rusak, bukan reservasi hidup:
      // tanpa ini yatim tidak pernah basi. Mismatch kanonis juga
      // langsung diadopsi (bukan reservasi sah kunci ini).
      const stale = !Number.isFinite(createdMs)
        || Date.now() - createdMs >= 15 * 60_000
        || createdMs - Date.now() > 15 * 60_000;
      if (!mismatch && !stale) return false;
      const adopted = await pool.query(
        `UPDATE app_state SET data = $2, updated_at = NOW()
         WHERE id = $1 AND data->>'email' = $3 AND COALESCE(data->>'createdAt', '') = $4
         RETURNING id`,
        [canonKey, JSON.stringify({ email: rec.email, createdAt: new Date().toISOString(), adoptedOrphan: true }),
          existing.email, String(existing.createdAt || '')],
      );
      if (!(Array.isArray(adopted.rows) && adopted.rows.length > 0)) return false;
    } else if (!existingEmail) {
      // Baris indeks rusak/tanpa email: create yang sedang jalan
      // selalu menulis email, jadi baris ini bukan reservasi hidup.
      // Tanpa adopsi CAS, dua create alias+dasar sama-sama lolos
      // indeks rusak ini dan membuat dua akun. CAS hanya menang
      // untuk satu proses; yang kalah membaca email pemenang.
      const adopted = await pool.query(
        `UPDATE app_state SET data = $2, updated_at = NOW()
         WHERE id = $1 AND COALESCE(data->>'email', '') = ''
         RETURNING id`,
        [canonKey, JSON.stringify({ email: rec.email, createdAt: new Date().toISOString(), adoptedOrphan: true })],
      );
      if (!(Array.isArray(adopted.rows) && adopted.rows.length > 0)) {
        const winner = await readRow(pool, canonKey);
        if (!winner?.email || normalizeEmail(winner.email) !== rec.email) return false;
      }
    }
    // Ejaan sama: akun persis mungkin sudah ada (insert di bawah yang
    // memutuskan) atau indeks backfill akun lama ini sendiri.
  }
  try {
    const r = await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (id) DO NOTHING RETURNING id`,
      [authKey(rec.email), JSON.stringify(rec)],
    );
    // Shim memori lokal tidak mengembalikan RETURNING; pre-check pemanggil
    // sudah memastikan belum ada, jadi rowCount cukup di sana.
    return Array.isArray(r.rows) && r.rows.length > 0 ? true : Number(r.rowCount || 0) > 0;
  } catch (err) {
    // Indeks kanonis TIDAK dihapus saat gagal: menghapusnya membuka
    // race duplikat (proses ejaan persis yang sedang jalan bisa
    // membuat akun sesudah indeks hilang, lalu ejaan alias membuat
    // akun kedua). Indeks yatim tidak memblokir retry ejaan persis
    // yang sama (canon menunjuk ejaan itu, insert akun tetap jalan);
    // hanya ejaan alias yang tertahan, dan itu memang harus tertahan.
    throw err;
  }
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
      if (legacy.length !== 2) {
        // Hash rusak/format asing tetap bayar satu scrypt: pulang
        // instan membocorkan lewat timing bahwa record ini beda dari
        // akun normal/email tak dikenal (oracle enumerasi).
        crypto.scryptSync(password, 'portaluang-dummy-salt', 64);
        return false;
      }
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
// jti acak agar server menegakkan sekali pakai (replay dalam 15 menit
// tidak bisa mengklaim dua kali / dipakai ulang sesudah register gagal
// di tengah jalan oleh pihak yang menyadap token).
export function issueClaimToken(email: string, purpose: string): string {
  return sign({
    type: 'claim',
    sub: email,
    purpose,
    jti: crypto.randomBytes(16).toString('hex'),
    iat: Date.now(),
    exp: Date.now() + 15 * 60_000,
  });
}

export function parseClaimToken(
  token: string,
  email: string,
  purpose?: string,
): { jti: string } | null {
  const p = verifySigned(String(token || '').slice(0, 2048));
  // Token klaim terikat tujuan: OTP reset tidak bisa dipakai mendaftar
  // mengklaim akun lama, dan sebaliknya. Token lama tanpa jti ditolak:
  // user cukup minta OTP baru (masa berlaku klaim hanya 15 menit).
  if (!p || p.type !== 'claim' || p.sub !== email || (purpose && p.purpose !== purpose)) return null;
  const jti = String(p.jti || '');
  if (!/^[a-f0-9]{32}$/.test(jti)) return null;
  return { jti };
}

export function verifyClaimToken(token: string, email: string, purpose?: string): boolean {
  return Boolean(parseClaimToken(token, email, purpose));
}


// Tautan verifikasi email: bertanda tangan HMAC, terikat email + tujuan,
// kedaluwarsa 24 jam, dan jti acak agar server bisa menegakkan sekali pakai.
// Token sesi/claim tidak bisa dipakai di sini (type berbeda), begitu pula
// sebaliknya.
export function issueEmailVerifyToken(email: string): string {
  return sign({
    type: 'email_verify',
    sub: normalizeEmail(email),
    purpose: 'verify_email',
    jti: crypto.randomBytes(16).toString('hex'),
    iat: Date.now(),
    exp: Date.now() + 24 * 3600_000,
  });
}

export function verifyEmailVerifyToken(token: string): { email: string; jti: string } | null {
  const p = verifySigned(String(token || '').slice(0, 2048));
  if (!p || p.type !== 'email_verify' || p.purpose !== 'verify_email') return null;
  const email = normalizeEmail(p.sub);
  const jti = String(p.jti || '');
  if (!isValidEmail(email) || !/^[a-f0-9]{32}$/.test(jti)) return null;
  return { email, jti };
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
