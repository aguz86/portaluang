import React, { useState, useEffect } from 'react';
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
  { path: '/admin/dashboard', label: 'Halaman Utama', icon: <LayoutDashboard className="w-5 h-5" /> },
  { path: '/admin/connection-monitor', label: 'Monitoring Koneksi', icon: <Activity className="w-5 h-5" /> },
  { path: '/admin/ai-settings', label: 'Nama & Karakter AI', icon: <Bot className="w-5 h-5" /> },
  { path: '/admin/users', label: 'Pengguna', icon: <Users className="w-5 h-5" /> },
  { path: '/admin/reviews', label: 'Review Pengguna', icon: <Star className="w-5 h-5" /> },
  { path: '/admin/affiliate', label: 'Manajemen Afiliasi', icon: <Megaphone className="w-5 h-5" /> },
  { path: '/admin/banners', label: 'Banner Beranda', icon: <GalleryHorizontal className="w-5 h-5" /> },
  { path: '/admin/site-settings', label: 'Pengaturan Situs', icon: <Globe className="w-5 h-5" /> },
  { path: '/admin/contact-tickets', label: 'Tiket Kontak', icon: <LifeBuoy className="w-5 h-5" /> },
  { path: '/admin/db-backup', label: 'Backup Database', icon: <DatabaseBackup className="w-5 h-5" /> },
  { path: '/admin/security', label: 'Keamanan & Whitelist IP', icon: <ShieldCheck className="w-5 h-5" /> },
  { path: '/admin/transactions', label: 'Transaksi', icon: <ReceiptText className="w-5 h-5" /> },
  { path: '/admin/subscriptions', label: 'Paket Langganan', icon: <PackageSearch className="w-5 h-5" /> },
  { path: '/admin/coupons', label: 'Kupon Diskon', icon: <Ticket className="w-5 h-5" /> },
  { path: '/admin/payments', label: 'Pembayaran (Duitku)', icon: <CreditCard className="w-5 h-5" /> },
  { path: '/admin/telegram', label: 'Telegram Bot', icon: <Send className="w-5 h-5" /> },
  { path: '/admin/email', label: 'Email & Broadcast', icon: <Mail className="w-5 h-5" /> },
  { path: '/admin/error-monitor', label: 'Monitor Error', icon: <ShieldAlert className="w-5 h-5" /> },
  { path: '/admin/maintenance', label: 'Maintenance & Kompensasi', icon: <Wrench className="w-5 h-5" /> },
  { path: '/admin/marketing', label: 'Marketing & Promo', icon: <Megaphone className="w-5 h-5" /> },
  { path: '/admin/posts', label: 'Artikel Blog', icon: <FileText className="w-5 h-5" /> },
  { path: '/admin/faqs', label: 'Manajemen FAQ', icon: <HelpCircle className="w-5 h-5" /> },
  { path: '/admin/content', label: 'Halaman & Panduan', icon: <FileEdit className="w-5 h-5" /> },
  { path: '/admin/cms', label: 'CMS Terintegrasi', icon: <Layers className="w-5 h-5" /> },
  { path: '/admin/settings', label: 'Pengaturan Sistem', icon: <Settings className="w-5 h-5" /> },
  { path: '/admin/install', label: 'Installer', icon: <Download className="w-5 h-5" /> },
];

