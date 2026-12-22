import crypto from 'crypto';

// Firewall login Portal Uang (level aplikasi, Rp0).
// Lapisan di atas rate-limit biasa: kunci sementara setelah percobaan gagal
// berulang, jeda bertahap, deteksi bot/scanner, honeypot, dan audit
// percobaan login (tanpa password/PIN/OTP) tersimpan di Supabase app_state.
//
// Aturan batas:
// - admin: 5 gagal/15 menit per IP+email -> kunci 15 menit, berlipat
//   (30, lalu maks 60 menit) bila gagal lagi setelah kunci dibuka.
//   20 gagal/15 menit per IP (semua email) -> kunci IP 30 menit.
// - user (OTP/reset): 5 gagal/15 menit per IP+email -> kunci 5 menit,
//   berlipat maks 30 menit. 30 gagal/15 menit per IP -> kunci IP 15 menit.
// - PIN afiliasi: sama seperti user.
// - Jeda bertahap: mulai gagal ke-3 respons ditahan 1 dtk, ke-4 2 dtk,
//   ke-5+ 4 dtk, agar brute force melambat tanpa mengunci user sah.
// - Login berhasil menghapus hitungan gagal IP+email itu. Kunci tidak
//   pernah permanen; admin bisa membuka kunci manual dari dashboard.
// - Honeypot: field tersembunyi "website" terisi = bot -> ditolak dan
//   dihitung gagal. User-Agent scanner dikenal ditolak di endpoint login.
// Hitungan kunci persisten di Supabase (login_firewall_state) agar restart
// deploy tidak menghapus kunci brute-force; kunci tetap selalu sementara
// dan bisa dibuka admin. Audit juga persisten di Supabase.

export type LoginScope = 'admin' | 'user' | 'affiliate_pin';

const RULES: Record<LoginScope, {
  maxFails: number; windowMs: number; lockMs: number; maxLockMs: number;
  ipMaxFails: number; ipLockMs: number; label: string;
}> = {
  admin: { maxFails: 5, windowMs: 15 * 60e3, lockMs: 15 * 60e3, maxLockMs: 60 * 60e3, ipMaxFails: 20, ipLockMs: 30 * 60e3, label: 'login admin' },
  user: { maxFails: 5, windowMs: 15 * 60e3, lockMs: 5 * 60e3, maxLockMs: 30 * 60e3, ipMaxFails: 30, ipLockMs: 15 * 60e3, label: 'login' },
  affiliate_pin: { maxFails: 5, windowMs: 15 * 60e3, lockMs: 5 * 60e3, maxLockMs: 30 * 60e3, ipMaxFails: 30, ipLockMs: 15 * 60e3, label: 'PIN afiliator' },
};

// Normalisasi identitas bucket: bentuk salin-tempel yang sama (fullwidth,
// zero-width, header "Nama <a@b.co>", mailto:, titik akar FQDN, IP mapped
// ::ffff:1.2.3.4 / berkurung / berzone) dulu jadi bucket berbeda dari
// bentuk polosnya, sehingga kunci pasangan/IP bisa dilewati hanya dengan
// mengganti ejaan dan buka-kunci admin tidak menemukan kuncinya.
const foldText = (value: unknown): string =>
  typeof value === 'string'
    ? value.normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/g, '')
    : '';
