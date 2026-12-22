import crypto from 'crypto';
import type express from 'express';

// Backup SELURUH database Portal Uang ke Supabase (app_state yang sama).
//
// Semua data server persisten tinggal di tabel app_state Supabase lewat
// DATABASE_URL: data sync/profil user, langganan, pembayaran Duitku,
// afiliasi, tiket kontak, ulasan, kupon, artikel/FAQ/CMS, banner,
// pengaturan situs/global, log kompensasi/broadcast/error, whitelist IP.
// Cakupan backup = semua baris app_state KECUALI yang memuat kredensial:
// admin_auth_credentials, admin_2fa, admin_session_secret,
// admin_session_revocations, otp_*, kunci backup itu sendiri, kunci
// lease CMS, dan blob gambar CMS (cms_media_blob_*). Blob dikecualikan agar
// autobackup 30 menit tidak menyalin berkas biner berulang kali sampai kuota
// Supabase gratis habis; restore bersifat upsert sehingga blob yang masih ada
// di database tidak ikut terhapus.
// Field secret di baris pengaturan (global_settings/marketing_settings/
// cms_settings) dibuang dari salinan backup agar tidak pernah tersalin.
//
// Penyimpanan di Supabase app_state:
//   - `db_backup_settings` : jadwal auto, retensi, status terakhir
//   - `db_backup_index`    : metadata riwayat (tanpa isi data user)
//   - `db_backup_<id>`     : isi backup satu per baris
// Tampilan admin hanya menerima metadata total (jumlah user, jumlah
// baris, ukuran, checksum) — tidak pernah saldo/data per user.
//
// Autobackup bawaan SETIAP 30 MENIT (perintah Sam 2026-12-22), aktif
// tanpa perlu dinyalakan admin; admin tetap bisa mengubah/mematikan di
// menu Backup Database. Penjadwal cek tiap 60 detik dan MELEWATI giliran
// bila backup/restore sebelumnya masih berjalan (tidak bertumpuk/antre).
// Restore TIDAK pernah otomatis: wajib konfirmasi teks "PULIHKAN" dari
// admin, dan sebelum restore dibuat backup pengaman kondisi saat ini.
// Retensi terbatas (bawaan 12 = 6 jam riwayat, maks 14) agar tetap Rp0
// di Supabase free; backup lama dihapus otomatis.

const SETTINGS_KEY = 'db_backup_settings';
const INDEX_KEY = 'db_backup_index';
const PAYLOAD_PREFIX = 'db_backup_';
const MAX_RETENTION = 14;
const DEFAULT_RETENTION = 12;
const SETTINGS_VERSION = 2;
export const AUTO_BACKUP_INTERVAL_MINUTES = 30;
const MAX_BACKUP_BYTES = 25 * 1024 * 1024; // jaga kuota Supabase free
const RESTORE_CONFIRM_TEXT = 'PULIHKAN';

// Baris yang tidak pernah masuk backup: kredensial admin, secret 2FA,
// kode OTP, dan backup itu sendiri.
const EXCLUDED_KEYS = new Set(['admin_auth_credentials', 'admin_2fa', 'admin_session_state', 'admin_session_secret', 'admin_session_revocations', 'login_firewall_state', 'login_firewall_audit']);
const isTotpReplayRow = (id: string) => id.startsWith('admin_totp_replay_');
const isExcludedRowId = (id: string): boolean =>
  EXCLUDED_KEYS.has(id) || isTotpReplayRow(id) || id.startsWith('otp_') || id.startsWith(PAYLOAD_PREFIX)
  || id.startsWith('user_auth_') || id.startsWith('invoice_pin_')
  || id === 'cms_studio_lock' || id.startsWith('cms_media_blob_');
