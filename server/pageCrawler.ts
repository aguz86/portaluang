// Crawler halaman terjadwal hemat (Sam 2026-12-22: ping/cron crawl semua halaman).
// Rp0: jalan di proses server yang sama (node-cron sudah ada), tanpa layanan luar.
// Hemat RAM/CPU: sekuensial 1 per 1, jeda antar halaman, timeout pendek,
// body tidak disimpan (hanya status + ukuran), hasil OK tidak ditulis ke DB —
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
const DELAY_MS = 350; // jeda antar halaman: ~58 halaman ≈ 20 detik tersebar
let running = false;
let lastRun: { at: string; ok: number; fail: number } | null = null;
export const getLastCrawlRun = () => lastRun;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function crawlAllPages(pool: any, port: number): Promise<{ ok: number; fail: number }> {
  if (running) return { ok: 0, fail: 0 }; // anti tumpang tindih
  running = true;
  let ok = 0, fail = 0;
  try {
    for (const page of CRAWL_PAGES) {
      const started = Date.now();
      try {
        const res = await fetch(`http://127.0.0.1:${port}${page.route}`, {
          method: 'GET', redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { 'user-agent': 'PortalUang-PageCrawler/1.0', accept: 'text/html' },
        });
        await res.arrayBuffer().catch(() => null); // buang body, tidak disimpan
        // SPA shell: 200/3xx sehat; 401/403 di member/admin tanpa login = wajar.
        const healthy = res.status < 400 || res.status === 401 || res.status === 403;
        if (healthy) { ok++; }
        else {
          fail++;
          await recordIntegrationError(pool, {
            integration: 'server', severity: res.status >= 500 ? 'error' : 'warning',
            action: `CRAWL ${page.group} ${page.route}`,
            message: sanitizeErrorText(`HTTP ${res.status} dalam ${Date.now() - started}ms`, 300),
            skipEmailDispatch: true, // digest terjadwal yang melapor, anti spam
          }).catch(() => null);
        }
      } catch (e: any) {
        fail++;
        await recordIntegrationError(pool, {
          integration: 'server', severity: 'error',
          action: `CRAWL ${page.group} ${page.route}`,
          message: sanitizeErrorText(`Gagal ping: ${e?.name || 'error'} ${e?.message || ''}`, 300),
          skipEmailDispatch: true,
        }).catch(() => null);
      }
      await sleep(DELAY_MS);
    }
    if (fail === 0) await markIntegrationRecovered(pool, 'server').catch(() => null);
    lastRun = { at: new Date().toISOString(), ok, fail };
    console.log(`[PageCrawler] selesai ok=${ok} fail=${fail} total=${CRAWL_PAGES.length}`);
  } finally { running = false; }
  return { ok, fail };
}
