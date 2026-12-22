import React, { useCallback, useEffect, useRef, useState } from 'react';
import { adminConfirm } from '../../components/admin/AdminFeedback';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  DatabaseBackup,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  XCircle,
} from 'lucide-react';

type BackupSchedule = 'off' | 'every30m' | 'daily' | 'weekly';

const SCHEDULE_LABEL: Record<BackupSchedule, string> = {
  every30m: 'Setiap 30 menit',
  daily: 'Harian, 02.00 WIB',
  weekly: 'Mingguan, Senin 02.00 WIB',
  off: 'Mati',
};

type BackupSettings = {
  autoEnabled: boolean;
  schedule: BackupSchedule;
  retention: number;
  lastRunAt: string | null;
  lastStatus: 'success' | 'failed' | null;
  lastError: string;
  nextRunAt: string | null;
};

type BackupMeta = {
  id: string;
  createdAt: string;
  trigger: 'manual' | 'auto' | 'pre-restore';
  status: 'success' | 'failed';
  rowCount: number;
  userCount: number;
  sizeBytes: number;
  checksum: string;
  error: string;
};

const token = (): string => {
  try { return localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || ''; }
  catch { return ''; }
};

const TRIGGER_LABEL: Record<BackupMeta['trigger'], string> = {
  manual: 'Manual',
  auto: 'Otomatis',
  'pre-restore': 'Pengaman sebelum restore',
};

