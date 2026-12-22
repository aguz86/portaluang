import React, { useState, useCallback, useRef } from 'react';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';
import {
  Users,
  DollarSign,
  TrendingDown,
  ReceiptText,
  Activity,
  CheckCircle2,
  RefreshCw,
  Database,
  CreditCard,
  Mail,
  Bot,
  Send,
  Megaphone,
  Loader2,
  AlertTriangle,
  Layers,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { PluConnectedBadge } from '../../components/PluConnectedBadge';

interface IntegrationItem {
  key: string;
  name: string;
  configured: boolean;
  connected: boolean;
  detail: string;
}

const INTEGRATION_ROUTES: Record<string, string> = {
  database: '/admin/db-backup',
  duitku: '/admin/payments',
  email: '/admin/email',
  telegram: '/admin/telegram',
  ai: '/admin/ai-settings',
  meta: '/admin/marketing',
  payloadCms: '/admin/cms',
};

const INTEGRATION_ICONS: Record<string, React.ReactNode> = {
  database: <Database aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />,
  duitku: <CreditCard aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />,
  email: <Mail aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />,
  telegram: <Send aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />,
  ai: <Bot aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />,
  meta: <Megaphone aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />,
  payloadCms: <Layers aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />,
};

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');
const asBool = (value: unknown): boolean => value === true || value === 'true';
const asCount = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
};
// Tanggal kalender Asia/Jakarta (YYYY-MM-DD), bukan UTC perangkat/server.
const jakartaDate = (date: Date): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

