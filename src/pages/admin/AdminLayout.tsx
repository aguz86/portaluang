import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, Outlet, useNavigate } from 'react-router-dom';
import { FaWhatsapp, FaTiktok, FaThreads, FaInstagram, FaYoutube, FaFacebook } from 'react-icons/fa6';
import { useGlobalSettings } from '../../hooks/useGlobalSettings';
import { AdminFeedbackHost } from '../../components/admin/AdminFeedback';
import {
  Ticket,
  FileEdit,
  LayoutDashboard,
  FileText,
  HelpCircle,
  Users,
  ReceiptText,
  CreditCard,
  Settings,
  Download,
  LogOut,
  Send,
  PackageSearch,
  Megaphone,
  Bot,
  Mail,
  ShieldAlert,
  Wrench,
  Layers,
  Activity,
  Loader2,
  Star,
  GalleryHorizontal,
  Globe,
  LifeBuoy,
  DatabaseBackup,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';

const ADMIN_NAV = [
  { path: '/admin/dashboard', label: 'Halaman Utama', rail: 'Utama', icon: <LayoutDashboard className="w-5 h-5" /> },
  { path: '/admin/connection-monitor', label: 'Monitoring Koneksi', rail: 'Monitoring', icon: <Activity className="w-5 h-5" /> },
  { path: '/admin/ai-settings', label: 'Nama & Karakter AI', rail: 'AI', icon: <Bot className="w-5 h-5" /> },
  { path: '/admin/users', label: 'Pengguna', rail: 'Pengguna', icon: <Users className="w-5 h-5" /> },
  { path: '/admin/reviews', label: 'Review Pengguna', rail: 'Review', icon: <Star className="w-5 h-5" /> },
  { path: '/admin/affiliate', label: 'Manajemen Afiliasi', rail: 'Afiliasi', icon: <Megaphone className="w-5 h-5" /> },
  { path: '/admin/banners', label: 'Banner Beranda', rail: 'Banner', icon: <GalleryHorizontal className="w-5 h-5" /> },
  { path: '/admin/site-settings', label: 'Pengaturan Situs', rail: 'Situs', icon: <Globe className="w-5 h-5" /> },
  { path: '/admin/contact-tickets', label: 'Tiket Kontak', rail: 'Tiket', icon: <LifeBuoy className="w-5 h-5" /> },
  { path: '/admin/db-backup', label: 'Backup Database', rail: 'Backup', icon: <DatabaseBackup className="w-5 h-5" /> },
  { path: '/admin/security', label: 'Keamanan & Whitelist IP', rail: 'Keamanan', icon: <ShieldCheck className="w-5 h-5" /> },
  { path: '/admin/transactions', label: 'Transaksi', rail: 'Transaksi', icon: <ReceiptText className="w-5 h-5" /> },
  { path: '/admin/subscriptions', label: 'Paket Langganan', rail: 'Paket', icon: <PackageSearch className="w-5 h-5" /> },
  { path: '/admin/coupons', label: 'Kupon Diskon', rail: 'Kupon', icon: <Ticket className="w-5 h-5" /> },
  { path: '/admin/payments', label: 'Pembayaran', rail: 'Pembayaran', icon: <CreditCard className="w-5 h-5" /> },
  { path: '/admin/telegram', label: 'Telegram Bot', rail: 'Telegram', icon: <Send className="w-5 h-5" /> },
  { path: '/admin/email', label: 'Email & Broadcast', rail: 'Email', icon: <Mail className="w-5 h-5" /> },
  { path: '/admin/log', label: 'Log', rail: 'Log', icon: <ShieldAlert className="w-5 h-5" /> },
  { path: '/admin/error-monitor', label: 'Monitor Error', rail: 'Error', icon: <ShieldAlert className="w-5 h-5" /> },
  { path: '/admin/maintenance', label: 'Maintenance & Kompensasi', rail: 'Kompensasi', icon: <Wrench className="w-5 h-5" /> },
  { path: '/admin/marketing', label: 'Marketing & Promo', rail: 'Marketing', icon: <Megaphone className="w-5 h-5" /> },
  { path: '/admin/posts', label: 'Artikel Blog', rail: 'Blog', icon: <FileText className="w-5 h-5" /> },
  { path: '/admin/faqs', label: 'Manajemen FAQ', rail: 'FAQ', icon: <HelpCircle className="w-5 h-5" /> },
  { path: '/admin/content', label: 'Halaman & Panduan', rail: 'Panduan', icon: <FileEdit className="w-5 h-5" /> },
  { path: '/admin/cms', label: 'CMS Terintegrasi', rail: 'CMS', icon: <Layers className="w-5 h-5" /> },
  { path: '/admin/settings', label: 'Pengaturan Sistem', rail: 'Sistem', icon: <Settings className="w-5 h-5" /> },
  { path: '/admin/install', label: 'Installer', rail: 'Installer', icon: <Download className="w-5 h-5" /> },
];

const storageGet = (key: string): string | null => {
  try { const v = localStorage.getItem(key); return v && v.trim() ? v : null; } catch { return null; }
};
const clearAdminTokens = () => {
  try { localStorage.removeItem('admin_token'); } catch { /* mode privat */ }
  try { localStorage.removeItem('adminToken'); } catch { /* mode privat */ }
};
// Hanya tautan https yang ditampilkan di footer admin; nilai rusak/
// skema lain dari API tidak menjadi href yang bisa diklik.
const safeHttps = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  try { const u = new URL(v.trim()); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
};
// expiresAt boleh ISO string atau epoch detik/milidetik.
const parseExpiry = (v: unknown): number => {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e11 ? v * 1000 : v;
  if (typeof v === 'string' && v.trim()) {
    const t = Date.parse(v);
    if (Number.isFinite(t)) return t;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n < 1e11 ? n * 1000 : n;
  }
  return 0;
};

export const AdminLayout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { settings } = useGlobalSettings();
  const [socials, setSocials] = useState<Record<string, string>>({});
  const token = storageGet('admin_token') || storageGet('adminToken');
  const [sessionVerified, setSessionVerified] = useState(false);
  const [totpEnabled, setTotpEnabled] = useState<boolean | null>(null);
  const [verifyStuck, setVerifyStuck] = useState(false);
  const [verifyRound, setVerifyRound] = useState(0);
  const mobileNavRef = useRef<HTMLElement | null>(null);
  const pathname = location.pathname.length > 1
    ? location.pathname.replace(/\/+$/, '').toLowerCase()
    : location.pathname;
  const appName = typeof settings.appName === 'string' && settings.appName.trim()
    ? settings.appName.trim().slice(0, 60) : 'Portal Uang';
  const appVersion = typeof settings.appVersion === 'string' && /^\d[\w.+-]*$/.test(settings.appVersion.trim())
    ? settings.appVersion.trim() : null;

  const [logoutError, setLogoutError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  useEffect(() => {
    // Tanpa token localStorage pun coba session-check: cookie httpOnly
    // mungkin masih sah (localStorage terhapus != sesi berakhir).
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Restart/deploy sesaat (jaringan putus / 5xx / 503 retryable) BUKAN
    // sesi berakhir: coba lagi beberapa kali, jangan lempar ke login.
    // Hanya 401 sesi berakhir yang meng-logout.
    const check = async (attempt: number) => {
      try {
        const res = await fetch('/api/admin/session-check', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          // Server restart bisa menggantung koneksi: tanpa timeout
          // spinner macet selamanya dan retry tidak pernah jalan.
          signal: AbortSignal.timeout(10_000),
        });
        if (!active) return;
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          clearAdminTokens();
          navigate(token ? '/admin/login?expired=1' : '/admin/login', { replace: true });
          return;
        }
        if (!res.ok) throw new Error(`session-check ${res.status}`);
        if (typeof body.totpEnabled === 'boolean') setTotpEnabled(body.totpEnabled);
        const body = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
        const exp = parseExpiry(body.expiresAt);
        // Server yang memutuskan kedaluwarsa, bukan jam klien (jam HP
        // bisa maju): sesudah exp lewat +30 detik, verifikasi ulang ke
        // server; hanya 401 dari server yang meng-logout.
        if (exp) {
          timer = setTimeout(() => setVerifyRound((r) => r + 1),
            Math.min(2_147_000_000, Math.max(1000, exp - Date.now() + 30_000)));
        }
        setVerifyStuck(false);
        setSessionVerified(true);
      } catch {
        if (!active) return;
        if (attempt < 8) {
          timer = setTimeout(() => check(attempt + 1), Math.min(15000, 1500 * (attempt + 1)));
        } else {
          // Sesudah 8x tetap gagal: token TIDAK dihapus dan tidak
          // dipaksa login ulang, tapi jangan macet spinner selamanya —
          // tampilkan pesan + tombol coba lagi.
          if (!token) { navigate('/admin/login', { replace: true }); return; }
          setVerifyStuck(true);
        }
      }
    };
    check(0);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [token, navigate, verifyRound]);

  useEffect(() => {
    // Logout di tab lain ikut mengeluarkan tab ini (storage event
    // hanya terpicu di tab LAIN). Jeda + cek ulang kedua kunci agar
    // race login ulang di tab lain tidak ikut terlempar.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'admin_token' && e.key !== 'adminToken') return;
      if (e.newValue) return;
      setTimeout(() => {
        if (!storageGet('admin_token') && !storageGet('adminToken')) {
          navigate('/admin/login', { replace: true });
        }
      }, 600);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [navigate]);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    fetch('/api/public-settings', { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (!data || typeof data !== 'object' || Array.isArray(data)) return;
        if (data.success !== true) return;
        const raw = data.socials;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
        const clean: Record<string, string> = {};
        for (const key of ['whatsapp', 'tiktok', 'threads', 'instagram', 'youtube', 'facebook']) {
          const href = safeHttps(raw[key]);
          if (href) clean[key] = href;
        }
        setSocials(clean);
      })
      .catch(() => { /* footer sosmed opsional */ })
      .finally(() => clearTimeout(timeout));
    return () => { controller.abort(); clearTimeout(timeout); };
  }, []);

  // Item menu aktif di nav geser mobile bisa di luar layar saat halaman
  // dibuka langsung; geser agar terlihat tanpa menggeser halaman.
  useEffect(() => {
    const nav = mobileNavRef.current;
    const activeLink = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    activeLink?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [pathname, sessionVerified]);

  if (!sessionVerified) {
    return (
      <div className="min-h-screen bg-stone-950 text-stone-300 flex flex-col items-center justify-center gap-3 font-sans">
        <Loader2 aria-hidden="true" className="w-7 h-7 animate-spin text-blue-600 motion-reduce:animate-none" />
        <p role="status" className="text-xs font-medium text-stone-400">Memverifikasi sesi admin...</p>
        {verifyStuck && (
          <>
            <p className="text-xs text-amber-300 max-w-sm text-center px-4">Server belum menjawab verifikasi sesi (mungkin sedang restart/deploy). Sesi kamu tidak dihapus — coba lagi, tidak perlu login ulang.</p>
            <button onClick={() => { setVerifyStuck(false); setVerifyRound((r) => r + 1); }} className="min-h-11 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold">Coba Lagi</button>
          </>
        )}
      </div>
    );
  }

  const handleLogout = async (force = false) => {
    if (loggingOut) return;
    setLoggingOut(true);
    // Cabut token di server (persisten) + hapus cookie, baru bersihkan lokal.
    try {
      const res = await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${storageGet('admin_token') || storageGet('adminToken') || ''}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 401) {
        // Sesi memang sudah berakhir/dicabut di server: bersihkan
        // lokal dan keluar, jangan macet banner Coba Logout Lagi.
        clearAdminTokens();
        navigate('/admin/login');
        return;
      }
      if (!res.ok && !force) {
        const data = await res.json().catch(() => ({}));
        setLogoutError(data.error || 'Pencabutan token di server gagal. Token lama mungkin masih sah sampai kedaluwarsa.');
        setLoggingOut(false);
        return;
      }
    } catch {
      if (!force) { setLogoutError('Server tidak menjawab saat logout. Token lama mungkin masih sah sampai kedaluwarsa — coba lagi atau tetap keluar.'); setLoggingOut(false); return; }
    }
    clearAdminTokens();
    navigate('/admin/login');
  };
  const isActive = (path: string) => pathname === path || pathname.startsWith(path + '/');

  return (
    <>
    <AdminFeedbackHost />
    {verifyStuck && sessionVerified && (
      <div className="fixed bottom-4 left-4 right-4 sm:left-auto z-50 max-w-md rounded-xl border border-amber-500/40 bg-stone-900 p-4 text-xs text-amber-200 shadow-2xl">
        <p>Verifikasi ulang sesi belum dijawab server (mungkin restart/deploy). Kamu tidak dikeluarkan — coba lagi beberapa detik lagi.</p>
        <div className="mt-3">
          <button onClick={() => { setVerifyStuck(false); setVerifyRound((r) => r + 1); }} className="min-h-11 px-3 py-2 rounded-lg bg-blue-600 text-white font-bold">Coba Lagi</button>
        </div>
      </div>
    )}
    {logoutError && (
      <div className="fixed bottom-4 left-4 right-4 sm:left-auto z-50 max-w-md rounded-xl border border-amber-500/40 bg-stone-900 p-4 text-xs text-amber-200 shadow-2xl">
        <p>{logoutError}</p>
        <div className="mt-3 flex gap-2">
          <button onClick={() => { setLogoutError(''); handleLogout(); }} className="min-h-11 px-3 py-2 rounded-lg bg-blue-600 text-white font-bold">Coba Logout Lagi</button>
          <button onClick={() => handleLogout(true)} className="min-h-11 px-3 py-2 rounded-lg bg-stone-800 text-stone-200 font-bold">Tetap Keluar</button>
        </div>
      </div>
    )}
    <div className="admin-shell min-h-[100dvh] bg-stone-950 text-stone-200 flex font-sans selection:bg-blue-600 selection:text-white">
      {/* Sidebar */}
      <div className="pu-sidebar pu-admin-sidebar w-[84px] lg:w-64 bg-stone-900 border-r border-stone-800 flex-col shrink-0 hidden md:flex">
        <div className="h-16 flex items-center justify-center lg:justify-start px-2 lg:px-6 border-b border-stone-800 shrink-0">
          <div className="flex items-center gap-2 group">
            <img src="/icon.svg" alt="" aria-hidden="true" width={32} height={32} className="w-8 h-8 rounded-lg" />
            <span className="pu-admin-brand-text hidden lg:inline font-extrabold text-lg tracking-tight text-stone-100">
              Admin<span className="text-blue-600">Panel</span>
            </span>
          </div>
        </div>

        <nav aria-label="Menu admin" className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain scroll-py-2 py-4 lg:py-6 px-1 lg:px-4 space-y-1 custom-scrollbar [scrollbar-gutter:stable_both-edges] lg:[scrollbar-gutter:stable]">
          {ADMIN_NAV.map((item) => (
            <Link
              key={item.path}
              to={item.path}
              title={item.label}
              aria-label={item.label}
              aria-current={isActive(item.path) ? 'page' : undefined}
              className={`flex flex-col lg:flex-row items-center justify-center lg:justify-start md:w-[min(63px,100%)] md:mx-auto lg:w-auto lg:mx-0 min-h-[54px] lg:min-h-[44px] gap-1 lg:gap-3 px-1 lg:px-3 py-2 lg:py-2.5 rounded-xl transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:ring-offset-stone-900 [&>svg]:shrink-0 ${
                isActive(item.path)
                  ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-600/20'
                  : 'text-stone-400 hover:bg-stone-800 hover:text-stone-200 font-medium'
              }`}
            >
              <span aria-hidden="true" className="shrink-0">{item.icon}</span>
              <span className="block w-full max-w-full whitespace-normal text-balance text-center text-[0.625rem] leading-[1.15] tracking-tight font-medium hyphens-auto [overflow-wrap:anywhere] lg:hidden">{item.rail}</span>
              <span className="hidden lg:block lg:min-w-0 lg:flex-1 lg:whitespace-nowrap lg:text-left lg:text-sm lg:truncate">{item.label}</span>
            </Link>
          ))}
        </nav>

        <div className="px-[10px] py-2 lg:p-4 border-t border-stone-800 shrink-0">
          <button
            type="button"
            onClick={() => handleLogout()}
            title="Keluar" aria-label="Keluar" className="flex flex-col lg:flex-row items-center justify-center lg:justify-start md:w-[min(63px,100%)] md:mx-auto lg:w-full lg:mx-0 min-h-[54px] lg:min-h-[44px] gap-1 lg:gap-3 w-full px-1 lg:px-3 py-2 lg:py-2.5 rounded-xl text-stone-400 hover:bg-blue-600/10 hover:text-blue-400 transition-colors motion-reduce:transition-none font-medium text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:ring-offset-stone-900"
          >
            <LogOut aria-hidden="true" className="w-5 h-5 shrink-0" />
            <span className="pu-admin-logout-text block w-full max-w-full whitespace-normal text-balance text-center text-[0.625rem] leading-[1.15] tracking-tight font-medium hyphens-auto [overflow-wrap:anywhere] lg:w-auto lg:min-w-0 lg:max-w-full lg:whitespace-nowrap lg:text-left lg:text-sm lg:tracking-normal">Keluar</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Mobile Header */}
        <header className="pu-admin-topbar border-b border-stone-800 bg-stone-900 md:hidden">
          <div className="h-14 flex items-center justify-between px-4">
            <span className="flex items-center gap-2">
              <img src="/icon.svg" alt="" aria-hidden="true" width={28} height={28} className="w-7 h-7 rounded-md" />
              <span className="font-extrabold text-lg tracking-tight text-stone-100">
                Admin<span className="text-blue-600">Panel</span>
              </span>
            </span>
            <button type="button" onClick={() => handleLogout()} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-stone-300 hover:bg-blue-600/10 hover:text-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
              <LogOut aria-hidden="true" className="w-4 h-4" /> Keluar
            </button>
          </div>
          <nav ref={mobileNavRef} aria-label="Menu admin" className="pu-scrollnav flex gap-1.5 overflow-x-auto overscroll-x-contain px-3 pb-3 scroll-px-3 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {ADMIN_NAV.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                aria-current={isActive(item.path) ? 'page' : undefined}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  isActive(item.path) ? 'bg-blue-600 text-white' : 'bg-stone-800 text-stone-300'
                }`}
              >
                <span aria-hidden="true" className="shrink-0">{item.icon}</span><span>{item.label}</span>
              </Link>
            ))}
          </nav>
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden bg-stone-950 p-3 sm:p-4 md:p-6 custom-scrollbar">
          <div className="max-w-6xl mx-auto min-h-[calc(100vh-8rem)]">
            {totpEnabled === false && pathname !== '/admin/security' && (
              <div role="status" className="mb-5 flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
                <AlertTriangle aria-hidden="true" className="w-5 h-5 text-amber-400 shrink-0" />
                <p className="flex-1 text-sm text-amber-200">
                  <strong>2FA Authenticator belum aktif.</strong> Akun admin lama tidak dikunci, tetapi sangat
                  disarankan enrollment QR code sekarang agar login berikutnya wajib kode 6 digit.
                </p>
                <Link
                  to="/admin/security"
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-stone-950 hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  Enrollment 2FA
                </Link>
              </div>
            )}
            <Outlet />
          </div>
          {/* Admin Footer */}
          <footer className="mt-8 border-t border-stone-800/80 bg-stone-900/30 py-6 text-center text-xs text-stone-500 rounded-xl">
            <div className="max-w-6xl mx-auto px-4 flex flex-col items-center gap-4">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 w-full">
                <div>
                  <span className="font-bold text-stone-400">{appName} Admin</span> • Manajemen Sistem
                </div>
                <div className="flex items-center gap-4">
                  {socials.whatsapp && (
                    <a
                      href={socials.whatsapp}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 hover:text-[#25D366] transition-colors"
                      aria-label="WhatsApp (buka tab baru)"
                    >
                      <FaWhatsapp className="w-4 h-4" />
                    </a>
                  )}
                  {socials.tiktok && (
                    <a
                      href={socials.tiktok}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 hover:text-white transition-colors"
                      aria-label="TikTok (buka tab baru)"
                    >
                      <FaTiktok className="w-4 h-4" />
                    </a>
                  )}
                  {socials.threads && (
                    <a
                      href={socials.threads}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 hover:text-white transition-colors"
                      aria-label="Threads (buka tab baru)"
                    >
                      <FaThreads className="w-4 h-4" />
                    </a>
                  )}
                  {socials.instagram && (
                    <a
                      href={socials.instagram}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 hover:text-[#E1306C] transition-colors"
                      aria-label="Instagram (buka tab baru)"
                    >
                      <FaInstagram className="w-4 h-4" />
                    </a>
                  )}
                  {socials.youtube && (
                    <a
                      href={socials.youtube}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 hover:text-[#FF0000] transition-colors"
                      aria-label="YouTube (buka tab baru)"
                    >
                      <FaYoutube className="w-4 h-4" />
                    </a>
                  )}
                  {socials.facebook && (
                    <a
                      href={socials.facebook}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 hover:text-[#1877F2] transition-colors"
                      aria-label="Facebook (buka tab baru)"
                    >
                      <FaFacebook className="w-4 h-4" />
                    </a>
                  )}
                </div>
              </div>
              <div className="w-full h-px bg-stone-800/50"></div>
              <div className="w-full flex justify-between items-center text-stone-600">
                <span>
                  &copy; {new Date().getFullYear()} {appName}.
                </span>
                {appVersion && <span>Versi {appVersion}</span>}
              </div>
            </div>
          </footer>
        </main>
      </div>
    </div>
    </>
  );
};