const cleanEmailInput = (value: unknown): string => {
  let email = foldText(value).trim();
  const angle = email.match(/^(?:[^<>@]*|"[^"]*")\s*<([^<>]+)>[.,;:!?)]*$/);
  if (angle) email = angle[1].trim();
  if (/^mailto:/i.test(email)) {
    email = email.slice(7).split('?')[0].trim();
    try { email = decodeURIComponent(email); } catch { /* bentuk mentah tetap jadi bucketnya sendiri */ }
  }
  email = email.replace(/^[([{"'«“‹]+/, '').replace(/[,;:!?)\]}"'»”›]+$/, '').trim().toLowerCase();
  if (email.endsWith('.') && !email.endsWith('..')) email = email.slice(0, -1);
  return email.slice(0, 254);
};
const normalizeIp = (value: unknown): string => {
  let ip = foldText(value).trim().toLowerCase();
  const bracket = ip.match(/^\[([^\]]+)\](?::\d{1,5})?$/);
  if (bracket) ip = bracket[1];
  ip = ip.split('%')[0];
  const mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) ip = mapped[1];
  const mappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16); const lo = parseInt(mappedHex[2], 16);
    ip = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) {
    ip = ip.split('.').map((p) => String(Number(p))).join('.');
  }
  return ip.slice(0, 64);
};
const normalizeScope = (value: unknown): LoginScope => {
  const s = foldText(value).trim().toLowerCase().replace(/[\s-]+/g, '_');
  return s === 'admin' || s === 'affiliate_pin' ? s : 'user';
};
// Data app_state double-encoded JSON dulu terbaca string dan kunci/audit
// hilang diam-diam sesudah restart; unwrap maks 2x seperti lane lain.
const parseStoredData = (value: unknown): any => {
  let d: any = value;
  for (let i = 0; i < 2 && typeof d === 'string'; i++) {
    try { d = JSON.parse(d); } catch { return null; }
  }
  return d && typeof d === 'object' ? d : null;
};

type Entry = { fails: number[]; lockedUntil: number; lockCount: number };
const entries = new Map<string, Entry>();
let auditPool: any = null;
const AUDIT_KEY = 'login_firewall_audit';
const AUDIT_MAX = 500;
const STATE_KEY = 'login_firewall_state';
let stateLoadedAt = 0;
let saveQueue: Promise<unknown> = Promise.resolve();

export function initLoginFirewall(pool: any) {
  auditPool = pool;
  void loadState(true).catch(() => {});
}

// Muat hitungan kunci dari Supabase dan gabungkan dengan memori (ambil
// lockedUntil terbesar + gabungan waktu gagal) agar restart/instance lain
// tidak melemahkan kunci. Cache 5 detik agar tidak query tiap percobaan.
async function loadState(force = false): Promise<void> {
  if (!auditPool || (!force && Date.now() - stateLoadedAt < 5000)) return;
  stateLoadedAt = Date.now();
  try {
    const r = await auditPool.query('SELECT data FROM app_state WHERE id = $1', [STATE_KEY]);
    const d = parseStoredData(Array.isArray(r?.rows) ? r.rows[0]?.data : null);
    const saved = d?.entries && typeof d.entries === 'object' && !Array.isArray(d.entries) ? d.entries : {};
    const now = Date.now();
    // Data tersimpan rusak tidak boleh mengunci permanen / meng-crash:
    // lockedUntil Infinity/NaN/boolean sebelumnya lolos Number() (kunci
    // selamanya, melanggar aturan kunci selalu sementara), lockCount NaN
    // membuat durasi kunci berikutnya NaN, dan waktu gagal masa depan
    // ikut terhitung. Ambang/jendela/durasi kunci sah tidak berubah.
    const finiteMs = (v: unknown): number =>
      typeof v === 'number' && Number.isFinite(v) ? v
      : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim())
      : 0;
    let loaded = 0;
    for (const [key, raw] of Object.entries<any>(saved)) {
      if (loaded >= 5000) break;
      if (typeof key !== 'string' || key.length > 320) continue;
      if (!/^(admin|user|affiliate_pin):/.test(key)) continue;
      // Kunci tersimpan ejaan lama (email fullwidth/header, IP mapped)
      // dikanonikkan agar ketemu bucket pemeriksaan yang sekarang.
      const scopePart = key.slice(0, key.indexOf(':'));
      const restPart = key.slice(scopePart.length + 1);
      const canonKey = restPart.startsWith('ip:')
        ? `${scopePart}:ip:${normalizeIp(restPart.slice(3))}`
        : (() => {
            const cut = restPart.lastIndexOf(':');
            return cut < 0 ? key
              : `${scopePart}:${normalizeIp(restPart.slice(0, cut))}:${cleanEmailInput(restPart.slice(cut + 1))}`;
          })();
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      // Kunci sah terpanjang 60 menit (admin); lebih dari itu data rusak.
      const lockedUntil = raw.lockedUntil === Infinity
        ? now + 60 * 60e3
        : Math.min(finiteMs(raw.lockedUntil), now + 60 * 60e3);
      const fails = Array.isArray(raw.fails)
        ? raw.fails.map(finiteMs).filter((t: number) => t > 0 && t <= now && now - t < 60 * 60e3)
        : [];
      if (lockedUntil <= now && !fails.length) continue;
      loaded++;
      const cur = get(canonKey);
      cur.lockedUntil = Math.max(cur.lockedUntil, lockedUntil);
      cur.lockCount = Math.max(cur.lockCount, Math.min(20, Math.floor(finiteMs(raw.lockCount))));
      cur.fails = [...new Set([...cur.fails, ...fails])].sort((a, b) => a - b).slice(-50);
    }
  } catch { /* DB sesaat gagal: kunci memori tetap berlaku */ }
}

function saveState(): void {
  if (!auditPool) return;
  const now = Date.now();
  const out: Record<string, Entry> = {};
  for (const [key, e] of entries) {
    if (e.lockedUntil > now || e.fails.some((t) => now - t < 60 * 60e3)) out[key] = e;
    if (Object.keys(out).length >= 5000) break;
  }
  const snapshot = JSON.stringify({ entries: out, savedAt: new Date().toISOString() });
  saveQueue = saveQueue.then(async () => {
    try {
      await auditPool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
        [STATE_KEY, snapshot],
      );
    } catch { /* simpan berikutnya akan mencoba lagi */ }
  });
}