// Backup terenkripsi AES-256-GCM; kunci turunan secret server yang sudah ada.
const backupKey = (): Buffer | null => {
  const raw = (process.env.ENCRYPTION_KEY || process.env.ADMIN_SESSION_SECRET || '').trim();
  return raw.length >= 16 ? crypto.createHash('sha256').update(raw).digest() : null;
};
const encryptBackup = (plain: string): string => {
  const key = backupKey();
  if (!key) throw new Error('ENCRYPTION_KEY/ADMIN_SESSION_SECRET belum terpasang, backup terenkripsi tidak bisa dibuat.');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return JSON.stringify({ encrypted: 'aes-256-gcm', iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: enc.toString('base64') });
};
const decryptBackup = (stored: any): any => {
  if (!stored || stored.encrypted !== 'aes-256-gcm') return stored; // backup lama plaintext tetap bisa restore
  const key = backupKey();
  if (!key) throw new Error('Kunci enkripsi backup tidak tersedia di server. Restore dibatalkan.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(stored.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(stored.tag, 'base64'));
  const plain = Buffer.concat([decipher.update(Buffer.from(stored.data, 'base64')), decipher.final()]).toString('utf8');
  return JSON.parse(plain);
};
// Baris pengaturan yang mungkin memuat field secret versi lama.
const SETTINGS_KEYS = new Set(['global_settings', 'marketing_settings', 'cms_settings', 'site_settings', 'session_settings', 'error_monitor_config']);
const SECRET_FIELD = /(password|passwd|secret|token|api[-_]?key|smtp[-_]?pass|private[-_]?key|credential|bearer|authorization)/i;
// Secret bisa bersarang (mis. global_settings.email.smtpPass); buang rekursif.
const stripSecrets = (value: any, depth = 0): any => {
  if (!value || typeof value !== 'object' || depth > 8) return value;
  if (Array.isArray(value)) return value.map((v) => stripSecrets(v, depth + 1));
  const copy: Record<string, any> = {};
  for (const [key, v] of Object.entries(value)) {
    if (!SECRET_FIELD.test(key)) copy[key] = stripSecrets(v, depth + 1);
  }
  return copy;
};
const sanitizeRowData = (id: string, data: any): any =>
  SETTINGS_KEYS.has(id) ? stripSecrets(data) : data;
// Nilai jsonb berupa string polos dikembalikan pg sebagai string; jangan
// di-parse jadi null (data hilang di backup). Hanya string JSON objek/array
// yang di-parse; string rusak berbentuk {/[ membuat backup gagal jujur.
const parseRowData = (data: unknown): any => {
  if (typeof data !== 'string') return data ?? null;
  const t = data.trim();
  if (!t.startsWith('{') && !t.startsWith('[')) return data;
  return JSON.parse(data);
};
const validIso = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isFinite(t) && /^\d{4}-\d{2}-\d{2}T/.test(v) ? new Date(t).toISOString() : null;
};
const plainInt = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isInteger(v) ? v : null;
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) return Number(v.trim());
  return null;
};
const strictTrue = (v: unknown): boolean => v === true || v === 1 || v === 'true';
const BACKUP_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export type BackupSchedule = 'off' | 'every30m' | 'daily' | 'weekly';
export type BackupTrigger = 'manual' | 'auto' | 'pre-restore';

export type BackupSettings = {
  version: number;
  autoEnabled: boolean;
  schedule: BackupSchedule;
  retention: number;
  lastRunAt: string | null;
  lastStatus: 'success' | 'failed' | null;
  lastError: string;
  nextRunAt: string | null;
};

// --- Offsite (di luar Supabase yang sama) ---
// Dua jalur Rp0: (1) admin mengunduh berkas backup terenkripsi dari menu
// Backup Database lalu menyimpannya sendiri di tempat lain; (2) bila
// BACKUP_OFFSITE_URL diisi Sam di env hosting, setiap backup terenkripsi
// juga di-PUT (HTTPS) ke endpoint itu dengan Bearer BACKUP_OFFSITE_TOKEN
// bila ada. Token/URL tidak pernah ditampilkan ke UI/log. Endpoint harus
// menerima PUT JSON {id, createdAt, checksum, envelope} dan mengembalikan
// berkas yang sama pada GET untuk restore offsite.
const offsiteUrl = (): string => (process.env.BACKUP_OFFSITE_URL || '').trim();
export const isOffsiteConfigured = (): boolean => Boolean(offsiteUrl());
const assertOffsiteUrlSafe = (raw: string): URL => {
  const u = new URL(raw);
  const host = u.hostname.toLowerCase();
  const privateIp = /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1$|fc|fd|fe80)/.test(host);
  if (u.protocol !== 'https:' || host === 'localhost' || host.endsWith('.local') || privateIp) {
    throw new Error('BACKUP_OFFSITE_URL harus HTTPS publik, bukan alamat lokal/private.');
  }
  return u;
};
async function uploadOffsite(meta: { id: string; createdAt: string; checksum: string }, envelope: string): Promise<void> {
  const url = assertOffsiteUrlSafe(offsiteUrl());
  const token = (process.env.BACKUP_OFFSITE_TOKEN || '').trim();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(url, {
      method: 'PUT',
      redirect: 'manual',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Backup-Id': meta.id,
        'X-Backup-Checksum': meta.checksum,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ ...meta, envelope: JSON.parse(envelope) }),
    });
    if (!res.ok) throw new Error(`Endpoint offsite menolak backup (HTTP ${res.status}).`);
  } finally { clearTimeout(timer); }
}

