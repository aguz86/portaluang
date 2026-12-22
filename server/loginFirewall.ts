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
    let d = r.rows[0]?.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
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
      const cur = get(key);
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
  const [u, d] = String(email || '').split('@');
  return d ? `${u.slice(0, 2)}***@${d}` : '***';
};
const ipHash = (ip: string) =>
  crypto.createHash('sha256').update(`login-fw:${ip}`).digest('hex').slice(0, 16);

async function audit(scope: LoginScope, ip: string, email: string, result: string, reason: string) {
  const row = {
    at: new Date().toISOString(), scope, result, reason,
    email: maskEmail(email), ip, ipHash: ipHash(ip),
  };
  console.warn(`[LoginFirewall] ${scope} ${result} ${reason} email=${row.email} ip=${ip}`);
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
    let d = r.rows[0]?.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
    return Array.isArray(d?.entries) ? [...d.entries].reverse() : [];
  } catch { return []; }
}

function prune(e: Entry, windowMs: number, now: number) {
  e.fails = e.fails.filter((t) => now - t < windowMs);
}
function get(key: string): Entry {
  let e = entries.get(key);
  if (!e) { e = { fails: [], lockedUntil: 0, lockCount: 0 }; entries.set(key, e); }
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
  const ip = String(req.ip || '');
  const cleanEmail = String(email || '').trim().toLowerCase();
  const now = Date.now();
  await loadState();
  sweep(now);

  if (String(req.body?.website || '').trim()) {
    await recordLoginFailure(scope, req, cleanEmail, 'honeypot');
    return { blocked: true, status: 400, retryAfterSec: 0, error: 'Permintaan ditolak. Coba lagi dari halaman login.' };
  }
  if (SCANNER_UA.test(String(req.headers?.['user-agent'] || ''))) {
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
  const ip = String(req.ip || '');
  const cleanEmail = String(email || '').trim().toLowerCase();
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
  const n = pair.fails.length;
  const delayMs = n >= 5 ? 4000 : n === 4 ? 2000 : n === 3 ? 1000 : 0;
  return { delayMs, locked, retryAfterSec };
}

export async function recordLoginSuccess(scope: LoginScope, req: any, email: string) {
  const ip = String(req.ip || '');
  const cleanEmail = String(email || '').trim().toLowerCase();
  entries.delete(`${scope}:${ip}:${cleanEmail}`);
  saveState();
  await audit(scope, ip, cleanEmail, 'success', 'ok');
}

// Admin membuka kunci manual (mis. user sah terkunci karena salah ketik).
export function unlockLogin(scope: LoginScope, email: string, ip?: string) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  let removed = 0;
  for (const key of [...entries.keys()]) {
    // Hanya kunci pasangan IP+email; tanpa "@" isian bukan email dan tidak
    // boleh ikut menghapus kunci IP yang kebetulan berakhiran sama.
    if (cleanEmail.includes('@') && key.startsWith(`${scope}:`)
      && !key.startsWith(`${scope}:ip:`) && key.endsWith(`:${cleanEmail}`)) { entries.delete(key); removed++; }
    if (ip && key === `${scope}:ip:${ip}`) { entries.delete(key); removed++; }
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