const maskEmail = (email: string) => {
  const clean = cleanEmailInput(email);
  const at = clean.lastIndexOf('@');
  if (at <= 0 || at === clean.length - 1) return '***';
  return `${[...clean.slice(0, at)].slice(0, 2).join('')}***@${clean.slice(at + 1, at + 64)}`;
};
const ipHash = (ip: string) =>
  crypto.createHash('sha256').update(`login-fw:${ip}`).digest('hex').slice(0, 16);

async function audit(scope: LoginScope, ip: string, email: string, result: string, reason: string) {
  // Reason/result dari pemanggil dibersihkan + dicap: kontrol/newline tidak
  // menyuntik baris log palsu, teks raksasa tidak membengkakkan audit.
  const cleanIp = normalizeIp(ip);
  const row = {
    at: new Date().toISOString(), scope: normalizeScope(scope),
    result: foldText(result).trim().slice(0, 40) || 'failed',
    reason: foldText(reason).trim().slice(0, 80) || '-',
    email: maskEmail(email), ip: cleanIp, ipHash: ipHash(cleanIp),
  };
  console.warn(`[LoginFirewall] ${row.scope} ${row.result} ${row.reason} email=${row.email} ip=${row.ip}`);
  if (!auditPool) return;
  try {
    // Append atomik di SQL: percobaan bersamaan tidak saling menimpa audit.
    await auditPool.query(
      `INSERT INTO app_state (id, data, updated_at)
       VALUES ($1, jsonb_build_object('entries', jsonb_build_array($2::jsonb)), NOW())
       ON CONFLICT (id) DO UPDATE SET
         data = jsonb_build_object('entries', (
           SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
             SELECT e, ord FROM jsonb_array_elements(
               COALESCE(app_state.data->'entries', '[]'::jsonb) || jsonb_build_array($2::jsonb)
             ) WITH ORDINALITY AS t(e, ord)
             ORDER BY ord DESC LIMIT ${AUDIT_MAX}
           ) kept
         )),
         updated_at = NOW()`,
      [AUDIT_KEY, JSON.stringify(row)],
    );
  } catch { /* audit gagal tidak boleh menghalangi login sah */ }
}

export async function readLoginAudit(): Promise<any[]> {
  if (!auditPool) return [];
  try {
    const r = await auditPool.query('SELECT data FROM app_state WHERE id = $1', [AUDIT_KEY]);
    const d = parseStoredData(Array.isArray(r?.rows) ? r.rows[0]?.data : null);
    // Baris audit korup (bukan objek) disaring agar panel admin tidak crash.
    return Array.isArray(d?.entries)
      ? d.entries.filter((e: any) => e && typeof e === 'object' && !Array.isArray(e)).slice(-AUDIT_MAX).reverse()
      : [];
  } catch { return []; }
}

