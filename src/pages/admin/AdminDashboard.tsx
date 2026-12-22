import React, { useState, useEffect, useCallback, useRef } from 'react';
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

// __helpers_start
const foldDigits = (v: string) => v.normalize('NFKC').replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (c) => {
  const cp = c.codePointAt(0) || 48;
  const bases = [0x660, 0x6F0, 0x966, 0x9E6, 0xE50];
  const base = bases.find((b) => cp >= b && cp <= b + 9) || 48;
  return String(cp - base);
});
const cleanText = (v: unknown, cap: number): string => typeof v === 'string'
  ? Array.from(foldDigits(v).replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '').replace(/\s+/g, ' ').trim()).slice(0, cap).join('')
  : '';
// Nama gateway tidak ditampilkan ke siapa pun di UI (aturan Sam); kunci internal tetap.
const hideGateway = (t: string) => t.replace(/duitku/gi, 'pembayaran');
const cleanShown = (v: unknown, cap: number) => hideGateway(cleanText(v, cap));
const cleanError = (v: unknown, fallback: string) => cleanShown(v, 300) || fallback;
const unwrapData = (v: any) => { let d = v; for (let i = 0; i < 2 && typeof d === 'string'; i++) { try { d = JSON.parse(d); } catch { break; } } return d; };
// Boolean bentuk kata/angka/fullwidth dua arah: "false"/"nonaktif" tidak pernah jadi true,
// "001"/"enabled"/"aktif" tidak lagi terbaca terputus.
const boolValue = (v: unknown): boolean => {
  if (v === true || v === 1) return true;
  if (typeof v !== 'string') return false;
  const t = foldDigits(v).trim().toLowerCase();
  return ['true', '1', '001', 'yes', 'ya', 'on', 'aktif', 'active', 'enabled', 'connected', 'terhubung', 'configured'].includes(t);
};
// Hitungan ketat: hex/array/boolean ditolak, grup ribuan "1.000"/"1,000" dan fullwidth terbaca.
const parseCount = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.floor(v) : NaN;
  if (typeof v !== 'string') return NaN;
  const t = foldDigits(v).trim();
  if (/^\d+$/.test(t)) return Number(t);
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ''));
  return NaN;
};
// Nominal ketat: "49.000" bukan 49, "Rp49.000"/"50rb"/"1,5jt"/fullwidth terbaca, hex/boolean 0.
const parseMoney = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : 0;
  if (typeof v !== 'string') return 0;
  let t = foldDigits(v).trim().toLowerCase().replace(/^(rp|idr)\s*/, '').replace(/\s+/g, '');
  const suf = t.match(/^(.*?)(rb|ribu|jt|juta|k|miliar|m)$/);
  if (suf) {
    const mult = ['rb', 'ribu', 'k'].includes(suf[2]) ? 1e3 : ['jt', 'juta'].includes(suf[2]) ? 1e6 : 1e9;
    const base = Number(suf[1].replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(base) && base > 0 ? base * mult : 0;
  }
  if (/^\d{1,3}([.,]\d{3})+([.,]00)?$/.test(t)) t = t.replace(/([.,]00)$/, '').replace(/[.,]/g, '');
  else if (/^\d+[.,]00$/.test(t)) t = t.slice(0, -3);
  else if (!/^\d+$/.test(t)) return 0;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
// Tanggal ketat: epoch detik/ms, ISO pecahan detik, impor dd/mm/yyyy; 2026-02-31 tidak rollover.
const parseDateMs = (v: unknown): number => {
  if (typeof v === 'number' || (typeof v === 'string' && /^\d{10,13}$/.test(foldDigits(v).trim()))) {
    const n = Number(typeof v === 'string' ? foldDigits(v).trim() : v);
    if (!Number.isFinite(n) || n <= 0) return NaN;
    return n < 1e12 ? n * 1000 : n;
  }
  if (typeof v !== 'string' || !v.trim()) return NaN;
  const t = foldDigits(v).trim();
  const imp = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (imp) {
    const [d, mo, y] = [Number(imp[1]), Number(imp[2]), Number(imp[3])];
    const chk = new Date(Date.UTC(y, mo - 1, d));
    if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d) return NaN;
    return Date.UTC(y, mo - 1, d) - 7 * 3600000; // tengah malam WIB
  }
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const chk = new Date(Date.UTC(y, mo - 1, d));
    if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d) return NaN;
    if (m[4] && (Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6] || 0) > 59)) return NaN;
  } else return NaN;
  const ms = new Date(t).getTime();
  return Number.isFinite(ms) ? ms : NaN;
};
// Tanggal kalender Asia/Jakarta (YYYY-MM-DD) via formatToParts (urutan en-CA tidak dijamin).
const jakartaDate = (date: Date): string => {
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((x) => x.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
};
// Kunci integrasi kapital/alias/fullwidth dikanonikkan agar ikon + dedupe benar.
const canonKey = (v: unknown): string => {
  const k = cleanText(v, 40).toLowerCase().replace(/[^a-z0-9]/g, '');
  const alias: Record<string, string> = {
    database: 'database', db: 'database', supabase: 'database',
    duitku: 'duitku', payment: 'duitku', pembayaran: 'duitku', gateway: 'duitku',
    email: 'email', smtp: 'email', mail: 'email',
    telegram: 'telegram', tg: 'telegram', telegrambot: 'telegram',
    ai: 'ai', gemini: 'ai',
    meta: 'meta', metapixel: 'meta', pixel: 'meta',
    payloadcms: 'payloadCms', cms: 'payloadCms',
  };
  return alias[k] || k;
};
const isPaidStatus = (v: unknown): boolean =>
  ['success', 'paid', 'settled', 'settlement', 'lunas', 'berhasil', 'completed', 'complete']
    .includes(cleanText(v, 30).toLowerCase().replace(/[\s-]+/g, '_'));
// Badge registrasi jujur: dulu selalu "Active" walau kadaluarsa/dibatalkan.
const userBadge = (row: any, now: number): string => {
  const sub = row?.subscription && typeof row.subscription === 'object' ? row.subscription : {};
  const st = cleanText(sub.status ?? row?.status, 30).toLowerCase();
  if (['cancelled', 'canceled', 'suspended', 'inactive', 'nonaktif', 'dibatalkan'].includes(st)) return 'Inactive';
  const exp = parseDateMs(sub.expiresAt ?? row?.expiresAt);
  if (Number.isFinite(exp) && exp <= now) return 'Expired';
  if (['expired', 'kadaluarsa', 'kedaluwarsa'].includes(st)) return 'Expired';
  return 'Active';
};
// __helpers_end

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
  const dashboardBusyRef = useRef(false);

  const [integrations, setIntegrations] = useState<IntegrationItem[]>([]);
  const [connectedCount, setConnectedCount] = useState(0);
  const [totalIntegrations, setTotalIntegrations] = useState(0);
  const [checkingIntegrations, setCheckingIntegrations] = useState(true);
  const [integrationsError, setIntegrationsError] = useState('');

  const getToken = () => { try { return localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || ''; } catch { return ''; } };
  const clearToken = () => { try { localStorage.removeItem('admin_token'); localStorage.removeItem('adminToken'); } catch { /* mode privat */ } };
  const fetchTimed = async (url: string, token: string) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      return await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal });
    } finally { clearTimeout(timer); }
  };

  const fetchIntegrationsStatus = useCallback(async (forceRefresh = false, silent = false) => {
    const seq = ++integrationsSeqRef.current;
    const adminToken = getToken();
    if (!adminToken) {
      setCheckingIntegrations(false);
      setIntegrationsError('Sesi admin tidak ditemukan. Silakan login ulang di /admin/login.');
      return;
    }
    if (!silent) { setCheckingIntegrations(true); setIntegrationsError(''); }
    try {
      const res = await fetchTimed(`/api/admin/integrations-status${forceRefresh ? '?refresh=1' : ''}`, adminToken);
      if (seq !== integrationsSeqRef.current) return;
      if (res.status === 401 || res.status === 403) {
        clearToken();
        setIntegrationsError('Sesi admin kedaluwarsa. Silakan logout lalu login ulang.');
        return;
      }
      const data = unwrapData(await res.json().catch(() => null));
      if (seq !== integrationsSeqRef.current) return;
      if (res.ok && data?.success === true) {
        const seenKeys = new Set<string>();
        const rows: IntegrationItem[] = (Array.isArray(data.integrations) ? data.integrations : [])
          .filter((row: any) => row && typeof row === 'object' && !Array.isArray(row) && canonKey(row.key))
          .map((row: any) => ({
            key: canonKey(row.key),
            name: cleanShown(row.name, 80) || cleanShown(row.key, 80),
            configured: boolValue(row.configured),
            connected: boolValue(row.connected),
            detail: cleanShown(row.detail, 300),
          }))
          .filter((row: IntegrationItem) => { if (seenKeys.has(row.key)) return false; seenKeys.add(row.key); return true; })
          .slice(0, 50);
        setIntegrations(rows);
        // Kartu yang tampil adalah kebenaran hitungan konek; total server hanya bila sah.
        const serverTotal = parseCount(data.totalCount);
        const total = Math.max(rows.length, Number.isFinite(serverTotal) ? serverTotal : 0);
        const serverConnected = parseCount(data.connectedCount);
        setConnectedCount(rows.length > 0
          ? rows.filter((r) => r.connected).length
          : Math.min(Number.isFinite(serverConnected) ? serverConnected : 0, total));
        setTotalIntegrations(total);
      } else {
        setIntegrationsError(cleanError(data?.error, `Gagal memeriksa status integrasi (HTTP ${res.status}). Coba lagi sebentar lagi.`));
      }
    } catch (err) {
      if (seq !== integrationsSeqRef.current) return;
      console.error('Error checking integrations status:', err);
      setIntegrationsError('Gagal terhubung ke API status integrasi.');
    } finally {
      if (seq === integrationsSeqRef.current) setCheckingIntegrations(false);
    }
  }, []);

  const fetchDashboardData = useCallback(async (silent = false) => {
    if (dashboardBusyRef.current) return;
    dashboardBusyRef.current = true;
    const seq = ++dashboardSeqRef.current;
    if (!silent) setLoading(true);
    try {
      const adminToken = getToken();
      if (!adminToken) {
        setUsersError(true);
        setTxError(true);
        return;
      }

      const [usersRes, txRes] = await Promise.all([
        fetchTimed('/api/admin/users', adminToken).catch(() => null),
        fetchTimed('/api/admin/duitku/transactions', adminToken).catch(() => null),
      ]);
      if (usersRes?.status === 401 || usersRes?.status === 403 || txRes?.status === 401 || txRes?.status === 403) clearToken();
      if (seq !== dashboardSeqRef.current) return;

      const usersData = usersRes ? unwrapData(await usersRes.json().catch(() => null)) : null;
      if (seq !== dashboardSeqRef.current) return;
      if (usersRes?.ok && usersData?.success === true && Array.isArray(usersData.users)) {
        const now = Date.now();
        const seenUsers = new Set<string>();
        const rows = usersData.users
          .filter((row: any) => row && typeof row === 'object' && !Array.isArray(row))
          .filter((row: any) => {
            const k = (cleanText(row.email, 254) || cleanText(row.id, 120)).toLowerCase();
            if (!k) return true;
            if (seenUsers.has(k)) return false;
            seenUsers.add(k);
            return true;
          })
          .map((row: any) => {
            const ts = parseDateMs(row.createdAt);
            return { row, ts: Number.isFinite(ts) && ts <= now + 86400000 ? ts : 0 };
          })
          .sort((a: any, b: any) => b.ts - a.ts)
          .map((x: any) => x.row);
        setUsers(rows.slice(0, 5));
        setUserCount(rows.length);
        setUsersError(false);
      } else {
        setUsersError(true);
      }

      const txData = txRes ? unwrapData(await txRes.json().catch(() => null)) : null;
      if (seq !== dashboardSeqRef.current) return;
      if (txRes?.ok && txData?.success === true && Array.isArray(txData.transactions)) {
        const todayStr = jakartaDate(new Date());
        const seenTx = new Set<string>();
        const rows = txData.transactions
          .filter((row: any) => row && typeof row === 'object' && !Array.isArray(row))
          .filter((row: any) => {
            const k = cleanText(row.id ?? row.invoiceId ?? row.orderId, 120);
            if (!k) return true;
            if (seenTx.has(k)) return false;
            seenTx.add(k);
            return true;
          });
        const todays = rows.filter((t: any) => {
          const ms = parseDateMs(t.createdAt);
          return Number.isFinite(ms) && jakartaDate(new Date(ms)) === todayStr;
        });
        setTxCountToday(todays.length);
        const paidTotal = rows
          .filter((t: any) => isPaidStatus(t.status))
          .reduce((acc: number, t: any) => acc + parseMoney(t.amount), 0);
        setTotalRevenue(Number.isFinite(paidTotal) ? paidTotal : 0);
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
      dashboardBusyRef.current = false;
      if (seq === dashboardSeqRef.current) setLoading(false);
    }
  }, []);

  const realtime = useAdminRealtime(
    useCallback(async () => {
      await Promise.all([fetchDashboardData(true), fetchIntegrationsStatus(false, true)]);
    }, [fetchDashboardData, fetchIntegrationsStatus]),
  );

  // Unmount: respons yang masih terbang tidak menulis state komponen mati.
  useEffect(() => () => { dashboardSeqRef.current++; integrationsSeqRef.current++; }, []);

  const stats = [
    {
      label: 'Total Users',
      to: '/admin/users',
      value: loading ? '...' : usersError ? '—' : userCount.toString(),
      icon: <Users aria-hidden="true" className="w-5 h-5" />,
    },
    {
      label: 'Paid Revenue',
      to: '/admin/payments',
      value: loading ? '...' : txError ? '—' : `Rp ${totalRevenue.toLocaleString('id-ID')}`,
      icon: <DollarSign aria-hidden="true" className="w-5 h-5" />,
    },
    {
      label: 'Integrasi Konek',
      to: '/admin/connection-monitor',
      value: checkingIntegrations ? '...' : integrationsError ? '—' : `${connectedCount}/${totalIntegrations}`,
      icon: <TrendingDown aria-hidden="true" className="w-5 h-5" />,
    },
    {
      label: "Today's TX",
      to: "/admin/transactions",
      value: loading ? '...' : txError ? '—' : txCountToday.toString(),
      icon: <ReceiptText aria-hidden="true" className="w-5 h-5" />,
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
            disabled={loading}
            aria-busy={loading}
            className="min-h-[44px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 focus-visible:ring-offset-stone-950"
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
                <p className="text-xs text-stone-400 leading-relaxed break-words">{item.detail}</p>
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {stats.map((stat, i) => (
          <Link key={i} to={stat.to} aria-label={`${stat.label}: buka menu terkait`} className="block bg-stone-900 border border-stone-800 rounded-2xl p-5 shadow-sm transition hover:border-stone-600 hover:bg-stone-800/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">
            <div className="flex justify-between items-start">
              <div className="min-w-0">
                <p className="text-sm font-medium text-stone-400">{stat.label}</p>
                <p className="text-2xl font-bold text-stone-100 mt-2 break-words">{stat.value}</p>
              </div>
              <div className="p-2 bg-stone-800 rounded-xl text-[#2563EB] shrink-0">{stat.icon}</div>
            </div>
            <div className="mt-4 flex items-center text-xs font-semibold text-[#2563EB]">
              <Activity aria-hidden="true" className="w-3 h-3 mr-1" />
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
                const label = cleanText(user.email, 254) || cleanText(user.name, 100) || cleanText(user.id, 120) || 'Unknown User';
                const planName =
                  user.subscription && typeof user.subscription === 'object'
                    ? cleanText(user.subscription.planName, 80)
                    : '';
                const badge = userBadge(user, Date.now());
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
                    {badge}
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
                  <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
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
