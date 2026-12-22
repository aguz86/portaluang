import React, { useCallback, useState } from 'react';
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

const token = () => localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || '';

const TRIGGER_LABEL: Record<BackupMeta['trigger'], string> = {
  manual: 'Manual',
  auto: 'Otomatis',
  'pre-restore': 'Pengaman sebelum restore',
};

const formatTime = (iso: string | null) => {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) + ' WIB';
};

const formatSize = (bytes: number) => {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
};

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
  const [retention, setRetention] = useState(12);
  const [restoreTarget, setRestoreTarget] = useState<BackupMeta | null>(null);
  const [restoreConfirm, setRestoreConfirm] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [deletingId, setDeletingId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/db-backup', {
        headers: { Authorization: `Bearer ${token()}` },
      });
      const data = await res.json().catch(()=>null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Gagal memuat status backup.');
      setSettings(data.settings&&typeof data.settings==='object'?data.settings:null);
      setBackups(Array.isArray(data.backups)?data.backups.filter((b:any)=>b&&typeof b.id==='string'&&typeof b.createdAt==='string'):[]);
      setDbConnected(data.dbConnected !== false);
      if (data.maxRetention) setMaxRetention(data.maxRetention);
      setAutoEnabled(Boolean(data.settings?.autoEnabled));
      setSchedule(data.settings?.schedule || 'every30m');
      setRetention(Number(data.settings?.retention) || 12);
    } catch (e: any) {
      setError(e.message || 'Gagal memuat status backup.');
    } finally {
      setLoading(false);
    }
  }, []);

  const realtime = useAdminRealtime(load);

  const runNow = async () => {
    setRunning(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/db-backup/run', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(()=>null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Backup gagal.');
      setNotice(
        `Backup selesai: ${data.backup.userCount} user, ${data.backup.rowCount} baris, ${formatSize(data.backup.sizeBytes)}.`,
      );
      await load();
    } catch (e: any) {
      setError(e.message || 'Backup gagal.');
      await load();
    } finally {
      setRunning(false);
    }
  };

  const saveSchedule = async () => {
    setSavingSettings(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/db-backup/settings', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoEnabled, schedule, retention: Math.min(maxRetention, Math.max(1, Math.floor(retention)||1)) }),
      });
      const data = await res.json().catch(()=>null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Gagal menyimpan jadwal backup.');
      setNotice(
        data.settings.autoEnabled
          ? `Autobackup aktif: ${SCHEDULE_LABEL[data.settings.schedule as BackupSchedule] || data.settings.schedule}. Berikutnya ${formatTime(data.settings.nextRunAt)}.`
          : 'Backup otomatis dimatikan. Backup manual tetap bisa dijalankan kapan saja.',
      );
      await load();
    } catch (e: any) {
      setError(e.message || 'Gagal menyimpan jadwal backup.');
    } finally {
      setSavingSettings(false);
    }
  };

  const doRestore = async () => { if(restoring) return;
    if (!restoreTarget) return;
    setRestoring(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/db-backup/restore', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ backupId: restoreTarget.id, confirm: restoreConfirm.trim() }),
      });
      const data = await res.json().catch(()=>null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Restore gagal.');
      setNotice(
        `Restore selesai: ${data.restoredRows} baris database dipulihkan. Backup pengaman kondisi sebelum restore tersimpan di riwayat.`,
      );
      setRestoreTarget(null);
      setRestoreConfirm('');
      await load();
    } catch (e: any) {
      setError(e.message || 'Restore gagal.');
    } finally {
      setRestoring(false);
    }
  };

  const deleteBackup = async (meta: BackupMeta) => { if (deletingId || restoring) return;
    if (!(await adminConfirm(`Hapus backup ${formatTime(meta.createdAt)}? Backup yang dihapus tidak bisa dipulihkan.`, { title: 'Hapus backup', confirmLabel: 'Hapus backup' }))) return;
    setDeletingId(meta.id);
    setError('');
    try {
      const res = await fetch(`/api/admin/db-backup/${encodeURIComponent(meta.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token()}` },
      });
      const data = await res.json().catch(()=>null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Gagal menghapus backup.');
      setNotice('Backup dihapus.');
      await load();
    } catch (e: any) {
      setError(e.message || 'Gagal menghapus backup.');
    } finally {
      setDeletingId('');
    }
  };

  const lastSuccess = backups.find((b) => b.status === 'success');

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
          onClick={load}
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
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">{error} <button onClick={load} className="ml-2 min-h-[44px] underline">Coba Lagi</button></div>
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
          disabled={running || loading}
          className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 min-h-[44px] font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
        >
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <DatabaseBackup className="w-4 h-4" />}
          {running ? 'Sedang backup...' : 'Backup Sekarang'}
        </button>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="flex items-center gap-3 text-sm text-slate-200">
            <input
              type="checkbox"
              checked={autoEnabled}
              onChange={(e) => setAutoEnabled(e.target.checked)}
              className="h-5 w-5 accent-[#2563EB]"
            />
            Backup otomatis
          </label>
          <label className="text-sm text-slate-300">
            Jadwal
            <select
              value={schedule}
              onChange={(e) => setSchedule(e.target.value as BackupSchedule)}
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
              type="number"
              min={1}
              max={maxRetention}
              value={retention}
              onChange={(e) => setRetention(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 min-h-[44px] text-base sm:text-sm text-white"
            />
            <span className="text-xs text-slate-500">Backup lama dihapus otomatis, maks {maxRetention} agar hemat kuota.</span>
          </label>
        </div>
        <button
          onClick={saveSchedule}
          disabled={savingSettings || loading}
          className="inline-flex items-center gap-2 rounded-lg border border-[#2563EB]/60 px-4 min-h-[44px] font-semibold text-emerald-300 hover:bg-[#1D4ED8]/10 disabled:opacity-50"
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
              <thead>
                <tr className="bg-blue-950/60 border-b-2 border-blue-900/60 text-[13px] font-bold uppercase tracking-wide text-blue-200">
                  <th className="py-3 px-3">Waktu</th>
                  <th className="py-3 px-3">Jenis</th>
                  <th className="py-3 px-3 text-emerald-300">Status</th>
                  <th className="py-3 px-3">User / Baris</th>
                  <th className="py-3 px-3">Ukuran</th>
                  <th className="py-3 px-3">Checksum</th>
                  <th className="py-3 px-3">Aksi</th>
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
                      {meta.checksum ? meta.checksum.slice(0, 12) : '-'}
                    </td>
                    <td className="py-3">
                      <div className="flex gap-2">
                        {meta.status === 'success' && (
                          <button
                            onClick={() => { setRestoreTarget(meta); setRestoreConfirm(''); }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#2563EB]/60 px-2.5 min-h-[44px] text-xs font-semibold text-blue-300 hover:bg-[#2563EB]/10"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Restore
                          </button>
                        )}
                        <button
                          onClick={() => deleteBackup(meta)}
                          disabled={deletingId === meta.id}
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
                value={restoreConfirm}
                onChange={(e) => setRestoreConfirm(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 min-h-[44px] text-base sm:text-sm text-white"
                placeholder="PULIHKAN"
                autoComplete="off"
              />
            </label>
            <div className="flex gap-3">
              <button
                onClick={() => { setRestoreTarget(null); setRestoreConfirm(''); }}
                className="flex-1 rounded-lg border border-slate-700 px-4 min-h-[44px] font-semibold text-slate-200 hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                onClick={doRestore}
                disabled={restoring || restoreConfirm.trim() !== 'PULIHKAN'}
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
