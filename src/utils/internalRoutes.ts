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

// Salin-tempel CMS: fullwidth (／ｐｒｉｃｉｎｇ) dan karakter format
// (zero-width/bidi) dinormalisasi dulu agar tautan sah tidak hilang diam-diam.
function cleanLinkText(value: string): string {
  return value.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '');
}

// Decode satu segmen path; %2f/%5c tetap literal (bukan pemisah) dan
// encoding rusak ditolak, bukan ditebak.
function decodeSegment(segment: string): string | null {
  if (!segment.includes('%')) return segment;
  try {
    const decoded = decodeURIComponent(segment);
    return /[/\\]/.test(decoded) ? null : decoded;
  } catch {
    return null;
  }
}

export function isValidInternalRoute(raw: unknown): boolean {
  // Payload korup (array/objek ber-toString) tidak boleh lolos koersi.
  if (typeof raw !== 'string' || raw.length > 2048) return false;
  const link = cleanLinkText(raw).trim();
  if (!link.startsWith('/') || link.startsWith('//')) return false;
  const queryStart = link.indexOf('?');
  const hashStart = link.indexOf('#');
  const pathEnd = Math.min(
    queryStart === -1 ? link.length : queryStart,
    hashStart === -1 ? link.length : hashStart,
  );
  const rawPath = link.slice(0, pathEnd);
  const query = queryStart !== -1 && (hashStart === -1 || queryStart < hashStart)
    ? link.slice(queryStart + 1, hashStart === -1 ? undefined : hashStart)
    : '';
  // Backslash/kontrol hanya berbahaya di path (browser bisa membacanya
  // protocol-relative ke host lain); di query/fragment tidak menolak tautan.
  if (/[\\\u0000-\u001f\u007f]/.test(rawPath)) return false;
  // Segmen '.'/'..' diselesaikan seperti browser (dijepit di root),
  // segmen kosong di tengah tetap tidak dikenal router.
  const segments: string[] = [];
  const parts = rawPath.split('/').slice(1);
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (part === '.') continue;
    if (part === '..') { segments.pop(); continue; }
    // Garis miring akhir sah; segmen kosong di tengah tidak dikenal router.
    if (part === '') {
      if (parts.slice(i).every((p) => p === '')) break;
      return false;
    }
    const decoded = decodeSegment(part);
    if (decoded === null || decoded === '.' || decoded === '..') return false;
    segments.push(decoded.toLowerCase());
  }
  // React Router tidak peka huruf besar/kecil; tautan CMS /Pricing sah.
  const path = `/${segments.join('/')}`;
  if (PUBLIC_ROUTES.has(path)) return true;
  if (path === '/verify-email') {
    // Bentuk tautan email lama /verify-email?token=... juga diterima VerifyEmail.
    return /(?:^|&)token=[^&#\s]+/.test(query);
  }
  if (path.startsWith('/verify-email/')) {
    // Token satu segmen saja; segmen ekstra/spasi = rute tidak ada (404).
    const token = path.slice('/verify-email/'.length);
    return token.length > 0 && !token.includes('/') && token.trim() === token;
  }
  if (path === '/app') return true;
  if (path.startsWith('/app/')) return APP_ROUTES.has(path.slice(5));
  if (path === '/admin' || path === '/admin/login') return true;
  if (path.startsWith('/admin/')) return ADMIN_ROUTES.has(path.slice(7));
  return false;
}