const FORMAT_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;
const cleanText = (v: unknown, cap: number): string =>
  typeof v === 'string'
    ? Array.from(v.normalize('NFKC').replace(FORMAT_RE, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')).slice(0, cap).join('')
    : '';
const serverError = (data: any, fallback: string): string => cleanText(data?.error, 300).trim() || fallback;
// Boolean bentuk kata/angka dari DB/spreadsheet: "false"/"0"/"nonaktif" tidak boleh jadi true.
const boolValue = (v: unknown, fallback = false): boolean => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : fallback;
  if (typeof v === 'string') {
    const t = v.normalize('NFKC').replace(FORMAT_RE, '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (['true', '1', '01', '001', 'ya', 'aktif', 'on', 'enabled', 'yes'].includes(t)) return true;
    if (['false', '0', '00', '000', 'tidak', 'nonaktif', 'off', 'disabled', 'no', ''].includes(t)) return false;
  }
  return fallback;
};
const foldDigits = (v: string): string =>
  v.normalize('NFKC').replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (c) => String(c.charCodeAt(0) % 10));
const strictCount = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.min(1e12, Math.floor(v)) : 0;
  if (typeof v === 'string') {
    const t = foldDigits(v).replace(FORMAT_RE, '').trim();
    if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Math.min(1e12, Number(t.replace(/[.,]/g, '')));
    if (/^\d+$/.test(t)) return Math.min(1e12, Number(t));
  }
  return 0;
};
const parseDateMs = (v: unknown): number => {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e11 ? v * 1000 : v;
  if (typeof v !== 'string') return NaN;
  const t = foldDigits(v).replace(FORMAT_RE, '').trim();
  if (/^\d{9,13}$/.test(t)) { const n = Number(t); return n < 1e11 ? n * 1000 : n; }
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/);
  if (!iso) return NaN;
  const [, y, mo, d, hh = '0', mm = '0', ss = '0'] = iso;
  const check = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (check.getUTCFullYear() !== Number(y) || check.getUTCMonth() !== Number(mo) - 1 || check.getUTCDate() !== Number(d)) return NaN;
  if (Number(hh) > 23 || Number(mm) > 59 || Number(ss) > 59) return NaN;
  return new Date(t).getTime();
};
const isoOrNull = (v: unknown): string | null => {
  const ms = parseDateMs(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};
const formatTime = (v: unknown): string => {
  const ms = parseDateMs(v);
  if (!Number.isFinite(ms)) return '-';
  return new Date(ms).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) + ' WIB';
};
const formatSize = (v: unknown): string => {
  const bytes = strictCount(v);
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
};
const normKey = (v: unknown): string => cleanText(v, 80).trim().toLowerCase().replace(/[\s_-]+/g, '');
const normalizeSchedule = (v: unknown): BackupSchedule => {
  const t = normKey(v);
  if (['every30m', '30m', '30menit', 'setiap30menit', 'every30minutes'].includes(t)) return 'every30m';
  if (['daily', 'harian', 'setiaphari'].includes(t)) return 'daily';
  if (['weekly', 'mingguan', 'setiapminggu'].includes(t)) return 'weekly';
  return 'off';
};
const normalizeMaxRetention = (v: unknown): number => Math.min(100, Math.max(1, strictCount(v) || 14));
const normalizeSettings = (raw: unknown, maxRetention: number): BackupSettings | null => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as any;
  const schedule = normalizeSchedule(r.schedule);
  const status = normKey(r.lastStatus);
  return {
    autoEnabled: boolValue(r.autoEnabled, false) && schedule !== 'off',
    schedule,
    retention: Math.min(maxRetention, Math.max(1, strictCount(r.retention) || 12)),
    lastRunAt: isoOrNull(r.lastRunAt),
    lastStatus: ['success', 'berhasil', 'sukses'].includes(status) ? 'success'
      : ['failed', 'gagal', 'error'].includes(status) ? 'failed' : null,
    lastError: cleanText(r.lastError, 300).trim(),
    nextRunAt: isoOrNull(r.nextRunAt),
  };
};
const normalizeBackupMeta = (raw: unknown): BackupMeta | null => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as any;
  const id = cleanText(r.id, 120).trim();
  const createdAt = isoOrNull(r.createdAt);
  if (!id || !createdAt) return null;
  const triggerKey = normKey(r.trigger);
  const statusKey = normKey(r.status);
  return {
    id,
    createdAt,
    trigger: ['auto', 'otomatis', 'scheduled', 'terjadwal'].includes(triggerKey) ? 'auto'
      : ['prerestore', 'pengamansebelumrestore', 'safety'].includes(triggerKey) ? 'pre-restore' : 'manual',
    status: ['success', 'berhasil', 'sukses'].includes(statusKey) ? 'success' : 'failed',
    rowCount: strictCount(r.rowCount),
    userCount: strictCount(r.userCount),
    sizeBytes: strictCount(r.sizeBytes),
    checksum: cleanText(r.checksum, 128).trim(),
    error: cleanText(r.error, 300).trim(),
  };
};
const normalizeBackups = (raw: unknown): BackupMeta[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: BackupMeta[] = [];
  for (const item of raw) {
    const meta = normalizeBackupMeta(item);
    if (!meta || seen.has(meta.id)) continue;
    seen.add(meta.id);
    out.push(meta);
    if (out.length >= 200) break;
  }
  return out.sort((a, b) => parseDateMs(b.createdAt) - parseDateMs(a.createdAt));
};
const unwrapData = (data: any): any => {
  if (typeof data !== 'string') return data;
  try { return JSON.parse(data); } catch { return null; }
};
const fetchTimeout = async (url: string, init: RequestInit = {}, timeoutMs = 15000): Promise<Response> => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try { return await fetch(url, { ...init, signal: ctrl.signal }); }
  finally { clearTimeout(timer); }
};
const errorMessage = (e: unknown, fallback: string): string => {
  if (e instanceof DOMException && e.name === 'AbortError') return 'Permintaan terlalu lama, coba lagi.';
  return cleanText(e instanceof Error ? e.message : '', 300).trim() || fallback;
};
const normalizeConfirm = (v: string): string =>
  foldDigits(v).replace(FORMAT_RE, '').trim().toUpperCase();

