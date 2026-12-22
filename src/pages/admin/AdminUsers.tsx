import React, { useState, useEffect, useRef } from 'react';
import { Search, CalendarPlus, X, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';

interface AdminUserItem {
  id: string;
  name: string;
  email: string;
  city: string;
  planId: string;
  planName: string;
  isPro: boolean;
  status: 'active' | 'expired';
  expiresAt?: string;
  joined: string;
  lastLogin: string;
  lastLoginTs: number;
}


// __helpers_start
const foldDigits = (v: string) => v.normalize('NFKC').replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (c) => {
  const cp = c.codePointAt(0) || 48;
  const bases = [0x660, 0x6F0, 0x966, 0x9E6, 0xE50];
  const base = bases.find((b) => cp >= b && cp <= b + 9) || 48;
  return String(cp - base);
});
const cleanText = (v: any, cap: number) => typeof v === 'string'
  ? Array.from(foldDigits(v).replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '').replace(/\s+/g, ' ').trim()).slice(0, cap).join('')
  : '';
const cleanError = (v: any, fallback: string) => cleanText(typeof v === 'string' ? v : '', 300) || fallback;
const unwrapData = (v: any) => { let d = v; for (let i = 0; i < 2 && typeof d === 'string'; i++) { try { d = JSON.parse(d); } catch { break; } } return d; };
const parseDateMs = (v: any): number => {
  if (typeof v === 'number' || (typeof v === 'string' && /^\d{10,13}$/.test(v.trim()))) {
    const n = Number(v); if (!Number.isFinite(n) || n <= 0) return NaN;
    return n < 1e12 ? n * 1000 : n;
  }
  if (typeof v !== 'string' || !v.trim()) return NaN;
  const t = v.trim();
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const chk = new Date(Date.UTC(y, mo - 1, d));
    if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d) return NaN;
    if (m[4] && (Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6] || 0) > 59)) return NaN;
  }
  const ms = new Date(t).getTime();
  return Number.isFinite(ms) ? ms : NaN;
};
const canonPlanId = (v: any) => cleanText(v, 60).toLowerCase().replace(/[\s-]+/g, '_');
const isActiveStatus = (v: any) => ['active', 'aktif', 'berlaku'].includes(cleanText(v, 30).toLowerCase());
const parseDays = (v: any): number => {
  const t = foldDigits(String(v ?? '')).trim();
  if (!/^\d+$/.test(t)) return NaN;
  const n = Number(t);
  return n >= 1 && n <= 3650 ? n : NaN;
};
// __helpers_end

