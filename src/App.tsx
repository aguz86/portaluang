import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import { ProtectedRoute } from "./components/ProtectedRoute";
import { MetaPixel } from './components/MetaPixel';
import { MaintenanceGate } from './components/MaintenanceGate';
import { getStoredThemeMode, getThemeMeta } from './utils/theme';
import { LanguageProvider, useLanguage } from './i18n';
import { getCurrentAuthIdentity } from './utils/auth';
import { ModalBehavior } from './components/ModalBehavior';
import { preloadMainRoutesWhenIdle, routeLoaders } from './utils/preloadRoutes';
// Pricing is eager (small page) so clicking Harga never keeps the homepage
// on screen while a lazy chunk downloads.
import Pricing from './pages/Pricing';

// Lazy-loaded user & member routes for lightweight initial bundle & fast mobile load
const DashboardApp = lazy(() => import('./DashboardApp'));
const Home = lazy(routeLoaders.home);
const ProLanding = lazy(routeLoaders.proLanding);
const Features = lazy(routeLoaders.features);
const About = lazy(routeLoaders.about);
const VisionMission = lazy(routeLoaders.visionMission);
const Affiliate = lazy(routeLoaders.affiliate);
const AffiliateArticle = lazy(routeLoaders.affiliateArticle);
const FAQ = lazy(routeLoaders.faq);
const Blog = lazy(routeLoaders.blog);
const Contact = lazy(routeLoaders.contact);
const Login = lazy(routeLoaders.login);
const Register = lazy(routeLoaders.register);
const Checkout = lazy(routeLoaders.checkout);
const ForgotPassword = lazy(routeLoaders.forgotPassword);
const VerifyEmail = lazy(routeLoaders.verifyEmail);
const Privacy = lazy(routeLoaders.privacy);
const Terms = lazy(routeLoaders.terms);

// Lazy-loaded admin routes
const AdminLogin = lazy(() => import('./pages/admin/AdminLogin').then((m) => ({ default: m.AdminLogin })));
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout').then((m) => ({ default: m.AdminLayout })));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers').then((m) => ({ default: m.AdminUsers })));
const AdminTransactions = lazy(() => import('./pages/admin/AdminTransactions').then((m) => ({ default: m.AdminTransactions })));
const AdminSubscriptions = lazy(() => import('./pages/admin/AdminSubscriptions').then((m) => ({ default: m.AdminSubscriptions })));
const AdminPayments = lazy(() => import('./pages/admin/AdminPayments').then((m) => ({ default: m.AdminPayments })));
const AdminTelegram = lazy(() => import('./pages/admin/AdminTelegram').then((m) => ({ default: m.AdminTelegram })));
const AdminSettings = lazy(() => import('./pages/admin/AdminSettings').then((m) => ({ default: m.AdminSettings })));
const AdminAiSettings = lazy(() => import('./pages/admin/AdminAiSettings').then((m) => ({ default: m.AdminAiSettings })));
const AdminMarketing = lazy(() => import('./pages/admin/AdminMarketing').then((m) => ({ default: m.AdminMarketing })));
const AdminInstall = lazy(() => import('./pages/admin/AdminInstall').then((m) => ({ default: m.AdminInstall })));
const AdminContent = lazy(() => import('./pages/admin/AdminContent').then((m) => ({ default: m.AdminContent })));
const AdminPosts = lazy(() => import('./pages/admin/AdminPosts').then((m) => ({ default: m.AdminPosts })));
const AdminFAQs = lazy(() => import('./pages/admin/AdminFAQs').then((m) => ({ default: m.AdminFAQs })));
const AdminCoupons = lazy(() => import('./pages/admin/AdminCoupons').then((m) => ({ default: m.AdminCoupons })));
const AdminEmailCenter = lazy(() => import('./pages/admin/AdminEmailCenter').then((m) => ({ default: m.AdminEmailCenter })));
const AdminErrorMonitor = lazy(() => import('./pages/admin/AdminErrorMonitor').then((m) => ({ default: m.AdminErrorMonitor })));
const AdminLog = lazy(() => import('./pages/admin/AdminLog').then((m) => ({ default: m.AdminLog })));
const AdminMaintenance = lazy(() => import('./pages/admin/AdminMaintenance').then((m) => ({ default: m.AdminMaintenance })));
const AdminPayloadCMS = lazy(() => import('./pages/admin/AdminPayloadCMS').then((m) => ({ default: m.AdminPayloadCMS })));
const AdminConnectionMonitor = lazy(() => import('./pages/admin/AdminConnectionMonitor').then((m) => ({ default: m.AdminConnectionMonitor })));
const AdminReviews = lazy(() => import('./pages/admin/AdminReviews').then((m) => ({ default: m.AdminReviews })));
const AdminAffiliate = lazy(() => import('./pages/admin/AdminAffiliate').then((m) => ({ default: m.AdminAffiliate })));
const AdminBanners = lazy(() => import('./pages/admin/AdminBanners').then((m) => ({ default: m.AdminBanners })));
const AdminSiteSettings = lazy(() => import('./pages/admin/AdminSiteSettings').then((m) => ({ default: m.AdminSiteSettings })));
const AdminContactTickets = lazy(() => import('./pages/admin/AdminContactTickets').then((m) => ({ default: m.AdminContactTickets })));
const AdminDbBackup = lazy(() => import('./pages/admin/AdminDbBackup').then((m) => ({ default: m.AdminDbBackup })));
const AdminSecurity = lazy(() => import('./pages/admin/AdminSecurity').then((m) => ({ default: m.AdminSecurity })));