export type BackupMeta = {
  id: string;
  createdAt: string;
  trigger: BackupTrigger;
  status: 'success' | 'failed';
  rowCount: number;
  userCount: number;
  sizeBytes: number;
  checksum: string;
  error: string;
  offsite?: 'uploaded' | 'failed' | 'not_configured';
  offsiteError?: string;
};

const DEFAULT_SETTINGS: BackupSettings = {
  version: SETTINGS_VERSION,
  autoEnabled: true,
  schedule: 'every30m',
  retention: DEFAULT_RETENTION,
  lastRunAt: null,
  lastStatus: null,
  lastError: '',
  nextRunAt: null,
};

const hasRealDb = () => Boolean((process.env.DATABASE_URL || '').trim());

const parseJson = (data: unknown): any => {
  if (typeof data === 'string') {
    try { return JSON.parse(data); } catch { return null; }
  }
  return data ?? null;
};

// Error jujur tapi tanpa membocorkan connection string/kredensial.
const safeError = (err: any): string =>
  String(err?.message || err || 'Kesalahan tidak dikenal')
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"]+/gi, '[url disembunyikan]')
    .replace(/(password|secret|token|api[-_]?key)\s*[:=]\s*[^\s,;]+/gi, '$1=[disembunyikan]')
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [disembunyikan]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[kunci disembunyikan]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token disembunyikan]')
    .replace(/[^\s:@/]+:[^\s@/]+@/g, '[kredensial disembunyikan]@')
    .slice(0, 300);

const isBackupRowId = (id: string): boolean => Boolean(id) && !isExcludedRowId(id);

const emailOfRowId = (id: string): string | null => {
  if (id.startsWith('user_profile_')) return id.slice('user_profile_'.length).toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id)) return id.toLowerCase();
  return null;
};

// Jadwal berikutnya pukul 02.00 WIB (UTC+7 tetap, tanpa DST).
export function computeNextRun(schedule: BackupSchedule, from = new Date()): string | null {
  if (schedule === 'off') return null;
  if (schedule === 'every30m') {
    // Batas :00/:30 berikutnya, stabil antar restart server.
    const step = AUTO_BACKUP_INTERVAL_MINUTES * 60 * 1000;
    return new Date(Math.floor(from.getTime() / step) * step + step).toISOString();
  }
  const WIB_MS = 7 * 60 * 60 * 1000;
  const wibNow = new Date(from.getTime() + WIB_MS);
  const target = new Date(Date.UTC(
    wibNow.getUTCFullYear(), wibNow.getUTCMonth(), wibNow.getUTCDate(), 2, 0, 0,
  ));
  if (schedule === 'daily') {
    if (target.getTime() <= wibNow.getTime()) target.setUTCDate(target.getUTCDate() + 1);
  } else {
    // Mingguan: Senin 02.00 WIB.
    const day = target.getUTCDay(); // 0 Minggu ... 1 Senin
    let add = (8 - day) % 7;
    if (add === 0 && target.getTime() <= wibNow.getTime()) add = 7;
    target.setUTCDate(target.getUTCDate() + add);
  }
  return new Date(target.getTime() - WIB_MS).toISOString();
}