function prune(e: Entry, windowMs: number, now: number) {
  e.fails = e.fails.filter((t) => now - t < windowMs);
}
function get(key: string): Entry {
  let e = entries.get(key);
  if (!e) {
    // Serangan email/IP acak tidak membengkakkan Map tanpa batas: entri
    // tertua yang tidak terkunci dibuang dulu, kunci aktif tidak disentuh.
    if (entries.size >= 10000) {
      const now = Date.now();
      for (const [k, v] of entries) {
        if (entries.size < 10000) break;
        if (v.lockedUntil <= now) entries.delete(k);
      }
    }
    e = { fails: [], lockedUntil: 0, lockCount: 0 }; entries.set(key, e);
  }
  return e;
}
// Cegah Map membengkak oleh serangan IP/email acak.
function sweep(now: number) {
  if (entries.size < 5000) return;
  for (const [k, e] of entries) {
    if (e.lockedUntil < now && e.fails.every((t) => now - t > 60 * 60e3)) entries.delete(k);
  }
}

const SCANNER_UA = /(sqlmap|nikto|nmap|masscan|zgrab|hydra|dirbuster|gobuster|wpscan|acunetix|nessus|python-requests|curl\/|wget\/)/i;

export type FirewallVerdict = { blocked: boolean; status: number; error: string; retryAfterSec: number };

// Dipanggil SEBELUM memeriksa kredensial. Mengembalikan blocked=true bila
// sedang terkunci / honeypot / scanner; pemanggil langsung balas verdict.
export async function checkLoginAttempt(
  scope: LoginScope, req: any, email: string,
): Promise<FirewallVerdict> {
  scope = normalizeScope(scope);
  const ip = normalizeIp(req?.ip);
  const cleanEmail = cleanEmailInput(email);
  const now = Date.now();
  await loadState();
  sweep(now);

  // Honeypot dua nama (website lama + pu_hp_x sejak auth/affiliate ganti
  // nama agar autofill tidak mengisinya); hanya string terisi yang bot,
  // nilai non-string payload korup tidak menolak login sah.
  const honeypot = [req?.body?.website, req?.body?.pu_hp_x]
    .some((v: unknown) => typeof v === 'string' && foldText(v).trim());
  if (honeypot) {
    await recordLoginFailure(scope, req, cleanEmail, 'honeypot');
    return { blocked: true, status: 400, retryAfterSec: 0, error: 'Permintaan ditolak. Coba lagi dari halaman login.' };
  }
  if (SCANNER_UA.test(foldText(req?.headers?.['user-agent']))) {
    await audit(scope, ip, cleanEmail, 'blocked', 'scanner_ua');
    return { blocked: true, status: 403, retryAfterSec: 0, error: 'Permintaan ditolak.' };
  }

  const rule = RULES[scope];
  for (const key of [`${scope}:${ip}:${cleanEmail}`, `${scope}:ip:${ip}`]) {
    const e = entries.get(key);
    if (e && e.lockedUntil > now) {
      const retryAfterSec = Math.ceil((e.lockedUntil - now) / 1000);
      const menit = Math.max(1, Math.ceil(retryAfterSec / 60));
      await audit(scope, ip, cleanEmail, 'blocked', 'locked');
      return {
        blocked: true, status: 429, retryAfterSec,
        error: `Terlalu banyak percobaan ${rule.label} yang gagal. Demi keamanan, coba lagi dalam ${menit} menit. Akunmu tidak terkunci permanen.`,
      };
    }
  }
  return { blocked: false, status: 200, error: '', retryAfterSec: 0 };
}