const RouteFallback = () => {
  const { t } = useLanguage();
  const theme = getThemeMeta(getStoredThemeMode());
  return (
    <div
      data-user-theme={theme.id}
      data-theme-dark={theme.isDark ? 'true' : 'false'}
      className="min-h-screen user-theme-scope bg-[#F4F7FC] flex items-center justify-center p-6"
    >
      <div className="flex flex-col items-center gap-3" role="status" aria-busy="true">
        <div aria-hidden="true" className="w-9 h-9 rounded-full border-2 border-slate-200 border-t-[#2563EB] animate-spin" />
        <span className="text-xs font-medium text-slate-500">{t('common.loading')}</span>
      </div>
    </div>
  );
};

// Link rusak / alamat salah ketik: tampilkan halaman 404 jujur dengan
// jalan pulang, bukan diam-diam melempar user ke halaman depan.
const NotFound = () => {
  const { lang } = useLanguage();
  const en = lang === 'en';
  return (
    <main className="min-h-screen bg-[#F4F7FC] flex items-center justify-center p-6">
      <div className="max-w-md w-full text-center bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm">
        <div className="text-5xl font-extrabold text-[#2563EB] tabular-nums" aria-hidden="true">404</div>
        <h1 className="mt-3 text-xl sm:text-2xl font-extrabold text-slate-900">
          {en ? 'Page not found' : 'Halaman tidak ditemukan'}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {en
            ? 'This link may be mistyped or the page has moved. Pick a page below to continue.'
            : 'Tautan ini mungkin salah ketik atau halamannya sudah pindah. Pilih halaman di bawah untuk lanjut.'}
        </p>
        <nav aria-label={en ? 'Helpful links' : 'Tautan bantuan'} className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-2">
          <Link to="/" className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] px-4 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">
            {en ? 'Home' : 'Beranda'}
          </Link>
          <Link to="/pricing" className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-white border border-slate-300 hover:border-[#2563EB] px-4 text-sm font-bold text-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">
            {en ? 'Pricing' : 'Harga'}
          </Link>
          <Link to="/contact" className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-white border border-slate-300 hover:border-[#2563EB] px-4 text-sm font-bold text-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">
            {en ? 'Contact' : 'Kontak'}
          </Link>
        </nav>
      </div>
    </main>
  );
};

// Legacy/bare dashboard paths (old bookmarks, account-menu links, emails)
// must land on the real dashboard instead of the 404 page. Query + hash are
// preserved so deep links keep working.
const LegacyAppRedirect = ({ to }: { to: string }) => {
  const location = useLocation();
  return <Navigate to={`${to}${location.search}${location.hash}`} replace />;
};

function AppRoutes() {
  const location = useLocation();
  useEffect(() => { preloadMainRoutesWhenIdle(); }, []);
  const isAffiliateHost = window.location.hostname === 'affiliate.portaluang.id';
  const ref = new URLSearchParams(window.location.search).get('ref');
  if (ref) localStorage.setItem('pu_affiliate_ref', ref.trim().toUpperCase());
  const storedRef = localStorage.getItem('pu_affiliate_ref');
  if (storedRef) {
    try {
      // Atribusi hanya untuk akun yang sedang masuk. Profil basi akun A
      // sesudah logout/ganti akun tidak boleh mengklaim referral atas
      // nama A, dan penanda sesi per akun+ref agar B tetap teratribusi.
      const identity = getCurrentAuthIdentity();
      const attributedKey = identity.key ? `pu_affiliate_attributed:${identity.key}:${storedRef}` : '';
      if (identity.email && attributedKey && !sessionStorage.getItem(attributedKey)) {
        sessionStorage.setItem(attributedKey, '1');
        let deviceId = localStorage.getItem('pu_device_id');
        if (!deviceId) { deviceId = Math.random().toString(36).slice(2); localStorage.setItem('pu_device_id', deviceId); }
        const memberToken = localStorage.getItem('auraledger_auth_token') || '';
        if (!memberToken) { sessionStorage.removeItem(attributedKey); }
        else fetch('/api/affiliate/attribute', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
          body: JSON.stringify({ code: storedRef, email: identity.email, deviceId }) }).catch(() => {});
      }
    } catch {}
  }
  return (
      <MaintenanceGate>
        {/* Keyed by pathname: a route change shows the clean loading
            fallback immediately instead of keeping the previous page
            (homepage) on screen while the next chunk downloads. */}
        <Suspense key={location.pathname} fallback={<RouteFallback />}>
          <Routes location={location}>
            {/* Public Landing Pages */}
            <Route path="/" element={isAffiliateHost ? <Affiliate /> : <Home />} />
            <Route path="/affiliate" element={<Affiliate />} />
            <Route path="/program-afiliasi" element={<AffiliateArticle />} />
            <Route path="/pricing" element={<Pricing />} />
            <Route path="/landing/pro" element={<ProLanding />} />
            <Route path="/features" element={<Features />} />
            <Route path="/about" element={<About />} />
            <Route path="/visi-misi" element={<VisionMission />} />
            <Route path="/faq" element={<FAQ />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/contact" element={<Contact />} />
            
            {/* Auth & Checkout Pages */}
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/checkout" element={<Checkout />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/verify-email/:token" element={<VerifyEmail />} />
            
            {/* Legal Pages */}
            <Route path="/legal/privacy" element={<Privacy />} />
            <Route path="/legal/terms" element={<Terms />} />
            {/* Alias bahasa Indonesia -> route resmi (di atas route *) */}
            <Route path="/fitur" element={<Navigate to="/features" replace />} />
            <Route path="/tentang" element={<Navigate to="/about" replace />} />
            <Route path="/kontak" element={<Navigate to="/contact" replace />} />
            <Route path="/harga" element={<Navigate to="/pricing" replace />} />
            <Route path="/afiliasi" element={<Navigate to="/affiliate" replace />} />

            {/* Dashboard Application */}
            <Route path="/app/*" element={<ProtectedRoute />}>
              <Route path="*" element={<DashboardApp />} />
            </Route>
            {/* Legacy aliases -> real /app/* routes (never 404) */}
            <Route path="/dashboard" element={<LegacyAppRedirect to="/app/dashboard" />} />
            <Route path="/profile" element={<LegacyAppRedirect to="/app/profile" />} />
            <Route path="/settings" element={<LegacyAppRedirect to="/app/settings" />} />
            <Route path="/transactions" element={<LegacyAppRedirect to="/app/transactions" />} />
            <Route path="/budget" element={<LegacyAppRedirect to="/app/budget" />} />
            <Route path="/bills" element={<LegacyAppRedirect to="/app/bills" />} />
            <Route path="/goals" element={<LegacyAppRedirect to="/app/goals" />} />
            <Route path="/accounts" element={<LegacyAppRedirect to="/app/accounts" />} />
            <Route path="/investments" element={<LegacyAppRedirect to="/app/investments" />} />
            <Route path="/net-worth" element={<LegacyAppRedirect to="/app/net-worth" />} />
            <Route path="/payday" element={<LegacyAppRedirect to="/app/payday" />} />
            <Route path="/reports" element={<LegacyAppRedirect to="/app/reports" />} />
            <Route path="/guide" element={<LegacyAppRedirect to="/app/guide" />} />
            
            {/* Admin Routes */}
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<Navigate to="/admin/dashboard" replace />} />
              <Route path="dashboard" element={<AdminDashboard />} />
              <Route path="connection-monitor" element={<AdminConnectionMonitor />} />
              <Route path="ai-settings" element={<AdminAiSettings />} />
              <Route path="users" element={<AdminUsers />} />
              <Route path="reviews" element={<AdminReviews />} />
              <Route path="affiliate" element={<AdminAffiliate />} />
              <Route path="banners" element={<AdminBanners />} />
              <Route path="site-settings" element={<AdminSiteSettings />} />
              <Route path="contact-tickets" element={<AdminContactTickets />} />
              <Route path="db-backup" element={<AdminDbBackup />} />
              <Route path="security" element={<AdminSecurity />} />
              <Route path="transactions" element={<AdminTransactions />} />
              <Route path="subscriptions" element={<AdminSubscriptions />} />
              <Route path="payments" element={<AdminPayments />} />
              <Route path="telegram" element={<AdminTelegram />} />
              <Route path="email" element={<AdminEmailCenter />} />
              <Route path="log" element={<AdminLog />} />
              <Route path="error-monitor" element={<AdminErrorMonitor />} />
              <Route path="maintenance" element={<AdminMaintenance />} />
              <Route path="marketing" element={<AdminMarketing />} />
              <Route path="settings" element={<AdminSettings />} />
              <Route path="install" element={<AdminInstall />} />
              <Route path="content" element={<AdminContent />} />
              <Route path="posts" element={<AdminPosts />} />
              <Route path="faqs" element={<AdminFAQs />} />
              <Route path="coupons" element={<AdminCoupons />} />
              <Route path="cms" element={<AdminPayloadCMS />} />
              <Route path="*" element={<Navigate to="/admin/dashboard" replace />} />
            </Route>

            {/* Fallback: link rusak tampil 404 jujur, bukan halaman depan */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </MaintenanceGate>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <LanguageProvider>
        <MetaPixel />
        <ModalBehavior />
        <AppRoutes />
      </LanguageProvider>
    </BrowserRouter>
  );
}