async function loadSettings(pool: any): Promise<BackupSettings> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [SETTINGS_KEY]);
  const parsed = parseJson(r.rows[0]?.data);
  const raw = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  // Migrasi sekali: pengaturan lama (harian/mingguan, sering mati) atau
  // belum pernah disimpan -> autobackup setiap 30 menit aktif. Sesudah
  // versi ini tersimpan, pilihan admin berikutnya dihormati apa adanya.
  const migrated = Number(raw.version) < SETTINGS_VERSION;
  const rawSchedule = typeof raw.schedule === 'string' ? raw.schedule.trim().toLowerCase() : '';
  const schedule: BackupSchedule = migrated
    ? 'every30m'
    : ['off', 'every30m', 'daily', 'weekly'].includes(rawSchedule)
      ? (rawSchedule as BackupSchedule)
      : DEFAULT_SETTINGS.schedule;
  const settings: BackupSettings = {
    version: SETTINGS_VERSION,
    autoEnabled: migrated ? true : strictTrue(raw.autoEnabled) && schedule !== 'off',
    schedule,
    retention: Math.min(MAX_RETENTION, Math.max(1, plainInt(raw.retention) ?? DEFAULT_RETENTION)),
    lastRunAt: validIso(raw.lastRunAt),
    lastStatus: raw.lastStatus === 'success' || raw.lastStatus === 'failed' ? raw.lastStatus : null,
    lastError: typeof raw.lastError === 'string' ? raw.lastError.slice(0, 300) : '',
    nextRunAt: validIso(raw.nextRunAt),
  };
  // nextRunAt korup/jauh masa depan sebelumnya membuat autobackup tidak
  // pernah jatuh tempo lagi; hitung ulang bila di luar jendela jadwal.
  if (settings.autoEnabled && settings.nextRunAt) {
    const maxAhead = schedule === 'every30m' ? 2 * 60 * 60 * 1000
      : schedule === 'daily' ? 2 * 24 * 60 * 60 * 1000 : 8 * 24 * 60 * 60 * 1000;
    if (new Date(settings.nextRunAt).getTime() - Date.now() > maxAhead) settings.nextRunAt = null;
  }
  if (settings.autoEnabled && !settings.nextRunAt) {
    settings.nextRunAt = computeNextRun(settings.schedule);
  }
  if (!settings.autoEnabled) settings.nextRunAt = null;
  if (migrated && hasRealDb()) {
    // Simpan hasil migrasi agar pilihan admin sesudahnya tidak tertimpa.
    settings.nextRunAt = computeNextRun(settings.schedule);
    try { await saveSettings(pool, settings); } catch { /* coba lagi tick berikut */ }
  }
  return settings;
}

async function saveSettings(pool: any, settings: BackupSettings) {
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [SETTINGS_KEY, JSON.stringify(settings)],
  );
}

async function loadIndex(pool: any): Promise<BackupMeta[]> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [INDEX_KEY]);
  const raw = parseJson(r.rows[0]?.data);
  const list = Array.isArray(raw?.backups) ? raw.backups : [];
  const seen = new Set<string>();
  const out: BackupMeta[] = [];
  for (const b of list) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) continue;
    const id = typeof b.id === 'string' ? b.id.trim() : '';
    const createdAt = validIso(b.createdAt);
    if (!BACKUP_ID_RE.test(id) || !createdAt || seen.has(id)) continue;
    if (b.status !== 'success' && b.status !== 'failed') continue;
    seen.add(id);
    const num = (v: unknown) => Math.max(0, plainInt(v) ?? 0);
    out.push({
      id, createdAt,
      trigger: ['manual', 'auto', 'pre-restore'].includes(b.trigger) ? b.trigger : 'manual',
      status: b.status,
      rowCount: num(b.rowCount), userCount: num(b.userCount), sizeBytes: num(b.sizeBytes),
      checksum: typeof b.checksum === 'string' && /^[a-f0-9]{64}$/i.test(b.checksum) ? b.checksum.toLowerCase() : '',
      error: typeof b.error === 'string' ? b.error.slice(0, 300) : '',
    });
    if (out.length >= 100) break;
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function saveIndex(pool: any, backups: BackupMeta[]) {
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [INDEX_KEY, JSON.stringify({ backups })],
  );
}

// Mutex: backup/restore/hapus tidak boleh berjalan bersamaan.
// `busy` dipakai penjadwal: giliran autobackup DILEWATI (bukan diantrekan)
// bila proses sebelumnya masih berjalan, jadi tidak pernah bertumpuk.
let mutex: Promise<unknown> = Promise.resolve();
let pending = 0;
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  pending += 1; // antrean pun sibuk: tick/manual tidak menumpuk di belakang restore
  const run = mutex.then(async () => {
    try { return await fn(); } finally { pending -= 1; }
  });
  mutex = run.catch(() => {});
  return run;
}
export const isDbBackupBusy = (): boolean => pending > 0;

