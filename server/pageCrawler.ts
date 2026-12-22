// Crawler halaman terjadwal hemat (Sam 2026-12-22: ping/cron crawl semua halaman).
// Rp0: jalan di proses server yang sama (node-cron sudah ada), tanpa layanan luar.
// Hemat RAM/CPU: sekuensial 1 per 1, jeda antar halaman, timeout pendek,
// body dibatalkan tanpa dibuffer, hasil OK tidak ditulis ke DB —
// hanya error yang dicatat ke error monitor agar muncul di menu Log admin.
// Tanpa secret: ping internal localhost tanpa cookie/token/header sensitif.
import { recordIntegrationError, markIntegrationRecovered, sanitizeErrorText } from './errorMonitor';

export interface CrawlPage { route: string; group: 'publik' | 'member' | 'admin' | 'api' }

// Daftar halaman: publik + member (/app/*) + admin (/admin/*) + API health.
// Route berparameter (:token) sengaja tidak di-crawl.
export const CRAWL_PAGES: CrawlPage[] = [
  ...['/', '/pricing', '/features', '/about', '/visi-misi', '/faq', '/blog', '/contact',
    '/program-afiliasi', '/affiliate', '/landing/pro', '/login', '/register',
    '/forgot-password', '/checkout', '/legal/privacy', '/legal/terms']
    .map((route) => ({ route, group: 'publik' as const })),
  ...['dashboard', 'transactions', 'budget', 'accounts', 'bills', 'goals', 'investments',
    'payday', 'net-worth', 'reports', 'guide', 'settings', 'profile']
    .map((r) => ({ route: `/app/${r}`, group: 'member' as const })),
  ...['login', 'dashboard', 'connection-monitor', 'ai-settings', 'users', 'reviews',
    'affiliate', 'banners', 'site-settings', 'contact-tickets', 'db-backup', 'security',
    'transactions', 'subscriptions', 'payments', 'telegram', 'email', 'error-monitor',
    'log', 'maintenance', 'marketing', 'settings', 'install', 'content', 'posts',
    'faqs', 'coupons', 'cms']
    .map((r) => ({ route: `/admin/${r}`, group: 'admin' as const })),
  { route: '/api/health', group: 'api' },
];

const TIMEOUT_MS = 8000;
const DELAY_MS = 350; // jeda antar halaman: ~59 halaman ≈ 21 detik tersebar
let running = false;
let lastRun: { at: string; ok: number; fail: number; total: number; failedRoutes: string[] } | null = null;
// Salinan, bukan referensi hidup: pemanggil tidak bisa mengubah catatan run.
export const getLastCrawlRun = () => (lastRun ? { ...lastRun, failedRoutes: [...lastRun.failedRoutes] } : null);