export const AdminUsers: React.FC = () => {
  const [searchTerm, setSearchTerm] = useState('');
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalUsers, setTotalUsers] = useState(0);
  const PAGE_SIZE = 50;
  const [loadError, setLoadError] = useState<string | null>(null);
  const fetchSeqRef = useRef(0);
  const extendingRef = useRef(false);

  // Quick "+ Hari" modal state
  const [extendTarget, setExtendTarget] = useState<AdminUserItem | null>(null);
  const [extendDays, setExtendDays] = useState<string>('3');
  const [extendReason, setExtendReason] = useState('Kompensasi Maintenance Sistem');
  const [extendCreateInvoice, setExtendCreateInvoice] = useState(true);
  const [extendSendEmail, setExtendSendEmail] = useState(true);
  const [extending, setExtending] = useState(false);
  const [extendFeedback, setExtendFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const getToken = () => { try { return localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || ''; } catch { return ''; } };
  const clearToken = () => { try { localStorage.removeItem('admin_token'); localStorage.removeItem('adminToken'); } catch { /* mode privat */ } };

  const fetchUsers = (targetPage = page, term = searchTerm, silent = false) => {
    const seq = ++fetchSeqRef.current;
    if (!silent) setLoading(true);
    const params = new URLSearchParams({ page: String(targetPage), limit: String(PAGE_SIZE) });
    if (term.trim()) params.set('q', term.trim());
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    fetch(`/api/admin/users?${params.toString()}`, {
      headers: { Authorization: `Bearer ${getToken()}` },
      signal: ctrl.signal,
    })
      .then(async (res) => {
        const data = unwrapData(await res.json().catch(() => null));
        if (res.status === 401 || res.status === 403) clearToken();
        if (!res.ok || data?.success !== true || !Array.isArray(data.users)) {
          throw new Error(cleanError(data?.error, 'Gagal memuat daftar pengguna.'));
        }
        return data;
      })
      .then((data) => {
        if (seq !== fetchSeqRef.current) return;
        setLoadError(null);
        {
          const now = Date.now();
          const fmtDate = (v: any) => {
            const t = parseDateMs(v);
            return Number.isFinite(t) && t <= now + 86400000 ? new Date(t).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta' }) : '-';
          };
          const fmtDateTime = (v: any) => {
            const t = parseDateMs(v);
            return Number.isFinite(t) && t <= now + 86400000 ? new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) : '-';
          };
          const formattedUsers: AdminUserItem[] = data.users
            .filter((u: any) => u && typeof u === 'object' && (typeof u.id === 'string' || typeof u.email === 'string'))
            .map((u: any) => {
            const expMs = parseDateMs(u.subscription?.expiresAt);
            const planId = canonPlanId(u.subscription?.planId) || 'free_trial';
            const isActive = isActiveStatus(u.subscription?.status) && (!Number.isFinite(expMs) || expMs > now);
            const lastTs = parseDateMs(u.lastLoginAt);
            const email = cleanText(u.email, 254).toLowerCase();
            return {
              id: cleanText(u.id, 120) || email,
              name: cleanText(u.name, 100) || 'Unknown',
              email: email || cleanText(u.id, 120) || '-',
              city: cleanText(u.city, 80) || '-',
              planId,
              planName: cleanText(u.subscription?.planName, 80) || (planId === 'free_trial' ? 'Free Trial' : 'Pro'),
              isPro: planId !== 'free_trial',
              status: isActive ? 'active' : 'expired',
              expiresAt: Number.isFinite(expMs) ? new Date(expMs).toISOString() : undefined,
              joined: fmtDate(u.createdAt),
              lastLogin: fmtDateTime(u.lastLoginAt),
              lastLoginTs: Number.isFinite(lastTs) && lastTs <= now + 86400000 ? lastTs : 0,
            };
          });
          // Dedupe di dalam halaman server; urutan + total tetap dari server
          // (paginasi head), bukan sortir client antrean lama.
          const seen = new Set<string>();
          const deduped = formattedUsers.filter((u) => { const k = (u.email || u.id).toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; });
          setUsers(deduped);
          const totalNum = typeof data.total === 'number' ? data.total : (/^\d+$/.test(String(data.total ?? '').trim()) ? Number(String(data.total).trim()) : NaN);
          setTotalUsers(Number.isFinite(totalNum) && totalNum >= 0 ? totalNum : deduped.length);
          const pagesNum = typeof data.totalPages === 'number' ? data.totalPages : (/^\d+$/.test(String(data.totalPages ?? '').trim()) ? Number(String(data.totalPages).trim()) : NaN);
          setTotalPages(Math.max(1, Number.isFinite(pagesNum) && pagesNum >= 1 ? pagesNum : 1));
        }
      })
      .catch((e) => {
        if (seq !== fetchSeqRef.current) return;
        console.error('Error fetching users', e);
        setLoadError(cleanError(e instanceof Error ? e.message : '', 'Gagal memuat daftar pengguna.'));
      })
      .finally(() => { clearTimeout(timer); if (seq === fetchSeqRef.current) setLoading(false); });
  };

  const realtime = useAdminRealtime(() => fetchUsers(page, searchTerm, true));

  useEffect(() => {
    const t = window.setTimeout(() => { setPage(1); fetchUsers(1, searchTerm); }, 350);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm]);

  useEffect(() => {
    if (!extendTarget) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !extendingRef.current) setExtendTarget(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [extendTarget]);

  const handleQuickExtend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendTarget || extendingRef.current || loadError) return;
    const days = parseDays(extendDays);
    if (!Number.isFinite(days)) { setExtendFeedback({ type: 'error', text: 'Tambahan hari wajib bilangan bulat 1–3650.' }); return; }
    const reason = cleanText(extendReason, 200);
    if (!reason) { setExtendFeedback({ type: 'error', text: 'Keterangan tagihan wajib diisi.' }); return; }
    extendingRef.current = true;
    setExtending(true);
    setExtendFeedback(null);
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      const res = await fetch('/api/admin/subscriptions/extend', {
        signal: ctrl.signal,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({
          days,
          targetMode: 'selected',
          selectedEmails: [extendTarget.email],
          reason,
          createInvoice: extendCreateInvoice,
          sendEmailNotification: extendSendEmail,
          sendTelegramNotification: true,
          enableCompensationBanner: false,
        }),
      });
      clearTimeout(timer);
      const data = unwrapData(await res.json().catch(() => null));
      if (res.status === 401 || res.status === 403) clearToken();
      if (res.ok && data?.success === true) {
        const rawInv = Array.isArray(data.results) ? data.results[0]?.invoiceId : undefined;
        const inv = typeof rawInv === 'string' || typeof rawInv === 'number' ? cleanText(String(rawInv), 80) : '';
        setExtendFeedback({
          type: 'success',
          text: `Berhasil menambah +${days} hari untuk ${extendTarget.email}${inv ? ` (Invoice: ${inv})` : ''}.`,
        });
        fetchUsers(page);
      } else {
        setExtendFeedback({ type: 'error', text: cleanError(data?.error, 'Gagal memperpanjang durasi langganan.') });
      }
    } catch (err: any) {
      setExtendFeedback({ type: 'error', text: 'Gagal menghubungi server. Periksa koneksi lalu coba lagi.' });
    } finally {
      extendingRef.current = false;
      setExtending(false);
    }
  };

  const filteredUsers = users;

  const getExpiryBadge = (expiresAt?: string) => {
    if (!expiresAt) return <span className="text-xs text-stone-500">-</span>;
    const expMs = parseDateMs(expiresAt);
    if (!Number.isFinite(expMs)) return <span className="text-xs text-stone-500">-</span>;
    const diffDays = Math.ceil((expMs - Date.now()) / (1000 * 60 * 60 * 24));
    const dateStr = new Date(expMs).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
    });
    return (
      <div>
        <div className="text-xs font-medium text-stone-200">{dateStr}</div>
        <div className={`text-[10px] font-bold ${diffDays > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
          {diffDays > 0 ? `${diffDays} hari lagi` : 'Kadaluarsa'}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <AdminRealtimeBadge lastUpdated={realtime.lastUpdated} refreshing={realtime.refreshing} onRefresh={realtime.refreshNow} intervalSeconds={realtime.intervalSeconds} />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-100">User Management</h1>
          <p className="text-sm text-stone-400 mt-1">Kelola akun, masa aktif langganan, dan penambahan durasi kompensasi.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/maintenance"
            className="inline-flex min-h-[44px] items-center gap-1.5 px-3.5 py-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] bg-[#2563EB]/15 border border-[#2563EB]/40 text-blue-300 hover:bg-[#2563EB]/25 text-xs font-bold transition-colors"
          >
            <CalendarPlus className="w-4 h-4" />
            Kompensasi Massal
          </Link>
          <button
            type="button"
            onClick={() => fetchUsers(page)}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-2 rounded-xl bg-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] border border-stone-800 text-stone-300 hover:bg-stone-800"
            title="Refresh"
            aria-label="Muat ulang daftar pengguna"
            aria-busy={loading}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <div className="relative w-full sm:w-64">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Search className="h-4 w-4 text-stone-500" />
            </div>
            <input
              type="text"
              aria-label="Cari pengguna"
              className="block w-full min-h-[44px] pl-10 pr-3 py-2 text-base border border-stone-800 rounded-xl leading-5 bg-stone-900 text-stone-300 placeholder-stone-500 focus:outline-none focus:border-[#2563EB] focus:ring-1 focus:ring-[#2563EB] sm:text-sm transition-colors"
              placeholder="Cari nama, email, paket..."
              value={searchTerm}
              maxLength={100}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          <span>{loadError} Data di bawah mungkin basi; tambah durasi diblokir sampai muat ulang berhasil.</span>
          <button type="button" onClick={() => fetchUsers(page)} className="min-h-[44px] rounded-xl bg-[#2563EB] px-4 text-xs font-bold text-white hover:bg-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">Coba Lagi</button>
        </div>
      )}
      <div className="bg-stone-900 border border-stone-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-stone-800">
            <thead className="bg-blue-950/60 border-b-2 border-blue-900/60">
              <tr>
                <th scope="col" className="px-6 py-3 text-left text-[13px] font-bold text-blue-200 uppercase tracking-wider">User</th>
                <th scope="col" className="px-6 py-3 text-left text-[13px] font-bold text-blue-200 uppercase tracking-wider">Paket</th>
                <th scope="col" className="px-6 py-3 text-left text-[13px] font-bold text-blue-200 uppercase tracking-wider">Berakhir Pada</th>
                <th scope="col" className="px-6 py-3 text-left text-[13px] font-bold text-emerald-300 uppercase tracking-wider">Status</th>
                <th scope="col" className="px-6 py-3 text-left text-[13px] font-bold text-blue-200 uppercase tracking-wider">Last Login</th>
                <th scope="col" className="px-6 py-3 text-right text-[13px] font-bold text-blue-200 uppercase tracking-wider">Aksi</th>
              </tr>
            </thead>
            <tbody className="bg-stone-900 divide-y divide-stone-800">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-stone-500">
                    {loading ? 'Memuat daftar pengguna...' : loadError ? 'Daftar pengguna belum termuat.' : 'Tidak ada pengguna yang cocok dengan pencarian.'}
                  </td>
                </tr>
              ) : null}
              {filteredUsers.map((user) => (
                <tr key={user.id} className="hover:bg-stone-800/50 transition-colors">
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center">
                      <div className="flex-shrink-0 h-10 w-10 bg-stone-800 rounded-full flex items-center justify-center font-bold text-stone-300">
                        {user.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="ml-4">
                        <div className="text-sm font-medium text-stone-200">{user.name}</div>
                        <div className="text-xs text-stone-500">{user.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span className={`px-2.5 py-0.5 inline-flex text-xs leading-5 font-semibold rounded-full ${user.isPro ? 'bg-[#2563EB]/10 text-blue-300 border border-[#2563EB]/30' : 'bg-stone-800 text-stone-400 border border-stone-700'}`}>
                      {user.planName}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    {getExpiryBadge(user.expiresAt)}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${user.status === 'active' ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20' : 'bg-rose-500/10 text-rose-500 border border-rose-500/20'}`}>
                      {user.status === 'active' ? 'Aktif' : 'Kadaluarsa'}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-xs text-stone-300 font-medium">
                    {user.lastLogin}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    <button
                      type="button"
                      onClick={() => {
                        setExtendTarget(user);
                        setExtendDays('3');
                        setExtendReason('Kompensasi Maintenance Sistem');
                        setExtendFeedback(null);
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] bg-[#2563EB]/15 hover:bg-[#2563EB]/25 border border-[#2563EB]/40 text-blue-300 text-xs font-bold transition-colors disabled:opacity-50"
                      title="Tambah Durasi Langganan (Hari)"
                      aria-label={`Tambah durasi langganan ${user.email}`}
                      disabled={Boolean(loadError)}
                    >
                      <CalendarPlus className="w-3.5 h-3.5" />
                      + Hari
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-stone-800 text-xs text-stone-400">
          <span>Total {totalUsers} pengguna · Halaman {page} dari {totalPages}</span>
          <div className="flex gap-2">
            <button type="button" disabled={loading || page <= 1} onClick={() => { const n = page - 1; setPage(n); fetchUsers(n); }} className="min-h-[44px] px-3 py-1.5 rounded-lg bg-stone-800 text-stone-200 disabled:opacity-40">Sebelumnya</button>
            <button type="button" disabled={loading || page >= totalPages} onClick={() => { const n = page + 1; setPage(n); fetchUsers(n); }} className="min-h-[44px] px-3 py-1.5 rounded-lg bg-stone-800 text-stone-200 disabled:opacity-40">Berikutnya</button>
          </div>
        </div>
      </div>

      {/* Inline Quick Extend Subscription Modal */}
      {extendTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleQuickExtend}
            role="dialog"
            aria-modal="true"
            aria-label="Tambah masa langganan"
            className="bg-stone-900 border border-stone-800 rounded-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-stone-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-stone-100 flex items-center gap-2">
                  <CalendarPlus className="w-4 h-4 text-blue-400" />
                  Tambah Masa Langganan
                </h3>
                <p className="text-xs text-stone-400 mt-0.5">{extendTarget.name} ({extendTarget.email})</p>
              </div>
              <button
                type="button"
                onClick={() => setExtendTarget(null)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-1 text-stone-400 hover:text-white rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]" aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {extendFeedback && (
              <div role={extendFeedback.type === 'error' ? 'alert' : 'status'} className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                extendFeedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}>
                {extendFeedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                <span>{extendFeedback.text}</span>
              </div>
            )}

            <div>
              <label htmlFor="extend-days" className="block text-xs font-bold text-stone-400 uppercase mb-1.5">Tambahan Hari</label>
              <div className="flex items-center gap-2 mb-2">
                <input
                  id="extend-days"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={3650}
                  value={extendDays}
                  onChange={(e) => setExtendDays(e.target.value.slice(0, 10))}
                  className="w-28 min-h-[44px] bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 text-base font-bold text-blue-300 focus:outline-none focus:border-[#2563EB]"
                />
                <span className="text-xs text-stone-400">Hari</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[1, 2, 3, 7, 14, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setExtendDays(String(d))}
                    className={`min-h-[44px] px-2.5 py-1 rounded-lg text-xs font-bold border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                      parseDays(extendDays) === d
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-stone-950 text-stone-300 border-stone-800'
                    }`}
                  >
                    +{d} Hari
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="extend-reason" className="block text-xs font-bold text-stone-400 uppercase mb-1.5">Keterangan Tagihan</label>
              <input
                id="extend-reason"
                type="text"
                required
                value={extendReason}
                maxLength={200}
                onChange={(e) => setExtendReason(e.target.value)}
                className="w-full min-h-[44px] bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 text-base text-stone-100 focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="space-y-2 text-xs text-stone-300">
              <label className="flex min-h-[44px] items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={extendCreateInvoice}
                  onChange={(e) => setExtendCreateInvoice(e.target.checked)}
                  className="h-5 w-5 shrink-0 accent-[#2563EB]"
                />
                <span>Buat Invoice Kompensasi (Rp 0 / Lunas) di riwayat user</span>
              </label>
              <label className="flex min-h-[44px] items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={extendSendEmail}
                  onChange={(e) => setExtendSendEmail(e.target.checked)}
                  className="h-5 w-5 shrink-0 accent-[#2563EB]"
                />
                <span>Kirim notifikasi email + lampiran Tagihan PDF</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-stone-800">
              <button
                type="button"
                onClick={() => setExtendTarget(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={extending || Boolean(loadError)}
                aria-busy={extending}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-black"
              >
                {extending ? 'Memproses...' : `Tambah +${Number.isFinite(parseDays(extendDays)) ? parseDays(extendDays) : '?'} Hari`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