export const AdminDbBackup: React.FC = () => {
  const [settings, setSettings] = useState<BackupSettings | null>(null);
  const [backups, setBackups] = useState<BackupMeta[]>([]);
  const [dbConnected, setDbConnected] = useState(true);
  const [maxRetention, setMaxRetention] = useState(14);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [schedule, setSchedule] = useState<BackupSchedule>('every30m');
  const [retention, setRetention] = useState('12');
  const [restoreTarget, setRestoreTarget] = useState<BackupMeta | null>(null);
  const [restoreConfirm, setRestoreConfirm] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const dirtyRef = useRef(false);
  const loadSeqRef = useRef(0);
  const busyRef = useRef(false);

  const load = useCallback(async (forceSyncForm = false, silent = false) => {
    const seq = ++loadSeqRef.current;
    if (!silent) { setLoading(true); setError(''); }
    try {
      const res = await fetchTimeout('/api/admin/db-backup', {
        headers: { Authorization: `Bearer ${token()}` },
      });
      const data = unwrapData(await res.json().catch(() => null));
      if (seq !== loadSeqRef.current) return;
      if (!res.ok || data?.success !== true) throw new Error(serverError(data, 'Gagal memuat status backup.'));
      const max = normalizeMaxRetention(data.maxRetention);
      const nextSettings = normalizeSettings(data.settings, max);
      setSettings(nextSettings);
      setBackups(normalizeBackups(data.backups));
      setDbConnected(boolValue(data.dbConnected, true));
      setMaxRetention(max);
      if (nextSettings && (forceSyncForm || !dirtyRef.current)) {
        setAutoEnabled(nextSettings.autoEnabled);
        setSchedule(nextSettings.schedule);
        setRetention(String(nextSettings.retention));
        dirtyRef.current = false;
      }
    } catch (e) {
      if (seq === loadSeqRef.current) setError(errorMessage(e, 'Gagal memuat status backup.'));
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, []);

  const realtime = useAdminRealtime(() => load(false, true));

  useEffect(() => {
    if (!restoreTarget || restoring) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setRestoreTarget(null); setRestoreConfirm(''); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [restoreTarget, restoring]);

  const runNow = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setRunning(true);
    setError('');
    setNotice('');
    try {
      const res = await fetchTimeout('/api/admin/db-backup/run', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }, 120000);
      const data = unwrapData(await res.json().catch(() => null));
      if (!res.ok || data?.success !== true) throw new Error(serverError(data, 'Backup gagal.'));
      const meta = normalizeBackupMeta(data.backup);
      setNotice(meta
        ? `Backup selesai: ${meta.userCount} user, ${meta.rowCount} baris, ${formatSize(meta.sizeBytes)}.`
        : 'Backup selesai.');
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Backup gagal.'));
      await load();
    } finally {
      busyRef.current = false;
      setRunning(false);
    }
  };

  const saveSchedule = async () => {
    if (busyRef.current) return;
    const retentionText = foldDigits(retention).replace(FORMAT_RE, '').trim();
    if (!/^\d+$/.test(retentionText)) {
      setError(`Retensi wajib bilangan bulat 1-${maxRetention}.`);
      return;
    }
    const retentionValue = Number(retentionText);
    if (retentionValue < 1 || retentionValue > maxRetention) {
      setError(`Retensi wajib bilangan bulat 1-${maxRetention}.`);
      return;
    }
    busyRef.current = true;
    setSavingSettings(true);
    setError('');
    setNotice('');
    try {
      const res = await fetchTimeout('/api/admin/db-backup/settings', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoEnabled: autoEnabled && schedule !== 'off', schedule, retention: retentionValue }),
      });
      const data = unwrapData(await res.json().catch(() => null));
      if (!res.ok || data?.success !== true) throw new Error(serverError(data, 'Gagal menyimpan jadwal backup.'));
      const saved = normalizeSettings(data.settings, maxRetention);
      setNotice(saved?.autoEnabled
        ? `Autobackup aktif: ${SCHEDULE_LABEL[saved.schedule]}. Berikutnya ${formatTime(saved.nextRunAt)}.`
        : 'Backup otomatis dimatikan. Backup manual tetap bisa dijalankan kapan saja.');
      dirtyRef.current = false;
      await load(true);
    } catch (e) {
      setError(errorMessage(e, 'Gagal menyimpan jadwal backup.'));
    } finally {
      busyRef.current = false;
      setSavingSettings(false);
    }
  };

  const doRestore = async () => {
    if (busyRef.current || !restoreTarget) return;
    if (normalizeConfirm(restoreConfirm) !== 'PULIHKAN') return;
    busyRef.current = true;
    setRestoring(true);
    setError('');
    setNotice('');
    try {
      const res = await fetchTimeout('/api/admin/db-backup/restore', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ backupId: restoreTarget.id, confirm: 'PULIHKAN' }),
      }, 120000);
      const data = unwrapData(await res.json().catch(() => null));
      if (!res.ok || data?.success !== true) throw new Error(serverError(data, 'Restore gagal.'));
      const restoredRows = strictCount(data.restoredRows);
      setNotice(restoredRows
        ? `Restore selesai: ${restoredRows} baris database dipulihkan. Backup pengaman kondisi sebelum restore tersimpan di riwayat.`
        : 'Restore selesai. Backup pengaman kondisi sebelum restore tersimpan di riwayat.');
      setRestoreTarget(null);
      setRestoreConfirm('');
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Restore gagal.'));
    } finally {
      busyRef.current = false;
      setRestoring(false);
    }
  };

  const deleteBackup = async (meta: BackupMeta) => {
    if (busyRef.current || deletingId || restoring) return;
    busyRef.current = true;
    if (!(await adminConfirm(`Hapus backup ${formatTime(meta.createdAt)}? Backup yang dihapus tidak bisa dipulihkan.`, { title: 'Hapus backup', confirmLabel: 'Hapus backup' }))) { busyRef.current = false; return; }
    setDeletingId(meta.id);
    setError('');
    setNotice('');
    try {
      const res = await fetchTimeout(`/api/admin/db-backup/${encodeURIComponent(meta.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token()}` },
      });
      const data = unwrapData(await res.json().catch(() => null));
      if (!res.ok || data?.success !== true) throw new Error(serverError(data, 'Gagal menghapus backup.'));
      setNotice('Backup dihapus.');
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Gagal menghapus backup.'));
    } finally {
      busyRef.current = false;
      setDeletingId('');
    }
  };

  const lastSuccess = backups.find((b) => b.status === 'success');
  const anyBusy = running || savingSettings || restoring || Boolean(deletingId);

  return (
    <div className="space-y-6">
      <AdminRealtimeBadge lastUpdated={realtime.lastUpdated} refreshing={realtime.refreshing} onRefresh={realtime.refreshNow} intervalSeconds={realtime.intervalSeconds} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <DatabaseBackup className="w-6 h-6 text-[#2563EB]" /> Backup Database
          </h1>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Seluruh database tersimpan di Supabase dan dibackup otomatis setiap 30 menit
            (kredensial admin, secret 2FA, dan kode OTP tidak ikut tersalin). Halaman ini
            hanya menampilkan statistik total, tidak pernah saldo atau data per user.
          </p>
        </div>
        <button
          onClick={() => load()}
          disabled={loading || anyBusy}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 min-h-[44px] text-sm text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className="w-4 h-4" /> Muat Ulang
        </button>
      </div>

      {!dbConnected && (
        <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm text-amber-200 flex gap-2">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>
            DATABASE_URL Supabase belum terpasang di server, jadi backup belum bisa disimpan.
            Pasang DATABASE_URL di Environment Variables Altare lalu redeploy.
          </span>
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">{error} <button onClick={() => load(true)} className="ml-2 min-h-[44px] underline">Coba Lagi</button></div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-emerald-400/40 bg-emerald-400/10 p-4 text-sm text-emerald-200">{notice}</div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <p className="text-xs uppercase tracking-wide text-slate-400">Status terakhir</p>
          {settings?.lastStatus === 'success' ? (
            <p className="mt-2 flex items-center gap-2 font-semibold text-emerald-300">
              <CheckCircle2 className="w-5 h-5" /> Berhasil
            </p>
          ) : settings?.lastStatus === 'failed' ? (
            <p className="mt-2 flex items-center gap-2 font-semibold text-rose-300">
              <XCircle className="w-5 h-5" /> Gagal
            </p>
          ) : (
            <p className="mt-2 font-semibold text-slate-300">Belum pernah backup</p>
          )}
          <p className="mt-1 text-sm text-slate-400">{formatTime(settings?.lastRunAt || null)}</p>
          {settings?.lastStatus === 'failed' && settings.lastError && (
            <p className="mt-1 text-xs text-rose-300">{settings.lastError}</p>
          )}
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <p className="text-xs uppercase tracking-wide text-slate-400">Backup sukses terakhir</p>
          <p className="mt-2 font-semibold text-white">
            {lastSuccess ? `${lastSuccess.userCount} user, ${lastSuccess.rowCount} baris` : '-'}
          </p>
          <p className="mt-1 text-sm text-slate-400">
            {lastSuccess ? `${formatSize(lastSuccess.sizeBytes)} pada ${formatTime(lastSuccess.createdAt)}` : 'Belum ada'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <p className="text-xs uppercase tracking-wide text-slate-400">Jadwal otomatis</p>
          <p className="mt-2 font-semibold text-white">
            {settings?.autoEnabled ? SCHEDULE_LABEL[settings.schedule] : 'Mati'}
          </p>
          <p className="mt-1 text-sm text-slate-400">
            {settings?.autoEnabled ? `Berikutnya ${formatTime(settings.nextRunAt)}` : 'Nyalakan autobackup 30 menit di bawah'}
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-4">
        <h2 className="font-semibold text-white flex items-center gap-2">
          <CalendarClock className="w-5 h-5 text-[#2563EB]" /> Backup Manual dan Jadwal Otomatis
        </h2>
        <button
          onClick={runNow}
          disabled={anyBusy || loading}
          className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 min-h-[44px] font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
        >
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <DatabaseBackup className="w-4 h-4" />}
          {running ? 'Sedang backup...' : 'Backup Sekarang'}
        </button>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="flex min-h-[44px] items-center gap-3 text-sm text-slate-200">
            <input
              type="checkbox"
              checked={autoEnabled}
              onChange={(e) => {
                dirtyRef.current = true;
                setAutoEnabled(e.target.checked);
                if (e.target.checked && schedule === 'off') setSchedule('every30m');
              }}
              className="h-5 w-5 shrink-0 accent-[#2563EB]"
            />
            Backup otomatis
          </label>
          <label className="text-sm text-slate-300">
            Jadwal
            <select
              value={schedule}
              onChange={(e) => {
                dirtyRef.current = true;
                const next = e.target.value as BackupSchedule;
                setSchedule(next);
                if (next === 'off') setAutoEnabled(false);
              }}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 min-h-[44px] text-base sm:text-sm text-white"
            >
              <option value="every30m">Setiap 30 menit (bawaan)</option>
              <option value="daily">Harian, 02.00 WIB</option>
              <option value="weekly">Mingguan, Senin 02.00 WIB</option>
              <option value="off">Mati</option>
            </select>
          </label>
          <label className="text-sm text-slate-300">
            Simpan maksimal (retensi)
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={retention}
              onChange={(e) => { dirtyRef.current = true; setRetention(e.target.value); }}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 min-h-[44px] text-base sm:text-sm text-white"
            />
            <span className="text-xs text-slate-500">Backup lama dihapus otomatis, maks {maxRetention} agar hemat kuota.</span>
          </label>
        </div>
        <button
          onClick={saveSchedule}
          disabled={anyBusy || loading}
          className="inline-flex items-center gap-2 rounded-lg border border-[#2563EB]/60 px-4 min-h-[44px] font-semibold text-blue-300 hover:bg-[#1D4ED8]/10 disabled:opacity-50"
        >
          {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Simpan Jadwal
        </button>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
        <h2 className="font-semibold text-white mb-4">Riwayat Backup</h2>
        {loading ? (
          <p className="flex items-center gap-2 text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Memuat riwayat...
          </p>
        ) : backups.length === 0 ? (
          <p className="text-sm text-slate-400">Belum ada backup. Klik Backup Sekarang untuk membuat yang pertama.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <caption className="sr-only">Riwayat backup database</caption>
              <thead>
                <tr className="bg-blue-950/60 border-b-2 border-blue-900/60 text-[13px] font-bold uppercase tracking-wide text-blue-200">
                  <th scope="col" className="py-3 px-3">Waktu</th>
                  <th scope="col" className="py-3 px-3">Jenis</th>
                  <th scope="col" className="py-3 px-3 text-emerald-300">Status</th>
                  <th scope="col" className="py-3 px-3">User / Baris</th>
                  <th scope="col" className="py-3 px-3">Ukuran</th>
                  <th scope="col" className="py-3 px-3">Checksum</th>
                  <th scope="col" className="py-3 px-3">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {backups.map((meta) => (
                  <tr key={meta.id} className="border-b border-slate-800/60 text-slate-200">
                    <td className="py-3 pr-3 whitespace-nowrap">{formatTime(meta.createdAt)}</td>
                    <td className="py-3 pr-3">{TRIGGER_LABEL[meta.trigger] || meta.trigger}</td>
                    <td className="py-3 pr-3">
                      {meta.status === 'success' ? (
                        <span className="rounded-full border border-emerald-400/40 bg-emerald-400/15 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                          Berhasil
                        </span>
                      ) : (
                        <span
                          className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-xs font-semibold text-rose-300"
                          title={meta.error}
                        >
                          Gagal
                        </span>
                      )}
                      {meta.status === 'failed' && meta.error && (
                        <p className="mt-1 max-w-xs text-xs text-rose-300">{meta.error}</p>
                      )}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      {meta.status === 'success' ? `${meta.userCount} user / ${meta.rowCount} baris` : '-'}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      {meta.status === 'success' ? formatSize(meta.sizeBytes) : '-'}
                    </td>
                    <td className="py-3 pr-3 font-mono text-xs text-slate-400">
                      {meta.checksum ? Array.from(meta.checksum).slice(0, 12).join('') : '-'}
                    </td>
                    <td className="py-3">
                      <div className="flex gap-2">
                        {meta.status === 'success' && (
                          <button
                            disabled={anyBusy}
                            onClick={() => { setRestoreTarget(meta); setRestoreConfirm(''); }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#2563EB]/60 px-2.5 min-h-[44px] text-xs font-semibold text-blue-300 hover:bg-[#2563EB]/10"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Restore
                          </button>
                        )}
                        <button
                          onClick={() => deleteBackup(meta)}
                          disabled={anyBusy}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 min-h-[44px] text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                        >
                          {deletingId === meta.id
                            ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            : <Trash2 className="w-3.5 h-3.5" />}
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {restoreTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
          <div role="alertdialog" aria-modal="true" aria-label="Konfirmasi Restore" className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-amber-400/40 bg-slate-900 p-5 space-y-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-400" /> Konfirmasi Restore
            </h2>
            <p className="text-sm text-slate-300">
              Database akan dikembalikan ke kondisi backup {formatTime(restoreTarget.createdAt)}
              {' '}({restoreTarget.userCount} user, {restoreTarget.rowCount} baris). Perubahan user
              setelah waktu itu akan tertimpa. Sebelum restore, sistem otomatis membuat backup
              pengaman kondisi saat ini.
            </p>
            <label className="block text-sm text-slate-300">
              Ketik <span className="font-mono font-bold text-amber-300">PULIHKAN</span> untuk melanjutkan
              <input
                autoFocus
                value={restoreConfirm}
                onChange={(e) => setRestoreConfirm(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 min-h-[44px] text-base sm:text-sm text-white"
                placeholder="PULIHKAN"
                autoComplete="off"
              />
            </label>
            <div className="flex gap-3">
              <button
                disabled={restoring}
                onClick={() => { setRestoreTarget(null); setRestoreConfirm(''); }}
                className="flex-1 rounded-lg border border-slate-700 px-4 min-h-[44px] font-semibold text-slate-200 hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                onClick={doRestore}
                disabled={restoring || normalizeConfirm(restoreConfirm) !== 'PULIHKAN'}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 min-h-[44px] font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
              >
                {restoring ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                {restoring ? 'Memulihkan...' : 'Restore Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