export const AdminDashboard: React.FC = () => {
  const [userCount, setUserCount] = useState(0);
  const [users, setUsers] = useState<any[]>([]);
  const [txCountToday, setTxCountToday] = useState(0);
  const [totalRevenue, setTotalRevenue] = useState(0);
  const [loading, setLoading] = useState(true);
  const [usersError, setUsersError] = useState(false);
  const [txError, setTxError] = useState(false);
  const integrationsSeqRef = useRef(0);
  const dashboardSeqRef = useRef(0);

  const [integrations, setIntegrations] = useState<IntegrationItem[]>([]);
  const [connectedCount, setConnectedCount] = useState(0);
  const [totalIntegrations, setTotalIntegrations] = useState(7);
  const [checkingIntegrations, setCheckingIntegrations] = useState(true);
  const [integrationsError, setIntegrationsError] = useState('');

  const fetchIntegrationsStatus = useCallback(async (forceRefresh = false) => {
    const seq = ++integrationsSeqRef.current;
    const adminToken = localStorage.getItem('admin_token') || localStorage.getItem('adminToken');
    if (!adminToken) {
      setCheckingIntegrations(false);
      setIntegrationsError('Sesi admin tidak ditemukan. Silakan login ulang di /admin/login.');
      return;
    }
    setCheckingIntegrations(true);
    setIntegrationsError('');
    try {
      const res = await fetch(`/api/admin/integrations-status${forceRefresh ? '?refresh=1' : ''}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (seq !== integrationsSeqRef.current) return;
      if (res.status === 401) {
        setIntegrationsError('Sesi admin kedaluwarsa. Silakan logout lalu login ulang.');
        return;
      }
      const data = await res.json().catch(() => null);
      if (seq !== integrationsSeqRef.current) return;
      if (res.ok && data?.success) {
        const rows: IntegrationItem[] = (Array.isArray(data.integrations) ? data.integrations : [])
          .filter((row: any) => row && typeof row === 'object' && asText(row.key))
          .map((row: any) => ({
            key: asText(row.key),
            name: asText(row.name) || asText(row.key),
            configured: asBool(row.configured),
            connected: asBool(row.connected),
            detail: asText(row.detail),
          }));
        setIntegrations(rows);
        setConnectedCount(Math.min(asCount(data.connectedCount), Math.max(rows.length, asCount(data.totalCount, 7))));
        setTotalIntegrations(Math.max(asCount(data.totalCount, 7), rows.length));
      } else {
        setIntegrationsError(asText(data?.error) || `Gagal memeriksa status integrasi (HTTP ${res.status}). Coba lagi sebentar lagi.`);
      }
    } catch (err) {
      if (seq !== integrationsSeqRef.current) return;
      console.error('Error checking integrations status:', err);
      setIntegrationsError('Gagal terhubung ke API status integrasi.');
    } finally {
      if (seq === integrationsSeqRef.current) setCheckingIntegrations(false);
    }
  }, []);

  const fetchDashboardData = useCallback(async () => {
    const seq = ++dashboardSeqRef.current;
    setLoading(true);
    try {
      const adminToken = localStorage.getItem('admin_token') || localStorage.getItem('adminToken');
      if (!adminToken) {
        setUsersError(true);
        setTxError(true);
        return;
      }

      const [usersRes, txRes] = await Promise.all([
        fetch('/api/admin/users', {
          headers: { Authorization: `Bearer ${adminToken}` },
        }).catch(() => null),
        fetch('/api/admin/duitku/transactions', {
          headers: { Authorization: `Bearer ${adminToken}` },
        }).catch(() => null),
      ]);
      if (seq !== dashboardSeqRef.current) return;

      const usersData = usersRes ? await usersRes.json().catch(() => null) : null;
      if (seq !== dashboardSeqRef.current) return;
      if (usersRes?.ok && usersData?.success && Array.isArray(usersData.users)) {
        const rows = usersData.users.filter((row: any) => row && typeof row === 'object');
        setUsers(rows);
        setUserCount(rows.length);
        setUsersError(false);
      } else {
        setUsersError(true);
      }

      const txData = txRes ? await txRes.json().catch(() => null) : null;
      if (seq !== dashboardSeqRef.current) return;
      if (txRes?.ok && txData?.success && Array.isArray(txData.transactions)) {
        const todayStr = jakartaDate(new Date());
        const rows = txData.transactions.filter((row: any) => row && typeof row === 'object');
        const todays = rows.filter((t: any) => {
          const created = new Date(asText(t.createdAt));
          return !Number.isNaN(created.getTime()) && jakartaDate(created) === todayStr;
        });
        setTxCountToday(todays.length);
        const paidTotal = rows
          .filter((t: any) => asText(t.status).toUpperCase() === 'SUCCESS')
          .reduce((acc: number, t: any) => {
            const amount = Number(t.amount);
            return acc + (Number.isFinite(amount) && amount > 0 ? amount : 0);
          }, 0);
        setTotalRevenue(paidTotal);
        setTxError(false);
      } else {
        setTxError(true);
      }
    } catch (err) {
      if (seq !== dashboardSeqRef.current) return;
      console.error('Error fetching dashboard data:', err);
      setUsersError(true);
      setTxError(true);
    } finally {
      if (seq === dashboardSeqRef.current) setLoading(false);
    }
  }, []);

  const realtime = useAdminRealtime(
    useCallback(async () => {
      await Promise.all([fetchDashboardData(), fetchIntegrationsStatus(false)]);
    }, [fetchDashboardData, fetchIntegrationsStatus]),
  );

  const stats = [
    {
      label: 'Total Users',
      to: '/admin/users',
      value: loading ? '...' : usersError ? '—' : userCount.toString(),
      icon: <Users className="w-5 h-5" />,
    },
    {
      label: 'Paid Revenue',
      to: '/admin/payments',
      value: loading ? '...' : txError ? '—' : `Rp ${totalRevenue.toLocaleString('id-ID')}`,
      icon: <DollarSign className="w-5 h-5" />,
    },
    {
      label: 'Integrasi Konek',
      to: '/admin/connection-monitor',
      value: checkingIntegrations ? '...' : integrationsError ? '—' : `${connectedCount}/${totalIntegrations}`,
      icon: <TrendingDown className="w-5 h-5" />,
    },
    {
      label: "Today's TX",
      to: "/admin/transactions",
      value: loading ? '...' : txError ? '—' : txCountToday.toString(),
      icon: <ReceiptText className="w-5 h-5" />,
    },
  ];

  const disconnectedIssues = integrations.filter((i) => i.configured && !i.connected);

  return (
    <div className="space-y-6">
      <AdminRealtimeBadge lastUpdated={realtime.lastUpdated} refreshing={realtime.refreshing} onRefresh={realtime.refreshNow} intervalSeconds={realtime.intervalSeconds} />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-100">Overview</h1>
          <p className="text-sm text-stone-400 mt-1">Key metrics and system status.</p>
        </div>

        <button
          type="button"
          onClick={() => fetchIntegrationsStatus(true)}
          disabled={checkingIntegrations}
          aria-busy={checkingIntegrations}
          className="min-h-[44px] px-3.5 py-2 bg-stone-900 hover:bg-stone-800 border border-stone-700 text-stone-200 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors disabled:opacity-50 w-fit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 focus-visible:ring-offset-stone-950"
        >
          {checkingIntegrations ? (
            <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none text-[#2563EB]" />
          ) : (
            <RefreshCw aria-hidden="true" className="w-3.5 h-3.5 text-[#2563EB]" />
          )}
          <span>Cek Koneksi ENV</span>
        </button>
      </div>

      {!loading && (usersError || txError) ? (
        <div role="alert" className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex flex-wrap items-center gap-3">
          <AlertTriangle aria-hidden="true" className="w-4 h-4 text-rose-400 shrink-0" />
          <span className="flex-1 min-w-[200px]">
            Sebagian data overview gagal dimuat{usersError && txError ? ' (pengguna dan transaksi)' : usersError ? ' (pengguna)' : ' (transaksi)'}.
            Angka yang gagal tampil “—”, bukan nol.
          </span>
          <button
            type="button"
            onClick={() => fetchDashboardData()}
            className="min-h-[44px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 focus-visible:ring-offset-stone-950"
          >
            Coba Lagi
          </button>
        </div>
      ) : null}

      {/* ENV INTEGRATION STATUS CARDS */}
      <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm">
        <div className="mb-4">
          <h2 className="text-base font-bold text-stone-100">Status Integrasi Environment (ENV)</h2>
          <p className="text-xs text-stone-400 mt-1">
            Setiap integrasi yang kredensial ENV-nya valid dan berhasil terhubung menampilkan indikator LED hijau <span className="text-emerald-400 font-bold">CONNECTED</span>.
          </p>
        </div>

        {integrationsError ? (
          <div role="alert" className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex flex-wrap items-center gap-3">
            <AlertTriangle aria-hidden="true" className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="flex-1 min-w-[200px]">{integrationsError}</span>
            <button
              type="button"
              onClick={() => fetchIntegrationsStatus(true)}
              disabled={checkingIntegrations}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 focus-visible:ring-offset-stone-950"
            >
              Coba Lagi
            </button>
          </div>
        ) : checkingIntegrations && integrations.length === 0 ? (
          <div role="status" aria-label="Memeriksa status integrasi" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} aria-hidden="true" className="h-20 rounded-xl bg-stone-950 border border-stone-800 animate-pulse motion-reduce:animate-none" />
            ))}
          </div>
        ) : integrations.length === 0 ? (
          <p role="status" className="text-sm text-stone-500 text-center py-4">Belum ada data integrasi dari server.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {integrations.map((item) => (
              <Link
                key={item.key}
                to={INTEGRATION_ROUTES[item.key] || '/admin/connection-monitor'}
                aria-label={`${item.name}: buka menu terkait`}
                className="block p-4 rounded-xl border bg-stone-950 border-stone-800 transition hover:border-stone-600 hover:bg-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="p-1.5 rounded-lg bg-stone-900 border border-stone-800 shrink-0">
                      {INTEGRATION_ICONS[item.key] || <Activity aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />}
                    </div>
                    <span className="text-sm font-bold text-stone-100 truncate">{item.name}</span>
                  </div>
                  <PluConnectedBadge
                    connected={item.connected}
                    configured={item.configured}
                    size="sm"
                    labelConnected="CONNECTED"
                    labelDisconnected="DISCONNECTED"
                    labelUnconfigured="BELUM DISET"
                  />
                </div>
                <p className="text-xs text-stone-400 leading-relaxed">{item.detail}</p>
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {stats.map((stat, i) => (
          <Link key={i} to={stat.to} aria-label={`${stat.label}: buka menu terkait`} className="block bg-stone-900 border border-stone-800 rounded-2xl p-5 shadow-sm transition hover:border-stone-600 hover:bg-stone-800/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-sm font-medium text-stone-400">{stat.label}</p>
                <p className="text-2xl font-bold text-stone-100 mt-2">{stat.value}</p>
              </div>
              <div className="p-2 bg-stone-800 rounded-xl text-stone-400">{stat.icon}</div>
            </div>
            <div className="mt-4 flex items-center text-xs font-semibold text-[#2563EB]">
              <Activity className="w-3 h-3 mr-1" />
              Real-time Tracker
            </div>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm">
          <Link to="/admin/users" className="mb-4 inline-block text-lg font-bold text-stone-100 hover:text-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded">Recent Registrations</Link>
          <div className="space-y-4">
            {loading ? (
              <p role="status" className="text-sm text-stone-500 text-center py-4">Memuat data...</p>
            ) : usersError ? (
              <p role="alert" className="text-sm text-rose-300 text-center py-4">Data pengguna gagal dimuat.</p>
            ) : users.length === 0 ? (
              <p className="text-sm text-stone-500 text-center py-4">Belum ada pengguna terdaftar.</p>
            ) : (
              users.slice(0, 5).map((user: any, i: number) => {
                const label = asText(user.email) || asText(user.name) || asText(user.id) || 'Unknown User';
                const planName =
                  user.subscription && typeof user.subscription === 'object'
                    ? asText(user.subscription.planName)
                    : '';
                return (
                <Link
                  key={`${label}-${i}`}
                  to="/admin/users"
                  aria-label={`${label}: buka Pengguna`}
                  className="flex items-center justify-between gap-3 rounded-lg pb-4 border-b border-stone-800 last:border-0 last:pb-0 transition hover:bg-stone-800/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div aria-hidden="true" className="w-8 h-8 rounded-full bg-stone-800 flex items-center justify-center text-xs font-bold text-stone-400 uppercase shrink-0">
                      {label.substring(0, 1)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-stone-200 truncate">{label}</p>
                      <p className="text-xs text-stone-500 truncate">{planName || 'Free Plan'}</p>
                    </div>
                  </div>
                  <span className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider rounded bg-stone-800 text-stone-300 shrink-0">
                    Active
                  </span>
                </Link>
                );
              })
            )}
          </div>
        </div>

        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm">
          <h3 className="text-lg font-bold text-stone-100 mb-4">System Alerts</h3>
          <div className="space-y-3">
            {integrationsError ? (
              <div role="alert" className="flex items-start gap-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20">
                <div className="mt-0.5 text-rose-400">
                  <AlertTriangle aria-hidden="true" className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-rose-300">Status Integrasi Belum Terverifikasi</p>
                  <p className="text-xs text-stone-400 mt-1 break-words">{integrationsError}</p>
                </div>
              </div>
            ) : checkingIntegrations && integrations.length === 0 ? (
              <p role="status" className="text-sm text-stone-500 text-center py-4">Memeriksa status integrasi...</p>
            ) : disconnectedIssues.length > 0 ? (
              disconnectedIssues.map((issue) => (
                <Link
                  key={issue.key}
                  to={INTEGRATION_ROUTES[issue.key] || '/admin/connection-monitor'}
                  aria-label={`${issue.name} terputus: buka menu terkait`}
                  className="flex items-start gap-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 transition hover:bg-rose-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  <div className="mt-0.5 text-rose-400">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-rose-300">{issue.name} Terputus</p>
                    <p className="text-xs text-stone-400 mt-1">{issue.detail}</p>
                  </div>
                </Link>
              ))
            ) : (
              <div className="flex items-start gap-3 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                <div className="mt-0.5 text-emerald-500">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-emerald-400">Semua Sistem Normal</p>
                  <p className="text-xs text-stone-400 mt-1">
                    Tidak ada peringatan atau error di server saat ini.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
