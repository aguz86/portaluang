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

  // Quick "+ Hari" modal state
  const [extendTarget, setExtendTarget] = useState<AdminUserItem | null>(null);
  const [extendDays, setExtendDays] = useState<number>(3);
  const [extendReason, setExtendReason] = useState('Kompensasi Maintenance Sistem');
  const [extendCreateInvoice, setExtendCreateInvoice] = useState(true);
  const [extendSendEmail, setExtendSendEmail] = useState(true);
  const [extending, setExtending] = useState(false);
  const [extendFeedback, setExtendFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const getToken = () => localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || '';

  const fetchUsers = (targetPage = page, term = searchTerm) => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    const params = new URLSearchParams({ page: String(targetPage), limit: String(PAGE_SIZE) });
    if (term.trim()) params.set('q', term.trim());
    fetch(`/api/admin/users?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${getToken()}`,
      },
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success || !Array.isArray(data.users)) {
          throw new Error(typeof data?.error === 'string' && data.error ? data.error : 'Gagal memuat daftar pengguna.');
        }
        return data;
      })
      .then((data) => {
        if (seq !== fetchSeqRef.current) return;
        setLoadError(null);
        {
          const now = Date.now();
          const fmtDate = (v: any) => {
            const t = v ? new Date(v).getTime() : NaN;
            return Number.isFinite(t) ? new Date(t).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta' }) : '-';
          };
          const fmtDateTime = (v: any) => {
            const t = v ? new Date(v).getTime() : NaN;
            return Number.isFinite(t) ? new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) : '-';
          };
          const formattedUsers: AdminUserItem[] = data.users
            .filter((u: any) => u && typeof u === 'object' && (typeof u.id === 'string' || typeof u.email === 'string'))
            .map((u: any) => {
            const expMs = u.subscription?.expiresAt ? new Date(u.subscription.expiresAt).getTime() : 0;
            const isActive = u.subscription?.status === 'active' && (!Number.isFinite(expMs) || !expMs || expMs > now);
            const lastTs = u.lastLoginAt ? new Date(u.lastLoginAt).getTime() : 0;
            return {
              id: String(u.id || u.email),
              name: typeof u.name === 'string' && u.name.trim() ? u.name : 'Unknown',
              email: typeof u.email === 'string' && u.email ? u.email : String(u.id || '-'),
              city: typeof u.city === 'string' && u.city ? u.city : '-',
              planId: typeof u.subscription?.planId === 'string' ? u.subscription.planId : 'free_trial',
              planName: typeof u.subscription?.planName === 'string' && u.subscription.planName ? u.subscription.planName : (u.subscription?.planId === 'free_trial' ? 'Free Trial' : 'Pro'),
              isPro: Boolean(u.subscription?.planId && u.subscription.planId !== 'free_trial'),
              status: isActive ? 'active' : 'expired',
              expiresAt: Number.isFinite(expMs) && expMs ? u.subscription?.expiresAt : undefined,
              joined: fmtDate(u.createdAt),
              lastLogin: fmtDateTime(u.lastLoginAt),
              lastLoginTs: Number.isFinite(lastTs) ? lastTs : 0,
            };
          });
          setUsers(formattedUsers);
          setTotalUsers(Number(data.total ?? formattedUsers.length));
          setTotalPages(Math.max(1, Number(data.totalPages || 1)));
        }
      })
      .catch((e) => {
        if (seq !== fetchSeqRef.current) return;
        console.error('Error fetching users', e);
        setLoadError(e instanceof Error && e.message ? e.message : 'Gagal memuat daftar pengguna.');
      })
      .finally(() => { if (seq === fetchSeqRef.current) setLoading(false); });
  };

  const realtime = useAdminRealtime(() => fetchUsers(page, searchTerm));

  useEffect(() => {
    const t = window.setTimeout(() => { setPage(1); fetchUsers(1, searchTerm); }, 350);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm]);

  const handleQuickExtend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendTarget || extending || loadError) return;
    const days = Math.min(3650, Math.max(1, Math.floor(Number(extendDays) || 1)));
    if (!extendReason.trim()) { setExtendFeedback({ type: 'error', text: 'Keterangan tagihan wajib diisi.' }); return; }
    setExtending(true);
    setExtendFeedback(null);
    try {
      const res = await fetch('/api/admin/subscriptions/extend', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({
          days,
          targetMode: 'selected',
          selectedEmails: [extendTarget.email],
          reason: extendReason.trim(),
          createInvoice: extendCreateInvoice,
          sendEmailNotification: extendSendEmail,
          sendTelegramNotification: true,
          enableCompensationBanner: false,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        const inv = data.results?.[0]?.invoiceId;
        setExtendFeedback({
          type: 'success',
          text: `Berhasil menambah +${days} hari untuk ${extendTarget.email}${inv ? ` (Invoice: ${inv})` : ''}.`,
        });
        fetchUsers(page);
      } else {
        setExtendFeedback({ type: 'error', text: typeof data?.error === 'string' && data.error ? data.error : 'Gagal memperpanjang durasi langganan.' });
      }
    } catch (err: any) {
      setExtendFeedback({ type: 'error', text: 'Gagal menghubungi server. Periksa koneksi lalu coba lagi.' });
    } finally {
      setExtending(false);
    }
  };

  const filteredUsers = users;

  const getExpiryBadge = (expiresAt?: string) => {
    if (!expiresAt) return <span className="text-xs text-stone-500">-</span>;
    const expMs = new Date(expiresAt).getTime();
    if (!Number.isFinite(expMs)) return <span className="text-xs text-stone-500">-</span>;
    const diffDays = Math.ceil((expMs - Date.now()) / (1000 * 60 * 60 * 24));
    const dateStr = new Date(expiresAt).toLocaleDateString('id-ID', {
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
                        setExtendDays(3);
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
                  onChange={(e) => setExtendDays(Math.min(3650, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
                  className="w-28 min-h-[44px] bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 text-base font-bold text-blue-300 focus:outline-none focus:border-[#2563EB]"
                />
                <span className="text-xs text-stone-400">Hari</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[1, 2, 3, 7, 14, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setExtendDays(d)}
                    className={`min-h-[44px] px-2.5 py-1 rounded-lg text-xs font-bold border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                      extendDays === d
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
                {extending ? 'Memproses...' : `Tambah +${extendDays} Hari`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
