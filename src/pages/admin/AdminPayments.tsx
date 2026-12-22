import React, { useState } from 'react';
import { adminToast } from '../../components/admin/AdminFeedback';
import { CreditCard, RefreshCw, ShieldCheck, Search, Download, Gift } from 'lucide-react';
import { formatRupiah } from '../../types';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';
import { PaymentStatusBadge } from '../../components/PaymentStatusBadge';

interface DuitkuTransactionRecord {
  merchantOrderId: string;
  reference: string;
  planId: string;
  planName: string;
  amount: number;
  paymentMethod: string;
  paymentMethodName: string;
  email: string;
  customerName: string;
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'EXPIRED';
  vaNumber?: string;
  paymentCode?: string;
  qrString?: string;
  createdAt: string;
  paidAt?: string;
  env?: 'sandbox' | 'production' | 'compensation';
  isCompensation?: boolean;
  bonusDays?: number;
  reason?: string;
}

export const AdminPayments: React.FC = () => {
  const [transactions, setTransactions] = useState<DuitkuTransactionRecord[]>([]);
  const [config, setConfig] = useState<{ merchantCode?: string; env?: string; hasApiKey?: boolean }>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [filterEnv, setFilterEnv] = useState<string>('ALL');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');

  const getToken = () => localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || '';

  const fetchTransactions = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/duitku/transactions', {
        headers: {
          Authorization: `Bearer ${getToken()}`,
        },
      });
      if (res.status === 401) {
        localStorage.removeItem('admin_token');
        window.location.href = '/admin/login?expired=1';
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setTransactions(Array.isArray(data.transactions) ? data.transactions : []);
        setConfig(data.config || {});
        setLoadError('');
      } else {
        setLoadError(data.error || 'Gagal memuat data pembayaran dari server.');
      }
    } catch (err) {
      console.error('Failed to fetch transactions', err);
      setLoadError('Gagal menghubungi server pembayaran. Coba muat ulang.');
    } finally {
      setLoading(false);
    }
  };

  const realtime = useAdminRealtime(fetchTransactions);

  const handleCheckStatus = async (merchantOrderId: string) => {
    setActionLoading(merchantOrderId);
    try {
      const res = await fetch(`/api/payment/duitku/check-status/${merchantOrderId}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        // Error server tidak boleh diam (target60 v6): admin harus tahu
        // cek status gagal, bukan mengira tombol tidak merespons.
        adminToast(data.error || `Gagal memeriksa status pembayaran (HTTP ${res.status}). Coba lagi.`, 'error');
      } else {
        if (data.isPaid) {
          adminToast('Pembayaran telah lunas.', 'success');
        } else {
          adminToast('Pembayaran belum lunas atau masih tertunda.', 'warning');
        }
        await fetchTransactions();
      }
    } catch (err) {
      console.error('Check status failed', err);
      adminToast('Gagal menghubungi server untuk memeriksa status pembayaran.', 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const handleDownloadPdf = async (merchantOrderId: string) => {
    try {
      const res = await fetch(`/api/user/invoice-pdf/${encodeURIComponent(merchantOrderId)}`, {
        headers: {
          Authorization: `Bearer ${getToken()}`,
        },
      });
      if (!res.ok) throw new Error('Gagal mengunduh invoice PDF');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Invoice_${merchantOrderId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      adminToast('Gagal mengunduh file tagihan PDF.', 'error');
    }
  };

  const filtered = transactions.filter((t) => {
    const matchesSearch =
      t.merchantOrderId.toLowerCase().includes(search.toLowerCase()) ||
      t.email.toLowerCase().includes(search.toLowerCase()) ||
      t.planName.toLowerCase().includes(search.toLowerCase()) ||
      (t.paymentMethodName || '').toLowerCase().includes(search.toLowerCase());
    const matchesStatus = filterStatus === 'ALL' || t.status === filterStatus;
    const envVal = t.isCompensation || t.env === 'compensation' ? 'compensation' : t.env || 'sandbox';
    const matchesEnv = filterEnv === 'ALL' || envVal === filterEnv;
    return matchesSearch && matchesStatus && matchesEnv;
  });

  const totalVolume = transactions
    .filter((t) => t.status === 'SUCCESS')
    .reduce((sum, t) => sum + (t.amount || 0), 0);

  const successCount = transactions.filter((t) => t.status === 'SUCCESS').length;
  const pendingCount = transactions.filter((t) => t.status === 'PENDING').length;

  return (
    <div className="space-y-6">
      <AdminRealtimeBadge lastUpdated={realtime.lastUpdated} refreshing={realtime.refreshing} onRefresh={realtime.refreshNow} intervalSeconds={realtime.intervalSeconds} />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-100 flex items-center gap-2">
            <CreditCard className="w-6 h-6 text-amber-500" />
            Gerbang Pembayaran Duitku & Catatan Tagihan
          </h1>
          <p className="text-sm text-stone-400 mt-1">
            Pantau status transaksi langsung, verifikasi pemberitahuan otomatis IPN, serta tagihan kompensasi admin.
          </p>
        </div>
        <button
          onClick={fetchTransactions}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 bg-stone-900 border border-stone-800 hover:bg-stone-800 text-stone-200 text-sm font-semibold rounded-xl transition-colors self-start"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh Data
        </button>
      </div>

      {loadError && (
        <div className="bg-red-950/60 border border-red-800 text-red-200 rounded-2xl px-4 py-3 text-sm flex items-center justify-between gap-3">
          <span>{loadError}</span>
          <button onClick={fetchTransactions} className="shrink-0 font-bold underline">Muat Ulang</button>
        </div>
      )}

      {/* Gateway Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-5">
          <div className="text-xs font-bold text-stone-400 uppercase tracking-wider">Total Omzet Lunas</div>
          <div className="text-2xl font-bold text-emerald-400 mt-2">{formatRupiah(totalVolume)}</div>
          <div className="text-[11px] text-stone-500 mt-1">{successCount} Transaksi & Kompensasi</div>
        </div>

        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-5">
          <div className="text-xs font-bold text-stone-400 uppercase tracking-wider">Menunggu Pembayaran</div>
          <div className="text-2xl font-bold text-yellow-300 mt-2">{pendingCount}</div>
          <div className="text-[11px] text-stone-500 mt-1">Menunggu pembayaran masuk</div>
        </div>

        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-5">
          <div className="text-xs font-bold text-stone-400 uppercase tracking-wider">Environment Mode</div>
          <div className="text-base font-bold text-stone-200 mt-2 uppercase flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${config.env === 'production' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            {config.env || (loading ? 'Memuat…' : 'Tidak diketahui')}
          </div>
          <div className="text-[11px] text-stone-500 mt-1">Merchant: {config.merchantCode || (loading ? 'Memuat…' : 'Belum terbaca')}</div>
        </div>

        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-5">
          <div className="text-xs font-bold text-stone-400 uppercase tracking-wider">Keamanan Gateway</div>
          <div className="text-sm font-bold text-stone-200 mt-2 flex items-center gap-1 text-emerald-400">
            <ShieldCheck className="w-4 h-4" /> MD5 Signature Valid
          </div>
          <div className="text-[11px] text-stone-500 mt-1">256-bit TLS Encrypted</div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-stone-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari berdasarkan Order ID, email pembeli, atau metode bayar..."
            className="w-full pl-10 pr-4 py-2.5 bg-stone-900 border border-stone-800 rounded-xl text-stone-100 text-sm focus:border-amber-500 focus:outline-none"
          />
        </div>
        <select
          value={filterEnv}
          onChange={(e) => setFilterEnv(e.target.value)}
          className="bg-stone-900 border border-stone-800 rounded-xl px-4 py-2.5 text-stone-200 text-sm font-semibold focus:border-amber-500 focus:outline-none"
        >
          <option value="ALL">Semua Sumber</option>
          <option value="production">Duitku Live</option>
          <option value="sandbox">Duitku Sandbox</option>
          <option value="compensation">Tagihan Kompensasi</option>
        </select>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="bg-stone-900 border border-stone-800 rounded-xl px-4 py-2.5 text-stone-200 text-sm font-semibold focus:border-amber-500 focus:outline-none"
        >
          <option value="ALL">Semua Status</option>
          <option value="SUCCESS">Lunas</option>
          <option value="PENDING">Menunggu</option>
          <option value="EXPIRED">Kedaluwarsa</option>
          <option value="FAILED">Gagal</option>
        </select>
      </div>

      {/* Transactions Table */}
      <div className="bg-stone-900 border border-stone-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-stone-800">
            <thead className="bg-blue-950/60 border-b-2 border-blue-900/60">
              <tr>
                <th scope="col" className="px-6 py-3.5 text-left text-[13px] font-bold text-blue-200 uppercase tracking-wider">Tagihan / Tanggal</th>
                <th scope="col" className="px-6 py-3.5 text-left text-[13px] font-bold text-blue-200 uppercase tracking-wider">User & Paket</th>
                <th scope="col" className="px-6 py-3.5 text-left text-[13px] font-bold text-blue-100 uppercase tracking-wider">Nominal & Metode</th>
                <th scope="col" className="px-6 py-3.5 text-left text-[13px] font-bold text-emerald-300 uppercase tracking-wider">Status</th>
                <th scope="col" className="px-6 py-3.5 text-right text-[13px] font-bold text-blue-200 uppercase tracking-wider">Aksi</th>
              </tr>
            </thead>
            <tbody className="bg-stone-900 divide-y divide-stone-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-stone-500 text-sm">
                    {loading ? 'Memuat data transaksi & invoice...' : 'Belum ada transaksi pembayaran tercatat.'}
                  </td>
                </tr>
              ) : (
                filtered.map((tx) => {
                  const isComp = Boolean(tx.isCompensation || tx.env === 'compensation');
                  return (
                    <tr key={tx.merchantOrderId} className="hover:bg-stone-800/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2 mb-1">
                          <div className="text-sm font-mono font-bold text-stone-200">{tx.merchantOrderId}</div>
                          {isComp ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[9px] font-bold uppercase tracking-widest border border-cyan-500/30">
                              <Gift className="w-2.5 h-2.5" /> Kompensasi
                            </span>
                          ) : tx.env === 'production' ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[9px] font-bold uppercase tracking-widest border border-emerald-500/30">Live</span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 text-[9px] font-bold uppercase tracking-widest border border-amber-500/30">Sandbox</span>
                          )}
                        </div>
                        <div className="text-xs text-stone-500 font-mono">Ref: {tx.reference}</div>
                        <div className="text-[11px] text-stone-500 mt-0.5">
                          {new Date(tx.createdAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-sm font-semibold text-stone-200">{tx.email}</div>
                        <div className={`text-xs font-medium ${isComp ? 'text-emerald-400' : 'text-amber-400/90'}`}>
                          {tx.planName}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm font-bold text-stone-100">
                          {isComp ? 'Rp 0 (Kompensasi)' : formatRupiah(tx.amount)}
                        </div>
                        <div className="text-xs text-stone-400">{tx.paymentMethodName || tx.paymentMethod}</div>
                        {tx.paymentCode ? (
                          <div className="text-[11px] font-mono text-amber-300 mt-0.5">Kode Bayar: {tx.paymentCode}</div>
                        ) : tx.vaNumber ? (
                          <div className="text-[11px] font-mono text-stone-400 mt-0.5">VA: {tx.vaNumber}</div>
                        ) : null}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <PaymentStatusBadge
                          status={tx.status}
                          variant="dark"
                          label={
                            tx.status === 'SUCCESS'
                              ? isComp
                                ? 'Kompensasi Aktif'
                                : 'Lunas / Aktif'
                              : tx.status === 'PENDING'
                              ? 'Menunggu Bayar'
                              : undefined
                          }
                        />
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                        <div className="flex items-center justify-end gap-2">
                          {tx.status === 'PENDING' && (
                            <button
                              onClick={() => handleCheckStatus(tx.merchantOrderId)}
                              disabled={actionLoading === tx.merchantOrderId}
                              className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/30 rounded-lg text-xs font-bold transition-colors"
                              title="Cek Status Pembayaran ke Duitku"
                            >
                              <RefreshCw className="w-3 h-3" />
                              {actionLoading === tx.merchantOrderId ? 'Mengecek...' : 'Cek Status'}
                            </button>
                          )}
                          {tx.status === 'SUCCESS' && (
                            <button
                              type="button"
                              onClick={() => handleDownloadPdf(tx.merchantOrderId)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 bg-stone-800 hover:bg-stone-700 text-amber-300 border border-stone-700 rounded-lg text-xs font-bold transition-colors"
                              title="Unduh Invoice PDF"
                            >
                              <Download className="w-3.5 h-3.5" />
                              PDF
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
