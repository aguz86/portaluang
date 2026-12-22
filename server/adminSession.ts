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
const LEGACY_REVOKED_BEFORE_KEY = 'admin_session_legacy_revoked_before';

type Pool = { query: (sql: string, params?: any[]) => Promise<any> };

let cachedSecret = '';
let cachedSecretAt = 0;
const SECRET_CACHE_TTL_MS = 5 * 60_000;
let secretPromise: Promise<string> | null = null;
let legacyRevokedBeforeCache: { at: number; before: number } | null = null;

const readState = async (pool: Pool, id: string): Promise<any> => {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [id]);
  let data = Array.isArray(r?.rows) && r.rows.length > 0 ? r.rows[0]?.data : null;
  // jsonb string polos / double-encoded jalur lama: parse berulang
  // maks 2x, selain itu null (jangan crash / jangan anggap sah).
  for (let i = 0; i < 2 && typeof data === 'string'; i += 1) {
    try { data = JSON.parse(data); } catch { data = null; break; }
  }
  return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
};

// Salin-tempel fullwidth/zero-width pada email admin: bentuk kanonis
// sama saat tanda tangan dan verifikasi, alamat rusak tetap ditolak.
const cleanAdminEmail = (raw: unknown): string =>
  String(raw || '').normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').trim().toLowerCase();

