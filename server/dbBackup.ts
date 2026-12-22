import crypto from 'crypto';
import type express from 'express';

// Backup database user Portal Uang ke Supabase (app_state yang sama).
//
// Cakupan backup HANYA data user:
//   - baris sync per user (id = email user)
//   - baris profil user (id = user_profile_<email>)
//   - kunci terkait user: subscriptions, user_reviews, affiliate_system,
//     contact_tickets
// TIDAK ikut: admin_auth_credentials, otp_*, global_settings,
// marketing_settings, CMS/konten, dan kunci backup itu sendiri, agar
// kredensial/secret tidak pernah tersalin ke backup.
//
// Penyimpanan di Supabase app_state:
//   - `db_backup_settings` : jadwal auto, retensi, status terakhir
//   - `db_backup_index`    : metadata riwayat (tanpa isi data user)
//   - `db_backup_<id>`     : isi backup satu per baris
// Tampilan admin hanya menerima metadata total (jumlah user, jumlah
// baris, ukuran, checksum) — tidak pernah saldo/data per user.
//
// Jadwal auto berjalan di dalam proses server (cek tiap 15 menit,
// target 02.00 WIB harian atau Senin 02.00 WIB mingguan). Restore
// TIDAK pernah otomatis: wajib konfirmasi teks "PULIHKAN" dari admin,
// dan sebelum restore dibuat backup pengaman kondisi saat ini.
// Retensi terbatas (bawaan 7, maks 14) agar tetap Rp0 di Supabase free.

const SETTINGS_KEY = 'db_backup_settings';
const INDEX_KEY = 'db_backup_index';
const PAYLOAD_PREFIX = 'db_backup_';
const MAX_RETENTION = 14;
const DEFAULT_RETENTION = 7;
const MAX_BACKUP_BYTES = 25 * 1024 * 1024; // jaga kuota Supabase free
const RESTORE_CONFIRM_TEXT = 'PULIHKAN';

const USER_KEYS = ['subscriptions', 'user_reviews', 'affiliate_system', 'contact_tickets'];

export type BackupSchedule = 'off' | 'daily' | 'weekly';
export type BackupTrigger = 'manual' | 'auto' | 'pre-restore';

export type BackupSettings = {
  autoEnabled: boolean;
  schedule: BackupSchedule;
  retention: number;
  lastRunAt: string | null;
  lastStatus: 'success' | 'failed' | null;
  lastError: string;
  nextRunAt: string | null;
};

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
};

const DEFAULT_SETTINGS: BackupSettings = {
  autoEnabled: false,
  schedule: 'daily',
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
    .replace(/(password|secret|token)\s*[:=]\s*[^\s,;]+/gi, '$1=[disembunyikan]')
    .slice(0, 300);

const isUserRowId = (id: string): boolean =>
  USER_KEYS.includes(id) ||
  id.startsWith('user_profile_') ||
  (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id) && !id.startsWith('otp_'));

const emailOfRowId = (id: string): string | null => {
  if (id.startsWith('user_profile_')) return id.slice('user_profile_'.length).toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id)) return id.toLowerCase();
  return null;
};

// Jadwal berikutnya pukul 02.00 WIB (UTC+7 tetap, tanpa DST).
export function computeNextRun(schedule: BackupSchedule, from = new Date()): string | null {
  if (schedule === 'off') return null;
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
  const raw = parseJson(r.rows[0]?.data) || {};
  const schedule: BackupSchedule = ['off', 'daily', 'weekly'].includes(raw.schedule)
    ? raw.schedule
    : DEFAULT_SETTINGS.schedule;
  const settings: BackupSettings = {
    autoEnabled: raw.autoEnabled === true && schedule !== 'off',
    schedule,
    retention: Math.min(MAX_RETENTION, Math.max(1, Number(raw.retention) || DEFAULT_RETENTION)),
    lastRunAt: raw.lastRunAt || null,
    lastStatus: raw.lastStatus === 'success' || raw.lastStatus === 'failed' ? raw.lastStatus : null,
    lastError: String(raw.lastError || ''),
    nextRunAt: raw.nextRunAt || null,
  };
  if (settings.autoEnabled && !settings.nextRunAt) {
    settings.nextRunAt = computeNextRun(settings.schedule);
  }
  if (!settings.autoEnabled) settings.nextRunAt = null;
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
  return list
    .filter((b: any) => b && typeof b === 'object' && b.id && b.createdAt)
    .sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

async function saveIndex(pool: any, backups: BackupMeta[]) {
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [INDEX_KEY, JSON.stringify({ backups })],
  );
}

// Mutex: backup/restore/hapus tidak boleh berjalan bersamaan.
let mutex: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = mutex.then(fn, fn);
  mutex = run.catch(() => {});
  return run;
}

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

