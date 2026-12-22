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

const started = new Set<string>();

export function preloadRoute(path: string) {
  const clean = path.split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase() || '/';
  const loader = pathToLoader[clean];
  if (!loader || started.has(clean)) return;
  started.add(clean);
  loader().catch(() => started.delete(clean));
}

// Warm the main public pages once the browser is idle so the first menu
// click is instant even without a hover (touch devices).
let idleWarmScheduled = false;
export function preloadMainRoutesWhenIdle() {
  if (idleWarmScheduled) return;
  // Hormati hemat data / jaringan sangat lambat: preload idle bukan kebutuhan,
  // klik menu tetap memuat chunk-nya sendiri. Hover/fokus eksplisit tetap jalan.
  const conn = (navigator as any).connection as { saveData?: boolean; effectiveType?: string } | undefined;
  if (conn?.saveData || conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') return;
  idleWarmScheduled = true;
  const run = () => {
    ['/features', '/blog', '/about', '/visi-misi', '/faq', '/contact'].forEach(preloadRoute);
  };
  const ric = (window as any).requestIdleCallback as
    | ((cb: () => void, opts?: { timeout: number }) => number)
    | undefined;
  if (ric) ric(run, { timeout: 2500 });
  else window.setTimeout(run, 1200);
}