// Sehat menurut grup: 401/403 hanya wajar di member/admin tanpa login —
// halaman publik/API yang 401/403 adalah kerusakan nyata, bukan sehat.
// Redirect hanya sehat ke path internal; publik/API yang dilempar ke
// login/register berarti route guard bocor. Halaman yang membalas 200
// bukan HTML (mis. JSON catch-all API) juga rusak walau statusnya 200.
export function isHealthyCrawl(page: CrawlPage, status: number, location: string | null, contentType: string | null): boolean {
  if (status === 401 || status === 403) return page.group === 'member' || page.group === 'admin';
  if (status >= 300 && status < 400) {
    if (!location || !location.startsWith('/') || location.startsWith('//')) return false;
    if (page.group === 'publik' || page.group === 'api') {
      const target = location.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
      if (target === '/login' || target === '/register' || target === '/admin/login') return false;
    }
    return true;
  }
  if (status < 200 || status >= 400) return false;
  if (page.group !== 'api' && contentType && !/text\/html/i.test(contentType)) return false;
  return true;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 401/403 hanya wajar di member/admin (tanpa login). Halaman publik atau
// /api/health yang membalas 401/403 berarti gerbang auth/WAF rusak dan
// wajib tercatat di menu Log, bukan dianggap sehat.
export const isCrawlHealthy = (group: CrawlPage['group'], status: number): boolean =>
  (status >= 200 && status < 400)
  || ((group === 'member' || group === 'admin') && (status === 401 || status === 403));

// Port dari env/config rusak (NaN, 0, negatif, pecahan, string) sebelumnya
// membuat semua halaman gagal ping dan membanjiri Log 59 baris tiap cron.
export const normalizeCrawlPort = (port: unknown): number | null => {
  const n = typeof port === 'string' && /^\d{1,5}$/.test(port.trim()) ? Number(port.trim()) : port;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
};

export async function crawlAllPages(pool: any, port: number): Promise<{ ok: number; fail: number }> {
  if (running) return { ok: 0, fail: 0 }; // anti tumpang tindih
  const safePort = normalizeCrawlPort(port);
  if (safePort === null) {
    console.error('[PageCrawler] port tidak sah, crawl dilewati');
    lastRun = { at: new Date().toISOString(), ok: 0, fail: 1, total: CRAWL_PAGES.length, failedRoutes: ['(port tidak sah)'] };
    return { ok: 0, fail: 1 };
  }
  running = true;
  let ok = 0, fail = 0;
  const healthyActions: string[] = [];
  const failedRoutes: string[] = [];
  // Rute duplikat di daftar tidak di-ping/dicatat dua kali.
  const pages = [...new Map(CRAWL_PAGES.map((p) => [p.route, p])).values()];
  try {
    for (const [index, page] of pages.entries()) {
      const started = Date.now();
      try {
        const res = await fetch(`http://127.0.0.1:${safePort}${page.route}`, {
          method: 'GET', redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { 'user-agent': 'PortalUang-PageCrawler/1.0', accept: 'text/html' },
        });
        // Body tidak dibaca sama sekali (hemat RAM): cukup status + header.
        // Membuffer arrayBuffer() memuat seluruh halaman ke memori.
        await res.body?.cancel().catch(() => null);
        const healthy = isHealthyCrawl(page, res.status, res.headers.get('location'), res.headers.get('content-type'));
        if (healthy) { ok++; healthyActions.push(`CRAWL ${page.group} ${page.route}`); }
        else {
          fail++;
          failedRoutes.push(page.route);
          await recordIntegrationError(pool, {
            integration: 'server', severity: res.status >= 500 ? 'error' : 'warning',
            action: `CRAWL ${page.group} ${page.route}`,
            message: sanitizeErrorText(`HTTP ${res.status} dalam ${Date.now() - started}ms${res.headers.get('location') ? ` -> ${res.headers.get('location')}` : ''}`, 300),
            skipEmailDispatch: true, // digest terjadwal yang melapor, anti spam
          }).catch(() => null);
        }
      } catch (e: any) {
        fail++;
        failedRoutes.push(page.route);
        await recordIntegrationError(pool, {
          integration: 'server', severity: 'error',
          action: `CRAWL ${page.group} ${page.route}`,
          message: sanitizeErrorText(`Gagal ping: ${e?.name || 'error'} ${e?.message || ''}`, 300),
          skipEmailDispatch: true,
        }).catch(() => null);
      }
      if (index < pages.length - 1) await sleep(DELAY_MS);
    }
    // Pulih hanya baris CRAWL halaman yang barusan terbukti sehat.
    // Sebelumnya crawl semua-sehat me-resolve SEMUA error integrasi
    // 'server' (termasuk unhandled API error kritis bukan crawl), dan
    // halaman yang pulih saat halaman lain masih gagal tidak pernah
    // ter-resolve. Error server lain tidak disentuh.
    if (healthyActions.length > 0) {
      await markIntegrationRecovered(pool, 'server', { actionPrefix: 'CRAWL ', actions: healthyActions }).catch(() => null);
    }
    lastRun = { at: new Date().toISOString(), ok, fail, total: pages.length, failedRoutes };
    console.log(`[PageCrawler] selesai ok=${ok} fail=${fail} total=${pages.length}`);
  } finally { running = false; }
  return { ok, fail };
}