async function runBackup(pool: any, trigger: BackupTrigger): Promise<BackupMeta> {
  if (!hasRealDb()) {
    throw new Error('DATABASE_URL Supabase belum terpasang, backup tidak bisa disimpan. Pasang DATABASE_URL di Environment Variables lalu redeploy.');
  }
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();
  try {
    const r = await pool.query(
      `SELECT id, data FROM app_state
       WHERE id LIKE '%@%' OR id LIKE 'user_profile_%' OR id = ANY($1::text[])
       ORDER BY id`,
      [USER_KEYS],
    );
    const rows = (r.rows || [])
      .map((row: any) => ({ id: String(row.id), data: parseJson(row.data) }))
      .filter((row: any) => isUserRowId(row.id) && !row.id.startsWith(PAYLOAD_PREFIX));
    const payload = { id, createdAt, trigger, rows };
    const serialized = JSON.stringify(payload);
    const sizeBytes = Buffer.byteLength(serialized, 'utf8');
    if (sizeBytes > MAX_BACKUP_BYTES) {
      throw new Error(`Ukuran backup ${(sizeBytes / 1024 / 1024).toFixed(1)} MB melewati batas aman 25 MB untuk kuota Supabase gratis. Backup dibatalkan agar database tidak penuh.`);
    }
    const checksum = crypto.createHash('sha256').update(serialized).digest('hex');
    const userCount = new Set(rows.map((row: any) => emailOfRowId(row.id)).filter(Boolean)).size;
    await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
      [PAYLOAD_PREFIX + id, serialized],
    );
    const meta: BackupMeta = {
      id, createdAt, trigger, status: 'success',
      rowCount: rows.length, userCount, sizeBytes, checksum, error: '',
    };
    const settings = await loadSettings(pool);
    const index = await loadIndex(pool);
    await saveIndex(pool, [meta, ...index]);
    await pruneBackups(pool, settings.retention, new Set([id]));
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

async function restoreBackup(pool: any, backupId: string): Promise<{ restoredRows: number; safetyBackupId: string }> {
  if (!hasRealDb()) {
    throw new Error('DATABASE_URL Supabase belum terpasang, restore tidak bisa dijalankan.');
  }
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [PAYLOAD_PREFIX + backupId]);
  const payload = parseJson(r.rows[0]?.data);
  if (!payload || !Array.isArray(payload.rows)) {
    throw new Error('Backup tidak ditemukan atau isinya rusak. Restore dibatalkan, data saat ini tidak diubah.');
  }
  const rows = payload.rows
    .map((row: any) => ({ id: String(row?.id || ''), data: row?.data ?? null }))
    .filter((row: any) => isUserRowId(row.id) && !row.id.startsWith(PAYLOAD_PREFIX));
  if (!rows.length) {
    throw new Error('Backup ini tidak berisi baris data user yang sah. Restore dibatalkan.');
  }
  // Backup pengaman kondisi saat ini dulu, agar restore bisa dibatalkan
  // dengan memulihkan backup pengaman tersebut.
  const safety = await runBackup(pool, 'pre-restore');
  // Satu pernyataan atomik: semua baris kembali bersamaan atau tidak sama sekali.
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at)
     SELECT x.id, x.data, NOW()
     FROM jsonb_to_recordset($1::jsonb) AS x(id text, data jsonb)
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
    [JSON.stringify(rows)],
  );
  return { restoredRows: rows.length, safetyBackupId: safety.id };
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
      const schedule: BackupSchedule = ['off', 'daily', 'weekly'].includes(req.body?.schedule)
        ? req.body.schedule
        : 'daily';
      const autoEnabled = req.body?.autoEnabled === true && schedule !== 'off';
      const retention = Math.min(
        MAX_RETENTION,
        Math.max(1, Math.floor(Number(req.body?.retention) || DEFAULT_RETENTION)),
      );
      const saved = await withLock(async () => {
        const prev = await loadSettings(pool);
        const next: BackupSettings = {
          ...prev,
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
      if (!backupId) {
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

  app.delete('/api/admin/db-backup/:id', async (req, res) => {
    try {
      if (!hasRealDb()) {
        return res.status(503).json({ success: false, error: 'DATABASE_URL Supabase belum terpasang.' });
      }
      const id = String(req.params.id || '').trim();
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

  // Penjadwal auto di dalam proses: cek tiap 15 menit apakah jadwal
  // 02.00 WIB sudah lewat. Tanpa DATABASE_URL tidak melakukan apa pun.
  const timer = setInterval(async () => {
    try {
      if (!hasRealDb()) return;
      const settings = await loadSettings(pool);
      if (!settings.autoEnabled || !settings.nextRunAt) return;
      if (new Date(settings.nextRunAt).getTime() > Date.now()) return;
      await withLock(() => runBackup(pool, 'auto'));
      console.log('[DB Backup] Backup otomatis selesai.');
    } catch (err: any) {
      console.error('[DB Backup] Backup otomatis gagal:', safeError(err));
    }
  }, 15 * 60 * 1000);
  if (typeof (timer as any).unref === 'function') (timer as any).unref();
}