// Dipanggil saat kredensial/OTP/PIN salah. Mengembalikan jeda bertahap (ms)
// yang sebaiknya ditahan sebelum membalas, dan status kunci baru.
export async function recordLoginFailure(
  scope: LoginScope, req: any, email: string, reason: string,
): Promise<{ delayMs: number; locked: boolean; retryAfterSec: number }> {
  scope = normalizeScope(scope);
  const ip = normalizeIp(req?.ip);
  const cleanEmail = cleanEmailInput(email);
  const rule = RULES[scope];
  const now = Date.now();

  const pair = get(`${scope}:${ip}:${cleanEmail}`);
  prune(pair, rule.windowMs, now);
  pair.fails.push(now);
  let locked = false;
  let retryAfterSec = 0;
  if (pair.fails.length >= rule.maxFails && pair.lockedUntil <= now) {
    pair.lockCount += 1;
    const lockMs = Math.min(rule.lockMs * 2 ** (pair.lockCount - 1), rule.maxLockMs);
    pair.lockedUntil = now + lockMs;
    pair.fails = [];
    locked = true;
    retryAfterSec = Math.ceil(lockMs / 1000);
  }

  const ipEntry = get(`${scope}:ip:${ip}`);
  prune(ipEntry, rule.windowMs, now);
  ipEntry.fails.push(now);
  if (ipEntry.fails.length >= rule.ipMaxFails && ipEntry.lockedUntil <= now) {
    ipEntry.lockedUntil = now + rule.ipLockMs;
    ipEntry.fails = [];
    locked = true;
    retryAfterSec = Math.max(retryAfterSec, Math.ceil(rule.ipLockMs / 1000));
  }

  saveState();
  await audit(scope, ip, cleanEmail, locked ? 'locked_now' : 'failed', reason);
  // Saat kunci baru terpicu fails dikosongkan; jeda gagal ke-5 tetap 4 dtk
  // sesuai aturan, bukan 0 karena hitungan sudah direset.
  const n = pair.fails.length;
  const delayMs = locked || n >= 5 ? 4000 : n === 4 ? 2000 : n === 3 ? 1000 : 0;
  return { delayMs, locked, retryAfterSec };
}

export async function recordLoginSuccess(scope: LoginScope, req: any, email: string) {
  scope = normalizeScope(scope);
  const ip = normalizeIp(req?.ip);
  const cleanEmail = cleanEmailInput(email);
  entries.delete(`${scope}:${ip}:${cleanEmail}`);
  saveState();
  await audit(scope, ip, cleanEmail, 'success', 'ok');
}

// Admin membuka kunci manual (mis. user sah terkunci karena salah ketik).
export function unlockLogin(scope: LoginScope, email: string, ip?: string) {
  scope = normalizeScope(scope);
  const cleanEmail = cleanEmailInput(email);
  const cleanIp = ip ? normalizeIp(ip) : '';
  let removed = 0;
  for (const key of [...entries.keys()]) {
    // Hanya kunci pasangan IP+email; tanpa "@" isian bukan email dan tidak
    // boleh ikut menghapus kunci IP yang kebetulan berakhiran sama.
    if (cleanEmail.includes('@') && key.startsWith(`${scope}:`)
      && !key.startsWith(`${scope}:ip:`) && key.endsWith(`:${cleanEmail}`)) { entries.delete(key); removed++; }
    if (cleanIp && key === `${scope}:ip:${cleanIp}`) { entries.delete(key); removed++; }
  }
  if (removed) saveState();
  return removed;
}

export function loginFirewallStatus() {
  const now = Date.now();
  const locked: any[] = [];
  for (const [key, e] of entries) {
    if (e.lockedUntil > now) {
      // Kunci berbentuk scope:ip:email atau scope:ip:<ip>; IP IPv6 mengandung
      // ":" sehingga split polos memotong IP/email jadi salah tampil di admin.
      const scope = key.slice(0, key.indexOf(':'));
      const rest = key.slice(scope.length + 1);
      let ip = rest;
      let email = '';
      if (rest.startsWith('ip:')) {
        ip = rest.slice(3);
      } else {
        const cut = rest.lastIndexOf(':');
        if (cut > 0 && rest.slice(cut + 1).includes('@')) {
          ip = rest.slice(0, cut);
          email = rest.slice(cut + 1);
        }
      }
      locked.push({
        scope, ip, email: email ? maskEmail(email) : '(semua email dari IP ini)',
        retryAfterSec: Math.ceil((e.lockedUntil - now) / 1000),
      });
    }
  }
  return { locked, rules: RULES };
}

export const sleep = (ms: number) =>
  Number.isFinite(ms) && ms > 0
    ? new Promise((r) => setTimeout(r, Math.min(ms, 10_000)))
    : Promise.resolve();
