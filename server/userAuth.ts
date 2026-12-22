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

// Nama/kota record legacy racun tidak dikembalikan mentah ke
// frontend/email: kontrol/bidi/tag tak terlihat dibuang di sini
// juga (server.ts membersihkan jalur tulis, ini jalur baca lama).
const cleanPublicText = (v: any, max: number): string =>
  Array.from(String(v ?? '').normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[\p{Cf}\u00ad\u034f\u061c\u061d\u070f\u0890\u0891\u08e2\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2800\ufe00-\ufe0f\ufeff\ufff0-\ufffd\ufdd0-\ufdef\ufffe\uffff\u{E0001}\u{E0020}-\u{E007F}\u{E0100}-\u{E01EF}\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D182}\u{13430}-\u{13438}\u{13447}-\u{13455}\u{1BC9D}\u{1BC9E}\u{1FFFE}\u{1FFFF}\u{2FFFE}\u{2FFFF}\u{3FFFE}\u{3FFFF}\u{4FFFE}\u{4FFFF}\u{5FFFE}\u{5FFFF}\u{6FFFE}\u{6FFFF}\u{7FFFE}\u{7FFFF}\u{8FFFE}\u{8FFFF}\u{9FFFE}\u{9FFFF}\u{AFFFE}\u{AFFFF}\u{BFFFE}\u{BFFFF}\u{CFFFE}\u{CFFFF}\u{DFFFE}\u{DFFFF}\u{EFFFE}\u{EFFFF}\u{FFFFE}\u{FFFFF}\u{10FFFE}\u{10FFFF}]/gu, '')
    .replace(/\s+/g, ' ').trim()).slice(0, max).join('');

// Nama resmi legacy (termasuk homoglyph Cyrillic/Greek/Cherokee/
// Armenian/Coptic/IPA, leet/visual l-I-1/rn-m, dieja terpisah,
// gabungan adminportal, badge verifikasi) tidak dikembalikan
// sebagai nama tampil; cermin isReservedDisplayName server.ts.
const CONFUSABLE_MAP: Record<string, string> = {};
const mapConfusables = (chars: string, latin: string) => { for (const c of chars) CONFUSABLE_MAP[c] = latin; };
mapConfusables('аАαΑὰἀἁᾳᾴᾀᾁᾂᾃᾄᾅᾆᾇᾈᾉᾊᾋᾌᾍᾎᾏᾰᾱᾲᾳᾴᾶᾷᎪԱաⲁⲀɑᴀᴬª', 'a');
mapConfusables('вВβΒᏴԲբⲃⲂʙᴃß', 'b');
mapConfusables('сСϲϹᏟԾծⲥⲤᴄƈ¢', 'c');
mapConfusables('ԁԴդⲇⲆᴅɗđð', 'd');
mapConfusables('еЕєЄεΕὲἐἑἒἓἔἕᎬԵեⲉⲈəɛᴇ€', 'e');
mapConfusables('ꜰֆՖⲫⲪƒ', 'f');
mapConfusables('ԌԳգⲅⲄɡɢ', 'g');
mapConfusables('нНηΗἠἡἢἣἤἥἦἧᾐᾑᾒᾓᾔᾕᾖᾗᾘᾙᾚᾛᾜᾝᾞᾟὴήῆῇῂῃῄῆῇᎻհՀⲏⲎʜħɦ', 'h');
mapConfusables('іІїЇιΙὶἰἱἲἳἴἵἶἷῐῑῒΐῖῗᎢԻիⲓⲒɪɩı', 'i');
mapConfusables('јЈϳᎫՋջᴊ', 'j');
mapConfusables('кКκΚϰᏦԿկⲕⲔᴋƙ', 'k');
mapConfusables('ԼլⲗⲖʟł', 'l');
mapConfusables('мМμΜᎷՄմⲙⲘᴍ', 'm');
mapConfusables('ՆնՈոⲛⲚɴŋ', 'n');
mapConfusables('оОοΟὸὀὁὂὃὄὅὈὉὊὋὌὍօՕⲟⲞᴏø', 'o');
mapConfusables('рРρΡϱᏢՊպփՓⲡⲠᴘƥ', 'p');
mapConfusables('ԚՔքʠ', 'q');
mapConfusables('ՌռրⲣⲢʀɍ', 'r');
mapConfusables('ѕЅςσΣᏍՍꜱʂ§$', 's');
mapConfusables('тТτΤՏտⲧⲦᴛŧ', 't');
mapConfusables('υΥὑὒὓὔὕὖὗὙὛὝὟὺύῦῠῡῢΰῦῧսⲩⲨᴜʊʉ', 'u');
mapConfusables('νΝᏉՎվᴠʋʌ', 'v');
mapConfusables('ѡѠωΩὠὡὢὣὤὥὦὧᾠᾡᾢᾣᾤᾥᾦᾧᾨᾩᾪᾫᾬᾭᾮᾯὼώῶῲῳῴῶῷⲱⲰᴡ', 'w');
mapConfusables('хХχΧԽխⲭⲬ', 'x');
mapConfusables('уУγΓᎩՅյʏɏ', 'y');
mapConfusables('ԶզⲍⲌᴢʐ', 'z');
mapConfusables('эЭєЄѣѢ', 'e');
mapConfusables('яЯгГґҐѓЃ', 'r');
mapConfusables('лЛпПπΠ', 'n');
mapConfusables('фФθΘϑ', 'o');
mapConfusables('цЦџЏ', 'u');
mapConfusables('шШщЩ', 'w');
mapConfusables('ъЪьЬҍ', 'b');
mapConfusables('һҺђЂ', 'h');
mapConfusables('ӏ', 'i');
mapConfusables('æÆ', 'ae');
mapConfusables('œŒ', 'oe');
mapConfusables('þÞ', 'th');
// v16: aksara lain yang terbaca Latin di font umum dulu lolos
// (🅰dmin negatif kotak, 🅐dmin lingkaran negatif, 🇦 regional,
// ᚨdmin runik, 𐌀dmin Italic kuno, ⠁⠙⠍⠊⠝ braille, ɐdmin IPA
// terbalik, ꓮdmin Lisu, ⰰdmin Glagolitik, ⴰdmin Tifinagh,
// 𐒰dmin Osage, 𐌰dmin Gothik, 𐤀dmin Fenisia, ㄚdmin bopomofo).
// Peta fonetik/visual hanya untuk deteksi nama resmi.
mapConfusables('🅰🅐🇦ɐꓮⰰⰀⴰᚨᚪᛅᛆ𐌀𐒰𐌰𐤀ㄚ⠁', 'a');
mapConfusables('🅱🅑🇧ꓐⰱⰁⴱᛒᛓ𐌁𐌱𐤁ㄅ⠃', 'b');
mapConfusables('🅒🇨ꓚᚲᛍ𐌂Ⱌㄘ⠉', 'c');
mapConfusables('🅓🇩ꓓⰴⰄⴷᛞᛑ𐌃𐒵𐌳𐤃ㄉ⠙ꝄꝅꝹꝺꞹ', 'd');
mapConfusables('🅔🇪ꓰⰵⰅⴻᛖᛂ𐌄𐒶𐌴𐤄ㄜ⠑ɘɜ℮ℯ', 'e');
mapConfusables('🅕🇫ꓩⱇⰗⴼᚠ𐌚𐒸𐍆ㄈ⠋ɟʄꝻꝼ', 'f');
mapConfusables('🅖🇬ꓖⰳⰃⴳᚷᚵᚸ𐒹𐌲𐤂ㄍ⠛ꞠꞡꝽꝾ', 'g');
mapConfusables('🅗🇭ꓦⱈⰘⵀᚺᚻᚼᚽ𐌇𐒺𐌷ㄏ⠓ɥꞍꞎ', 'h');
mapConfusables('🅘🇮ꓲⰹⰉⰊⰋⵉᛁᛇ𐌉𐒻𐌹ㄧ⠊ℹꞮꞯㅣ', 'i');
mapConfusables('🅙🇯ꓙⰼⰌⵊᛃᛄ𐒼𐌾ㄐ⠚ꞲꞳ', 'j');
mapConfusables('🅚🇰ꓗⰽⰍⴽᚴᚳᛢᛣᛤᛱ𐌊𐒽𐌺𐤊ㄎ⠅ꝂꝃꞰꞱ', 'k');
mapConfusables('🅛🇱ꓡⰾⰎⵍᛚᛛ𐌋𐒿𐌻𐤋ㄌ⠇ʅℓꝆꝇꝈꝉꞤꞥ', 'l');
mapConfusables('🅜🇲ꓟⰿⰏⵎᛗᛘᛙ𐌌𐓀𐌼𐤌ㄇ⠍ʍɱꝿꞀ', 'm');
mapConfusables('🅝🇳ꓠⱀⰐⵏᚾᚿᛀ𐌍𐓁𐌽𐤍ㄋ⠝ɲɳꞁꞐꞑ', 'n');
mapConfusables('🅞🅾🇴ꓳⱁⰑᛟᚬᚭᚮ𐌏𐓂𐍉𐤏ㄛ⠕ɒɵɸℴꝊꝋꝌꝍㅇロ', 'o');
mapConfusables('🅟🅿🇵ꓑⱂⰒᛈᛔ𐌐𐓅𐍀𐤐ㄆ⠏℘ꝐꝑꝒꝓꝔꝕ', 'p');
mapConfusables('🅠🇶Ⱎᛩ𐌒𐌵𐤒ㄑ⠟ꝖꝗꝘꝙ', 'q');
mapConfusables('🅡🇷ꓣⱃⰓⵔᚱᛦ𐌓𐓆𐍂𐤓ㄖ⠗ɹɺɻɼɽɾʁꝚꝛꝜꝝꞂꞃꞦꞧ', 'r');
mapConfusables('🅢🇸ꓢⱄⰔⵙᛊᛋᛌ𐌔𐓇𐍃𐤎𐤑𐤔ㄙ⠎ʃʆꞄꞅꞨꞩ', 's');
mapConfusables('🅣🇹ꓔⱅⰕⵜᛏᛐ𐌕𐓉𐍄𐤈𐤕ㄊ⠞ʈʇꞆꞇꞪꞫト', 't');
mapConfusables('🅤🇺ꓴⱆⰖⵤᚢ𐌖𐓋𐌿ㄨ⠥', 'u');
mapConfusables('🅥🇻ⰲⰂ𐌅𐓌ㄩ⠧Ꝟꝟ', 'v');
mapConfusables('🅦🇼ꓪⱉⰙⵡᚹ𐓍𐍅𐤅ㄨ⠺ɯɰ', 'w');
mapConfusables('🅧🇽ꓧᛎᛪ𐌗𐓎ㄒ⠭', 'x');
mapConfusables('🅨🇾ꓬⵢᛨ𐓏ㄧ⠽ʎ', 'y');
mapConfusables('🅩🇿ꓤⰸⰇⵣᛉ𐌆𐓐𐌶𐤆ㄗ⠵ʑʒʓ', 'z');
// v17: IPA/Latin-extended sisa (ɔfficial, suppɔrt, Ɵfficial,
// ɓilling), Deseret/Warang Citi/Canadian Aboriginal/Cherokee
// small (sisa jujur v16), dan ligatur Latin dulu lolos.
mapConfusables('ꜲꜳꜴꜵꜶꜷꜸꜹꜼꜽ𐐂𐐃𐐈𐐉𐐌𐐪𐐫𐐰𐐱𐐴𑢡𑢪𑢴𑢵𑢶𑣁𑣊𑣔𑣕𑣖ᐊᐋꭰꭺ', 'a');
mapConfusables('ɓƀƁƂƄƅ𐐒𐐺𑢷𑣗', 'b');
mapConfusables('ɕƇ𐐕𐐽ᒋᒍᒐꝮꝯ', 'c');
mapConfusables('ɖƊƋƌ𐐔𐐼𑢴𑣔ꭣꭧꭩ꭫', 'd');
mapConfusables('ƎƏƐɚɝɞʚ𐐁𐐇𐐩𐐯𑢨𑢰𑢭𑣈𑣐𑣍ᐁᐂꭱꭸꝪꝫ', 'e');
mapConfusables('Ƒ𐐙𐑁', 'f');
mapConfusables('ɠƓ𐐘𐑀𑢫𑣋ꭶꭸꭹꭺꭻꭼ', 'g');
mapConfusables('ɥɧ𐐐𐐸𑢹𑢺𑢻𑢼𑣙𑣚𑣛𑣜ꭽꭾꭿꮀꮁꮂꮏ', 'h');
mapConfusables('ɨƖƗ𐐀𐐆𐐨𐐮𑢦𑢮𑢷𑢸𑢹𑢺𑢻𑣆𑣎ᐃᐄꭲꭹꮟꮥꮨꮯꮵꝬꝭ', 'i');
mapConfusables('ʝ𐐖𐐾𑢯𑣏ꭻ', 'j');
mapConfusables('Ƙ𐐗𐐿𑢬𑣌ᑭᑯᑲꭷ', 'k');
mapConfusables('ɫɬɭɮ𐐢𐑊𑢲𑣒ᓕᓗᓚꮃꮄꮅꮆꮇꮈꮬꮭꮮꮯꮰꮱꮲ', 'l');
mapConfusables('𐐣𐑋𑢶𑣖ᒥᒧᒪꮉꮊꮋꮌꮍ', 'm');
mapConfusables('Ɲƞɳ𐐤𐐥𐑌𐑍𑢠𑢳𑣀𑣓ᓂᓄᓇᖏᖑᖓꮎꮏꮐꮑꮒꮓꮔꮕ', 'n');
mapConfusables('ɔƆƟɶɷʘƠơƢƣ𐐄𐐊𐐍𐐦𐐬𐐲𐐵𐑎𑢩𑢱𑢳𑣉𑣑𑣓ᐅᐆꭳꭺꮓꮩꮶꝎꝏ', 'o');
mapConfusables('Ƥ𐐑𐐹𑢸𑣘ᐯᐱᐳᐸ', 'p');
mapConfusables('ᖁᖂᖃꮖꮗꮘꮙꮚꮛ', 'q');
mapConfusables('Ʀ𐐡𐑉𑢻𑣛ᕆᕈᕋ', 'r');
mapConfusables('ƧƨƩƪʅ𐐝𐐟𐑅𐑇𑢽𑢾𑣝𑣞ᓯᓱᓴꮜꮝꮞꮟꮠꮡꮢꮳꮴꮵꮶꮷꮸ', 's');
mapConfusables('ƬƭƮʈꝤꝥ𐐓𐐛𐐜𐐻𐑃𐑄𑢲𑢵𑣒𑣕ᑎᑐᑕᖦᖨᖪꮤꮦꮨꮭꮮꮯꮰꮱꮲꮳꮴꮵꮶꮷꮸ', 't');
mapConfusables('Ʊ𐐅𐐋𐐎𐐭𐐳𐐶𑢧𑢯𑢿𑣇𑣏𑣟ꭴꭻꮔꮚꮡꮪꮷꮽꝰ', 'u');
mapConfusables('ƲꝠꝡ𐐚𐑂𑢿𑣟ꭵꭼꮂꮈꮕꮛꮢꮫꮲꮸꮾᕕᕗᕙ', 'v');
mapConfusables('Ɯ𐐍𐐎𐐵𐐶𑢢𑣂ꮹꮺꮻꮼꮽꮾ', 'w');
mapConfusables('ƳƴɣƔ𐐏𐐷𑢣𑢤𑢥𑢮𑣃𑣄𑣅𑣎ᔨᔪᔭꮿ', 'y');
mapConfusables('ƵƶƷʒƸƹƺƻƼƽƾꝢꝣ𐐞𐐠𐑆𐑈', 'z');
// v22: ©/₵/Ɔ terbaca C (©S Budi/ƆS Budi dulu lolos).
mapConfusables('©₵Ɔ', 'c');

