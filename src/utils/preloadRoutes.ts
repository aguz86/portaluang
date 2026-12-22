// Shared route loaders: App.tsx uses them for React.lazy and the header
// uses them to preload a page on hover/focus, so clicking a menu never
// leaves the previous page on screen while a chunk downloads.
export const routeLoaders = {
  home: () => import('../pages/Home'),
  proLanding: () => import('../pages/ProLanding'),
  features: () => import('../pages/Features'),
  about: () => import('../pages/About'),
  visionMission: () => import('../pages/VisionMission'),
  affiliate: () => import('../pages/Affiliate'),
  affiliateArticle: () => import('../pages/AffiliateArticle'),
  faq: () => import('../pages/FAQ'),
  blog: () => import('../pages/Blog'),
  contact: () => import('../pages/Contact'),
  login: () => import('../pages/Login'),
  register: () => import('../pages/Register'),
  checkout: () => import('../pages/Checkout'),
  forgotPassword: () => import('../pages/ForgotPassword'),
  verifyEmail: () => import('../pages/VerifyEmail'),
  privacy: () => import('../pages/Privacy'),
  terms: () => import('../pages/Terms'),
} as const;

// Alias rute Indonesia resmi (public v1: /kontak, /tentang, /fitur,
// /harga, /afiliasi) menunjuk loader halaman kanonis yang sama.
// /harga tidak perlu loader: Pricing eager di App.tsx.
const pathAliases: Record<string, string> = {
  '/kontak': '/contact',
  '/tentang': '/about',
  '/fitur': '/features',
  '/afiliasi': '/affiliate',
};

const pathToLoader: Record<string, () => Promise<unknown>> = {
  '/': routeLoaders.home,
  '/landing/pro': routeLoaders.proLanding,
  '/features': routeLoaders.features,
  '/about': routeLoaders.about,
  '/visi-misi': routeLoaders.visionMission,
  '/affiliate': routeLoaders.affiliate,
  '/program-afiliasi': routeLoaders.affiliateArticle,
  '/faq': routeLoaders.faq,
  '/blog': routeLoaders.blog,
  '/contact': routeLoaders.contact,
  '/login': routeLoaders.login,
  '/register': routeLoaders.register,
  '/checkout': routeLoaders.checkout,
  '/forgot-password': routeLoaders.forgotPassword,
  '/legal/privacy': routeLoaders.privacy,
  '/legal/terms': routeLoaders.terms,
};

// Normalisasi path tautan apa adanya: query/hash dibuang, backslash dan
// garis miring ganda dirapikan, persen-encoding dibuka, huruf besar dan
// garis miring akhir disamakan, alias Indonesia jadi kanonis. Hasil
// hanya dipakai lookup peta di atas, jadi path aneh cukup tidak ketemu.
export function normalizePreloadPath(path: unknown): string {
  if (typeof path !== 'string') return '';
  let clean = path.split(/[?#]/)[0].replace(/\\/g, '/');
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // Encoding rusak: pakai apa adanya, lookup akan gagal dengan aman.
  }
  clean = clean.replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase();
  if (!clean) return '/';
  if (!clean.startsWith('/')) clean = `/${clean}`;
  return pathAliases[clean] || clean;
}

const started = new Set<string>();

export function preloadRoute(path: string) {
  const clean = normalizePreloadPath(path);
  const loader = pathToLoader[clean];
  if (!loader || started.has(clean)) return;
  started.add(clean);
  try {
    loader().catch(() => started.delete(clean));
  } catch {
    // Loader melempar sinkron (webview lama): izinkan coba lagi nanti.
    started.delete(clean);
  }
}

// Halaman tempat pemanasan chunk publik tidak ada gunanya: pengguna
// sedang di dashboard/admin/alur akun, mengunduh 6 chunk publik hanya
// membakar kuota dan bersaing bandwidth dengan halaman yang dibuka.
// Hover/fokus menu publik tetap preload eksplisit di mana pun.
const NO_IDLE_WARM_PREFIXES = [
  '/app',
  '/admin',
  '/checkout',
  '/login',
  '/register',
  '/forgot-password',
  '/verify-email',
];

function idleWarmAllowed(): boolean {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    if (document.hidden) return false;
    const here = normalizePreloadPath(window.location?.pathname || '/');
    if (NO_IDLE_WARM_PREFIXES.some((p) => here === p || here.startsWith(`${p}/`))) return false;
    // Hormati hemat data / jaringan sangat lambat: preload idle bukan
    // kebutuhan, klik menu tetap memuat chunk-nya sendiri.
    const conn = (navigator as any)?.connection as
      | { saveData?: boolean; effectiveType?: string }
      | undefined;
    const type = typeof conn?.effectiveType === 'string' ? conn.effectiveType.toLowerCase() : '';
    if (conn?.saveData === true || type === 'slow-2g' || type === '2g') return false;
    return true;
  } catch {
    return false;
  }
}

// Warm the main public pages once the browser is idle so the first menu
// click is instant even without a hover (touch devices).
let idleWarmScheduled = false;
export function preloadMainRoutesWhenIdle() {
  if (idleWarmScheduled || !idleWarmAllowed()) return;
  idleWarmScheduled = true;
  const run = () => {
    // Cek ulang saat benar-benar jalan: pengguna bisa sudah pindah ke
    // dashboard/admin, tab disembunyikan, atau jaringan turun ke 2G /
    // hemat data dinyalakan selagi menunggu idle. Batalkan dan izinkan
    // penjadwalan berikutnya, jangan unduh chunk publik percuma.
    if (!idleWarmAllowed()) {
      idleWarmScheduled = false;
      return;
    }
    const here = normalizePreloadPath(window.location?.pathname || '/');
    ['/features', '/blog', '/about', '/visi-misi', '/faq', '/contact']
      .filter((p) => p !== here)
      .forEach(preloadRoute);
  };
  try {
    const ric = (window as any).requestIdleCallback as
      | ((cb: () => void, opts?: { timeout: number }) => number)
      | undefined;
    if (typeof ric === 'function') ric.call(window, run, { timeout: 2500 });
    else window.setTimeout(run, 1200);
  } catch {
    // requestIdleCallback tanpa ikatan window melempar di sebagian
    // webview: jatuh ke timer biasa, bukan crash halaman.
    try {
      window.setTimeout(run, 1200);
    } catch {
      idleWarmScheduled = false;
    }
  }
}