async function pruneBackups(pool: any, retention: number, keepIds = new Set<string>()): Promise<BackupMeta[]> {
  const index = await loadIndex(pool);
  const success = index.filter((b) => b.status === 'success');
  const failed = index.filter((b) => b.status === 'failed').slice(0, 10);
  const kept: BackupMeta[] = [];
  for (const meta of success) {
    if (kept.length < retention || keepIds.has(meta.id)) {
      kept.push(meta);
    } else {
      await pool.query('DELETE FROM app_state WHERE id = $1', [PAYLOAD_PREFIX + meta.id]);
    }
  }
  const next = [...kept, ...failed]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  await saveIndex(pool, next);
  return next;
}

async function runBackup(pool: any, trigger: BackupTrigger, keepIds = new Set<string>()): Promise<BackupMeta> {
  if (!hasRealDb()) {
    throw new Error('DATABASE_URL Supabase belum terpasang, backup tidak bisa disimpan. Pasang DATABASE_URL di Environment Variables lalu redeploy.');
  }
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();
  try {
    const r = await pool.query('SELECT id, data FROM app_state ORDER BY id');
    const rows = (r.rows || [])
      .filter((row: any) => typeof row?.id === 'string' && row.id.trim() === row.id && row.id)
      .map((row: any) => ({ id: row.id, data: sanitizeRowData(row.id, parseRowData(row.data)) }))
      .filter((row: any) => isBackupRowId(row.id));
    const payload = { id, createdAt, trigger, rows };
    const serialized = JSON.stringify(payload);
    const sizeBytes = Buffer.byteLength(serialized, 'utf8');
    if (sizeBytes > MAX_BACKUP_BYTES) {
      throw new Error(`Ukuran backup ${(sizeBytes / 1024 / 1024).toFixed(1)} MB melewati batas aman 25 MB untuk kuota Supabase gratis. Backup dibatalkan agar database tidak penuh.`);
    }
    const checksum = crypto.createHash('sha256').update(serialized).digest('hex');
    const userCount = new Set(rows.map((row: any) => emailOfRowId(row.id)).filter(Boolean)).size;
    const envelope = encryptBackup(serialized);
    await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
      [PAYLOAD_PREFIX + id, envelope],
    );
    const meta: BackupMeta = {
      id, createdAt, trigger, status: 'success',
      rowCount: rows.length, userCount, sizeBytes, checksum, error: '',
      offsite: isOffsiteConfigured() ? 'failed' : 'not_configured', offsiteError: '',
    };
    if (isOffsiteConfigured()) {
      try {
        await uploadOffsite({ id, createdAt, checksum }, envelope);
        meta.offsite = 'uploaded';
      } catch (offErr: any) {
        // Backup lokal tetap sah; status offsite dicatat jujur di riwayat.
        meta.offsiteError = safeError(offErr);
        console.error('[DB Backup] Upload offsite gagal:', meta.offsiteError);
      }
    }
    const settings = await loadSettings(pool);
    const index = await loadIndex(pool);
    await saveIndex(pool, [meta, ...index]);
    await pruneBackups(pool, settings.retention, new Set([id, ...keepIds]));
    await saveSettings(pool, {
      ...settings,
      lastRunAt: createdAt,
      lastStatus: 'success',
      lastError: '',
      nextRunAt: settings.autoEnabled ? computeNextRun(settings.schedule) : null,
    });
    return meta;
  } catch (err: any) {
    const message = safeError(err);
    // Catat kegagalan di riwayat agar admin melihat status jujur.
    try {
      const settings = await loadSettings(pool);
      const index = await loadIndex(pool);
      await saveIndex(pool, [{
        id, createdAt, trigger, status: 'failed',
        rowCount: 0, userCount: 0, sizeBytes: 0, checksum: '', error: message,
      }, ...index]);
      await saveSettings(pool, {
        ...settings,
        lastRunAt: createdAt,
        lastStatus: 'failed',
        lastError: message,
        nextRunAt: settings.autoEnabled ? computeNextRun(settings.schedule) : null,
      });
    } catch { /* pencatatan gagal tidak menutupi error utama */ }
    throw new Error(message);
  }
}