const confusableSkeleton = (s: string): string => Array.from(s).map((c) => CONFUSABLE_MAP[c] || c).join('');
const safePublicName = (v: any): string => {
  const name = cleanPublicText(v, 120);
  if ((name.match(/\p{L}/gu) || []).length < 2) return '';
  if (/[\u2705\u2713\u2714\u2611\u269C\u2B50\u{1F451}\u{1F3C5}\u{1F5F8}\u{1F5F9}\u{1F6E1}\u{1F535}\u{1F7E2}\u{1F194}\u{1F197}\u{1F199}\u{1FAAA}\u{1F396}\u{1F7E6}\u{1F537}\u{1F7E6}\u{1F7E9}\u{1F7E8}\u{1F7E7}\u{1F7EA}\u{1F7EB}\u{1F7EC}\u{1F7ED}\u{1F7EE}\u{1F7EF}\u{1F7F0}\u{1F7F1}\u{1F7F2}\u{1F7F3}\u{1F7F4}\u{1F7F5}\u{1F7F6}\u{1F7F7}\u{1F7F8}\u{1F7F9}\u{1F7FA}\u{1F7FB}\u{1F7FC}\u{1F7FD}\u{1F7FE}\u{1F7FF}\u{1F534}\u{1F7E0}\u{1F7E1}\u{1F7E3}\u{1F7E4}\u{1F7E5}\u{1F191}\u{1F192}\u{1F193}\u{1F195}\u{1F196}\u{1F198}\u{1F31F}\u{1F3C6}\u{1F947}\u{1F948}\u{1F949}\u{1F4A0}\u{1F538}\u{1F539}\u{1F530}\u26AA\u26AB\u2B55\u2B1B\u2B1C\u2605\u2606\u2726\u2727\u272A-\u272F\u2730\u{1F48E}\u{1F510}\u{1F512}\u{1F513}\u{1F511}\u{1F5DD}\u{1F3E2}\u{1F3E6}\u{1F3DB}\u2696\u{1F4DC}\u{1F454}\u{1F4BC}\u{1F516}\u{1F4CC}\u{1F6A9}\u{1F4DB}\u{1F3F7}]/u.test(name)) return '';
  if (/(?:\u{1F468}|\u{1F469}|\u{1F9D1})\u200D\u{1F4BC}|\u{1F574}/u.test(name)) return '';
  if (/管理员|客服|官方|支持团队|管理者|サポート|公式|관리자|고객지원|고객센터|공식|ادمن|الدعم|رسمي|خدمة العملاء|אדמין|תמיכה|админ|модератор|поддержка|официальный|администратор|служба поддержки|แอดมิน|ฝ่ายสนับสนุน|ทางการ|एडमिन|आधिकारिक|ადმინი|ադմին|αδμιν|υποστήριξη|επίσημο|管理員|管理人|支援團隊|運営|運営者|운영자|운영팀|quản trị|hỗ trợ|chính thức|ผู้ดูแล|pentadbir|sokongan|administrateur|officiel|beheerder|amministratore|supporto|ufficiale|адмін|підтримка|офіційний|wsparcie|yönetici|destek|مدیر|پشتیبانی|ایڈمن|অ্যাডমিন|সাপোর্ট|অফিসিয়াল|নিরাপত্তা|நிர்வாகி|నిర్వాహకుడు|ನಿರ್ವಾಹಕ|അഡ്മിൻ|એડમિન|ਐਡਮਿਨ|පරිපාලක|អ្នកគ្រប់គ្រង|ຜູ້ດູແລ|အက်ဒမင်/i.test(name)) return '';
  const flat = confusableSkeleton(name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')).toLowerCase();
  if (/https?:|www\.|@|\.(com|net|org|id|io|xyz|top|click)\b/.test(flat)) return '';
  if (flat.replace(/\D/g, '').length >= 9) return '';
  const tokens = flat.replace(/\$/g, 's').replace(/@/g, 'a').replace(/!/g, 'i').replace(/\|/g, 'i').replace(/\+/g, 't')
    .split(/[^a-z0-9]+/).filter(Boolean);
  const visual = (t: string) => t
    .replace(/0/g, 'o').replace(/1/g, 'i').replace(/2/g, 'z').replace(/3/g, 'e')
    .replace(/4/g, 'a').replace(/5/g, 's').replace(/6/g, 'g').replace(/7/g, 't')
    .replace(/8/g, 'b').replace(/9/g, 'g').replace(/l/g, 'i')
    .replace(/rn/g, 'm').replace(/vv/g, 'w');
  const reserved = new Set(['admin', 'administrator', 'administrador', 'support', 'soporte', 'suporte', 'helpdesk', 'moderator', 'moderador', 'official', 'oficial', 'resmi', 'portaluang', 'jargonpayment', 'jargonpay', 'system', 'sistem', 'verified', 'terverifikasi', 'owner', 'pemilik', 'founder', 'manajemen', 'management', 'keamanan', 'security', 'atendimento', 'cs', 'administrateur', 'amministratore', 'pentadbir', 'sokongan', 'officiel', 'ufficiale', 'beheerder', 'destek', 'wsparcie', 'verifikasi', 'kundenservice', 'klantenservice', 'kundeservice', 'asiakaspalvelu', 'ugyfelszolgalat', 'assistenza', 'verwalter', 'kundendienst'].map(visual));
  if (tokens.some((t) => [t, t.replace(/\d+$/, ''), t.replace(/s$/, ''), t.replace(/\d+$/, '').replace(/s$/, '')].some((c) => reserved.has(visual(c))))) return '';
  const joined = tokens.map(visual).join(' ');

  // v27: jabatan organ/fungsi + nama (Board Member/Dewan
  // Penasihat/Company Secretary/General Counsel/Internal
  // Audit/Komite Audit/People Team/Ombudsman/Tata Kelola/
  // Unit Head/Team Leader/Tenaga Ahli/Caretaker/Treasury
  // Budi) dulu lolos. joined = bentuk visual (l->i).
  if (/\b(board member|dewan penasihat|company secretary|generai counsei|corporate affairs|govemment reiations|intemai audit|audit intemai|komite audit|peopie (team|operations)|ombudsman|tata keioia|govemance|(unit|division|department|section) head|(team|squad|chapter|tribe) iead(er)?|(shift|group|iine) ieader|caii agent|tenaga ahii|caretaker)\b/.test(joined)) return '';
  if (/\b(treasury|treasurer|controiier|comptroiier|payroii|recruiter) [a-z]{3,}\b|\b[a-z]{3,} (treasury|treasurer|controiier|comptroiier|payroii|recruiter)\b/.test(joined)) return '';
    // v28: jabatan pelaksana/fungsi + nama (Plt/Plh/Pjs/Waka/
    // Kasubag/Kasubsi/Kanit Budi, Pelaksana Tugas, Penanggung
    // Jawab, Board Secretary, Kantor Pusat, Pengaduan Pelanggan,
    // Layanan Digital, Human Capital, Business Development,
    // Scrum Master, Tech Lead, Quality Assurance, Account
    // Officer, Digital Banking, Tim Audit, Divisi Kredit,
    // Head/Officer/Analyst Budi) dulu lolos. joined = visual
    // (l->i, rn->m); AML/KYC dicek token asli agar nama Ami sah.
    if (/\b(pit|pih|pjs|waka|kasubag|kasubsi|kanit) [a-z]{3,}\b|\b[a-z]{3,} (pit|pih|pjs|waka|kasubag|kasubsi|kanit)\b/.test(joined)) return '';
    if (/\b(aml|kyc) [a-z]{3,}\b/.test(tokens.join(' '))) return '';
    if (/\b(peiaksana (tugas|harian)|penjabat sementara|penanggung jawab|board secretary|executive office|president office|kantor (pusat|cabang)|cabang utama|pengaduan (peianggan|nasabah|pengguna)|keiuhan (peianggan|nasabah|pengguna)|customer (compiaint|engagement)|compiaint handiing|service (quaiity|exceiience)|interaction (center|centre)|iayanan (digitai|prioritas|prima|ungguian|terpadu|satu pintu)|human capitai|taient acquisition|peopie partner|corporate (communication|communications|pianning)|strategic pianning|business deveiopment|scrum master|tech iead|data (anaiyst|scientist)|quaiity (assurance|controi)|intemai controi|account officer|reiationship officer|credit anaiyst|merchant acquisition|digitai banking|mobiie banking|intemet banking|perbankan digitai)\b/.test(joined)) return '';
    if (/\b(tim|team|divisi|bagian|departemen|unit|bidang|seksi) (audit|investigasi|pemasaran|penjuaian|rekrutmen|peiatihan|pengembangan|kredit|pembiayaan|digitai|teknoiogi|informasi|data|anaiitik|pengaduan|keiuhan)\b|\b(audit|investigasi|pemasaran|penjuaian|rekrutmen|pengembangan|pengaduan) (tim|team)\b/.test(joined)) return '';
    if (/\b(head|iead|officer|anaiyst|speciaiist|superintendent|mandor|principai) [a-z]{3,}\b|\b[a-z]{3,} (officer|anaiyst|speciaiist|superintendent|mandor)\b/.test(joined)) return '';
    // v29: jabatan pelaksana lanjutan + nama (Deputy/Assistant/
    // Asisten/Sekjen/Stafsus/Jubir/Juru Bicara/Spokesperson/
    // Pelaksana/Tenaga Pendukung/Penyelenggara/Webmaster/DevOps/
    // Onboarding/Verification/Live Chat/Chat Agent Budi,
    // Customer Onboarding, Implementation Team, Payment/
    // Merchant/Business/Revenue Operations, Identity/Account
    // Verification) dulu lolos. QA/QC/SRE/Ops dicek token asli
    // kapital agar nama Qa sah. joined = visual (l->i).
    if (/\b(deputy|assistant|asisten|sekjen|stafsus|jubir|spokesperson|peiaksana|penyeienggara|webmaster|devops|onboarding|verification) [a-z]{3,}\b|\b[a-z]{3,} (deputy|assistant|asisten|sekjen|stafsus|jubir|spokesperson|peiaksana|webmaster|devops)\b/.test(joined)) return '';
    if (/\b(juru bicara|tenaga pendukung|customer onboarding|impiementation (team|tim)|(payment|merchant|business|revenue|marketing) operations|(identity|account|customer) verification|verification (team|tim)|iive chat|(chat|service|customer) agent|peiaksana (iapangan|teknis|operasionai)|qa (team|tim))\b/.test(joined)) return '';
    if (/\b(?:QA|QC|SRE|Ops)\s+[A-Z][a-z]{2,}\b|\b[A-Z][a-z]{2,}\s+(?:QA|QC|SRE)\b/.test(name)) return '';
    // v30: singkatan jabatan pelaksana/organ + nama (Dirjen/
    // Irjen/Sesjen/Sesmen/Sesditjen/Wamen/Kapus/Asdir/Asmen/
    // Satpam Budi dua arah, Karo Budi awal saja agar marga
    // Karo di akhir tetap sah), frasa Tenaga Kontrak/Alih Daya
    // dan Kuasa Pengguna Anggaran dulu lolos. KPA/PPK/NOC/SOC
    // dicek token asli kapital agar nama Noc/Soc sah.
    if (/\b(dirjen|irjen|sesjen|sesmen|sesditjen|wamen|kapus|asdir|asmen|satpam) [a-z]{3,}\b|\b[a-z]{3,} (dirjen|irjen|sesjen|sesmen|sesditjen|wamen|kapus|asdir|asmen|satpam)\b|\bkaro [a-z]{3,}\b|\b(tenaga (kontrak|aiih daya)|kuasa pengguna anggaran)\b/.test(joined)) return '';
    if (/\b(?:KPA|PPK|NOC|SOC)\s+[A-Z][a-z]{2,}\b|\b[A-Z][a-z]{2,}\s+(?:KPA|PPK|NOC|SOC)\b/.test(name)) return '';
    // v31: singkatan jabatan sisa + nama (Sekda/Sekwan/Kabiro/
    // Kadis/Kasat/Katim/Korlap/Kepsek/Wakasek/Wakomut/Dirtek
    // Budi dua arah) dulu lolos. PIC/PJ dicek token asli kapital
    // agar pic/pj polos ambigu tetap sah. Singkatan dieja huruf
    // atau bertitik (M G R Budi, M.G.R. Budi, K A D I V Budi,
    // Budi C E O) dulu lolos karena token satu huruf.
    if (/\b(sekda|sekwan|kabiro|kadis|kasat|katim|koriap|kepsek|wakasek|wakomut|dirtek) [a-z]{3,}\b|\b[a-z]{3,} (sekda|sekwan|kabiro|kadis|kasat|katim|koriap|kepsek|wakasek|wakomut|dirtek)\b/.test(joined)) return '';
    if (/\b(?:PIC|PJ)\s+[A-Z][a-z]{2,}\b|\b[A-Z][a-z]{2,}\s+(?:PIC|PJ)\b/.test(name)) return '';
    const spelledAbbr = new Set(['mgr','spv','koord','kadiv','kabag','kasi','dirut','presdir','komut','sekda','sekwan','sesjen','dirjen','irjen','kabiro','korlap','kepsek','ceo','cfo','cto','coo','cmo','cio','chro','cro','cpo','cdo','cao','clo','cso','cco','ciso','dpo','sdm','hrd','svp','evp','avp','plt','plh','pjs','sekjen','jubir','kanit','kpa','ppk','noc','soc','pic']);
    for (let k = 2; k <= 7 && k < tokens.length; k++) {
      if (tokens.slice(0, k).every((t) => t.length === 1) && spelledAbbr.has(tokens.slice(0, k).join('')) && tokens.slice(k).join('').length >= 1) return '';
      if (tokens.slice(-k).every((t) => t.length === 1) && spelledAbbr.has(tokens.slice(-k).join('')) && tokens.slice(0, -k).join('').length >= 1) return '';
    }
    // v32: singkatan dieja fonetik nama huruf ID/EN (Em Ge Er
    // Budi=MGR, Ce Es Budi=CS, Ce E O Budi=CEO, Ka A De I Ve
    // Budi=KADIV, Es Pe Ve=SPV, A De Em I En Budi=ADMIN),
    // dieja sebagian/suku kata (MG R Budi, Ka Div Budi, Sek Da
    // Budi, Dir Jen Budi, Kor Lap Budi), dan singkatan di luar
    // set v31 dieja huruf (G M/V P/Q A/A M L/K Y C Budi,
    // S T A F/L E G A L Budi) dulu lolos. Inisial biasa
    // A B Budi dan nama Ami/Kanita tetap sah.
    const spelledAbbr32 = new Set([...spelledAbbr, 'cs', 'gm', 'vp', 'pj', 'qa', 'qc', 'aml', 'kyc', 'waka', 'kasubag', 'kasubsi', 'kadis', 'kasat', 'katim', 'wakasek', 'wakomut', 'dirtek', 'sesmen', 'sesditjen', 'kapus', 'asdir', 'asmen', 'satpam', 'staf', 'legal', 'admin', 'support', 'resmi', 'official']);
    for (let k = 2; k <= 8 && k < tokens.length; k++) {
      if (tokens.slice(0, k).every((t) => t.length === 1) && spelledAbbr32.has(tokens.slice(0, k).join('')) && tokens.slice(k).join('').length >= 1) return '';
      if (tokens.slice(-k).every((t) => t.length === 1) && spelledAbbr32.has(tokens.slice(-k).join('')) && tokens.slice(0, -k).join('').length >= 1) return '';
    }
    const letterName: Record<string, string> = { a: 'a', be: 'b', ce: 'c', de: 'd', e: 'e', ef: 'f', ge: 'g', ha: 'h', i: 'i', je: 'j', ka: 'k', el: 'l', em: 'm', en: 'n', o: 'o', pe: 'p', ki: 'q', er: 'r', es: 's', te: 't', u: 'u', ve: 'v', we: 'w', eks: 'x', ye: 'y', zet: 'z', ay: 'a', bee: 'b', see: 'c', dee: 'd', ee: 'e', gee: 'g', aitch: 'h', eye: 'i', jay: 'j', kay: 'k', ell: 'l', oh: 'o', pee: 'p', queue: 'q', ar: 'r', ess: 's', tee: 't', you: 'u', vee: 'v', ex: 'x', why: 'y', zee: 'z', zed: 'z', si: 'c', ti: 't', di: 'd', pi: 'p', vi: 'v', wi: 'w', yi: 'y', ji: 'g', ai: 'i', alfa: 'a', alpha: 'a', bravo: 'b', charlie: 'c', delta: 'd', echo: 'e', foxtrot: 'f', golf: 'g', hotel: 'h', india: 'i', juliett: 'j', juliet: 'j', kilo: 'k', lima: 'l', mike: 'm', november: 'n', oscar: 'o', papa: 'p', quebec: 'q', romeo: 'r', sierra: 's', tango: 't', uniform: 'u', victor: 'v', whiskey: 'w', whisky: 'w', xray: 'x', yankee: 'y', zulu: 'z', emm: 'm', arr: 'r', eff: 'f', yu: 'u', dobelyu: 'w', doubleyou: 'w', doubleu: 'w', carli: 'c', eko: 'e', fokstrot: 'f', maik: 'm', oskar: 'o', kyu: 'q', viktor: 'v', wiski: 'w', eksray: 'x', siera: 's', tenggo: 't', yuniform: 'u', yanki: 'y', charli: 'c', brafo: 'b', dhelta: 'd', golp: 'g', hotil: 'h', indiya: 'i', juliyet: 'j', nopember: 'n', romio: 'r', kwebek: 'q', yuniporm: 'u', uniporm: 'u', eksrei: 'x', yengki: 'y', siyera: 's', tanggo: 't', sulu: 'z' };
    const phonetic = (fr: string[]): string | null => fr.every((t) => letterName[t] || t.length === 1) ? fr.map((t) => letterName[t] || t).join('') : null;
    // v34: NATO/fonetik mengeja kata jabatan PANJANG di tengah/
    // awal/akhir (Budi Mike Alfa November Alfa Golf Echo Romeo
    // Santoso=MANAGER, Kilo Oscar Mike India Sierra Alfa Romeo
    // India Sierra=KOMISARIS) dan campuran fragmen+NATO (Budi MG
    // Romeo Santoso, Budi Em GR Santoso) dulu lolos: set v33
    // hanya singkatan pendek dan decoder menolak token fragmen.
    const spelledAbbr34 = new Set([...spelledAbbr32, 'wamen','karo','kadep','kabid','kasie','kaunit','wadir','pincab','kacab','kasubbag','kasubdit','kasubbid','stafsus','manager','manajer','direktur','supervisor','koordinator','moderator','komisaris','direksi','divisi','pejabat','pengawas','auditor','bendahara','sekretaris','verifikator','keuangan','akuntan','humas','compliance','fraud','moderasi','moderation','eksekutif','executive','pimpinan','ketua','kepala','konsultan','engineer','programmer','analis','finance','sales','marketing','approver','penyetuju','inspektur','peninjau','reviewer','deputi','wakil','verified','terverifikasi','owner','founder','security','keamanan','manajemen','management','petugas','operator','pengurus','karyawan','pegawai','helpdesk','customerservice','administrator','administrasi','customersupport','customercare','technicalsupport','layananpelanggan','pusatbantuan','penanggungjawab','sekretarisjenderal','direkturutama','perwakilan','representative','validator','teknisi','developer','treasurer','controller','comptroller','payroll','recruiter','ombudsman','caretaker','specialist','superintendent','principal','officer','analyst','leader','pengaduan','keluhan','jenderal','sysadmin','webmaster','devops','spokesperson','jurubicara','pelaksana','penyelenggara','assistant','deputy','asisten','stafahli','stafkhusus','tenagakontrak','humancapital','qualityassurance','accountofficer','digitalbanking','scrummaster','techlead','boardsecretary','kantorpusat','chiefofstaff','callcenter','contactcenter','helpcenter','servicecenter']);
    // v53: typo rapat satu kata jabatan substitusi 1-2 huruf
    // kerangka konsonan sama (Monager/Managor/Moneger=MANAGER,
    // Sopervisor=SUPERVISOR, Ownor=OWNER, Moderotor/Bendohara/
    // Pengowas/Operotor/Komisoris/Direktar) dulu lolos; nama sah
    // Ketut (kerangka ktt!=kt ketua)/Manageria/Superman/Megara/
    // Sahara/Melati/Csilla/Emilia/Santoso/Monica tetap sah.
    { const skel53 = (x: string) => x.replace(/[aeiou]/g, '');
      if (tokens.some((t0) => { const t = t0.replace(/\d+$/, ''); return /^[a-z]+$/.test(t) && t.length >= 5 && [...spelledAbbr34].some((w) => w.length >= 5 && (t.length === w.length || t.length >= w.length + 2) && [t.slice(0, w.length), t.slice(-w.length)].some((seg54) => skel53(w) === skel53(seg54) && (() => { const d = [...w].filter((c, ci) => c !== seg54[ci]).length; return d >= 1 && d <= (w.length >= 7 ? 2 : 1); })())) /* v54 typo rapat+sisa MonagerBo/SopervisorBo/ManagoRoBo */; })) return ''; }
    // v35: fragmen 4-6 huruf + >=2 token NATO (Budi Mana Golf
    // Echo Romeo Santoso=MANAGER, Budi Super Victor India
    // Sierra Oscar Romeo Santoso) dulu lolos decoder <=3.
    // v36: NATO rapat tanpa pemisah (MikeGolfRomeo Budi=MGR,
    // CharliSiera Budi=CS, EmGeEr Budi, MaikAlfaNopemberAlfa
    // GolpEkoRomio Budi=MANAGER) dan varian ejaan Indonesia
    // lapis kedua (Charli/Siyera/Tanggo/Nopember/Romio/Golp/
    // Kwebek/Yuniporm/Eksrei/Yengki/Brafo/Dhelta/Hotil/Indiya/
    // Juliyet/Sulu) dulu lolos: token rapat >6 huruf ditolak
    // decoder fragmen. Segmentasi DP token jadi >=2 kata NATO/
    // nama huruf; hanya ditolak bila hasil eja kata jabatan/
    // resmi, nama sah OscarPapa/AlfaRomeo/Romio/Nopember tetap
    // lolos.
    const natoConcatCache = new Map<string, string | null>();
    const natoConcat = (t: string): string | null => {
      if (t.length < 4 || t.length > 120 || !/^[a-z]+$/.test(t)) return null;
      const hit = natoConcatCache.get(t); if (hit !== undefined) return hit;
      const keys = Object.keys(letterName).filter((k) => k.length >= 2);
      const memo = new Map<number, Set<string>>();
      const dec = (i: number): Set<string> => {
        if (i === t.length) return new Set(['']);
        const m = memo.get(i); if (m) return m;
        const out = new Set<string>();
        for (const k of keys) if (t.startsWith(k, i)) for (const rest of dec(i + k.length)) out.add(letterName[k] + rest);
        memo.set(i, out); return out;
      };
      let found: string | null = null;
      for (const d of dec(0)) { if (d.length < 2) continue; if (spelledAbbr34.has(d)) { found = d; break; } if (!found) found = d; }
      natoConcatCache.set(t, found); return found;
    };
    if (tokens.some((t) => !letterName[t] && spelledAbbr34.has(natoConcat(t) || ''))) return '';
    // v37: NATO rapat ditempel nama/fragmen satu token
    // (MikeGolfRomeoBudi, BudiCharliSiera, ManaGolfEchoRomeo,
    // BudiManaGolfEchoRomeoSantoso, leet M1keGolfRomeo/Charli5iera,
    // ekor digit MikeGolfRomeo123) dulu lolos: natoConcat hanya
    // token utuh. Pindai substring token: >=2 kata NATO/nama
    // huruf + maks 1 fragmen 2-6 huruf mengeja kata jabatan,
    // sisa nama >=3 huruf di sisi mana pun. OscarPapaBudi/
    // AlfaRomeoBudi/DeltaEchoBudi tetap sah (hasil eja bukan
    // kata jabatan).
    // v38: sisa nama 1-2 huruf ditempel (BoMikeGolfRomeo,
    // MikeGolfRomeoBo, ACharliSiera), fragmen >6/multi
    // (SekretarIndiaSierraBudi, CustoMerSerVictorIndia
    // CharlieEchoBudi), huruf dobel/hilang di kata NATO
    // (Miike/Mikke/Gollf/MikGolfRomeoBudi), dan digit di
    // tengah (MikeGolfRomeo123Budi) dulu lolos v37. Sekarang
    // sisa nama berapa pun, maks 3 fragmen 2-8 huruf, kata
    // NATO boleh 1 huruf dobel/hilang, varian digit dibuang;
    // decoded wajib awalan kata jabatan agar nama sah
    // OscarPapaBudi/AlfaRomeoBudi/Manageria tetap lolos.
    const natoRapat38 = (rawT: string): boolean => {
      const leet = rawT.replace(/\d+$/, '').replace(/0/g, 'o').replace(/1/g, 'i').replace(/2/g, 'z').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/6/g, 'g').replace(/7/g, 't').replace(/8/g, 'b').replace(/9/g, 'g');
      const variants = [...new Set([leet, rawT.replace(/\d+/g, '')])];
      const keysByFirst: Record<string, string[]> = {};
      for (const k of Object.keys(letterName)) if (k.length >= 2) for (const c of new Set(k) /* v47: anagram segmen pendek mulai huruf mana pun (Eg/Ec/Ske) */) (keysByFirst[c] ||= []).push(k);
        const keysBySuffix: Record<string, string[]> = {}; for (const k of Object.keys(letterName)) if (k.length >= 2) (keysBySuffix[k.slice(1)] ||= []).push(k); // v44: substitusi huruf awal rapat (NikeGolf...) via indeks sufiks persis // v43: anagram huruf awal beda (Ikem/Olfg rapat) perlu indeks semua huruf
      const prefixes = new Set<string>();
      for (const w of spelledAbbr34) for (let i = 1; i <= w.length; i++) prefixes.add(w.slice(0, i));
      const keyEnds = (t: string, i: number, k: string): [number, boolean][] => {
        const ends: [number, boolean][] = []; // v46 flag diff fonetik pendek
        if (t.startsWith(k, i)) ends.push([i + k.length, false]);
        if (k.length >= 4) for (let p = 0; p < k.length; p++) {
          const dup = k.slice(0, p + 1) + k[p] + k.slice(p + 1);
          if (t.startsWith(dup, i)) ends.push([i + dup.length, false]);
          const del = k.slice(0, p) + k.slice(p + 1);
          if (t.startsWith(del, i)) ends.push([i + del.length, false]);
          // v41: transposisi huruf bersebelahan (Mkie/Charlei/
          // Seira rapat) + substitusi 1 huruf bukan huruf awal
          // (Mika/Roneo rapat) dulu lolos.
          if (p + 1 < k.length) { const sw = k.slice(0, p) + k[p + 1] + k[p] + k.slice(p + 2); if (t.startsWith(sw, i)) ends.push([i + sw.length, false]); }
        }
        if (k.length >= 2) { const seg = t.slice(i, i + k.length); if (seg.length === k.length) { let diff = 0; for (let p = 0; p < k.length; p++) if (seg[p] !== k[p]) diff++; if ((k.length >= 4 && (diff === 1 || [...seg].sort().join('') === [...k].sort().join(''))) || (k.length < 4 && diff > 0 && (diff === 1 || [...seg].sort().join('') === [...k].sort().join(''))) /* v47: transposisi/anagram fonetik pendek rapat (EmEgEr/EcEs/CeSe), jangkar persis tetap wajib */) ends.push([i + k.length, k.length < 4]); } } // v45: fonetik 2-3 huruf rapat substitusi 1 huruf posisi/segmen mana pun v46 (AmXeEr/EmGaEr), Manageria tetap sah // v42 anagram huruf awal sama + v43 anagram huruf awal beda (Ikem/Olfg/Omero rapat)
        return ends;
      };
      for (const t of variants) {
        if (t.length < 6 || t.length > 80 || !/^[a-z]+$/.test(t) || letterName[t]) continue;
        for (let start = 0; start < t.length; start++) {
          const seen = new Set<string>();
          const walk = (i: number, decoded: string, nato: number, frags: number, diffShort = false, exactNato = 0, single = false, fragSubs = 0, fragSubsFirst = 0): boolean => { // v48: segmen 1 huruf rapat (KaADeIVe=KADIV); v51 fragSubs rapat (DoVoSi=DIVISI)
            if (decoded.length > 20 || (decoded && !prefixes.has(decoded))) return false;
            if (spelledAbbr34.has(decoded) && (!diffShort || exactNato >= 1) && (!fragSubs || (fragSubs <= 2 && nato >= 2) || (decoded.length === 5 && frags === 2 && nato >= 1 && fragSubs <= 2 && fragSubsFirst === 0) /* v54 KodoVeBo, Manageria kabag huruf-pertama sah */ || (decoded.length === 6 && frags === 3 && nato === 0) || (decoded.length >= 7 && frags <= 4 && nato >= 1 && fragSubs >= 1 && fragSubs <= 3 && (fragSubs < 3 || fragSubsFirst === 0) && i - start >= decoded.length + 1) /* v54 rapat hasil>=7 SuPoRoTe/MoDoRoToRomeo */) && (((nato >= 2 && fragSubs <= 2) && (!single || decoded.length <= 5)) || (decoded.length <= 5 && frags >= 1 && nato + frags >= 2) || (decoded.length === 6 && frags >= 2 && nato + frags >= 3 && fragSubs >= 1 && fragSubs <= 3 && (fragSubs < 3 || fragSubsFirst === 0)) || (decoded.length >= 7 && frags <= 4 && nato >= 1 && fragSubs >= 1 && fragSubs <= 3 && (fragSubs < 3 || fragSubsFirst === 0) && i - start >= decoded.length + 1) /* v54 rapat hasil>=7 SuPoRoTe/MoDoRoToRomeo */)) return true; // v51 rapat 2+ fragmen substitusi hasil 6 huruf (DoVoSiBo/DiVoSiBo=DIVISI) dulu lolos, Manageria (7) sah // v48: rapat fragmen/1 huruf hanya singkatan <=5, Manageria sah // v46 rapat diff pendek wajib jangkar fonetik persis (Manageria/Superman/Emilia sah)
            const key = i + '|' + decoded + '|' + Math.min(nato, 2) + '|' + frags + '|' + (diffShort ? 1 : 0) + '|' + Math.min(exactNato, 1) + '|' + (single ? 1 : 0) + '|' + fragSubs + '|' + fragSubsFirst;
            if (seen.has(key)) return false; seen.add(key);
            const candKeys = new Set(keysByFirst[t[i]] || []); for (let L = 2; L <= 12 && i + L <= t.length; L++) for (const k of keysBySuffix[t.slice(i + 1, i + L)] || []) candKeys.add(k); // v44 kandidat substitusi huruf awal
            for (const k of candKeys) {
              const nd = decoded + letterName[k];
              if (!prefixes.has(nd)) continue;
              for (const [end, isDiffShort] of keyEnds(t, i, k)) if (!(isDiffShort && frags > 0) && walk(end, nd, nato + 1, frags, diffShort || isDiffShort, exactNato + (isDiffShort ? 0 : 1), single, fragSubs, fragSubsFirst)) return true; // v51 fragSubs diteruskan cabang NATO (Manageria/Megara/Superman sah) // v46 diff pendek rapat hanya tanpa fragmen (Manageria/Superman/Emilia sah)
            }
            if (nato >= 1 && decoded.length < 5 && i < t.length && 'aeiou'.includes(t[i]) /* v48: hanya vokal a/e/i/o/u segmen 1 huruf, Megara (g tunggal) tetap sah */ && prefixes.has(decoded + t[i]) && walk(i + 1, decoded + t[i], nato + 1, frags, diffShort, exactNato, true, fragSubs, fragSubsFirst)) return true; // v48: huruf tunggal tengah fonetik rapat
            if (!diffShort && frags < 4) for (let fl = 2; /* v54 rapat 4 fragmen MoDoRoToRomeo */ fl <= 8 && i + fl <= t.length; fl++) {
              const frag = t.slice(i, i + fl);
              // v42: fragmen transposisi (Mnaa/Supre rapat) dulu lolos.
              const fragVars = new Map<string, number>(); const addVar51 = (fv: string, sub: number) => { if (!fragVars.has(fv) || sub < (fragVars.get(fv) as number)) fragVars.set(fv, sub); }; addVar51(frag, 0); if (fl === 2) addVar51(frag[1] + frag[0], 0); // v48 fragmen 2 huruf transposisi rapat (AkDiv=KADIV); v51 substitusi rapat
              if (fl >= 3) for (let p = 0; p + 1 < fl; p++) addVar51(frag.slice(0, p) + frag[p + 1] + frag[p] + frag.slice(p + 2), 0);
              // v43: fragmen anagram penuh (Aamn/Persu rapat) dulu lolos.
              if (fl >= 3) { const fs2 = [...frag].sort().join(''); for (const pre of prefixes) if (pre.length === decoded.length + fl && pre.startsWith(decoded)) { const fv = pre.slice(decoded.length); const fd51 = [...fv].filter((c,ci) => c !== frag[ci]).length; if ((fl >= 4 && [...fv].sort().join('') === fs2) || fd51 === 1) addVar51(fv, 0); } } // v51: fragmen rapat tetap beda 1 (beda 2 menabrak Manageria/Megara/Sahara, teruji) // v46 fragmen pendek substitusi posisi mana pun (Non/Min/Mun/MenAlfa...) // v44: + fragmen substitusi huruf awal (NanaGolf...)
              if (fl === 2) for (const pre of prefixes) if (pre.length === decoded.length + 2 && pre.startsWith(decoded)) { const fv = pre.slice(decoded.length); if ((fv[0] !== frag[0]) !== (fv[1] !== frag[1])) addVar51(fv, 1); } // v51 fragmen 2 huruf substitusi rapat (DoVoSi/DiVoSi=DIVISI, maks 2)
              for (const [fv, sub51] of fragVars) { const nd = decoded + fv; if (fragSubs + sub51 <= 3 && prefixes.has(nd) && walk(i + fl, nd, nato, frags + 1, diffShort, exactNato, single, fragSubs + sub51, fragSubsFirst + (sub51 && fv[0] !== frag[0] ? 1 : 0))) return true; }
            }
            return false;
          };
          if (walk(start, '', 0, 0)) return true;
        }
      }
      return false;
    };
    if (tokens.some((t) => natoRapat38(t))) return '';
    // v40: NATO/fonetik terpisah typo/leet (Miike/Mikke/Mik
    // Golf Romeo Bo, M1ke Golf R0meo Bo, Char1ie 5iera Bo,
    // Em Ge Err Bo) dan fragmen panjang terpisah (Sekretar
    // India Sierra Bo) dulu lolos v39 walau bentuk rapatnya
    // ditolak v38. Varian 1 huruf dobel/hilang kata NATO/
    // nama huruf >=3 huruf yang tak ambigu + leet digit
    // dipetakan; hasil eja tetap wajib kata jabatan/resmi
    // di pemanggil, nama sah Miike Budi/Oscar Papa Bo lolos.
    const fuzzyLetterName: Record<string, string> = {};
    for (const [k, v] of Object.entries(letterName)) {
      if (k.length < 2) continue;
      for (let p = 0; p < k.length; p++) {
        // v41: + transposisi bersebelahan (Mkie/Charlei/Seira/
        // Em Ge Re) dan substitusi 1 huruf bukan awal kata
        // >=4 huruf (Mika/Roneo); varian ambigu dibuang di
        // bawah, hasil eja tetap wajib kata jabatan/resmi.
        for (const variant of [k.slice(0, p + 1) + k[p] + k.slice(p + 1), ...(k.length >= 3 ? [k.slice(0, p) + k.slice(p + 1)] : []), ...(p + 1 < k.length ? [k.slice(0, p) + k[p + 1] + k[p] + k.slice(p + 2)] : [])]) {
          if (variant.length < 2 || letterName[variant]) continue; // v41: transposisi fonetik 2 huruf (er->re, em->me)
          if (fuzzyLetterName[variant] && fuzzyLetterName[variant] !== v) fuzzyLetterName[variant] = '';
          else fuzzyLetterName[variant] = v;
        }
      }
    }
    // v41: substitusi 1 huruf bukan awal kata NATO >=4 huruf
    // (Mika->Mike, Roneo->Romeo) dicek on-demand per token
    // agar peta fuzzy tidak membengkak; ambigu = null.
    const fuzzySub = (t: string): string | null => {
      if (t.length < 2 || letterName[t]) return null;
      let found: string | null = null;
      for (const [k, v] of Object.entries(letterName)) {
        if (k.length !== t.length) continue; // v44: substitusi huruf awal (Nike->Mike) ikut, sisa huruf wajib persis
        let diff = 0; for (let p = 0; p < k.length; p++) if (t[p] !== k[p]) diff++;
        if (diff === 1) { if (found && found !== v) return null; found = v; }
      }
      return found;
    };
    // v42: anagram kata NATO >=4 huruf huruf awal sama
    // (Meki=Mike, Novmebre=November) dulu lolos; ambigu=null,
    // hasil eja tetap wajib kata jabatan/resmi di pemanggil.
    const fuzzyAnagram = (t: string): string | null => {
      if (t.length < 4 || letterName[t]) return null;
      const sorted = [...t].sort().join(''); let found: string | null = null;
      for (const [k, v] of Object.entries(letterName)) {
        if (k.length !== t.length) continue; // v43: anagram huruf awal beda (Ikem/Olfg/Omero)
        if ([...k].sort().join('') === sorted) { if (found && found !== v) return null; found = v; }
      }
      return found;
    };
    const phoneticMixed = (fr: string[]): string | null => {
      const frag2Sub49 = (t: string): string[] => t.length !== 2 ? [] : [...new Set([...spelledAbbr34].flatMap((w) => { const o: string[] = []; for (let i = 0; i + 2 <= w.length; i++) { const sg = w.slice(i, i + 2); if ((sg[0] !== t[0]) !== (sg[1] !== t[1])) o.push(sg); } return o; }))]; // v49: fragmen 2 huruf substitusi 1 huruf (Mo En Alfa...=MANAGER, Xa/Kx Div=KADIV) dulu lolos terpisah
      const segs: { text: string; frag: boolean; cand?: string[]; src?: string }[] = []; let phoneticCount = 0; let longFrag = false;
      for (const t of fr) {
        const leet = t.replace(/0/g, 'o').replace(/1/g, 'i').replace(/2/g, 'z').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/6/g, 'g').replace(/7/g, 't').replace(/8/g, 'b').replace(/9/g, 'g');
        if (letterName[t]) { segs.push({ text: letterName[t], frag: false, ...(t.length === 2 ? { cand: [...new Set([letterName[t], t, ...frag2Sub49(t)])], src: t } : {}) }); phoneticCount++; } // v49: token 2 huruf nama huruf persis ikut opsi fragmennya (Ka De I Ve=KADIV, Di Vi Si=DIVISI, Ke Div substitusi) dulu lolos
        else if (t.length === 1) { segs.push({ text: t, frag: false }); phoneticCount++; }
        else if (t.length >= 2 && t.length <= 3 && /^[a-z]+$/.test(t) && Object.entries(letterName).some(([k]) => k.length === t.length && ([...k].filter((c,ci) => c !== t[ci]).length === 1 || (k !== t && [...k].sort().join('') === [...t].sort().join(''))) /* v47 anagram pendek terpisah (Ebe/Ese) */)) { const cand45 = [...new Set([...(t.length === 2 ? [t, t[1] + t[0], ...frag2Sub49(t)] : []) /* v50: fragmen persis ikut cabang fonetik pendek (Ow No Er=OWNER, ow dulu hanya terbaca oh) */ /* v48: fragmen 2 huruf transposisi terpisah (Am En Alfa.../Wo En Ee Er/Da Em Ai En/Ak Div) */, ...(letterName[t] ? [letterName[t]] : []), ...(fuzzyLetterName[t] ? [fuzzyLetterName[t]] : []), ...Object.entries(letterName).filter(([k]) => k.length === t.length && ([...k].filter((c,ci) => c !== t[ci]).length === 1 || (k !== t && [...k].sort().join('') === [...t].sort().join(''))) /* v47 anagram pendek terpisah (Ebe/Ese) */).map(([, v]) => v)])]; segs.push({ text: t, frag: false, cand: cand45, src: t }); phoneticCount++; } // v45: fonetik pendek substitusi 1 huruf posisi mana pun ambigu (Am/Ga/Xe) dicabang v46, hasil eja wajib jabatan
        else if (letterName[leet] || fuzzyLetterName[leet] || (fuzzySub(leet) || fuzzyAnagram(leet)) || letterName[t.replace(/1/g, 'l').replace(/0/g, 'o').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't')]) { segs.push({ text: letterName[leet] || fuzzyLetterName[leet] || (fuzzySub(leet) || fuzzyAnagram(leet)) || letterName[t.replace(/1/g, 'l').replace(/0/g, 'o').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't')], frag: false }); phoneticCount++; }
        else if (!letterName[t] && natoConcat(t)) { segs.push({ text: natoConcat(t) as string, frag: false, cand: [natoConcat(t) as string, t], src: t }); phoneticCount += 2; }
        else if (t.length <= 10 && /^[a-z]+$/.test(t)) { segs.push({ text: t, frag: t.length >= 3, ...(t.length === 2 ? { cand: [...new Set([t, t[1] + t[0], ...frag2Sub49(t)])], src: t } : {}) }); if (t.length > 3) longFrag = true; } // v49: fragmen 2 huruf bukan nama huruf (Mo En Alfa...) ikut cabang substitusi/transposisi
        else return null;
      }
      if (!((phoneticCount > 0 || (longFrag && segs[segs.length - 1]?.src?.length === 2)) && (!longFrag || phoneticCount >= 2 || (phoneticCount === 1 && segs.some((x) => x.frag && x.text.length >= 4)) || (phoneticCount === 0 && segs.some((x) => x.frag && x.text.length >= 4))))) return null; // v53 token ekor ro bukan fonetik (Owno Ro/Manago Ro) // v51 fragmen panjang >=6 + 1 fonetik (Suporvuso Romeo/Koordinato Romeo) dulu lolos wajib >=2 fonetik
      const out = segs.map((x) => x.text).join('');
      if (spelledAbbr34.has(out)) return out;
      // v42: fragmen transposisi (Mnaa Golf Echo Romeo,
      // Supre Victor...) dulu lolos; coba tukar huruf
      // bersebelahan fragmen panjang, hasil wajib kata jabatan.
      for (let si = 0; si < segs.length; si++) {
        if (!segs[si].frag) continue;
        const frag = segs[si].text;
        for (let p = 0; p + 1 < frag.length; p++) {
          const cand = segs.map((x, xi) => xi === si ? frag.slice(0, p) + frag[p + 1] + frag[p] + frag.slice(p + 2) : x.text).join('');
          if (spelledAbbr34.has(cand)) return cand;
        }
        // v43: fragmen anagram penuh (Aamn/Persu) dulu lolos.
        if (frag.length >= 3) { const off = segs.slice(0, si).reduce((a, x) => a + x.text.length, 0); const fs2 = [...frag].sort().join('');
          for (const w of spelledAbbr34) if (w.length === out.length && w.startsWith(out.slice(0, off)) && w.endsWith(out.slice(off + frag.length)) && ([...w.slice(off, off + frag.length)].sort().join('') === fs2 || [...w.slice(off, off + frag.length)].filter((c,ci) => c !== frag[ci]).length <= (phoneticCount === 1 && frag.length < 6 ? 1 : 2))) return w; } // v50: fragmen >=4 substitusi 2 huruf terpisah (Meno Golf Echo Romeo=MANAGER, Supro/Sipro/Supra Victor...=SUPERVISOR) dulu lolos; v44 substitusi huruf awal
      }
      // v45: cabang kandidat fonetik pendek (Am Ge Er=mgr,
      // Xe Es=cs, Xa Div=kadiv); cap kombinasi anti-DoS.
      if (segs.some((x) => x.cand)) { const pref50 = new Set<string>(); for (const w of spelledAbbr34) for (let pi = 1; pi <= w.length; pi++) pref50.add(w.slice(0, pi)); let budget45 = 20000; const walk45 = (i: number, acc: string, subs = 0, subsFirst = 0): string | null => { if (--budget45 < 0 || subs > 3 || (acc && !pref50.has(acc))) return null; /* v50 pruning prefix: dua substitusi tidak habis budget (Ow No Er) */ if (i === segs.length) return spelledAbbr34.has(acc) && (subs <= 2 ? (!subs || acc.length >= 5) : acc.length >= 6 && subsFirst === 0) ? acc : null; for (const opt of segs[i].cand || [segs[i].text]) { const src49 = segs[i].src || ''; const r = walk45(i + 1, acc + opt, subs + (opt.length === 2 && src49.length === 2 && opt !== src49 && opt !== src49[1] + src49[0] ? 1 : 0), subsFirst + (opt.length === 2 && src49.length === 2 && opt !== src49 && opt !== src49[1] + src49[0] && opt[0] !== src49[0] ? 1 : 0)); if (r) return r; } return null; }; /* v50: maks 2 fragmen 2 huruf substitusi (Mo No Golf Echo Romeo=MANAGER, Do Vo Si=DIVISI, Ow No Er=OWNER) + hasil >=5 huruf (De Vi Bo/Oscar Papa tidak kena ciso/cdo) */ const hit45 = walk45(0, ''); if (hit45) return hit45; }
      // v51: kombinasi fragmen >=3 substitusi <=2 huruf +
      // fragmen 2 huruf substitusi (Meno Go Er=MANAGER:
      // meno->mana beda 2, go->ge, er=r) dulu lolos karena
      // cek fragmen dan cabang kandidat jalan sendiri-sendiri;
      // hasil wajib kata jabatan, maks 2 substitusi fragmen 2.
      if (segs.some((x) => x.frag && x.text.length >= 3) || segs.filter((x) => x.cand).length >= 3) { // v52 DP kandidat 3 substitusi + NATO (Mo No Go Golf Echo Romeo) budget walk45 habis
        for (const w51 of spelledAbbr34) {
          if (w51.length < 5) continue;
          const dp51 = (i: number, pos: number, subs: number, fragDiff: number, used: boolean, subsFirst = 0): boolean => {
            if (subs > 3 || fragDiff > (phoneticCount === 1 && segs.filter((x) => x.frag).length === 1 && !segs.some((x) => x.frag && x.text.length >= 6) ? 2 : 4)) return false; // v53 userAuth cap 2 fragmen pendek 1 fonetik, kerangka konsonan wajib sama (Dovo Si/Kodo Ve ditolak, Dewi Si sah)
            if (i === segs.length) return pos === w51.length && (used || subs > 0) && (subs < 3 || (w51.length >= 6 && subsFirst === 0)); // v52 3 substitusi hasil >=6
            const sg = segs[i];
            if (sg.frag && sg.text.length >= 3) { const fv = w51.slice(pos, pos + sg.text.length); if (fv.length !== sg.text.length) return false; const fd = [...fv].filter((c, ci) => c !== sg.text[ci]).length; const skel53 = (x: string) => x.replace(/[aeiou]/g, ''); const fdOk53 = fd <= 2 && !(fd === 2 && phoneticCount === 1 && segs.filter((x) => x.frag).length === 1 && sg.text.length < 6 && skel53(sg.text) !== skel53(fv)); return fdOk53 && dp51(i + 1, pos + sg.text.length, subs, fragDiff + fd, used || fd > 0, subsFirst); } // v53 userAuth fragmen 4 huruf diff 2 + 1 fonetik (Dovo Si=DIVISI/Kodo Ve=KADIV) dulu lolos, Dewi Si kerangka dw!=dv tetap sah
            for (const opt of [...(sg.cand || [sg.text]), ...(used && i === segs.length - 1 && (sg.src || '').length === 2 ? [(sg.src as string)[0], (sg.src as string)[1]] : [] /* v54 ekor Or->r */)]) { if (w51.slice(pos, pos + opt.length) !== opt) continue; const src51 = sg.src || ''; if (dp51(i + 1, pos + opt.length, subs + ((opt.length === 2 && src51.length === 2 && opt !== src51 && opt !== src51[1] + src51[0]) || (opt.length === 1 && src51.length === 2) ? 1 : 0), fragDiff, used, subsFirst + (opt.length === 2 && src51.length === 2 && opt !== src51 && opt !== src51[1] + src51[0] && opt[0] !== src51[0] ? 1 : 0))) return true; } // v53 userAuth token ekor 2 huruf terbaca huruf pertamanya sesudah fragmen diff (Owno Ro=OWNER/Manago Ro=MANAGER/Suporvuso Ro=SUPERVISOR) dulu lolos
            return false;
          };
          if (dp51(0, 0, 0, 0, false)) return w51;
        }
      }
      return out;
    };
    // v39: sisa nama pendek 1-2 huruf bentuk terpisah dulu
    // lolos (Mike Golf Romeo Bo, Bo Charlie Sierra, Em Ge Er
    // A, M G R Bo, Ka Div Bo, tengah Bo Mike Golf Romeo Li):
    // semua loop dieja/fonetik/NATO/fragmen wajib sisa >=3.
    // Sekarang sisa >=1, konsisten bentuk rapat v38; nama sah
    // Oscar Papa Bo/Alfa Romeo Bo/Charlie Sierra tetap lolos
    // (hasil eja bukan kata jabatan).
    for (let k = 2; k <= 20 && k < tokens.length; k++) {
      const pre = phoneticMixed(tokens.slice(0, k));
      if (pre && spelledAbbr34.has(pre) && tokens.slice(k).join('').length >= 1) return '';
      const suf = phoneticMixed(tokens.slice(-k));
      if (suf && spelledAbbr34.has(suf) && tokens.slice(0, -k).join('').length >= 1) return '';
    }
    for (let k = 2; k <= 4 && k < tokens.length; k++) {
      const fragOk = (fr: string[]): boolean => { const j = fr.join(''); return (spelledAbbr32.has(j) && fr.every((t) => t.length <= 4) && (j.length >= 5 || fr.some((t) => t.length === 1))) || (spelledAbbr34.has(j) && j.length >= 7 && fr.every((t) => t.length <= 6)); };
      if (fragOk(tokens.slice(0, k)) && tokens.slice(k).join('').length >= 1) return '';
      if (fragOk(tokens.slice(-k)) && tokens.slice(0, -k).join('').length >= 1) return '';
    }
    // v33: dieja fonetik/NATO di TENGAH nama (Budi Em Ge Er
    // Santoso, Budi Charlie Sierra Santoso, Budi Ka Div
    // Santoso, Budi M G R Santoso) dan alfabet NATO di
    // awal/akhir (Mike Golf Romeo Budi=MGR, Charlie Sierra
    // Budi=CS, Sierra Tango Alfa Foxtrot Budi=STAF) dulu
    // lolos karena v32 hanya memindai awal/akhir nama huruf
    // ID/EN. Nama sah Mike/Charlie/Sierra/Delta tunggal,
    // Oscar Papa Budi, A B Budi tetap lolos (urutan NATO
    // hanya ditolak bila mengeja singkatan jabatan/resmi).
    const fragOkMid = (fr: string[]): boolean => { const j = fr.join(''); return (spelledAbbr32.has(j) && fr.every((t) => t.length <= 4) && (j.length >= 5 || fr.some((t) => t.length === 1))) || (spelledAbbr34.has(j) && j.length >= 7 && fr.every((t) => t.length <= 6)); };
    for (let i = 1; i < tokens.length; i++) {
      for (let k = 2; k <= 20 && i + k < tokens.length; k++) {
        if (tokens.slice(0, i).join('').length < 1 || tokens.slice(i + k).join('').length < 1) continue;
        const mid = phoneticMixed(tokens.slice(i, i + k));
        if (mid && spelledAbbr34.has(mid)) return '';
        if (k <= 4 && fragOkMid(tokens.slice(i, i + k))) return '';
      }
    }
  if (/\bportai uang\b|\bcustomer (service|care|support)\b|\bhelp desk\b|\bcs portai\b|\btim (support|portai|bantuan|keamanan|security|biiiing|penagihan|refund|promo|hadiah|manajemen|management)\b|\blayanan (peianggan|bantuan|keamanan|refund|promo)\b|\bpusat (bantuan|iayanan)\b|\b(caii|contact) center\b|\bsupport team\b|\badmin team\b|\bofficiai account\b|\bakun terverifikasi\b|\bjargon payment\b|\b(promo|hadiah|giveaway|refund) (portai|uang|cs|admin|officiai|resmi)\b|\bportai (team|tim|crew|staff|staf|petugas|karyawan|pegawai)\b|\b(team|tim|crew|staff|staf|petugas|karyawan|pegawai|divisi|bagian|departemen|unit) (portai|uang|jargon|biiiing|penagihan|verifikasi)\b|\bverifikasi (akun|portai|uang)\b|\bakun verifikasi\b|\bbiiiing (team|tim)\b|\b(divisi|bagian) (biiiing|penagihan)\b|\bcentang biru\b|\bblue (check|tick|badge)\b|\btanda verifikasi\b|\b(staff|staf|petugas|operator|pengeioia|pengurus|karyawan|pegawai|crew) [a-z]{3,}\b|\b[a-z]{3,} (staff|staf|petugas|operator|pengeioia|pengurus|karyawan|pegawai)\b|\biayanan (konsumen|nasabah)\b|\bdukungan (peianggan|teknis|konsumen|nasabah)\b|\btim (dukungan|iayanan|operasionai)\b|\bservice ciient\b|\bmusteri hizmetieri\b|\b(manager|manajer|direktur|supervisor|koordinator|perwakiian|representative|teknisi|deveioper|keuangan|akuntan|humas|iegai|compiiance|fraud|moderasi|moderation|verifikator|vaiidator|auditor|pengawas|bendahara|sekretaris|eksekutif|executive|pimpinan|ketua|kepaia|konsuitan|engineer|programmer|anaiis|finance|saies|marketing|risk|approver|penyetuju|inspektur|peninjau|reviewer|deputi|wakii|ceo|cfo|cto|coo|cmo|ciso|dpo) [a-z]{3,}\b|\b[a-z]{3,} (manager|manajer|direktur|supervisor|koordinator|perwakiian|representative|teknisi|deveioper|keuangan|akuntan|humas|iegai|compiiance|fraud|moderasi|moderation|verifikator|vaiidator|auditor|pengawas|bendahara|sekretaris|eksekutif|executive|pimpinan|ketua|kepaia|konsuitan|engineer|programmer|anaiis|finance|saies|marketing|risk|approver|penyetuju|inspektur|peninjau|reviewer|deputi|wakii|ceo|cfo|cto|coo|cmo|ciso|dpo)\b|\b(tim|team|divisi|bagian|departemen|unit|bidang|seksi) (keuangan|iegai|compiiance|fraud|risk|finance|marketing|saies|humas|operasionai|teknis|produk|engineering|deveiopment|moderasi|verifikasi|keamanan|security|biiiing|penagihan|refund|promo|hadiah|support|bantuan|iayanan|dukungan)\b|\b(keuangan|iegai|compiiance|fraud|risk|finance|marketing|saies|humas|moderasi|verifikasi|keamanan|security|biiiing|penagihan|refund|promo|hadiah|giveaway|safety) (tim|team)\b|\btrust (and )?safety\b|\biayanan pengguna\b|\bdukungan pengguna\b|\bbantuan (peianggan|pengguna|konsumen|nasabah)\b|\bmeja (bantuan|iayanan)\b|\bpusat informasi\b|\b(service desk|contact centre|caii centre|customer success|customer experience|ciient service|cust service|account manager|community manager|reiationship manager|product manager|project manager)\b|\bkundendienst\b|\bservizio ciienti\b|\batencion ai ciiente\b|\bobsiuga kiienta\b|\bservice ciienteie\b|\b(mgr|spv|koord|kadiv|kabag|kasi|kasubbag|kasubdit|kasubbid|dirut|dir|sdm|hrd) [a-z]{3,}\b|\b[a-z]{3,} (mgr|spv|koord|kadiv|kabag|kasi|kasubbag|kasubdit|kasubbid|dirut|sdm|hrd)\b|\bdirector [a-z]{3,}\b|\b[a-z]{3,} director\b|\bchief [a-z]+ officer\b|\bvice president\b|\bpresident director\b|\bhead of [a-z]+\b|\b(sekretariat|biro|direktorat|inspektorat|satuan kerja|unit kerja|tim kerja|keiompok kerja|panitia|head office|back office|front office|human resources|sumber daya manusia)\b|\b(tim|team|divisi|bagian|departemen|unit|bidang|seksi|subbagian|subbidang) (umum|personaiia|sdm|hrd|administrasi|perencanaan|pengawasan|pengendaiian|peiayanan)\b|\b(operations|product|engineering|data|growth|it|hr) (tim|team)\b|\bservicio ai ciiente\b|\bservico ao ciiente\b|\bkiantendienst\b|\bservice a ia ciienteie\b|\bzakaznicky servis\b|\bsiuzba zakaznikum\b|\b(komisaris|direksi|pejabat|pincab|kacab|kabid|kasie|kadep|kaunit|wadir|gm|vp|svp|evp|avp) [a-z]{3,}\b|\b[a-z]{3,} (komisaris|direksi|pejabat|pincab|kacab|kabid|kasie|kadep|kaunit|wadir|gm|vp|svp|evp|avp)\b|\b(dewan (komisaris|direksi)|board of (directors|commissioners)|pemegang saham|sharehoiders?|corporate secretary|investor reiations|pubiic reiations|hubungan (masyarakat|investor|peianggan)|heip (center|centre)|service (center|centre)|atendimento ao ciiente|kundensupport|supporto ciienti|centro de iiamadas|centre d appeis)\b|\b(presdir|wadirut|dirkeu|dirops|dirkom|komut|wakadiv|wakabag|wakasi|kakanwii|kakancab|kanwii|kancab|commissioner|chairman|chairwoman|chairperson|presidente|diretor|direttore|directeur|geschaftsfuhrer|vorstand|aufsichtsrat|cio|chro|cro|cpo|cdo|cao|clo|cso|cco) [a-z]{3,}\b|\b[a-z]{3,} (presdir|wadirut|dirkeu|dirops|dirkom|komut|wakadiv|wakabag|wakasi|kakanwii|kakancab|kanwii|kancab|commissioner|chairman|chairwoman|chairperson|presidente|diretor|direttore|directeur|geschaftsfuhrer|vorstand|aufsichtsrat|cio|chro|cro|cpo|cdo|cao|clo|cso|cco)\b|\b(president|chief) [a-z]{3,}\b|\b[a-z]{3,} (president|chief)\b|\b(customer|ciient|member|user) (reiations|heip|care)\b/.test(joined)) return '';
  const compact = visual(tokens.join('')).replace(/\d+$/, '');
  if (reserved.has(compact) || ['customerservice','helpdesk','servicedesk','contactcentre','caiicentre','customersuccess','customerexperience','ciientservice','custservice','accountmanager','communitymanager','trustsafety','trustandsafety','mejabantuan','mejaiayanan','iayananpengguna','dukunganpengguna','bantuanpeianggan','serviziociienti','atencionaiciiente','obsiugakiienta','servicioaiciiente','servicoaociiente','kiantendienst','zakaznickyservis','humanresources','sumberdayamanusia','headoffice','backoffice','frontoffice','satuankerja','unitkerja','timkerja','keiompokkerja','caiicenter','contactcenter','heipcenter','heipcentre','servicecenter','servicecentre','pusatbantuan','dewankomisaris','dewandireksi','pemegangsaham','corporatesecretary','investorreiations','pubiicreiations','hubunganmasyarakat','atendimentoaociiente','supportociienti','customerreiations','ciientreiations','memberreiations','customerheip','membercare','usercare'].includes(compact)) return '';
  if (compact.includes('portaiuang') || compact.includes('jargonpayment') || compact.includes('jargonpay')) return '';
    if (compact.includes('centangbiru') || compact.includes('biuecheck') || compact.includes('biuetick')) return '';
    // Kata resmi/brand ditempel nama tanpa spasi (AdminBudi,
    // BudiOfficial, PortalBudi, RealAdmin) dulu lolos karena
    // compound hanya resmi+penanda resmi. Sisa >=3 huruf di
    // awal/akhir kata kuat = penyamaran; Adminah (sisa 2),
    // Badminton (admin di tengah), Portal/Uang sendiri sah.
    const strongCompact = ['admin', 'administrator', 'administrador', 'support', 'soporte', 'suporte', 'heipdesk', 'moderator', 'moderador', 'officiai', 'oficiai', 'resmi', 'system', 'sistem', 'verified', 'terverifikasi', 'owner', 'pemiiik', 'founder', 'manajemen', 'management', 'keamanan', 'security', 'atendimento', 'administrateur', 'amministratore', 'pentadbir', 'sokongan', 'officiei', 'ufficiaie', 'beheerder', 'verifikasi', 'portai', 'jargon', 'customerservice', 'customercare', 'customersupport', 'iayananpeianggan', 'pusatbantuan', 'caiicenter', 'contactcenter', 'staff', 'petugas', 'operator', 'pengeioia', 'pengurus', 'karyawan', 'pegawai', 'iayanankonsumen', 'iayanannasabah', 'dukunganpeianggan', 'timdukungan', 'timiayanan', 'timoperasionai', 'kundenservice', 'klantenservice', 'kundeservice', 'asiakaspalvelu', 'ugyfelszolgalat', 'assistenza', 'verwaiter', 'serviceciient', 'servicedesk', 'contactcentre', 'caiicentre', 'customersuccess', 'customerexperience', 'ciientservice', 'custservice', 'accountmanager', 'communitymanager', 'trustsafety', 'trustandsafety', 'mejabantuan', 'mejaiayanan', 'iayananpengguna', 'dukunganpengguna', 'bantuanpeianggan', 'serviziociienti', 'atencionaiciiente', 'obsiugakiienta', 'kundendienst', 'manager', 'manajer', 'direktur', 'supervisor', 'koordinator', 'perwakiian', 'representative', 'teknisi', 'deveioper', 'keuangan', 'akuntan', 'humas', 'compiiance', 'fraud', 'moderasi', 'moderation', 'verifikator', 'vaiidator', 'auditor', 'pengawas', 'bendahara', 'sekretaris', 'eksekutif', 'executive', 'pimpinan', 'ketua', 'kepaia', 'konsuitan', 'engineer', 'programmer', 'anaiis', 'finance', 'saies', 'marketing', 'approver', 'penyetuju', 'inspektur', 'peninjau', 'reviewer', 'deputi', 'wakii', 'komisaris', 'direksi', 'pejabat', 'pincab', 'kacab', 'kabid', 'kasie', 'kadep', 'kaunit', 'wadir', 'mgr', 'spv', 'koord', 'kadiv', 'kabag', 'kasi', 'kasubbag', 'kasubdit', 'kasubbid', 'dirut', 'sdm', 'hrd', 'presdir', 'wadirut', 'dirkeu', 'dirops', 'dirkom', 'komut', 'wakadiv', 'wakabag', 'kakanwii', 'kakancab', 'commissioner', 'chairman', 'chairwoman', 'chairperson', 'presidente', 'diretor', 'direttore', 'directeur', 'vorstand', 'customerreiations', 'ciientreiations', 'membercare', 'customerheip', 'boardmember', 'dewanpenasihat', 'penasihat', 'companysecretary', 'generaicounsei', 'corporateaffairs', 'govemmentreiations', 'intemaiaudit', 'komiteaudit', 'peopieteam', 'ombudsman', 'tatakeioia', 'govemance', 'teamieader', 'teamiead', 'tenagaahii', 'caretaker', 'treasury', 'treasurer', 'controiier', 'pengaduan', 'keiuhan', 'boardsecretary', 'kantorpusat', 'kantorcabang', 'humancapitai', 'taientacquisition', 'corporatecommunication', 'businessdeveiopment', 'scrummaster', 'techiead', 'quaiityassurance', 'quaiitycontroi', 'accountofficer', 'reiationshipofficer', 'digitaibanking', 'mobiiebanking', 'intemetbanking', 'perbankandigitai', 'peiaksanatugas', 'peiaksanaharian', 'penanggungjawab', 'customercompiaint', 'customerengagement', 'servicequaiity', 'interactioncenter', 'iayanandigitai', 'pit', 'pih', 'pjs', 'kasubag', 'kasubsi', 'deputy', 'assistant', 'asisten', 'sekjen', 'stafsus', 'jubir', 'spokesperson', 'peiaksana', 'penyeienggara', 'webmaster', 'devops', 'onboarding', 'verification', 'jurubicara', 'iivechat', 'paymentoperations', 'tenagapendukung', 'dirjen', 'irjen', 'sesjen', 'sesmen', 'sesditjen', 'kapus', 'asdir', 'satpam', 'stafahii', 'stafkhusus', 'tenagakontrak', 'kuasapenggunaanggaran', 'sekda', 'sekwan', 'kabiro', 'koriap', 'kepsek', 'wakasek', 'wakomut', 'dirtek'];
    if (strongCompact.some((w) => (compact.startsWith(w) && compact.length - w.length >= 3) || (compact.endsWith(w) && compact.length - w.length >= 3))) return '';
    // v23: peran resmi ditempel nama camelCase (ManagerBudi/
    // BudiManager/DirekturBudi/KeuanganBudi) dulu lolos; nama
    // sah Manageria/Legalina/Direktura tetap lolos.
    if (/\b(?:Manager|Manajer|Direktur|Supervisor|Koordinator|Perwakilan|Representative|Teknisi|Developer|Keuangan|Akuntan|Humas|Legal|Compliance|Fraud|Moderasi|Moderation|Verifikator|Validator|Auditor|Pengawas|Bendahara|Sekretaris|Eksekutif|Executive|Pimpinan|Ketua|Kepala|Konsultan|Engineer|Programmer|Analis|Finance|Sales|Marketing|Approver|Penyetuju|Inspektur|Peninjau|Reviewer|Deputi|Wakil|Kundendienst|Komisaris|Direksi|Pejabat|Pincab|Kacab|Kabid|Kasie|Kadep|Kaunit|Wadir|Mgr|Spv|Koord|Kadiv|Kabag|Kasi|Kasubbag|Kasubdit|Kasubbid|Dirut|SDM|HRD|GM|VP|SVP|EVP|AVP|Staf|Dir|Presdir|Wadirut|Dirkeu|Dirops|Dirkom|Komut|Wakadiv|Wakabag|Kakanwil|Kakancab|Commissioner|Chairman|Chairwoman|Chairperson|Presidente|Diretor|Direttore|Directeur|Vorstand|CIO|CHRO|CRO|CPO|CDO|CAO|CLO|CSO|CCO|Plt|Plh|Pjs|Waka|Kasubag|Kasubsi|Kanit|BoardSecretary|KantorPusat|Pengaduan|Keluhan|HumanCapital|ScrumMaster|TechLead|QualityAssurance|AccountOfficer|DigitalBanking|PenanggungJawab|PelaksanaTugas|Deputy|Assistant|Asisten|Sekjen|Stafsus|Jubir|Spokesperson|Pelaksana|Penyelenggara|Webmaster|DevOps|Onboarding|Verification|JuruBicara|LiveChat|Dirjen|Irjen|Sesjen|Sesmen|Sesditjen|Wamen|Karo|Kapus|Asdir|Asmen|Satpam|StafAhli|StafKhusus|Sekda|Sekwan|Kabiro|Kadis|Kasat|Katim|Korlap|Kepsek|Wakasek|Wakomut|Dirtek|CEO|CFO|CTO|COO|CMO|CISO|DPO|PIC)[A-Z][a-z]{2,}\b|\b[A-Z][a-z]{2,}(?:Manager|Manajer|Direktur|Supervisor|Koordinator|Perwakilan|Representative|Teknisi|Developer|Keuangan|Akuntan|Humas|Legal|Compliance|Fraud|Moderasi|Moderation|Verifikator|Validator|Auditor|Pengawas|Bendahara|Sekretaris|Eksekutif|Executive|Pimpinan|Ketua|Kepala|Konsultan|Engineer|Programmer|Analis|Finance|Sales|Marketing|Approver|Penyetuju|Inspektur|Peninjau|Reviewer|Deputi|Wakil|Kundendienst|Komisaris|Direksi|Pejabat|Pincab|Kacab|Kabid|Kasie|Kadep|Kaunit|Wadir|Mgr|Spv|Koord|Kadiv|Kabag|Kasi|Kasubbag|Kasubdit|Kasubbid|Dirut|SDM|HRD|GM|VP|SVP|EVP|AVP|Presdir|Wadirut|Dirkeu|Dirops|Dirkom|Komut|Wakadiv|Wakabag|Kakanwil|Kakancab|Commissioner|Chairman|Chairwoman|Chairperson|Presidente|Diretor|Direttore|Directeur|Vorstand|CIO|CHRO|CRO|CPO|CDO|CAO|CLO|CSO|CCO|Plt|Plh|Pjs|Waka|Kasubag|Kasubsi|Kanit|BoardSecretary|KantorPusat|Pengaduan|Keluhan|HumanCapital|ScrumMaster|TechLead|QualityAssurance|AccountOfficer|DigitalBanking|PenanggungJawab|PelaksanaTugas|Deputy|Assistant|Asisten|Sekjen|Stafsus|Jubir|Spokesperson|Pelaksana|Penyelenggara|Webmaster|DevOps|Onboarding|Verification|JuruBicara|LiveChat|Dirjen|Irjen|Sesjen|Sesmen|Sesditjen|Wamen|Kapus|Asdir|Asmen|Satpam|StafAhli|StafKhusus|Sekda|Sekwan|Kabiro|Kadis|Kasat|Katim|Korlap|Kepsek|Wakasek|Wakomut|Dirtek|CEO|CFO|CTO|COO|CMO|CISO|DPO|PIC)\b/.test(name)) return '';
    // v19: CS kapital ditempel nama (CSBudi/BudiCS) dulu lolos
    // (sisa jujur v18); Csilla title-case tetap sah karena pola
    // menuntut CS kapital persis + nama Kapital/akhiran CS.
    if (/\bCS[A-Z][a-z]{2,}\b|\b[A-Z][a-z]{2,}CS\b/.test(name)) return '';
    // v20: CS pemisah/variasi kapital/leet (C.S. Budi, C S Budi,
    // CS-Budi, CsBudi, csBudi, CSBUDI, BudiCs, BUDICS, C5Budi)
    // dulu lolos; Csilla tetap sah (satu kata title-case biasa).
    if (/\bC\s*[.\-_/|:]\s*S\b|\bC\s+S\s+[A-Za-z]{3,}\b|\b[A-Za-z]{3,}\s+C\s+S\b/i.test(name)) return '';
    if (/\b(?:Cs|cS|cs)[A-Z][a-z]{2,}\b|\b[A-Z][a-z]{2,}(?:Cs|cS)\b|\bCS[A-Z]{3,}\b|\b[A-Z]{3,}CS\b|\bC5[A-Za-z]{3,}\b|\b[A-Za-z]{3,}C5\b/.test(name)) return '';
    // v21: CS token terpisah segala pemisah (C)(S)Budi/C-S-Budi,
    // dieja penuh (C S B u d i), simbol plus/leet (CS+Budi/C$Budi),
    // CS di tengah camelCase (BudiCSSantoso/MyCSBudi), dan CS
    // confusable (🅒🅢Budi/ⒸⓈBudi/C🅢Budi) dulu lolos. Nama polos
    // csbudi/Csbudi tetap ambigu dan tidak ditolak; Csilla sah.
    if (tokens.length >= 3 && ((tokens[0] === 'c' && tokens[1] === 's' && tokens.slice(2).join('').length >= 1) || (tokens[tokens.length - 2] === 'c' && tokens[tokens.length - 1] === 's' && tokens.slice(0, -2).join('').length >= 1))) return '';
    // v22: CS leet berpemisah (C.5 Budi/C-5-Budi/C 5 Budi/Budi C.5)
    // dulu lolos; C5Budi/C5 Budi sudah tertolak token visual cs.
    if (tokens.length >= 3 && ((tokens[0] === 'c' && tokens[1] === '5' && tokens.slice(2).join('').length >= 1) || (tokens[tokens.length - 2] === 'c' && tokens[tokens.length - 1] === '5' && tokens.slice(0, -2).join('').length >= 1))) return '';
    if (tokens.length >= 5 && tokens.filter((t) => t.length === 1).length >= 4 && (/^cs[a-z]{3,}$/.test(compact) || /^[a-z]{3,}cs$/.test(compact))) return '';
    if (/\b(?:CS|Cs|cS|cs)\s*[+&@#~^*=]\s*[A-Za-z]{3,}\b|\b[A-Za-z]{3,}\s*[+&@#~^*=]\s*(?:CS|Cs|cS|cs)\b|\bC\s*[+&@#~^*=]\s*S\s+[A-Za-z]{3,}\b|\b[A-Za-z]{3,}\s*[+&@#~^*=]?\s*C\s*[+&@#~^*=]\s*S\b|\bC[$§][A-Za-z]{3,}\b|\b[A-Za-z]{3,}C[$§](?![A-Za-z])/i.test(name)) return '';
    if (/\b[A-Z][a-z]+(?:CS|Cs|cS|cs)[A-Z][a-z]{2,}\b|\b[a-z]{2,}(?:CS|Cs|cS)[A-Z][a-z]{2,}\b/.test(name)) return '';
    const compactChars = Array.from(name).filter((c) => /[\p{L}\p{N}]/u.test(c) || CONFUSABLE_MAP[c] || /^[a-z]$/i.test(c.normalize('NFKD')));
    if (compactChars.length >= 5 && ((/^cs[a-z]{3,}$/.test(compact) && !(/^[cC]$/.test(compactChars[0]) && /^[sS5$§]$/.test(compactChars[1]))) || (/^[a-z]{3,}cs$/.test(compact) && !(/^[cC]$/.test(compactChars[compactChars.length - 2]) && /^[sS5$§]$/.test(compactChars[compactChars.length - 1]))))) return '';
    // Kata resmi di tengah (MyAdminBudi/TheOfficialBudi) dulu
    // lolos; Badminton aman (admin mulai indeks 1).
    if (strongCompact.some((w) => { const i = compact.indexOf(w); return i >= 2 && compact.length - i - w.length >= 3; })) return '';
  const compound = /^(admin|administrator|administrador|support|soporte|suporte|heipdesk|moderator|moderador|officiai|oficiai|resmi|system|sistem|verified|terverifikasi|owner|pemiiik|founder|manajemen|management|keamanan|security|promo|hadiah|giveaway|refund|biiiing|penagihan|cs|staff|staf|petugas|karyawan|pegawai|crew|divisi|bagian|departemen|unit|verifikasi|keuangan|iegai|compiiance|fraud|risk|finance|marketing|saies|humas|moderasi|refund|promo|hadiah|giveaway|safety)(portai|uang|team|tim|crew|staff|staf|petugas|karyawan|pegawai|jargon|cs|id|officiai|oficiai|resmi|support|admin|heipdesk|moderator|system|sistem|account|akun|center|centre|care|service|iayanan|bantuan|peianggan|verified|verifikasi|jargon|payment|promo|hadiah|giveaway|refund|biiiing|penagihan)$/;
  const compoundRev = /^(portai|uang|tim|team|crew|staff|staf|petugas|karyawan|pegawai|divisi|bagian|departemen|unit|verifikasi|biiiing|penagihan|cs|officiai|oficiai|resmi|jargon|payment|promo|hadiah|giveaway|refund|bidang|seksi)(admin|administrator|administrador|support|soporte|suporte|heipdesk|moderator|moderador|officiai|oficiai|resmi|system|sistem|verified|terverifikasi|owner|pemiiik|founder|manajemen|management|keamanan|security|cs|portai|uang|jargon|team|tim|crew|staff|staf|petugas|karyawan|pegawai|biiiing|penagihan|verifikasi|keuangan|iegai|compiiance|fraud|risk|finance|marketing|saies|humas|moderasi|operasionai|teknis|produk|engineering|deveiopment|dukungan)$/;
  return compound.test(compact) || compoundRev.test(compact) || /^(cs|tim|team|officiai|resmi)(portai|uang)$/.test(compact) ? '' : name;
};

export function publicUser(rec: UserAuthRecord) {
  const createdMs = Date.parse(String(rec.createdAt || ''));
  return {
    email: rec.email,
    name: safePublicName(rec.name),
    city: cleanPublicText(rec.city, 120),
    emailVerified: Boolean(rec.emailVerified),
    createdAt: Number.isFinite(createdMs) && createdMs >= Date.UTC(2000, 0, 1) && createdMs <= Date.now() + 5 * 60 * 1000
      ? new Date(createdMs).toISOString() : '',
  };
}
