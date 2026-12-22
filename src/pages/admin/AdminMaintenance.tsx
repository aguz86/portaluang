import React, { useRef, useState } from 'react';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';
import { adminToast } from '../../components/admin/AdminFeedback';
import {
  Wrench,
  Gift,
  CalendarPlus,
  Users,
  CheckCircle2,
  AlertTriangle,
  Search,
  Send,
  Mail,
  FileText,
  Save,
  RefreshCw,
  Clock,
  Download,
  Sparkles,
} from 'lucide-react';

interface ManagedUser {
  id: string;
  name: string;
  email: string;
  subscription: {
    planId?: string;
    planName?: string;
    status?: string;
    expiresAt?: string;
    durationDays?: number;
  } | null;
  createdAt?: string | null;
}

interface CompensationLog {
  id: string;
  createdAt: string;
  bonusDays: number;
  targetMode: string;
  reason: string;
  affectedCount: number;
  invoicesCreated: number;
  emailsSent: number;
  telegramSent: number;
  sampleInvoices?: Array<{
    email: string;
    name: string;
    invoiceId: string | null;
    newExpiresAt: string;
  }>;
}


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
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  if (typeof v === 'string') {
    const t = foldDigits(v).replace(FORMAT_RE, '').trim();
    if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ''));
    if (/^\d+$/.test(t)) return Number(t);
  }
  return 0;
};
const parseDateMs = (v: unknown): number => {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e11 ? v * 1000 : v;
  if (typeof v !== 'string') return NaN;
  const t = foldDigits(v).replace(FORMAT_RE, '').trim();
  if (/^\d{9,13}$/.test(t)) { const n = Number(t); return n < 1e11 ? n * 1000 : n; }
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/);
  if (iso) {
    const [, y, mo, d] = iso;
    const check = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
    if (check.getUTCFullYear() !== Number(y) || check.getUTCMonth() !== Number(mo) - 1 || check.getUTCDate() !== Number(d)) return NaN;
  }
  return new Date(t).getTime();
};
const normKey = (v: unknown): string => cleanText(v, 80).trim().toLowerCase().replace(/[\s_-]+/g, '');
const isTrialPlan = (planId: unknown, planName: unknown): boolean =>
  ['freetrial', 'trial', 'uji', 'ujicoba'].includes(normKey(planId)) || /trial|uji coba/i.test(cleanText(planName, 80));