// Snapshot restore PENUH: baris yang dibuat sesudah backup dan termasuk
// cakupan backup dihapus, baris backup ditulis kembali, semuanya dalam
// satu pernyataan atomik. Baris kredensial/OTP/backup/blob CMS tidak
// disentuh (di luar cakupan snapshot). Backup pengaman dibuat dulu.
const ELIGIBLE_SQL = `id NOT IN ('admin_auth_credentials','admin_2fa','admin_session_state','login_firewall_state','login_firewall_audit','cms_studio_lock')
  AND id NOT LIKE 'otp_%' AND id NOT LIKE 'db_backup_%' AND id NOT LIKE 'user_auth_%'
  AND id NOT LIKE 'invoice_pin_%' AND id NOT LIKE 'cms_media_blob_%' AND id NOT LIKE 'admin_totp_replay_%'`;

async function restorePayload(pool: any, payload: any, expectedChecksum?: string, keepBackupId?: string): Promise<{ restoredRows: number; deletedRows: number; safetyBackupId: string }> {
  if (!payload || !Array.isArray(payload.rows)) {
    throw new Error('Backup tidak ditemukan atau isinya rusak. Restore dibatalkan, data saat ini tidak diubah.');
  }
  if (payload.rows.length > 10000) {
    throw new Error('Backup berisi terlalu banyak baris, restore dibatalkan demi keamanan.');
  }
  // Verifikasi checksum metadata (diteruskan pemanggil dari indeks/header
  // offsite): isi korup/tertamper tidak dipulihkan.
  if (expectedChecksum) {
    const actual = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    if (actual !== expectedChecksum) throw new Error('Checksum backup tidak cocok. Restore dibatalkan, data saat ini tidak diubah.');
  }
  const byId = new Map<string, any>();
  for (const row of payload.rows) {
    const id = typeof row?.id === 'string' ? row.id : '';
    if (!isBackupRowId(id) || !('data' in (row || {}))) continue;
    byId.set(id, { id, data: sanitizeRowData(id, row.data ?? null) }); // duplikat: terakhir menang, bukan error SQL
  }
  const rows = [...byId.values()];
  if (!rows.length) {
    throw new Error('Backup ini tidak berisi baris database yang sah. Restore dibatalkan.');
  }
  // Backup pengaman kondisi saat ini dulu; sumber restore jangan ter-prune.
  const safety = await runBackup(pool, 'pre-restore', new Set(keepBackupId ? [keepBackupId] : []));
  const r = await pool.query(
    `WITH incoming AS (
       SELECT x.id, x.data FROM jsonb_to_recordset($1::jsonb) AS x(id text, data jsonb)
     ), deleted AS (
       DELETE FROM app_state WHERE ${ELIGIBLE_SQL}
         AND id NOT IN (SELECT id FROM incoming) RETURNING id
     ), upserted AS (
       INSERT INTO app_state (id, data, updated_at)
       SELECT id, data, NOW() FROM incoming
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
       RETURNING id
     )
     SELECT (SELECT COUNT(*) FROM deleted)::int AS deleted,
            (SELECT COUNT(*) FROM upserted)::int AS restored`,
    [JSON.stringify(rows)],
  );
  return {
    restoredRows: Number(r.rows[0]?.restored || rows.length),
    deletedRows: Number(r.rows[0]?.deleted || 0),
    safetyBackupId: safety.id,
  };
}

async function restoreBackup(pool: any, backupId: string) {
  if (!hasRealDb()) {
    throw new Error('DATABASE_URL Supabase belum terpasang, restore tidak bisa dijalankan.');
  }
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [PAYLOAD_PREFIX + backupId]);
  let payload: any;
  try { payload = decryptBackup(parseJson(r.rows[0]?.data)); }
  catch { throw new Error('Backup gagal didekripsi (kunci berubah atau isi rusak). Restore dibatalkan, data saat ini tidak diubah.'); }
  const index = await loadIndex(pool);
  const meta = index.find((b) => b.id === backupId);
  return restorePayload(pool, payload, meta?.checksum || undefined, backupId);
}

