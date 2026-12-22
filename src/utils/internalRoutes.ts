// Daftar route internal Portal Uang yang benar-benar ada (App.tsx +
// DashboardApp.tsx + admin). Dipakai memvalidasi tautan dari data yang
// bisa diubah admin/CMS (banner, panduan, markdown) agar link rusak
// tidak tampil ke user dan tidak diam-diam jatuh ke halaman depan.
export const PUBLIC_ROUTES = new Set([
  '/', '/affiliate', '/program-afiliasi', '/pricing', '/landing/pro',
  '/features', '/about', '/visi-misi', '/faq', '/blog', '/contact',
  '/login', '/register', '/checkout', '/forgot-password',
  '/legal/privacy', '/legal/terms',
  // Alias Indonesia (redirect di App.tsx) + menu Log admin:
  '/kontak', '/tentang', '/fitur', '/harga', '/afiliasi',
]);
export const APP_ROUTES = new Set([
  'dashboard', 'budget', 'transactions', 'transactions/new', 'bills',
  'goals', 'investments', 'accounts', 'net-worth', 'payday', 'profile',
  'reports', 'settings', 'guide', 'settings/telegram',
  'billing/checkout', 'billing/success',
]);
export const ADMIN_ROUTES = new Set([
  'dashboard', 'connection-monitor', 'ai-settings', 'users', 'reviews',
  'affiliate', 'banners', 'site-settings', 'contact-tickets', 'db-backup',
  'security', 'transactions', 'subscriptions', 'payments', 'telegram',
  'email', 'error-monitor', 'maintenance', 'marketing', 'settings',
  'install', 'content', 'posts', 'faqs', 'coupons', 'cms', 'log',
]);

export function isValidInternalRoute(raw: unknown): boolean {
  const link = String(raw ?? '').trim();
  // Backslash/kontrol: browser bisa membacanya protocol-relative ke host lain.
  if (!link.startsWith('/') || link.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(link)) return false;
  // React Router tidak peka huruf besar/kecil; tautan CMS /Pricing sah.
  const path = link.split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase() || '/';
  if (PUBLIC_ROUTES.has(path)) return true;
  if (path.startsWith('/verify-email/')) return path.length > '/verify-email/'.length;
  if (path === '/app') return true;
  if (path.startsWith('/app/')) return APP_ROUTES.has(path.slice(5));
  if (path === '/admin' || path === '/admin/login') return true;
  if (path.startsWith('/admin/')) return ADMIN_ROUTES.has(path.slice(7));
  return false;
}