export const resolveAdminSessionSecret = async (
  pool: Pool,
  envSecret = (process.env.ADMIN_SESSION_SECRET || '').trim(),
): Promise<string> => {
  if (envSecret) {
    // Env pendek (<32) jangan dipakai mentah sebagai kunci HMAC lemah:
    // turunkan deterministik jadi 64 hex. Env >=32 dipakai apa adanya
    // (token lama tetap sah). Mengganti env tetap mengganti kunci.
    return envSecret.length >= 32
      ? envSecret
      : crypto.createHash('sha256').update(`admin-session-env:${envSecret}`).digest('hex');
  }
  // Cache 5 menit: rotasi secret di DB terasa di semua instance tanpa
  // query tiap request; refresh gagal (DB hiccup) tetap pakai cache
  // lama agar sesi sah tidak 503.
  if (cachedSecret && Date.now() - cachedSecretAt < SECRET_CACHE_TTL_MS) return cachedSecret;
  if (!secretPromise) {
    secretPromise = (async () => {
      const existing = await readState(pool, SECRET_KEY);
      const stored = typeof existing?.secret === 'string' ? existing.secret.trim() : '';
      if (stored.length >= 32) {
        cachedSecret = stored;
        cachedSecretAt = Date.now();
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
         WHERE length(trim(coalesce(app_state.data->>'secret', ''))) < 32`,
        [SECRET_KEY, JSON.stringify({ secret: fresh, createdAt: new Date().toISOString() })],
      );
      const after = await readState(pool, SECRET_KEY);
      const winner = typeof after?.secret === 'string' ? after.secret.trim() : '';
      if (winner.length < 32) {
        // Jangan cache kunci yang tidak terbukti tersimpan: sesi yang
        // diterbitkan dengannya pasti mati saat restart berikutnya.
        throw new Error('admin_session_secret tidak tersimpan persisten');
      }
      cachedSecret = winner;
      cachedSecretAt = Date.now();
      return cachedSecret;
    })().catch((err) => {
      secretPromise = null;
      if (cachedSecret) {
        // Refresh gagal: pakai cache lama, tapi jangan query DB lagi
        // di SETIAP request selama DB down — coba refresh lagi 30 dtk.
        cachedSecretAt = Date.now() - SECRET_CACHE_TTL_MS + 30_000;
        return cachedSecret;
      }
      throw err;
    }).finally(() => { secretPromise = null; });
  }
  return secretPromise;
};

// Hanya untuk uji unit: lupakan cache proses (simulasi restart).
export const __resetAdminSessionCacheForTest = () => {
  cachedSecret = '';
  cachedSecretAt = 0;
  secretPromise = null;
  revocationCache = null;
  revocationGeneration = 0;
  recentRevocations = [];
  legacyRevokedBeforeCache = null;
};

export interface AdminSessionPayload {
  email: string;
  exp: number;
  iat: number;
  jti: string;
}

// TTL selalu waras: NaN/negatif dari pengaturan korup tidak boleh
// menerbitkan token yang langsung mati / cookie Max-Age=NaN.
export const clampAdminTtlMs = (ttlMs: number): number =>
  Number.isFinite(ttlMs) ? Math.min(24 * 60 * 60_000, Math.max(60_000, Math.floor(ttlMs))) : 60 * 60_000;

export const signAdminToken = (secret: string, email: string, ttlMs: number): { token: string; expiresAt: string; jti: string } => {
  const exp = Date.now() + clampAdminTtlMs(ttlMs);
  const jti = crypto.randomBytes(16).toString('hex');
  const payload = Buffer.from(
    JSON.stringify({ scope: 'admin', email: cleanAdminEmail(email).slice(0, 254), iat: Date.now(), exp, twoFactor: true, jti }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`admin-session:${payload}`).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt: new Date(exp).toISOString(), jti };
};

export const verifyAdminTokenWithSecret = (secret: string, raw: string): AdminSessionPayload | null => {
  const token = String(raw || '').trim();
  if (!token || token.length > 4096) return null; // token sah < 1KB
  const parts = token.split('.');
  if (parts.length !== 2 || !secret) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(`admin-session:${payload}`).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (d.scope !== 'admin' || d.twoFactor !== true || !Number.isFinite(d.exp) || Date.now() > d.exp) return null;
    const email = cleanAdminEmail(d.email);
    if (!email || email.length > 254 || !/^[^@\s]+@[^@\s]+$/.test(email)) return null;
    // iat wajib dan umur token dibatasi 25 jam (pengaturan sesi maks
    // 24 jam): token bertanda tangan sah tapi berumur absurd (mis.
    // diterbitkan konfigurasi lama yang salah) tidak hidup selamanya.
    if (!Number.isFinite(d.iat) || d.iat > Date.now() + 5 * 60_000) return null;
    if (d.exp <= d.iat || d.exp - d.iat > 25 * 60 * 60_000) return null;
    if (d.jti !== undefined && !/^[0-9a-f]{16,64}$/i.test(String(d.jti))) return null;
    // Token lama tanpa jti (sebelum patch ini) tetap diterima sampai
    // kedaluwarsa alaminya; token baru selalu ber-jti dan bisa dicabut.
    return { email, exp: d.exp, iat: d.iat, jti: String(d.jti || '').toLowerCase() };
  } catch {
    return null;
  }
};

interface Revocation { jti: string; exp: number }
let revocationCache: { at: number; items: Revocation[] } | null = null;
let revocationGeneration = 0; // naik tiap revoke: load lama tak menimpa cache baru
let recentRevocations: Revocation[] = []; // revoke proses ini, digabung ke hasil load basi

const loadRevocations = async (pool: Pool, force = false): Promise<Revocation[]> => {
  if (!force && revocationCache && Date.now() - revocationCache.at < 15_000) {
    return revocationCache.items;
  }
  const generationAtStart = revocationGeneration;
  let data: any;
  try {
    data = await readState(pool, REVOCATIONS_KEY);
  } catch (err) {
    // DB hiccup sesaat: pakai cache revocation terakhir yang diketahui
    // daripada 503 untuk semua sesi sah; tanpa cache sama sekali,
    // lempar agar middleware membalas 503 retryable (fail-closed).
    // Throttle: jangan query DB di setiap request selama DB down.
    if (revocationCache) {
      revocationCache = { at: Date.now() - 10_000, items: revocationCache.items };
      return revocationCache.items;
    }
    throw err;
  }
  const now = Date.now();
  const seen = new Set<string>();
  const maxExp = now + 26 * 60 * 60_000; // token maks hidup 25 jam
  const items: Revocation[] = (Array.isArray(data?.items) ? data.items : [])
    .filter((i: any) => typeof i?.jti === 'string' && i.jti.trim()
      && (typeof i.exp === 'number' || (typeof i.exp === 'string' && /^\d+(\.\d+)?$/.test(i.exp.trim())))
      && Number.isFinite(Number(i.exp)) && Number(i.exp) > now && Number(i.exp) <= maxExp)
    .map((i: any) => ({ jti: String(i.jti).trim().toLowerCase(), exp: Number(i.exp) }))
    .sort((x: Revocation, y: Revocation) => y.exp - x.exp)
    .filter((i: Revocation) => (seen.has(i.jti) ? false : (seen.add(i.jti), true)))
    .slice(0, 5000);
  // Load yang mulai sebelum revoke tidak boleh menghilangkan
  // pencabutan itu (token tercabut hidup lagi 15 dtk): gabung revoke
  // proses ini yang belum tentu ada di snapshot DB yang dibaca.
  recentRevocations = recentRevocations.filter((i) => i.exp > now);
  const merged = [...items];
  for (const r of recentRevocations) {
    if (!merged.some((i) => i.jti === r.jti)) merged.push(r);
  }
  if (generationAtStart === revocationGeneration || !revocationCache) {
    revocationCache = { at: now, items: merged };
    return merged;
  }
  return revocationCache.items;
};

// Token lama tanpa jti tetap bisa dicabut saat logout: identitas
// pencabutannya hash token itu sendiri (token mentah tidak disimpan).
export const adminTokenRevocationId = (jti: string, rawToken = ''): string =>
  String(jti || '').trim().toLowerCase()
  || (String(rawToken || '').trim() ? `tok:${crypto.createHash('sha256').update(String(rawToken).trim()).digest('hex')}` : '');

export const isAdminTokenRevoked = async (pool: Pool, jti: string, rawToken = ''): Promise<boolean> => {
  const id = adminTokenRevocationId(jti, rawToken);
  if (!id) return false;
  const items = await loadRevocations(pool);
  return items.some((i) => i.jti === id);
};

export const revokeAdminToken = async (pool: Pool, jti: string, exp: number, rawToken = ''): Promise<void> => {
  const id = adminTokenRevocationId(jti, rawToken);
  if (!id) return;
  const safeExp = Number.isFinite(exp) && exp > Date.now() ? Math.min(Math.floor(exp), Date.now() + 25 * 60 * 60_000) : Date.now() + 25 * 60 * 60_000;
  // Append atomik di SQL (bukan read-modify-write): dua logout/dua
  // instance bersamaan tidak saling menimpa pencabutan. Sekalian buang
  // yang kedaluwarsa dan cap 5000 exp terbaru.
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at)
     VALUES ($1, jsonb_build_object('items', jsonb_build_array(jsonb_build_object('jti', $2::text, 'exp', $3::bigint))), NOW())
     ON CONFLICT (id) DO UPDATE SET data = jsonb_build_object('items', (
       SELECT coalesce(jsonb_agg(elem ORDER BY (elem->>'exp')::numeric DESC), '[]'::jsonb)
       FROM (
         SELECT elem FROM (
           SELECT elem FROM jsonb_array_elements(
             CASE WHEN jsonb_typeof(app_state.data->'items') = 'array'
                  THEN app_state.data->'items' ELSE '[]'::jsonb END) AS elem
           WHERE jsonb_typeof(elem) = 'object'
             AND coalesce(elem->>'jti', '') <> '' AND elem->>'jti' <> $2
             AND coalesce(elem->>'exp', '') ~ '^[0-9]+(\.[0-9]+)?$'
             AND (elem->>'exp')::numeric > $4 AND (elem->>'exp')::numeric <= $4 + 93600000
           UNION ALL
           SELECT jsonb_build_object('jti', $2::text, 'exp', $3::bigint)
         ) merged
         ORDER BY (elem->>'exp')::numeric DESC
         LIMIT 5000
       ) capped
     )), updated_at = NOW()`,
    [REVOCATIONS_KEY, id, safeExp, Date.now()],
  );
  revocationGeneration += 1;
  recentRevocations = [...recentRevocations.filter((i) => i.jti !== id && i.exp > Date.now()), { jti: id, exp: safeExp }].slice(-5000);
  if (revocationCache) {
    const now = Date.now();
    revocationCache = {
      at: now,
      items: [...revocationCache.items.filter((i) => i.jti !== id && i.exp > now), { jti: id, exp: safeExp }]
        .sort((x, y) => y.exp - x.exp).slice(0, 5000),
    };
  }
};

// Token legacy tanpa jti: hash-revocation hanya mencabut token persis
// itu. Logout legacy juga memasang cutoff persisten agar SEMUA token
// tanpa jti terbitan sebelum cutoff mati (salinan lain di tab/perangkat
// lama tidak hidup lagi). Token baru ber-jti tidak terpengaruh.
export const revokeLegacyAdminTokens = async (pool: Pool, before = Date.now()): Promise<void> => {
  const safeBefore = Number.isFinite(before) && before > 0 ? Math.floor(before) : Date.now();
  // Cutoff hanya boleh maju, tidak mundur (logout lama tidak membuka lagi).
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = jsonb_build_object('before',
       GREATEST(CASE WHEN coalesce(app_state.data->>'before', '') ~ '^[0-9]+$' THEN (app_state.data->>'before')::bigint ELSE 0 END, $3::bigint)), updated_at = NOW()`,
    [LEGACY_REVOKED_BEFORE_KEY, JSON.stringify({ before: safeBefore }), safeBefore],
  );
  const prev = legacyRevokedBeforeCache?.before || 0;
  legacyRevokedBeforeCache = { at: Date.now(), before: Math.max(prev, safeBefore) };
};

export const isLegacyAdminTokenRevoked = async (pool: Pool, iat: number): Promise<boolean> => {
  if (!legacyRevokedBeforeCache || Date.now() - legacyRevokedBeforeCache.at >= 15_000) {
    try {
      const data = await readState(pool, LEGACY_REVOKED_BEFORE_KEY);
      const rawBefore = data?.before;
      const before = typeof rawBefore === 'number' || (typeof rawBefore === 'string' && /^\d+$/.test(rawBefore.trim()))
        ? Number(rawBefore) : 0;
      legacyRevokedBeforeCache = {
        at: Date.now(),
        before: Number.isFinite(before) && before > 0 ? Math.min(before, Date.now() + 5 * 60_000) : 0,
      };
    } catch (err) {
      // DB hiccup: pakai cache terakhir; tanpa cache lempar (503
      // fail-closed di middleware), jangan anggap legacy sah.
      if (!legacyRevokedBeforeCache) throw err;
      legacyRevokedBeforeCache = { at: Date.now() - 10_000, before: legacyRevokedBeforeCache.before };
    }
  }
  return legacyRevokedBeforeCache.before > 0 && Number(iat || 0) < legacyRevokedBeforeCache.before;
};

export const adminSessionCookieHeader = (token: string, ttlMs: number): string =>
  `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.floor(clampAdminTtlMs(ttlMs) / 1000)}`;

export const clearAdminSessionCookieHeader = (): string =>
  `${ADMIN_SESSION_COOKIE}=; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

// Cookie duplikat bisa tertinggal di Path=/ (versi lama): hapus dua-duanya.
export const clearAdminSessionCookieHeaders = (): string[] => [
  clearAdminSessionCookieHeader(),
  `${ADMIN_SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
];

// Hanya skema Bearer yang jadi kandidat token; header Authorization
// skema lain / spasi berlebih tidak boleh menutupi cookie segar.
export const parseAdminBearerToken = (authorization: string | undefined): string => {
  const m = String(authorization || '').trim().match(/^Bearer\s+(\S+)$/i);
  return m ? m[1] : '';
};

export const adminTokenCandidates = (
  authorization: string | undefined,
  cookieHeader: string | undefined,
): string[] => Array.from(new Set([
  parseAdminBearerToken(authorization),
  ...readAdminSessionCookies(cookieHeader),
].filter((t) => t && t.length <= 4096))).slice(0, 8); // cap: cookie duplikat massal tidak memaksa verifikasi tanpa batas

// Semua nilai cookie sesi (nama sama bisa duplikat dari Path lama /
// versi lama): yang basi tidak boleh menutupi yang segar — pemanggil
// mencoba semuanya, yang sah yang menang.
export const readAdminSessionCookies = (cookieHeader: string | undefined): string[] => {
  const out: string[] = [];
  for (const part of String(cookieHeader || '').slice(0, 65536).split(';')) {
    if (out.length >= 32) break; // cookie duplikat massal tidak memaksa scan tanpa batas
    const [name, ...rest] = part.trim().split('=');
    if (name.trim() === ADMIN_SESSION_COOKIE && rest.length > 0) {
      const raw = rest.join('=').trim().replace(/^"(.*)"$/, '$1');
      try { out.push(decodeURIComponent(raw)); } catch { out.push(raw); }
    }
  }
  return Array.from(new Set(out.filter(Boolean)));
};

export const readAdminSessionCookie = (cookieHeader: string | undefined): string =>
  readAdminSessionCookies(cookieHeader)[0] || '';

// Whitelist yang isinya hanya IP privat/loopback (alamat proxy ingress
// yang pernah tercatat) tidak akan pernah cocok dengan IP publik Sam
// dan hanya mengunci pemiliknya. Aturan seperti itu diabaikan dengan
// peringatan log; aturan publik/CIDR publik tetap ditegakkan penuh.
const stripFormatChars = (raw: string): string =>
  raw.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '');

// Uraikan IPv6 (termasuk embedded IPv4 dan mapped heksadesimal) jadi
// 8 grup 16-bit; bentuk rusak -> null. Tanpa ini loopback bentuk
// panjang 0:0:...:1, ::ffff:7f00:1, fe90::/fea0:: (fe80::/10) tidak
// dikenali privat dan whitelist privat-saja mengunci pemilik.
const parseIpv6Groups = (addr: string): number[] | null => {
  let a = addr.toLowerCase().split('%')[0];
  const v4 = a.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) {
    const oct = v4[2].split('.').map(Number);
    if (oct.some((o) => o > 255)) return null;
    a = `${v4[1]}${((oct[0] << 8) | oct[1]).toString(16)}:${((oct[2] << 8) | oct[3]).toString(16)}`;
  }
  const halves = a.split('::');
  if (halves.length > 2) return null;
  const side = (t: string): number[] | null => {
    if (!t) return [];
    const parts = t.split(':');
    if (parts.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
    return parts.map((g) => parseInt(g, 16));
  };
  const left = side(halves[0]);
  const right = halves.length === 2 ? side(halves[1]) : [];
  if (!left || !right) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  if (left.length + right.length > 7) return null;
  return [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
};

const isPrivateV4Octets = (oct: number[]): boolean => {
  const [a, b] = oct;
  return a === 0 || a === 10 || a === 127
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254);
};

export const isPrivateOrLoopbackRule = (rule: string): boolean => {
  const addr = stripFormatChars(String(rule || '')).trim().toLowerCase().split('/')[0]
    .replace(/^\[(.*)\]$/, '$1').split('%')[0];
  if (addr === 'localhost') return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(addr)) {
    const oct = addr.split('.').map(Number); // 010.0.0.1 = 10.0.0.1 desimal
    return oct.every((o) => o <= 255) && isPrivateV4Octets(oct);
  }
  const g = parseIpv6Groups(addr);
  if (!g) return false;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1 bentuk apa pun
  // IPv4-mapped ::ffff:a.b.c.d / ::ffff:7f00:1
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
    return isPrivateV4Octets([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]);
  }
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  return false;
};

const isValidWhitelistRuleShape = (rule: string): boolean => {
  // Bentuk IP/CIDR saja. Hostname/prefix rusak dibuang: aturan seperti
  // itu tidak akan pernah cocok IP dan hanya mengunci pemilik.
  // Prefix /0 (mis. 203.0.113.5/0) cocok SEMUA IP = allow-all tersamar
  // di samping aturan spesifik; buang juga.
  const m = rule.match(/^(.+?)(?:\/(\d+))?$/);
  if (!m) return false;
  const addr = m[1].replace(/^\[(.*)\]$/, '$1').split('%')[0];
  const isV4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(addr) && addr.split('.').every((o) => Number(o) <= 255);
  const isV6 = !isV4 && parseIpv6Groups(addr) !== null;
  if (!isV4 && !isV6) return false;
  if (m[2] !== undefined) {
    const prefix = Number(m[2]);
    if (prefix <= 0 || prefix > (isV4 ? 32 : 128)) return false;
  }
  return true;
};

export const effectiveWhitelistRules = (rules: string[]): { rules: string[]; ignoredPrivateOnly: boolean } => {
  // Aturan kosong/spasi/'*' bukan aturan pembatas: jangan sampai
  // aturan spasi saja mengunci pemilik (tidak akan pernah cocok IP).
  // Salin-tempel fullwidth/zero-width dinormalisasi agar aturan sah
  // benar ditegakkan (bukan dibuang diam-diam jadi allow-all), dan
  // kurung [::1] dilepas agar matcher menerima bentuk kanonis.
  const clean = Array.from(new Set(
    (Array.isArray(rules) ? rules : [])
      .map((r) => stripFormatChars(String(r || '')).trim().toLowerCase().replace(/%[^/]*/, '')
        .replace(/^\[(.+)\](\/\d+)?$/, '$1$2'))
      .filter((r) => r && r !== '*' && isValidWhitelistRuleShape(r)),
  ));
  if (clean.length > 0 && clean.every(isPrivateOrLoopbackRule)) {
    return { rules: [], ignoredPrivateOnly: true };
  }
  return { rules: clean, ignoredPrivateOnly: false };
};