async function restoreOffsite(pool: any) {
  if (!hasRealDb()) throw new Error('DATABASE_URL Supabase belum terpasang, restore tidak bisa dijalankan.');
  if (!isOffsiteConfigured()) throw new Error('BACKUP_OFFSITE_URL belum diisi di env hosting. Restore offsite belum bisa dijalankan.');
  const url = assertOffsiteUrlSafe(offsiteUrl());
  const token = (process.env.BACKUP_OFFSITE_TOKEN || '').trim();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  let text = '';
  let headerChecksum = '';
  try {
    const res = await fetch(url, {
      method: 'GET', redirect: 'manual', signal: ctrl.signal,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    if (!res.ok) throw new Error(`Endpoint offsite menolak unduhan backup (HTTP ${res.status}).`);
    headerChecksum = String(res.headers.get('x-backup-checksum') || '');
    text = await res.text();
  } finally { clearTimeout(timer); }
  if (Buffer.byteLength(text, 'utf8') > MAX_BACKUP_BYTES * 2) {
    throw new Error('Berkas backup offsite terlalu besar. Restore dibatalkan.');
  }
  let wrapper: any;
  try { wrapper = JSON.parse(text); } catch { throw new Error('Berkas backup offsite bukan JSON yang sah. Restore dibatalkan.'); }
  const envelope = wrapper?.envelope ?? wrapper;
  let payload: any;
  try { payload = decryptBackup(envelope); }
  catch { throw new Error('Backup offsite gagal didekripsi (kunci berubah atau isi rusak). Restore dibatalkan.'); }
  return restorePayload(pool, payload, String(wrapper?.checksum || headerChecksum || '') || undefined);
}

export function registerDbBackupRoutes(app: express.Express, pool: any) {
  // Semua rute di bawah /api/admin/* sudah dijaga adminAuthMiddleware
  // global di server.ts. Respons hanya metadata total, tanpa data user.
  app.get('/api/admin/db-backup', async (_req, res) => {
    try {
      const [settings, backups] = await Promise.all([loadSettings(pool), loadIndex(pool)]);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        dbConnected: hasRealDb(),
        storage: hasRealDb() ? 'supabase' : 'not_configured',
        offsiteConfigured: isOffsiteConfigured(),
        autoIntervalMinutes: AUTO_BACKUP_INTERVAL_MINUTES,
        busy: pending > 0,
        settings,
        backups,
        restoreConfirmText: RESTORE_CONFIRM_TEXT,
        maxRetention: MAX_RETENTION,
      });
    } catch (err: any) {
      console.error('Load db backup error:', safeError(err));
      res.status(500).json({ success: false, error: 'Gagal memuat status backup database.' });
    }
  });

  app.post('/api/admin/db-backup/run', async (_req, res) => {
    if (pending > 0) {
      return res.status(409).json({ success: false, error: 'Backup/restore sebelumnya masih berjalan. Tunggu selesai, tidak dibuat antrean bertumpuk.' });
    }
    try {
      const meta = await withLock(() => runBackup(pool, 'manual'));
      res.json({ success: true, backup: meta });
    } catch (err: any) {
      res.status(500).json({ success: false, error: safeError(err) });
    }
  });

  app.post('/api/admin/db-backup/settings', async (req, res) => {
    try {
      if (!hasRealDb()) {
        return res.status(503).json({
          success: false,
          error: 'DATABASE_URL Supabase belum terpasang, jadwal backup tidak bisa disimpan permanen.',
        });
      }
      const rawSchedule = typeof req.body?.schedule === 'string' ? req.body.schedule.trim().toLowerCase() : '';
      if (!['off', 'every30m', 'daily', 'weekly'].includes(rawSchedule)
        || typeof req.body?.autoEnabled !== 'boolean'
        || plainInt(req.body?.retention) === null) {
        return res.status(400).json({ success: false, error: 'Jadwal, status otomatis, atau retensi backup tidak sah.' });
      }
      const schedule = rawSchedule as BackupSchedule;
      const autoEnabled = req.body.autoEnabled === true && schedule !== 'off';
      const retention = Math.min(MAX_RETENTION, Math.max(1, plainInt(req.body.retention) as number));
      const saved = await withLock(async () => {
        const prev = await loadSettings(pool);
        const next: BackupSettings = {
          ...prev,
          version: SETTINGS_VERSION,
          autoEnabled,
          schedule,
          retention,
          nextRunAt: autoEnabled ? computeNextRun(schedule) : null,
        };
        await saveSettings(pool, next);
        await pruneBackups(pool, retention);
        return next;
      });
      res.json({ success: true, settings: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: safeError(err) });
    }
  });

  app.post('/api/admin/db-backup/restore', async (req, res) => {
    try {
      const backupId = String(req.body?.backupId || '').trim();
      const confirm = String(req.body?.confirm || '').trim();
      if (!BACKUP_ID_RE.test(backupId)) {
        return res.status(400).json({ success: false, error: 'Pilih backup yang akan dipulihkan.' });
      }
      if (confirm !== RESTORE_CONFIRM_TEXT) {
        return res.status(400).json({
          success: false,
          error: `Restore dibatalkan. Ketik persis ${RESTORE_CONFIRM_TEXT} untuk mengonfirmasi.`,
        });
      }
      const result = await withLock(() => restoreBackup(pool, backupId));
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: safeError(err) });
    }
  });

  // Unduh berkas backup TERENKRIPSI untuk disimpan offsite oleh admin
  // sendiri (Rp0, tanpa layanan tambahan). Isi tidak pernah plaintext.
  app.get('/api/admin/db-backup/:id/download', async (req, res) => {
    try {
      const id = String(req.params.id || '').replace(/[^a-zA-Z0-9-]/g, '');
      const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [PAYLOAD_PREFIX + id]);
      if (!r.rows.length) return res.status(404).json({ success: false, error: 'Backup tidak ditemukan.' });
      const stored = parseJson(r.rows[0].data);
      const index = await loadIndex(pool);
      const meta = index.find((b) => b.id === id);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="portaluang-backup-${id}.json"`);
      return res.send(JSON.stringify({ id, createdAt: meta?.createdAt || null, checksum: meta?.checksum || '', envelope: stored }));
    } catch (err: any) {
      return res.status(500).json({ success: false, error: safeError(err) });
    }
  });

  app.post('/api/admin/db-backup/restore-offsite', async (req, res) => {
    try {
      if (String(req.body?.confirm || '').trim() !== RESTORE_CONFIRM_TEXT) {
        return res.status(400).json({ success: false, error: `Restore dibatalkan. Ketik persis ${RESTORE_CONFIRM_TEXT} untuk mengonfirmasi.` });
      }
      const result = await withLock(() => restoreOffsite(pool));
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: safeError(err) });
    }
  });

  app.delete('/api/admin/db-backup/:id', async (req, res) => {
    try {
      if (!hasRealDb()) {
        return res.status(503).json({ success: false, error: 'DATABASE_URL Supabase belum terpasang.' });
      }
      const id = String(req.params.id || '').trim();
      if (!BACKUP_ID_RE.test(id)) {
        return res.status(400).json({ success: false, error: 'ID backup tidak sah.' });
      }
      await withLock(async () => {
        await pool.query('DELETE FROM app_state WHERE id = $1', [PAYLOAD_PREFIX + id]);
        const index = await loadIndex(pool);
        await saveIndex(pool, index.filter((b) => b.id !== id));
      });
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: safeError(err) });
    }
  });

  // Penjadwal autobackup di dalam proses: cek tiap 60 detik. Bawaan
  // setiap 30 menit; giliran dilewati bila proses sebelumnya masih
  // berjalan (tidak bertumpuk). Backup pertama jalan segera sesudah
  // server naik bila belum pernah ada, agar deploy baru langsung punya
  // cadangan. Tanpa DATABASE_URL tidak melakukan apa pun (status jujur
  // di menu admin + /api/health).
  const tick = async () => {
    try {
      if (!hasRealDb() || pending > 0) return;
      const settings = await loadSettings(pool);
      if (!settings.autoEnabled) return;
      const due = !settings.lastRunAt
        || !settings.nextRunAt
        || new Date(settings.nextRunAt).getTime() <= Date.now();
      if (!due || pending > 0) return;
      await withLock(() => runBackup(pool, 'auto'));
      console.log('[DB Backup] Autobackup selesai.');
    } catch (err: any) {
      console.error('[DB Backup] Autobackup gagal:', safeError(err));
    }
  };
  const firstTimer = setTimeout(tick, 20 * 1000);
  const timer = setInterval(tick, 60 * 1000);
  if (typeof (firstTimer as any).unref === 'function') (firstTimer as any).unref();
  if (typeof (timer as any).unref === 'function') (timer as any).unref();
}