const normalizeUsers = (raw: unknown): ManagedUser[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>(); const out: ManagedUser[] = [];
  for (const u of raw) {
    if (!u || typeof u !== 'object' || Array.isArray(u)) continue;
    const email = cleanText((u as any).email, 254).trim();
    const key = email.toLowerCase();
    if (!email || !email.includes('@') || seen.has(key)) continue;
    seen.add(key);
    const sub = (u as any).subscription;
    out.push({
      id: cleanText((u as any).id, 80) || email,
      name: cleanText((u as any).name, 100).trim() || email,
      email,
      subscription: sub && typeof sub === 'object' && !Array.isArray(sub) ? {
        planId: cleanText(sub.planId, 60), planName: cleanText(sub.planName, 80),
        status: cleanText(sub.status, 40), expiresAt: typeof sub.expiresAt === 'string' || typeof sub.expiresAt === 'number' ? String(sub.expiresAt) : undefined,
        durationDays: strictCount(sub.durationDays),
      } : null,
      createdAt: typeof (u as any).createdAt === 'string' ? (u as any).createdAt : null,
    });
    if (out.length >= 5000) break;
  }
  return out;
};
const normalizeLogs = (raw: unknown): CompensationLog[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>(); const out: CompensationLog[] = [];
  for (const l of raw) {
    if (!l || typeof l !== 'object' || Array.isArray(l)) continue;
    const id = cleanText((l as any).id, 80) || `log-${out.length}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const samples = Array.isArray((l as any).sampleInvoices) ? (l as any).sampleInvoices : [];
    out.push({
      id,
      createdAt: typeof (l as any).createdAt === 'string' || typeof (l as any).createdAt === 'number' ? String((l as any).createdAt) : '',
      bonusDays: strictCount((l as any).bonusDays),
      targetMode: cleanText((l as any).targetMode, 60),
      reason: cleanText((l as any).reason, 300),
      affectedCount: strictCount((l as any).affectedCount),
      invoicesCreated: strictCount((l as any).invoicesCreated),
      emailsSent: strictCount((l as any).emailsSent),
      telegramSent: strictCount((l as any).telegramSent),
      sampleInvoices: samples.filter((x: any) => x && typeof x === 'object' && !Array.isArray(x)).slice(0, 10).map((x: any) => ({
        email: cleanText(x.email, 254), name: cleanText(x.name, 100),
        invoiceId: cleanText(x.invoiceId, 80).trim() || null,
        newExpiresAt: typeof x.newExpiresAt === 'string' ? x.newExpiresAt : '',
      })),
    });
    if (out.length >= 200) break;
  }
  return out;
};
const fetchTimeout = async (url: string, init: RequestInit = {}): Promise<Response> => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try { return await fetch(url, { ...init, signal: ctrl.signal }); }
  finally { clearTimeout(timer); }
};

export const AdminMaintenance: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [savingMaint, setSavingMaint] = useState(false);
  const [extending, setExtending] = useState(false);

  // Maintenance & Compensation Notification Config
  const [maintenance, setMaintenance] = useState(false);
  const [maintenanceTitle, setMaintenanceTitle] = useState('Sistem Sedang Dalam Pemeliharaan');
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    'Kami sedang melakukan pemeliharaan dan peningkatan server agar layanan semakin cepat & stabil. Data keuangan Anda tetap aman.'
  );
  const [maintenanceEstimatedEnd, setMaintenanceEstimatedEnd] = useState('');
  const [compensationBannerEnabled, setCompensationBannerEnabled] = useState(false);
  const [compensationBannerText, setCompensationBannerText] = useState(
    'Sebagai bentuk apresiasi atas kesabaran Anda selama maintenance, seluruh pengguna aktif berhak menerima kompensasi tambahan masa langganan.'
  );

  // Extend Subscription State
  const [targetMode, setTargetMode] = useState<'active_paid' | 'active_all' | 'all_users' | 'selected'>('active_paid');
  const [bonusDays, setBonusDays] = useState<number>(1);
  const [bonusDaysText, setBonusDaysText] = useState('1');
  const [reason, setReason] = useState('Kompensasi Maintenance Server');
  const [createInvoice, setCreateInvoice] = useState(true);
  const [sendEmailNotification, setSendEmailNotification] = useState(true);
  const [sendTelegramNotification, setSendTelegramNotification] = useState(true);
  const [enableCompensationBanner, setEnableCompensationBanner] = useState(true);

  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [logs, setLogs] = useState<CompensationLog[]>([]);

  const [maintToast, setMaintToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [extendResult, setExtendResult] = useState<{
    type: 'success' | 'error';
    text: string;
    details?: any;
  } | null>(null);

  const dirtyRef = useRef(false);
  const busyRef = useRef(false);
  const markDirty = () => { dirtyRef.current = true; };
  const getToken = () => { try { return localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || ''; } catch { return ''; } };

  // silent = polling realtime (tanpa spinner); force = timpa editan belum
  // disimpan (hanya Coba Lagi eksplisit). Dua sumbu berbeda, jangan dicampur.
  const fetchOverview = async (silent = false, force = false) => {
    if (!silent) { setLoading(true); setLoadError(null); }
    try {
      const res = await fetchTimeout('/api/admin/maintenance-compensation', {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.success !== true) {
        throw new Error(serverError(data, 'Gagal memuat pengaturan perawatan.'));
      }
      // Editan admin yang belum disimpan tidak tertimpa refresh/polling.
      if ((force || !dirtyRef.current) && data.config && typeof data.config === 'object' && !Array.isArray(data.config)) {
        setMaintenance(boolValue(data.config.maintenance));
        setMaintenanceTitle(cleanText(data.config.maintenanceTitle, 160).trim() || 'Sistem Sedang Dalam Pemeliharaan');
        setMaintenanceMessage(cleanText(data.config.maintenanceMessage, 2000));
        setMaintenanceEstimatedEnd(cleanText(data.config.maintenanceEstimatedEnd, 120));
        setCompensationBannerEnabled(boolValue(data.config.compensationBannerEnabled));
        setCompensationBannerText(cleanText(data.config.compensationBannerText, 2000));
        dirtyRef.current = false;
      }
      const nextUsers = normalizeUsers(data.users);
      setUsers(nextUsers);
      // Pilihan user yang sudah tidak ada di daftar tidak ikut terhitung/terkirim.
      setSelectedEmails((prev) => {
        const valid = new Set(nextUsers.map((u) => u.email.toLowerCase()));
        return prev.filter((e) => valid.has(e.toLowerCase()));
      });
      setLogs(normalizeLogs(data.logs));
      setLoaded(true);
      setLoadError(null);
    } catch (err: any) {
      console.error('Failed to load maintenance overview', err);
      setLoaded(false);
      setLoadError(cleanText(err?.message, 300) || 'Gagal memuat pengaturan perawatan. Simpan dan proses kompensasi diblokir sampai muat ulang berhasil.');
    } finally {
      setLoading(false);
    }
  };

  const { lastUpdated, refreshing, refreshNow } = useAdminRealtime(() => fetchOverview(true));

  const handleSaveMaintenance = async (overrideMaintenance?: boolean) => {
    if (!loaded || savingMaint || busyRef.current) {
      if (!loaded) setMaintToast({ type: 'error', text: 'Data belum termuat. Muat ulang dulu agar pengaturan asli tidak tertimpa.' });
      return;
    }
    const prevMaintenance = maintenance;
    busyRef.current = true;
    setSavingMaint(true);
    setMaintToast(null);
    const nextMaint = overrideMaintenance !== undefined ? overrideMaintenance : maintenance;
    if (overrideMaintenance !== undefined) setMaintenance(overrideMaintenance);

    try {
      const res = await fetchTimeout('/api/admin/maintenance-compensation', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({
          maintenance: nextMaint,
          maintenanceTitle: cleanText(maintenanceTitle, 160).trim() || 'Sistem Sedang Dalam Pemeliharaan',
          maintenanceMessage: cleanText(maintenanceMessage, 2000),
          maintenanceEstimatedEnd: cleanText(maintenanceEstimatedEnd, 120).trim(),
          compensationBannerEnabled,
          compensationBannerText: cleanText(compensationBannerText, 2000),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success === true) {
        dirtyRef.current = false;
        setMaintToast({
          type: 'success',
          text: nextMaint
            ? 'Mode Maintenance DIAKTIFKAN. Halaman publik & aplikasi user menampilkan layar pemeliharaan.'
            : 'Pengaturan Maintenance & Notif Kompensasi berhasil disimpan!',
        });
      } else {
        setMaintenance(prevMaintenance);
        setMaintToast({ type: 'error', text: serverError(data, 'Gagal menyimpan pengaturan.') });
      }
    } catch {
      setMaintenance(prevMaintenance);
      setMaintToast({ type: 'error', text: 'Gagal menghubungi server. Pengaturan tidak berubah.' });
    } finally {
      busyRef.current = false;
      setSavingMaint(false);
    }
  };

  const handleToggleUser = (email: string) => {
    setSelectedEmails((prev) =>
      prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email]
    );
  };

  const filteredUsers = users.filter((u) => {
    const q = cleanText(userSearch, 200).trim().toLowerCase();
    return (
      u.email.toLowerCase().includes(q) ||
      (typeof u.name === 'string' ? u.name : '').toLowerCase().includes(q) ||
      (u.subscription?.planName || '').toLowerCase().includes(q)
    );
  });

  const handleSelectAllFiltered = () => {
    const filteredEmails = filteredUsers.map((u) => u.email);
    const merged = Array.from(new Set([...selectedEmails, ...filteredEmails]));
    setSelectedEmails(merged);
  };

  const handleExtendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setExtendResult(null);

    if (!loaded) {
      setExtendResult({ type: 'error', text: 'Data belum termuat. Muat ulang dulu sebelum memproses kompensasi massal.' });
      return;
    }
    if (extending || busyRef.current) return;
    const daysText = foldDigits(bonusDaysText).replace(FORMAT_RE, '').trim();
    const days = /^\d+$/.test(daysText) ? Number(daysText) : NaN;
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      setExtendResult({ type: 'error', text: 'Jumlah hari harus bilangan bulat 1–3650.' });
      return;
    }
    if (!reason.trim()) {
      setExtendResult({ type: 'error', text: 'Alasan penambahan wajib diisi.' });
      return;
    }
    if (getTargetCountPreview() === 0) {
      setExtendResult({ type: 'error', text: 'Tidak ada user pada target ini. Proses dibatalkan agar tidak memperpanjang akun yang salah.' });
      return;
    }
    if (targetMode === 'selected' && selectedEmails.length === 0) {
      setExtendResult({ type: 'error', text: 'Pilih minimal 1 user pada daftar untuk ditambah masa aktifnya.' });
      return;
    }

    busyRef.current = true;
    setExtending(true);
    try {
      const res = await fetchTimeout('/api/admin/subscriptions/extend', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({
          days,
          targetMode,
          selectedEmails,
          reason: cleanText(reason, 300).trim(),
          createInvoice,
          sendEmailNotification,
          sendTelegramNotification,
          enableCompensationBanner,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success === true) {
        setExtendResult({
          type: 'success',
          text: `Berhasil menambah +${days} hari untuk ${strictCount(data.affectedCount)} user (${strictCount(data.invoicesCreated)} invoice dibuat, ${strictCount(data.emailsSent)} email, ${strictCount(data.telegramSent)} Telegram).`,
          details: { ...data, results: Array.isArray(data.results) ? data.results.filter((r: any) => r && typeof r === 'object' && !Array.isArray(r)).slice(0, 50).map((r: any) => ({ email: cleanText(r.email, 254), invoiceId: cleanText(r.invoiceId, 80).trim() || null })) : [] },
        });
        await fetchOverview();
      } else {
        setExtendResult({ type: 'error', text: serverError(data, 'Gagal memperpanjang langganan.') });
      }
    } catch {
      setExtendResult({ type: 'error', text: 'Gagal menghubungi server. Periksa riwayat sebelum mencoba lagi agar tidak dobel.' });
    } finally {
      busyRef.current = false;
      setExtending(false);
    }
  };

  const downloadingRef = useRef(false);
  const handleDownloadAdminInvoicePdf = async (invoiceId: string) => {
    const id = cleanText(invoiceId, 80).trim();
    if (!id || downloadingRef.current) return;
    downloadingRef.current = true;
    try {
      const res = await fetchTimeout(`/api/user/invoice-pdf/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('Gagal mengunduh PDF');
      const blob = await res.blob();
      const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
      const isPdf = head.length === 4 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46;
      if (!isPdf || blob.size > 32 * 1024 * 1024) throw new Error('Berkas bukan PDF yang sah');
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Invoice_${id.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => window.URL.revokeObjectURL(url), 4000);
    } catch (err) {
      console.error(err);
      adminToast('Gagal mengunduh file tagihan PDF.', 'error');
      setExtendResult({ type: 'error', text: 'Gagal mengunduh file tagihan PDF.' });
    } finally {
      downloadingRef.current = false;
    }
  };

  const getTargetCountPreview = () => {
    const now = Date.now();
    if (targetMode === 'selected') return selectedEmails.length;
    if (targetMode === 'all_users') return users.length;
    const isActive = (u: ManagedUser) =>
      ['active', 'aktif'].includes(normKey(u.subscription?.status)) && parseDateMs(u.subscription?.expiresAt) > now;
    if (targetMode === 'active_all') return users.filter(isActive).length;
    return users.filter((u) => isActive(u) && !isTrialPlan(u.subscription?.planId, u.subscription?.planName)).length;
  };

  return (
    <div className="space-y-8">
      <AdminRealtimeBadge lastUpdated={lastUpdated} refreshing={refreshing} onRefresh={refreshNow} />
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-100 flex items-center gap-2.5">
            <Wrench className="w-6 h-6 text-[#2563EB]" aria-hidden="true" />
            Perawatan, Kompensasi & Tambah Durasi
          </h1>
          <p className="text-sm text-stone-400 mt-1">
            Atur Mode Perawatan, banner notifikasi kompensasi user, serta tambah durasi langganan per satuan hari lengkap dengan tagihan PDF otomatis.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fetchOverview()}
          disabled={loading}
          className="inline-flex min-h-[44px] items-center gap-2 px-4 py-2 bg-stone-900 border border-stone-800 hover:bg-stone-800 text-stone-200 text-sm font-semibold rounded-xl transition-colors self-start"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh Data
        </button>
      </div>

      {loading && !loaded && (
        <div role="status" className="p-3.5 rounded-xl border border-stone-800 bg-stone-900 text-sm text-stone-300">Memuat pengaturan perawatan…</div>
      )}
      {loadError && (
        <div role="alert" className="p-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-sm text-rose-300 flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-[200px]">{loadError} Simpan, aktif/nonaktif maintenance, dan proses kompensasi diblokir sampai muat ulang berhasil.</span>
          <button type="button" onClick={() => fetchOverview(false, true)} disabled={loading} className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">Coba Lagi</button>
        </div>
      )}

      {/* PANEL 1: MODE MAINTENANCE & NOTIF KOMPENSASI */}
      <div className={`rounded-2xl border p-6 space-y-6 transition-colors ${maintenance ? 'bg-rose-950/15 border-rose-500/40' : 'bg-stone-900 border-stone-800'}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-stone-800">
          <div className="flex items-start gap-3">
            <div className={`p-2.5 rounded-xl border ${maintenance ? 'bg-rose-500/15 border-rose-500/40 text-rose-400' : 'bg-stone-800 border-stone-700 text-[#2563EB]'}`}>
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-lg font-bold text-stone-100">Mode Perawatan & Notifikasi Kompensasi</h2>
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider border ${
                  maintenance
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                    : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                }`}>
                  {maintenance ? 'MAINTENANCE AKTIF' : 'ONLINE NORMAL'}
                </span>
              </div>
              <p className="text-xs text-stone-400 mt-1">
                Saat aktif, seluruh halaman publik & dashboard user menampilkan halaman maintenance. Panel Admin (/admin/*) tetap dapat diakses normal.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleSaveMaintenance(!maintenance)}
            disabled={savingMaint || !loaded}
            className={`min-h-[44px] px-4 py-2.5 rounded-xl font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] text-xs sm:text-sm transition-colors shrink-0 ${
              maintenance
                ? 'bg-emerald-500 hover:bg-emerald-400 text-stone-950'
                : 'bg-rose-500 hover:bg-rose-400 text-stone-950'
            }`}
          >
            {maintenance ? 'Matikan Maintenance (Go Live)' : 'Aktifkan Mode Maintenance'}
          </button>
        </div>

        {maintToast && (
          <div role={maintToast.type === 'error' ? 'alert' : 'status'} className={`p-3.5 rounded-xl border flex items-center gap-2.5 text-sm ${
            maintToast.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}>
            {maintToast.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span>{maintToast.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            <div>
              <label htmlFor="maint-title" className="block text-xs font-bold uppercase tracking-wider text-stone-400 mb-1.5">Judul Layar Perawatan</label>
              <input
                id="maint-title"
                type="text"
                value={maintenanceTitle}
                maxLength={160} onChange={(e) => { markDirty(); setMaintenanceTitle(e.target.value); }}
                className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-2.5 text-base sm:text-sm text-stone-100 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label htmlFor="maint-message" className="block text-xs font-bold uppercase tracking-wider text-stone-400 mb-1.5">Pesan Untuk Pengguna</label>
              <textarea
                id="maint-message"
                rows={3}
                value={maintenanceMessage}
                maxLength={2000} onChange={(e) => { markDirty(); setMaintenanceMessage(e.target.value); }}
                className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-2.5 text-base sm:text-sm text-stone-100 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label htmlFor="maint-end" className="block text-xs font-bold uppercase tracking-wider text-stone-400 mb-1.5">Estimasi Selesai (Opsional)</label>
              <input
                id="maint-end"
                type="text"
                placeholder="Contoh: 26 Nov 2026 pukul 06:00 WIB"
                value={maintenanceEstimatedEnd}
                maxLength={120} onChange={(e) => { markDirty(); setMaintenanceEstimatedEnd(e.target.value); }}
                className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-2.5 text-base sm:text-sm text-stone-100 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div className="space-y-4 bg-stone-950/70 border border-stone-800 rounded-2xl p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Gift className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                <span className="text-sm font-bold text-stone-100">Banner Notifikasi Kompensasi</span>
              </div>
              <label className="inline-flex min-h-[44px] items-center cursor-pointer gap-2">
                <input
                  type="checkbox"
                  checked={compensationBannerEnabled}
                  onChange={(e) => { markDirty(); setCompensationBannerEnabled(e.target.checked); }}
                  className="w-4 h-4 accent-[#2563EB] rounded"
                />
                <span className="text-xs font-semibold text-stone-300">
                  {compensationBannerEnabled ? 'Tampilkan' : 'Nonaktif'}
                </span>
              </label>
            </div>
            <p className="text-xs text-stone-400">
              Ditampilkan di layar Perawatan serta sebagai banner informasi di dalam Halaman Utama App user setelah sistem kembali normal.
            </p>
            <textarea
              aria-label="Teks banner notifikasi kompensasi"
              rows={4}
              value={compensationBannerText}
              maxLength={2000} onChange={(e) => { markDirty(); setCompensationBannerText(e.target.value); }}
              placeholder="Contoh: Atas maintenance selama 1 hari, seluruh pelanggan aktif mendapatkan kompensasi tambahan masa aktif +2 hari."
              className="w-full bg-stone-900 border border-stone-800 rounded-xl px-4 py-2.5 text-base sm:text-sm text-stone-100 focus:outline-none focus:border-[#2563EB]"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => handleSaveMaintenance()}
                disabled={savingMaint || !loaded}
                className="inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-xs sm:text-sm rounded-xl transition-colors"
              >
                <Save className="w-4 h-4" />
                {savingMaint ? 'Menyimpan...' : 'Simpan Pengaturan Maintenance'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* PANEL 2: TAMBAH DURASI LANGGANAN (SATUAN HARI) & INVOICE KOMPENSASI */}
      <form onSubmit={handleExtendSubmit} className="bg-stone-900 border border-stone-800 rounded-2xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-stone-800">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-[#2563EB]/15 border border-[#2563EB]/40 text-[#2563EB]">
              <CalendarPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-stone-100">Tambah Durasi Langganan (Per Satuan Hari)</h2>
              <p className="text-xs text-stone-400 mt-1">
                Perpanjang masa aktif user tertentu atau massal. Jika paket masih aktif, durasi ditambahkan akumulatif dari tanggal berakhir saat ini.
              </p>
            </div>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-stone-950 border border-stone-800 text-xs font-semibold text-stone-300 flex items-center gap-2 self-start">
            <Users className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            Target Saat Ini: <strong className="text-white">{getTargetCountPreview()}</strong> User
          </div>
        </div>

        {extendResult && (
          <div role={extendResult.type === 'error' ? 'alert' : 'status'} className={`p-4 rounded-xl border space-y-2 text-sm ${
            extendResult.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}>
            <div className="flex items-center gap-2 font-bold">
              {extendResult.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
              <span>{extendResult.text}</span>
            </div>
            {extendResult.details?.results?.length > 0 && (
              <div className="text-xs text-stone-300 pt-1 flex flex-wrap gap-2">
                {extendResult.details.results.slice(0, 6).map((r: any) => (
                  <span key={r.email} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-stone-950/80 border border-stone-800">
                    <span>{r.email}</span>
                    {r.invoiceId && (
                      <button
                        type="button"
                        onClick={() => handleDownloadAdminInvoicePdf(r.invoiceId)}
                        className="min-h-[44px] px-1 text-[#2563EB] hover:underline font-mono inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
                      >
                        {r.invoiceId} <Download className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Target Audience Selector */}
        <div className="space-y-2">
          <label className="block text-xs font-bold uppercase tracking-wider text-stone-400">Pilih Target Penerima</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { id: 'active_paid', title: 'User Paket Berbayar Aktif', desc: 'Semua subscriber Pro aktif (tanpa Trial)' },
              { id: 'active_all', title: 'Semua User Aktif', desc: 'Termasuk akun Free Trial yang masih aktif' },
              { id: 'all_users', title: 'Semua User Terdaftar', desc: 'Seluruh akun (aktif maupun kadaluarsa)' },
              { id: 'selected', title: 'Pilih User Spesifik', desc: 'Centang manual akun yang diinginkan' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTargetMode(opt.id as any)}
                className={`min-h-[44px] text-left p-3.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] border transition-all ${
                  targetMode === opt.id
                    ? 'bg-[#2563EB]/10 border-[#2563EB]/60 text-white shadow-sm'
                    : 'bg-stone-950 border-stone-800 text-stone-400 hover:border-stone-700'
                }`}
              >
                <div className="text-xs font-bold text-stone-100">{opt.title}</div>
                <div className="text-[11px] text-stone-400 mt-1">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Specific User Checklist */}
        {targetMode === 'selected' && (
          <div className="bg-stone-950 border border-stone-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-stone-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  aria-label="Cari user penerima kompensasi"
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Cari nama, email, atau paket..."
                  className="w-full pl-9 pr-3 py-2 bg-stone-900 border border-stone-800 rounded-xl text-base sm:text-xs text-stone-200 min-h-[44px] focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={handleSelectAllFiltered}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 border border-stone-700 text-stone-200 font-semibold"
                >
                  Pilih Semua ({filteredUsers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedEmails([])}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 border border-stone-800 text-stone-400"
                >
                  Reset ({selectedEmails.length})
                </button>
              </div>
            </div>

            <div className="max-h-60 overflow-y-auto divide-y divide-stone-800/70 border border-stone-800/70 rounded-xl">
              {filteredUsers.length === 0 ? (
                <div className="p-6 text-center text-xs text-stone-500">Tidak ada user yang ditemukan.</div>
              ) : (
                filteredUsers.map((u) => {
                  const checked = selectedEmails.includes(u.email);
                  const expMs = parseDateMs(u.subscription?.expiresAt); const expDate = Number.isFinite(expMs) ? new Date(expMs) : null;
                  const expText = expDate && !Number.isNaN(expDate.getTime())
                    ? expDate.toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        timeZone: 'Asia/Jakarta',
                      })
                    : '-';
                  return (
                    <label
                      key={u.email}
                      className={`flex min-h-[44px] items-center justify-between gap-3 px-4 py-2.5 cursor-pointer hover:bg-stone-900/70 ${
                        checked ? 'bg-[#2563EB]/10' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleUser(u.email)}
                          className="w-4 h-4 accent-[#2563EB] rounded shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-stone-200 truncate">{u.name}</div>
                          <div className="text-[11px] text-stone-400 truncate">{u.email}</div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[11px] font-semibold text-[#2563EB]">
                          {u.subscription?.planName || 'Belum Berlangganan'}
                        </div>
                        <div className="text-[10px] text-stone-500">Berakhir: {expText}</div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Days & Reason */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-3">
            <label className="block text-xs font-bold uppercase tracking-wider text-stone-400">
              Jumlah Tambahan Durasi (Satuan Hari)
            </label>
            <div className="flex items-center gap-3">
              <input
                aria-label="Jumlah tambahan durasi dalam hari"
                inputMode="numeric"
                type="text"
                value={bonusDaysText}
                maxLength={10}
                onChange={(e) => { setBonusDaysText(e.target.value); const t = foldDigits(e.target.value).trim(); if (/^\d+$/.test(t)) setBonusDays(Number(t)); }}
                className="w-32 bg-stone-950 border border-stone-800 rounded-xl px-4 py-2.5 text-base font-black text-[#2563EB] focus:outline-none focus:border-[#2563EB]"
              />
              <span className="text-sm font-semibold text-stone-300">Hari</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 7, 14, 30].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => { setBonusDays(preset); setBonusDaysText(String(preset)); }}
                  className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                    bonusDays === preset
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-stone-950 text-stone-300 border-stone-800 hover:border-stone-700'
                  }`}
                >
                  +{preset} Hari
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <label className="block text-xs font-bold uppercase tracking-wider text-stone-400">
              Keterangan / Alasan Penambahan (Tercatat di Invoice)
            </label>
            <input
              aria-label="Keterangan atau alasan penambahan durasi"
              type="text"
              required
              value={reason}
              maxLength={300} onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh: Kompensasi Maintenance 1 Hari (25 Nov 2026)"
              className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-2.5 text-base sm:text-sm text-stone-100 focus:outline-none focus:border-[#2563EB]"
            />
            <p className="text-[11px] text-stone-500">
              Alasan ini akan dicetak resmi di PDF Tagihan Kompensasi, riwayat pembayaran user, email, dan notifikasi Telegram.
            </p>
          </div>
        </div>

        {/* Automation Checkboxes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <label className="flex min-h-[44px] items-start gap-2.5 p-3.5 rounded-xl bg-stone-950 border border-stone-800 cursor-pointer">
            <input
              type="checkbox"
              checked={createInvoice}
              onChange={(e) => setCreateInvoice(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#2563EB]"
            />
            <div>
              <div className="text-xs font-bold text-stone-200 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" /> Buat Tagihan Resmi
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5">Generate INV-COMP (Rp 0 / Lunas) di riwayat user & Admin</div>
            </div>
          </label>

          <label className="flex min-h-[44px] items-start gap-2.5 p-3.5 rounded-xl bg-stone-950 border border-stone-800 cursor-pointer">
            <input
              type="checkbox"
              checked={sendEmailNotification}
              onChange={(e) => setSendEmailNotification(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#2563EB]"
            />
            <div>
              <div className="text-xs font-bold text-stone-200 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" /> Kirim Email + PDF
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5">Kirim notif kompensasi beserta lampiran PDF tagihan</div>
            </div>
          </label>

          <label className="flex min-h-[44px] items-start gap-2.5 p-3.5 rounded-xl bg-stone-950 border border-stone-800 cursor-pointer">
            <input
              type="checkbox"
              checked={sendTelegramNotification}
              onChange={(e) => setSendTelegramNotification(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#2563EB]"
            />
            <div>
              <div className="text-xs font-bold text-stone-200 flex items-center gap-1.5">
                <Send className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" /> Push Telegram Bot
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5">Kirim pesan langsung ke user yang terhubung Telegram</div>
            </div>
          </label>

          <label className="flex min-h-[44px] items-start gap-2.5 p-3.5 rounded-xl bg-stone-950 border border-stone-800 cursor-pointer">
            <input
              type="checkbox"
              checked={enableCompensationBanner}
              onChange={(e) => setEnableCompensationBanner(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#2563EB]"
            />
            <div>
              <div className="text-xs font-bold text-stone-200 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" /> Aktifkan Banner App
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5">Tampilkan banner notif kompensasi di dalam Halaman Utama User</div>
            </div>
          </label>
        </div>

        <div className="flex justify-end pt-2 border-t border-stone-800">
          <button
            type="submit"
            disabled={extending || !loaded}
            className="inline-flex items-center gap-2 px-6 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-black text-sm rounded-xl shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] min-h-[44px] shadow-[#2563EB]/20 transition-all"
          >
            <CalendarPlus className="w-4 h-4" />
            {extending
              ? 'Memproses Penambahan Durasi...'
              : `Proses Tambah +${bonusDaysText.trim() || '?'} Hari & Buat Invoice (${getTargetCountPreview()} User)`}
          </button>
        </div>
      </form>

      {/* PANEL 3: RIWAYAT KOMPENSASI & AUDIT LOG */}
      <div className="bg-stone-900 border border-stone-800 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-stone-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-stone-100 flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              Riwayat Kompensasi & Perpanjangan Admin
            </h3>
            <p className="text-xs text-stone-400 mt-0.5">Log penambahan masa aktif, tagihan kompensasi, dan pengiriman notifikasi.</p>
          </div>
          <span className="text-xs font-semibold text-stone-500">{logs.length} Catatan</span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-stone-800">
            <thead className="bg-blue-950/60 border-b-2 border-blue-900/60">
              <tr>
                <th className="px-6 py-3 text-left text-[13px] font-bold text-blue-200 uppercase tracking-wider">Waktu</th>
                <th className="px-6 py-3 text-left text-[13px] font-bold text-emerald-300 uppercase tracking-wider">Tambahan</th>
                <th className="px-6 py-3 text-left text-[13px] font-bold text-blue-200 uppercase tracking-wider">Alasan & Target</th>
                <th className="px-6 py-3 text-left text-[13px] font-bold text-blue-200 uppercase tracking-wider">Statistik</th>
                <th className="px-6 py-3 text-left text-[13px] font-bold text-blue-200 uppercase tracking-wider">Sampel Tagihan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-800 bg-stone-900">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-sm text-stone-500">
                    Belum ada riwayat kompensasi atau penambahan durasi manual.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-stone-800/40">
                    <td className="px-6 py-4 whitespace-nowrap text-xs text-stone-300">
                      {(() => { const ms = parseDateMs(log.createdAt); return Number.isFinite(ms) ? new Date(ms).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }) : '-'; })()}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className="px-2.5 py-1 rounded-full bg-[#2563EB]/15 border border-[#2563EB]/40 text-[#2563EB] text-xs font-extrabold">
                        +{log.bonusDays} Hari
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-sm font-semibold text-stone-100">{typeof log.reason === 'string' ? log.reason : '-'}</div>
                      <div className="text-xs text-stone-500 mt-0.5">Filter: {typeof log.targetMode === 'string' ? log.targetMode : '-'}</div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-xs text-stone-300 space-y-0.5">
                      <div>User: <strong className="text-white">{log.affectedCount}</strong> • Tagihan: <strong className="text-[#2563EB]">{log.invoicesCreated}</strong></div>
                      <div className="text-stone-400">Email: {log.emailsSent} • Telegram: {log.telegramSent}</div>
                    </td>
                    <td className="px-6 py-4 text-xs">
                      <div className="flex flex-wrap gap-1.5">
                        {(log.sampleInvoices || []).slice(0, 3).map((inv) =>
                          inv.invoiceId ? (
                            <button
                              key={inv.invoiceId}
                              type="button"
                              onClick={() => handleDownloadAdminInvoicePdf(inv.invoiceId!)}
                              className="inline-flex min-h-[44px] items-center gap-1 px-2 py-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] bg-stone-950 border border-stone-800 hover:border-[#2563EB]/60 text-[#2563EB] font-mono text-[11px]"
                              title={`Unduh Invoice PDF untuk ${inv.email}`}
                            >
                              {inv.invoiceId}
                              <Download className="w-3 h-3" />
                            </button>
                          ) : null
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
