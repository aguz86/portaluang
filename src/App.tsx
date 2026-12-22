import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ProtectedRoute } from "./components/ProtectedRoute";
import { MetaPixel } from './components/MetaPixel';
import { MaintenanceGate } from './components/MaintenanceGate';
import { getStoredThemeMode, getThemeMeta } from './utils/theme';
import { LanguageProvider, useLanguage } from './i18n';

// Lazy-loaded user & member routes for lightweight initial bundle & fast mobile load
const DashboardApp = lazy(() => import('./DashboardApp'));
const Home = lazy(() => import('./pages/Home'));
const Pricing = lazy(() => import('./pages/Pricing'));
const ProLanding = lazy(() => import('./pages/ProLanding'));
const Features = lazy(() => import('./pages/Features'));
const About = lazy(() => import('./pages/About'));
const VisionMission = lazy(() => import('./pages/VisionMission'));
const Affiliate = lazy(() => import('./pages/Affiliate'));
const AffiliateArticle = lazy(() => import('./pages/AffiliateArticle'));
const FAQ = lazy(() => import('./pages/FAQ'));
const Blog = lazy(() => import('./pages/Blog'));
const Contact = lazy(() => import('./pages/Contact'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const Checkout = lazy(() => import('./pages/Checkout'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'));
const Privacy = lazy(() => import('./pages/Privacy'));
const Terms = lazy(() => import('./pages/Terms'));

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
const AdminMaintenance = lazy(() => import('./pages/admin/AdminMaintenance').then((m) => ({ default: m.AdminMaintenance })));
const AdminPayloadCMS = lazy(() => import('./pages/admin/AdminPayloadCMS').then((m) => ({ default: m.AdminPayloadCMS })));
const AdminConnectionMonitor = lazy(() => import('./pages/admin/AdminConnectionMonitor').then((m) => ({ default: m.AdminConnectionMonitor })));
const AdminReviews = lazy(() => import('./pages/admin/AdminReviews').then((m) => ({ default: m.AdminReviews })));
const AdminAffiliate = lazy(() => import('./pages/admin/AdminAffiliate').then((m) => ({ default: m.AdminAffiliate })));
const AdminBanners = lazy(() => import('./pages/admin/AdminBanners').then((m) => ({ default: m.AdminBanners })));
const AdminSiteSettings = lazy(() => import('./pages/admin/AdminSiteSettings').then((m) => ({ default: m.AdminSiteSettings })));

const RouteFallback = () => {
  const { t } = useLanguage();
  const theme = getThemeMeta(getStoredThemeMode());
  return (
    <div
      data-user-theme={theme.id}
      data-theme-dark={theme.isDark ? 'true' : 'false'}
      className="min-h-screen user-theme-scope bg-[#F4F7FC] flex items-center justify-center p-6"
    >
      <div className="flex flex-col items-center gap-3">
        <div className="w-9 h-9 rounded-full border-2 border-slate-200 border-t-[#2563EB] animate-spin" />
        <span className="text-xs font-medium text-slate-500">{t('common.loading')}</span>
      </div>
    </div>
  );
};

export default function App() {
  const isAffiliateHost = window.location.hostname === 'affiliate.portaluang.id';
  const ref = new URLSearchParams(window.location.search).get('ref');
  if (ref) localStorage.setItem('pu_affiliate_ref', ref.trim().toUpperCase());
  const storedRef = localStorage.getItem('pu_affiliate_ref');
  if (storedRef) {
    try {
      const profile = JSON.parse(localStorage.getItem('auraledger_user_profile') || '{}');
      if (profile.email && !sessionStorage.getItem('pu_affiliate_attributed')) {
        sessionStorage.setItem('pu_affiliate_attributed', '1');
        let deviceId = localStorage.getItem('pu_device_id');
        if (!deviceId) { deviceId = Math.random().toString(36).slice(2); localStorage.setItem('pu_device_id', deviceId); }
        fetch('/api/affiliate/attribute', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: storedRef, email: profile.email, deviceId }) }).catch(() => {});
      }
    } catch {}
  }
  return (
    <BrowserRouter>
      <LanguageProvider>
      <MetaPixel />
      <MaintenanceGate>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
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

            {/* Dashboard Application */}
            <Route path="/app/*" element={<ProtectedRoute />}>
              <Route path="*" element={<DashboardApp />} />
            </Route>
            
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
              <Route path="transactions" element={<AdminTransactions />} />
              <Route path="subscriptions" element={<AdminSubscriptions />} />
              <Route path="payments" element={<AdminPayments />} />
              <Route path="telegram" element={<AdminTelegram />} />
              <Route path="email" element={<AdminEmailCenter />} />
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
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </MaintenanceGate>
      </LanguageProvider>
    </BrowserRouter>
  );
}