export const AdminLayout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { settings } = useGlobalSettings();
  const [socials, setSocials] = useState<any>({});
  const token = localStorage.getItem('admin_token') || localStorage.getItem('adminToken');
  const [sessionVerified, setSessionVerified] = useState(false);
  const [totpEnabled, setTotpEnabled] = useState<boolean | null>(null);
  const [verifyStuck, setVerifyStuck] = useState(false);
  const [verifyRound, setVerifyRound] = useState(0);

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
          localStorage.removeItem('admin_token'); localStorage.removeItem('adminToken');
          navigate(token ? '/admin/login?expired=1' : '/admin/login', { replace: true });
          return;
        }
        if (!res.ok) throw new Error(`session-check ${res.status}`);
        if (typeof data.totpEnabled === 'boolean') setTotpEnabled(data.totpEnabled);
        const exp = data.expiresAt ? Date.parse(data.expiresAt) : 0;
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

  // Logout di tab lain (localStorage dibersihkan) ikut mengeluarkan
  // tab ini; jeda + cek kedua kunci agar race login tab lain
  // (hapus adminToken lama lalu simpan admin_token baru) tidak
  // ikut mengeluarkan dashboard yang sedang dipakai.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'admin_token' && e.key !== 'adminToken') return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (!localStorage.getItem('admin_token') && !localStorage.getItem('adminToken')) {
          navigate('/admin/login', { replace: true });
        }
      }, 600);
    };
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener('storage', onStorage); if (timer) clearTimeout(timer); };
  }, [navigate]);

  useEffect(() => {
    fetch('/api/public-settings')
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.socials) {
          setSocials(data.socials);
        }
      })
      .catch(console.error);
  }, []);

  if (!sessionVerified) {
    return (
      <div className="min-h-screen bg-stone-950 text-stone-300 flex flex-col items-center justify-center gap-3 font-sans">
        <Loader2 className="w-7 h-7 animate-spin text-rose-500" />
        <p className="text-xs font-medium text-stone-400">Memverifikasi sesi admin...</p>
        {verifyStuck && (
          <>
            <p className="text-xs text-amber-300 max-w-sm text-center px-4">Server belum menjawab verifikasi sesi (mungkin sedang restart/deploy). Sesi kamu tidak dihapus — coba lagi, tidak perlu login ulang.</p>
            <button onClick={() => { setVerifyStuck(false); setVerifyRound((r) => r + 1); }} className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold">Coba Lagi</button>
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
        headers: { Authorization: `Bearer ${localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || ''}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 401) {
        // Sesi memang sudah berakhir/dicabut di server: bersihkan
        // lokal dan keluar, jangan macet banner Coba Logout Lagi.
        localStorage.removeItem('admin_token'); localStorage.removeItem('adminToken');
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
    localStorage.removeItem('admin_token'); localStorage.removeItem('adminToken');
    navigate('/admin/login');
  };

  return (
    <>
    <AdminFeedbackHost />
    {verifyStuck && sessionVerified && (
      <div className="fixed bottom-4 left-4 right-4 sm:left-auto z-50 max-w-md rounded-xl border border-amber-500/40 bg-stone-900 p-4 text-xs text-amber-200 shadow-2xl">
        <p>Verifikasi ulang sesi belum dijawab server (mungkin restart/deploy). Kamu tidak dikeluarkan — coba lagi beberapa detik lagi.</p>
        <div className="mt-3">
          <button onClick={() => { setVerifyStuck(false); setVerifyRound((r) => r + 1); }} className="px-3 py-2 rounded-lg bg-rose-600 text-white font-bold">Coba Lagi</button>
        </div>
      </div>
    )}
    {logoutError && (
      <div className="fixed bottom-4 left-4 right-4 sm:left-auto z-50 max-w-md rounded-xl border border-amber-500/40 bg-stone-900 p-4 text-xs text-amber-200 shadow-2xl">
        <p>{logoutError}</p>
        <div className="mt-3 flex gap-2">
          <button onClick={() => { setLogoutError(''); handleLogout(); }} className="px-3 py-2 rounded-lg bg-rose-600 text-white font-bold">Coba Logout Lagi</button>
          <button onClick={() => handleLogout(true)} className="px-3 py-2 rounded-lg bg-stone-800 text-stone-200 font-bold">Tetap Keluar</button>
        </div>
      </div>
    )}
    <div className="admin-shell min-h-screen bg-stone-950 text-stone-200 flex font-sans selection:bg-rose-500 selection:text-stone-950">
      {/* Sidebar */}
      <div className="w-64 bg-stone-900 border-r border-stone-800 flex flex-col shrink-0 hidden md:flex">
        <div className="h-16 flex items-center px-6 border-b border-stone-800">
          <div className="flex items-center gap-2 group">
            <img src="/icon.svg" alt="Logo Portal Uang" className="w-8 h-8 rounded-lg" />
            <span className="font-extrabold text-lg tracking-tight text-stone-100">
              Admin<span className="text-rose-500">Panel</span>
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-6 px-4 space-y-1 custom-scrollbar">
          {ADMIN_NAV.map((item) => (
            <Link
              key={item.path}
              to={item.path}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 ${
                location.pathname === item.path
                  ? 'bg-rose-500 text-stone-950 font-bold shadow-md shadow-rose-500/20'
                  : 'text-stone-400 hover:bg-stone-800 hover:text-stone-200 font-medium'
              }`}
            >
              {item.icon}
              <span className="text-sm">{item.label}</span>
            </Link>
          ))}
        </div>

        <div className="p-4 border-t border-stone-800">
          <button
            onClick={() => handleLogout()}
            className="flex items-center gap-3 w-full px-3 py-2.5 rounded-xl text-stone-400 hover:bg-rose-500/10 hover:text-rose-400 transition-colors font-medium text-sm"
          >
            <LogOut className="w-5 h-5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Mobile Header */}
        <header className="border-b border-stone-800 bg-stone-900 md:hidden">
          <div className="h-14 flex items-center justify-between px-4">
            <span className="flex items-center gap-2">
              <img src="/icon.svg" alt="Logo Portal Uang" className="w-7 h-7 rounded-md" />
              <span className="font-extrabold text-lg tracking-tight text-stone-100">
                Admin<span className="text-rose-500">Panel</span>
              </span>
            </span>
            <button onClick={() => handleLogout()} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-stone-300 hover:bg-rose-500/10 hover:text-rose-300">
              <LogOut className="w-4 h-4" /> Keluar
            </button>
          </div>
          <nav aria-label="Menu admin" className="flex gap-1.5 overflow-x-auto px-3 pb-3 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {ADMIN_NAV.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-bold ${
                  location.pathname === item.path ? 'bg-rose-500 text-stone-950' : 'bg-stone-800 text-stone-300'
                }`}
              >
                {item.icon}<span>{item.label}</span>
              </Link>
            ))}
          </nav>
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 overflow-y-auto bg-stone-950 p-3 sm:p-4 md:p-6 custom-scrollbar">
          <div className="max-w-6xl mx-auto min-h-[calc(100vh-8rem)]">
            {totpEnabled === false && location.pathname !== '/admin/security' && (
              <div className="mb-5 flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                <p className="flex-1 text-sm text-amber-200">
                  <strong>2FA Authenticator belum aktif.</strong> Akun admin lama tidak dikunci, tetapi sangat
                  disarankan enrollment QR code sekarang agar login berikutnya wajib kode 6 digit.
                </p>
                <Link
                  to="/admin/security"
                  className="inline-flex shrink-0 items-center justify-center rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-stone-950 hover:bg-amber-400"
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
                  <span className="font-bold text-stone-400">{settings.appName} Admin</span> • System Management
                </div>
                <div className="flex items-center gap-4">
                  {socials.whatsapp && (
                    <a
                      href={socials.whatsapp}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-stone-400 hover:text-[#25D366] transition-colors"
                      aria-label="WhatsApp"
                    >
                      <FaWhatsapp className="w-4 h-4" />
                    </a>
                  )}
                  {socials.tiktok && (
                    <a
                      href={socials.tiktok}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-stone-400 hover:text-white transition-colors"
                      aria-label="TikTok"
                    >
                      <FaTiktok className="w-4 h-4" />
                    </a>
                  )}
                  {socials.threads && (
                    <a
                      href={socials.threads}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-stone-400 hover:text-white transition-colors"
                      aria-label="Threads"
                    >
                      <FaThreads className="w-4 h-4" />
                    </a>
                  )}
                  {socials.instagram && (
                    <a
                      href={socials.instagram}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-stone-400 hover:text-[#E1306C] transition-colors"
                      aria-label="Instagram"
                    >
                      <FaInstagram className="w-4 h-4" />
                    </a>
                  )}
                  {socials.youtube && (
                    <a
                      href={socials.youtube}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-stone-400 hover:text-[#FF0000] transition-colors"
                      aria-label="YouTube"
                    >
                      <FaYoutube className="w-4 h-4" />
                    </a>
                  )}
                  {socials.facebook && (
                    <a
                      href={socials.facebook}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-stone-400 hover:text-[#1877F2] transition-colors"
                      aria-label="Facebook"
                    >
                      <FaFacebook className="w-4 h-4" />
                    </a>
                  )}
                </div>
              </div>
              <div className="w-full h-px bg-stone-800/50"></div>
              <div className="w-full flex justify-between items-center text-stone-600">
                <span>
                  &copy; {new Date().getFullYear()} {settings.appName}.
                </span>
                <span>Version {settings.appVersion}</span>
              </div>
            </div>
          </footer>
        </main>
      </div>
    </div>
    </>
  );
};
