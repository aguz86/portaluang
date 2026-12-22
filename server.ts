import 'dotenv/config';
import './server/env';
import dotenv from 'dotenv';
import dns from 'dns';
import net from 'net';
import fs from 'fs';
import express from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import path from 'path';
import crypto from 'crypto';

// Prefer IPv4 and prevent Node 20/24 250ms Happy Eyeballs ETIMEDOUT in Docker containers
dns.setDefaultResultOrder('ipv4first');
if (typeof (net as any).setDefaultAutoSelectFamilyAttemptTimeout === 'function') {
  (net as any).setDefaultAutoSelectFamilyAttemptTimeout(5000);
}
import cron from 'node-cron';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
// Modul berat (Vite, Yahoo Finance, Cheerio) TIDAK diimpor saat startup
// production: health check Altare harus lolos secepat mungkin sesudah
// restart deploy. Modul dimuat malas saat fitur terkait pertama dipakai.
let yahooFinancePromise: Promise<any> | null = null;
const getYahooFinance = () => {
  if (!yahooFinancePromise) {
    yahooFinancePromise = import('yahoo-finance2').then((yfPackage: any) => {
      const YahooFinance = yfPackage.default || yfPackage;
      return new YahooFinance();
    });
  }
  return yahooFinancePromise;
};
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import {
  getDuitkuConfig,
  getDuitkuEnvFromServer,
  generateDuitkuInquirySignature,
  verifyDuitkuCallbackSignature,
  generateDuitkuStatusSignature,
  getDuitkuJakartaDatetime,
  DUITKU_CHANNELS,
  resolveDuitkuChannel,
  validateIndonesianMobilePhone,
  fetchLiveActiveDuitkuMethods,
  resolveTransactionExpiryISO,
  isTransactionExpired,
  getAllTransactions,
  saveTransaction,
  saveTransactionsBatch,
  updateTransactionStatus,
  transitionTransactionStatus,
  claimCheckoutCreationLock,
  releaseCheckoutCreationLock,
  DuitkuTransaction,
  cleanPaymentName
} from './server/duitku';
import {
  sendInvoiceEmail,
  sendCheckoutInvoiceEmail,
  sendPaymentStatusEmail,
  generateInvoicePDFBuffer,
  sendCompensationEmail
} from './server/emailService';
import { registerAffiliateRoutes, recordAffiliateCommission, cancelAffiliateCommission } from './server/affiliate';
import { loadPricing, withPricing, abortPricing, quotePricing, reserveCheckout, finalizeCheckoutReservation, releaseCheckoutReservation, publicPlan, adminCoupon, pricingSummary, normalizePlan, normalizeCoupon, normalizeCouponCode, normalizePlanId, couponDateMs, strictInt, strictNum, couponReservedCount, planReservedCount } from './server/pricing';
import { registerBannerRoutes } from './server/banners';
import { registerSiteSettingsRoutes, loadSiteSettings, socialUsernames } from './server/siteSettings';
import { registerContactTicketRoutes } from './server/contactTickets';
import { registerDbBackupRoutes } from './server/dbBackup';
import { scheduleRelationalSchemaSync } from './server/relationalSchema';
import { registerCmsStudioRoutes } from './server/cmsStudio';
import {
  normalizeIp as normalizeAdminIp,
  parseIpRule,
  isValidIpRule,
  ipMatchesAnyRule,
  isValidBase32Secret,
  normalizeBase32Secret,
  encryptAdminSecret,
  decryptAdminSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  looksLikeRecoveryCode,
} from './server/adminSecurity';
import { countRegisteredUsers, registeredUserEmails } from './server/userCount';
import { parsePagination, paginate } from './server/pagination';
import { normalizeEmail, isValidEmail, getUserAuth, createUserAuth, getLegacyProfile, legacyAccountExists, hashPassword, verifyPassword, issueUserToken, issueClaimToken, parseClaimToken, patchUserAuth, casUserAuth, issueEmailVerifyToken, verifyEmailVerifyToken, checkUserAccess, publicUser, authCanonKey, otpIdentityEmail, UserAuthRecord } from './server/userAuth';
import { loadSessionSettings, saveSessionSettings } from './server/sessionSettings';
import { claimTrialOnce, canonicalClaimEmail, getAuthoritativeSubscription, enforceSyncSubscription, claimCouponOnce, couponAlreadyClaimed, releaseCouponClaim, PAID_PLAN_IDS } from './server/subscriptionEnforcement';
import { resolveAdminSessionSecret, signAdminToken, verifyAdminTokenWithSecret, isAdminTokenRevoked, revokeAdminToken, adminSessionCookieHeader, clearAdminSessionCookieHeader, adminTokenCandidates, clearAdminSessionCookieHeaders, effectiveWhitelistRules, revokeLegacyAdminTokens, isLegacyAdminTokenRevoked } from './server/adminSession';
import { initLoginFirewall, checkLoginAttempt, recordLoginFailure, recordLoginSuccess, readLoginAudit, unlockLogin, loginFirewallStatus, sleep as firewallSleep } from './server/loginFirewall';
import {
  getEmailConfig,
  extractSenderEmailAddress,
  isEmailConfigured,
  sendNotificationEmail,
  getEmailTemplates,
  sendCustomBroadcastEmail,
  DEFAULT_EMAIL_TEMPLATES,
  BroadcastRecipient
} from './server/email';
import {
  createTelegramWebhookHandler,
  TELEGRAM_BOT_COMMANDS
} from './server/telegramBot';
import {
  INTEGRATION_META,
  getErrorMonitorConfig,
  saveErrorMonitorConfig,
  getSystemErrorLogs,
  getErrorReportHistory,
  getRealtimeErrorEvents,
  parseDeveloperEmails,
  recordIntegrationError,
  markIntegrationRecovered,
  resolveErrorLogById,
  resolveAllOpenErrors,
  clearResolvedErrorLogs,
  runScheduledDigestCheck,
  runAllIntegrationHealthChecks,
  installGlobalErrorHooks,
  sanitizeErrorText
} from './server/errorMonitor';
import { crawlAllPages } from './server/pageCrawler';
import {
  getPayloadConfig,
  DEFAULT_CMS_SETTINGS,
  PAYLOAD_SCHEMA_BLUEPRINT,
  checkPayloadHealth,
  getCmsSettings,
  getPayloadSyncCache,
  syncFromPayload,
  verifyPayloadWebhookSecret,
  maskPayloadUrl,
} from './server/payloadCms';
const envFilePath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envFilePath)) {
  dotenv.config({ path: envFilePath, override: false });
}
// NODE_ENV hilang di env Altare pernah membuat bundle production
// menjalankan Vite dev middleware (berat, lambat, simulate-link terbuka).
// Bundle dist/server.cjs + dist/index.html = production, apa pun NODE_ENV,
// kecuali development eksplisit untuk kerja lokal.
const IS_PRODUCTION =
  process.env.NODE_ENV === 'production' ||
  (process.env.NODE_ENV !== 'development' &&
    /server\.cjs$/.test(process.argv[1] || '') &&
    fs.existsSync(path.join(process.cwd(), 'dist', 'index.html')));
if (IS_PRODUCTION && process.env.NODE_ENV !== 'production') {
  process.env.NODE_ENV = 'production';
  console.warn('[ENV] NODE_ENV tidak terpasang; bundle production terdeteksi, dipaksa production.');
}
console.log(
  `[ENV Check] cwd=${process.cwd()} | .env=${fs.existsSync(envFilePath) ? 'FOUND' : 'MISSING'} | DB=${Boolean((process.env.DATABASE_URL || '').trim())} | DUITKU=${Boolean((process.env.DUITKU_PRODUCTION_MERCHANT_CODE || process.env.DUITKU_SANDBOX_MERCHANT_CODE || process.env.DUITKU_MERCHANT_CODE || '').trim() && (process.env.DUITKU_PRODUCTION_API_KEY || process.env.DUITKU_SANDBOX_API_KEY || process.env.DUITKU_API_KEY || '').trim())} (${getDuitkuEnvFromServer().toUpperCase()}) | TG=${Boolean((process.env.TELEGRAM_BOT_TOKEN || '').trim())} | AI=${Boolean((process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY || '').trim())}`
);

// Semua database persisten Portal Uang wajib di Supabase lewat
// DATABASE_URL (tabel app_state). Shim memori di bawah HANYA untuk
// pengembangan lokal membaca data kosong; di production tanpa
// DATABASE_URL, tulis API penting ditolak 503 (fail-closed) agar tidak
// ada data yang diam-diam hanya tinggal di memori proses lalu hilang
// saat restart. Status jujur tampil di /api/health dan menu admin
// Backup Database.
const DB_CONFIGURED = Boolean((process.env.DATABASE_URL || '').trim());
if (!DB_CONFIGURED) {
  console.warn('[DB] DATABASE_URL Supabase belum terpasang: data persisten TIDAK tersimpan, tulis API penting ditolak 503 sampai DATABASE_URL dipasang lalu redeploy.');
}
const appStateDb = new Map();

let pool: any = null;

if (process.env.DATABASE_URL) {
  const { Pool } = require('pg');
  // TLS database: verifikasi sertifikat penuh bila CA Supabase dipasang
  // Sam di DATABASE_SSL_CA (PEM, boleh satu baris dengan \n) atau
  // DATABASE_URL memakai sslmode=verify-ca/verify-full, atau
  // DATABASE_SSL_REJECT_UNAUTHORIZED=true. Tanpa CA, koneksi tetap
  // terenkripsi tetapi identitas server belum terverifikasi — dicatat
  // jujur di log, bukan diklaim aman penuh.
  const dbUrlRaw = String(process.env.DATABASE_URL || '');
  const dbCa = String(process.env.DATABASE_SSL_CA || '').replace(/\\n/g, '\n').trim();
  const dbVerifyTls = Boolean(dbCa)
    || /sslmode=verify-(ca|full)/i.test(dbUrlRaw)
    || String(process.env.DATABASE_SSL_REJECT_UNAUTHORIZED || '').trim().toLowerCase() === 'true';
  if (!dbVerifyTls) {
    console.warn('[DB] TLS terenkripsi tanpa verifikasi sertifikat. Pasang DATABASE_SSL_CA dari dashboard Supabase untuk verifikasi penuh.');
  }
  const pgPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: dbVerifyTls
      ? { rejectUnauthorized: true, ...(dbCa ? { ca: dbCa } : {}) }
      : { rejectUnauthorized: false },
    // Satu instance Altare (125% CPU): pool kecil yang terukur, timeout
    // tegas agar query Supabase yang macet tidak menggantung request dan
    // membuat app terlihat tidak merespons. Transaction pooler Supabase
    // port 6543 tetap pilihan yang disarankan di DATABASE_URL.
    max: 8,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 15_000,
    statement_timeout: 15_000,
    keepAlive: true,
  });
  pgPool.on('error', (err: any) => console.error('[DB] Idle pool client error:', err?.message || err));
  pool = {
    end: () => pgPool.end(),
    query: async (text: string, params?: any[]) => {
      // Retry aman khusus query idempoten (SELECT / upsert app_state):
      // koneksi Supabase yang putus sesaat (restart deploy, pooler
      // memutus koneksi idle) tidak boleh menggagalkan verifikasi 2FA
      // yang kodenya sudah benar. Query tulis non-idempoten tidak diulang.
      const idempotent = /^\s*SELECT\b/i.test(text) || /ON CONFLICT/i.test(text);
      const transient = (e: any) => ['ECONNRESET','ETIMEDOUT','EPIPE','ENOTFOUND','EAI_AGAIN','57P01','57P02','57P03','08000','08003','08006','08001','08004'].includes(String(e?.code||''))
        || /connection terminated|timeout expired|terminating connection|server closed the connection/i.test(String(e?.message||''));
      let lastErr: any = null;
      for (let attempt = 0; attempt < (idempotent ? 3 : 1); attempt++) {
        try {
          return await pgPool.query(text, params);
        } catch (err: any) {
          lastErr = err;
          if (!idempotent || !transient(err) || attempt === 2) break;
          await new Promise((r) => setTimeout(r, attempt === 0 ? 300 : 900));
        }
      }
      try {
        throw lastErr;
      } catch (err: any) {
        if (err && err.code === 'ENETUNREACH' && err.message && err.message.includes(':')) {
            err.message = 'Koneksi database gagal (IPv6 tidak didukung di environment ini). Jika Anda mengatur DATABASE_URL secara manual ke Supabase, gunakan IPv4 connection string (transaction pooler port 6543) atau aktifkan add-on IPv4. Detail: ' + err.message;
        }
        if (err && err.code === '42P01') { // 42P01 is PostgreSQL error code for undefined_table
            console.log("Table app_state not found, creating it now...");
            await pgPool.query(`
              CREATE TABLE IF NOT EXISTS app_state (
                id VARCHAR(255) PRIMARY KEY,
                data JSONB,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
              );
            `);
            try {
               await pgPool.query(`ALTER TABLE app_state ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;`);
            } catch (e) {}
            return await pgPool.query(text, params);
        }
        throw err;
      }
    }
  };

  pool.query(`
    CREATE TABLE IF NOT EXISTS app_state (
      id VARCHAR(255) PRIMARY KEY,
      data JSONB,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `).then(() => pool.query(`ALTER TABLE app_state ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;`).catch(() => {})).catch((err: any) => console.error('Failed to create app_state table in Postgres:', err));
} else {
  pool = {
    query: async (queryStr: any, params: any[] = []) => {
    if (typeof queryStr === "string" && queryStr.toUpperCase().includes("SELECT COUNT(*)")) { 
      let count = 0; 
      for (const key of appStateDb.keys()) { 
        if (key && typeof key === "string" && key.includes("@") && !key.startsWith("user_profile_")) { 
          count++; 
        } 
      } 
      return { rows: [{ count }] }; 
    }
    if (typeof queryStr === "string" && queryStr.includes("id LIKE 'user_profile_%'")) {
      const rows: any[] = [];
      for (const [k, v] of appStateDb.entries()) {
        if (typeof k === 'string' && k.startsWith('user_profile_')) {
          try {
            rows.push({ id: k, data: typeof v === 'string' ? JSON.parse(v) : v });
          } catch (e) {
            rows.push({ id: k, data: v });
          }
        }
      }
      return { rows };
    }
    if (typeof queryStr === "string" && queryStr.includes("id LIKE '%@%'")) {
      const rows: any[] = [];
      for (const [k, v] of appStateDb.entries()) {
        if (typeof k === 'string' && k.includes('@') && !k.startsWith('user_profile_')) {
          try {
            rows.push({ id: k, data: typeof v === 'string' ? JSON.parse(v) : v });
          } catch (e) {
            rows.push({ id: k, data: v });
          }
        }
      }
      return { rows };
    }
    // Try to extract ID either from params or from literal string in query
    let id = params.length > 0 ? params[0] : null;
    if (!id) {
      const match = queryStr.match(/id = '([^']+)'/);
      if (match) id = match[1];
    }
    
    if (queryStr.toUpperCase().includes('SELECT')) {
      const dataStr = appStateDb.get(id);
      let data = null;
      if (dataStr) {
        try {
          data = JSON.parse(dataStr);
        } catch (e) {
          data = dataStr;
        }
      }
      if (queryStr.includes('updated_at')) {
        return { rows: data ? [{ data, updated_at: new Date() }] : [] };
      }
      return { rows: data ? [{ data }] : [] };
    } else if (queryStr.toUpperCase().includes('INSERT')) {
      // params[1] should be the strinified JSON or data
      const dataToStore = typeof params[1] === 'string' ? params[1] : JSON.stringify(params[1]);
      appStateDb.set(id, dataToStore);
      return { rowCount: 1 };
    }
    return { rows: [] };
  }
};
}



async function startServer() {
  const app = express();
  // Altare menyuntik PORT; hormati selalu (bukan hanya production) agar
  // health check tidak gagal bila NODE_ENV belum terpasang. NODE_ENV tetap
  // wajib production di Altare agar aset dist disajikan, bukan Vite dev.
  const PORT = Number(process.env.PORT || process.env.SERVER_PORT || 3000);

  // Install global auto-error-detection hooks across integrations, email gateway, and runtime
  installGlobalErrorHooks(pool);
  initLoginFirewall(pool);

  // Trust first proxy for Rate Limiting to work correctly behind reverse proxies
  app.set('trust proxy', 1);

  // Force HTTPS removed as it is handled by the platform ingress



  // Health paling awal dan paling ringan: tanpa DB, tanpa body parser,
  // tanpa rate limit. Ini yang dicek Altare sesudah deploy/restart.
  app.get('/api/health', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      status: 'ok',
      app: 'Portal Uang Server',
      database: DB_CONFIGURED ? 'supabase' : 'not_configured',
      persistent: DB_CONFIGURED,
      autoBackupMinutes: 30,
      uptimeSeconds: Math.round(process.uptime()),
      cacheVersion: 'portaluang-pwa-v15-csp-otp-email-sec',
      startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    });
  });

  // favicon.ico selalu ada (browser/crawler memintanya langsung):
  // sajikan logo PU shield yang sama, bukan 404.
  app.get('/favicon.ico', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    // Sajikan favicon.ico asli hasil prebuild; fallback logo SVG berversi
    // agar cache favicon lama tidak pernah tampil lagi.
    for (const candidate of [
      path.join(process.cwd(), 'dist', 'favicon.ico'),
      path.join(process.cwd(), 'public', 'favicon.ico'),
    ]) {
      if (fs.existsSync(candidate)) {
        res.setHeader('Content-Type', 'image/x-icon');
        return res.sendFile(candidate);
      }
    }
    return res.redirect(302, '/icon.svg?v=11');
  });

  // Kompresi gzip bawaan Node (tanpa dependensi baru) untuk teks/JSON/JS/
  // CSS/SVG di atas 1 KB. Aset biner dan respons kecil dilewati.
  const zlib = require('zlib');
  app.use((req, res, next) => {
    const accept = String(req.headers['accept-encoding'] || '');
    if (!/\bgzip\b/.test(accept) || req.method === 'HEAD') return next();
    const originalWrite = res.write.bind(res);
    const originalEnd = res.end.bind(res);
    const chunks: Buffer[] = [];
    let total = 0;
    let decided = false;
    let compress = false;
    (res as any).write = (chunk: any, ...args: any[]) => {
      if (chunk) { const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); chunks.push(b); total += b.length; }
      const cb = args.find((a) => typeof a === 'function');
      if (cb) cb();
      return true;
    };
    (res as any).end = (chunk: any, ...args: any[]) => {
      if (chunk && typeof chunk !== 'function') { const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); chunks.push(b); total += b.length; }
      const cb = [chunk, ...args].find((a) => typeof a === 'function');
      if (!decided) {
        decided = true;
        const type = String(res.getHeader('Content-Type') || '');
        compress = total >= 1024 && !req.path.startsWith('/assets/')
          && /(text\/|application\/(json|javascript)|image\/svg)/.test(type)
          && !res.getHeader('Content-Encoding')
          && !String(res.getHeader('Cache-Control') || '').includes('no-transform');
      }
      const body = Buffer.concat(chunks);
      if (!compress) {
        res.setHeader('Content-Length', body.length);
        return originalEnd(body, cb);
      }
      zlib.gzip(body, { level: 6 }, (err: any, gz: Buffer) => {
        if (err) { res.setHeader('Content-Length', body.length); return originalEnd(body, cb); }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.removeHeader('Content-Length');
        res.setHeader('Content-Length', gz.length);
        originalEnd(gz, cb);
      });
    };
    next();
  });

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  // Fail-closed tanpa Supabase: permintaan tulis /api ditolak 503,
  // kecuali yang memang tidak menyimpan data persisten (login admin
  // untuk melihat status, tanya AI). Callback pembayaran dan webhook
  // Telegram ikut ditolak agar pengirim mengulang, bukan hilang diam-diam.
  const DB_WRITE_ALLOWLIST = [
    '/api/admin/login',
    '/api/admin/session-check',
    '/api/ai-insights',
  ];
  app.use((req, res, next) => {
    if (DB_CONFIGURED) return next();
    if (!req.path.startsWith('/api/')) return next();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (DB_WRITE_ALLOWLIST.includes(req.path)) return next();
    return res.status(503).json({
      success: false,
      error: 'Database Supabase belum terhubung (DATABASE_URL belum terpasang), jadi data belum bisa disimpan permanen. Pasang DATABASE_URL di Environment Variables lalu redeploy.',
      database: 'not_configured',
    });
  });

  // Application firewall (level app, Rp0): method sah saja, URL wajar,
  // scanner kasar ditolak di /api. Callback Duitku/Telegram dan user sah
  // tidak terpengaruh (method POST + UA normal).
  const SCANNER_UA = /(sqlmap|nikto|nmap|masscan|zgrab|hydra|dirbuster|gobuster|wpscan|acunetix|nessus)/i;
  app.use((req, res, next) => {
    if (!['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].includes(req.method)) {
      return res.status(405).json({ success: false, error: 'Method tidak diizinkan.' });
    }
    if (req.originalUrl.length > 2048) {
      return res.status(414).json({ success: false, error: 'URL terlalu panjang.' });
    }
    if (req.path.startsWith('/api') && SCANNER_UA.test(String(req.headers['user-agent'] || ''))) {
      return res.status(403).json({ success: false, error: 'Permintaan ditolak.' });
    }
    next();
  });

  // Security Headers + asset/source exposure guard.
  // Gambar yang memang tampil di web tetap disajikan sebagai gambar (browser
  // harus memuatnya), tetapi source code, file repo, konfigurasi, backup,
  // source map, dan daftar direktori tidak pernah disajikan publik.
  app.disable('x-powered-by');
  const BLOCKED_PATH = /(^|\/)(\.git|\.env[^/]*|node_modules|src|scripts|docs|server)(\/|$)|\.(map|sql|bak|backup|tar|tgz|zip|gz|log|pem|key)$|(^|\/)(package(-lock)?\.json|tsconfig[^/]*\.json|vite\.config\.[tj]s|tailwind\.config\.[tj]s|postcss\.config\.[tj]s|server\.ts|\.DS_Store)$/i;
  app.use((req, res, next) => {
    const cspNonce = crypto.randomBytes(16).toString('base64');
    (res as any).locals.cspNonce = cspNonce;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    // CSP ketat: script hanya dari origin sendiri + Google Identity
    // (GSI untuk Drive), tanpa 'unsafe-inline' (registrasi PWA ada di
    // /pwa-register.js). Style inline dipakai React. Gambar HTTPS
    // diizinkan untuk banner/CMS yang diatur admin.
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'",
      `script-src 'self' 'nonce-${cspNonce}' https://accounts.google.com`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://accounts.google.com https://www.googleapis.com",
      "frame-src https://accounts.google.com",
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "media-src 'self' data: blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '));
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    let decoded = req.path;
    try { decoded = decodeURIComponent(req.path); } catch { /* keep raw */ }
    if (BLOCKED_PATH.test(decoded)) {
      return res.status(404).json({ success: false, error: 'Tidak ditemukan.' });
    }
    next();
  });

  // Malicious Content / Anti-Judol & Anti-Phishing Guard
  const MALICIOUS_PATTERNS = [
    /\b(slot|gacor|maxwin|pragmatic|zeus|olympus|sweet\s*bonanza|mahjong\s*ways|rtp\s*live|poker\s*online|togel|casino|kasino|judi|taruhan|sbobet|bandar\s*judi|agen\s*slot|scatter\s*hitam|depo\s*pulsa|bonus\s*new\s*member|bet\s*100|bet88|mpo|bocoran\s*admin\s*jarwo)\b/i,
    /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/i,
    /javascript\s*:/i,
    /vbscript\s*:/i,
    /data\s*:\s*text\/html/i,
    /onload\s*=\s*['"]?[^'">]+['"]?/i,
    /onerror\s*=\s*['"]?[^'">]+['"]?/i,
    /onclick\s*=\s*['"]?[^'">]+['"]?/i,
    /<iframe\b[^>]*>/i,
    /<object\b[^>]*>/i,
    /<embed\b[^>]*>/i,
    /eval\s*\(/i,
    /\b(klaim-hadiah-gratis|verifikasi-akun-bank|dana-kaget-palsu|loin-bca-palsu)\b/i
  ];

  const inspectPayloadForMaliciousContent = (obj: any): { isMalicious: boolean; reason?: string } => {
    if (!obj) return { isMalicious: false };
    const str = typeof obj === 'string' ? obj : JSON.stringify(obj);
    for (const pattern of MALICIOUS_PATTERNS) {
      if (pattern.test(str)) {
        return { isMalicious: true, reason: `Konten ditolak oleh sistem keamanan Portal Uang: terdeteksi pola berisiko / iklan mencurigakan.` };
      }
    }
    return { isMalicious: false };
  };

  // Rate limiting TIDAK percaya identitas klaim klien (x-user-id/email
  // body/path bisa dipalsukan untuk menghindari limiter atau mengunci
  // user lain). Kunci = IP + hash token Authorization bila ada: sesi sah
  // berbeda di NAT yang sama tidak saling mengunci, token acak tetap
  // dibatasi plafon per-IP di bawah.
  const userKey = (req: any) => {
    const ip = ipKeyGenerator(req.ip || '');
    const auth = String(req.headers?.authorization || '').trim();
    if (!auth) return ip;
    const digest = crypto.createHash('sha256').update(auth).digest('hex').slice(0, 16);
    return `${ip}:${digest}`;
  };

  // Global app limiter: generous for normal app reads/writes per user.
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 2000,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userKey,
    message: { success: false, error: 'Terlalu banyak permintaan, coba lagi beberapa menit lagi.' },
    // Health, signed Duitku callback, and admin login (own strict limiter
    // below) must never be locked out by normal user polling.
    skip: (req) => req.path === '/health' || req.path === '/payment/duitku/callback' || req.path === '/admin/login',
  });
  app.use('/api', limiter);

  // Plafon per-IP anti banjir request (DDoS level app). Longgar untuk NAT
  // bersama; health + callback Duitku + webhook Telegram dibebaskan agar
  // notifikasi pembayaran/bot tidak pernah terblokir.
  const ipCeiling = rateLimit({
    windowMs: 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: any) => ipKeyGenerator(req.ip || ''),
    message: { success: false, error: 'Terlalu banyak permintaan, coba lagi sebentar lagi.' },
    skip: (req) => req.path === '/health' || req.path === '/payment/duitku/callback' || req.path === '/telegram/webhook',
  });
  app.use('/api', ipCeiling);

  // Endpoint mahal/penyalahgunaan: email notify, kirim Telegram, track-event.
  const abuseLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: any) => `abuse:${ipKeyGenerator(req.ip || '')}`,
    message: { success: false, error: 'Terlalu banyak permintaan, coba lagi beberapa menit lagi.' },
  });
  app.use('/api/notify', abuseLimiter);
  app.use('/api/telegram/send', abuseLimiter);
  app.use('/api/telegram/generate-link', abuseLimiter);
  app.use('/api/telegram/disconnect', abuseLimiter);
  app.use('/api/telegram/test-push', abuseLimiter);
  app.use('/api/track-event', abuseLimiter);

  // Admin login: strict, but keyed per IP+email so user polling cannot block it.
  const adminLoginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: any) => `admin:${ipKeyGenerator(req.ip || '')}:${String(req.body?.email || '').trim().toLowerCase()}`,
    message: { success: false, error: 'Terlalu banyak percobaan login admin. Coba lagi dalam beberapa menit.' },
  });
  app.use('/api/admin/login', adminLoginLimiter);
  const adminLoginIpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => `admin-ip:${ipKeyGenerator(req.ip || '')}`,
    message: { success: false, error: 'Terlalu banyak percobaan login admin. Coba lagi dalam beberapa menit.' },
  });
  app.use('/api/admin/login', adminLoginIpLimiter);
  app.use('/api/admin/bootstrap', adminLoginIpLimiter);

  // Stricter rate limit for AI API
  const aiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    keyGenerator: userKey,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many AI insights requests, please try again later.' },
    
  });
  app.use('/api/ai-insights', aiLimiter);

  const otpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    keyGenerator: (req: any) => `otp:${ipKeyGenerator(req.ip || '')}:${canonicalClaimEmail(String(req.body?.email || ''))}`, 
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Terlalu banyak permintaan OTP. Silakan coba lagi dalam beberapa menit.' },
  });
  app.use('/api/auth/send-otp', otpLimiter);
  app.use('/api/auth/verify-otp', otpLimiter);
  app.use('/api/auth/reset-password', otpLimiter);
  app.use('/api/auth/register', otpLimiter);
  app.use('/api/auth/login', otpLimiter);
  app.use('/api/auth/verify-email', otpLimiter);
  app.use('/api/auth/send-verify-email', otpLimiter);
  app.use('/api/auth/change-password', otpLimiter);
  app.use('/api/auth/profile', otpLimiter);
  const authIpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 100, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => `auth-ip:${ipKeyGenerator(req.ip || '')}`,
    message: { success: false, error: 'Terlalu banyak permintaan. Silakan coba lagi dalam beberapa menit.' },
  });
  for (const p of ['/api/auth/send-otp', '/api/auth/verify-otp', '/api/auth/reset-password', '/api/auth/register', '/api/auth/login', '/api/auth/verify-email', '/api/auth/send-verify-email', '/api/auth/change-password', '/api/auth/profile']) {
    app.use(p, authIpLimiter);
  }
  // Quote kupon adalah oracle validitas kode: batasi tebakan per IP+email.
  const quoteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => `quote:${ipKeyGenerator(req.ip || '')}:${String(req.body?.email || '').trim().toLowerCase()}`,
    message: { success: false, error: 'Terlalu banyak pemeriksaan kupon. Silakan coba lagi dalam beberapa menit.' },
  });
  app.use('/api/pricing/quote', quoteLimiter);
  // track-user/track-login dikecualikan dari token admin (token user
  // dicek di handler), tetapi dulu tanpa limiter sama sekali: spam
  // tanpa token memaksa baca DB checkUserAccess tanpa batas dan spam
  // bertoken menulis profil berulang. Review POST juga dibatasi per
  // IP+email kanonis (GET publik tidak ikut dibatasi bucket ini).
  const profileTrackLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => `track:${ipKeyGenerator(req.ip || '')}:${canonicalClaimEmail(String(req.body?.email || '').slice(0, 254))}`,
    message: { success: false, error: 'Terlalu banyak permintaan. Silakan coba lagi dalam beberapa menit.' },
  });
  // Cap IP saja juga wajib: bucket IP+email saja bisa dirotasi
  // emailnya per request dari satu IP sehingga spam track/review
  // memaksa baca DB tanpa batas (bucket baru tiap email).
  const trackIpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => `track-ip:${ipKeyGenerator(req.ip || '')}`,
    message: { success: false, error: 'Terlalu banyak permintaan. Silakan coba lagi dalam beberapa menit.' },
  });
  app.use('/api/admin/track-user', trackIpLimiter, profileTrackLimiter);
  app.use('/api/admin/track-login', trackIpLimiter, profileTrackLimiter);
  const reviewPostLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => `review:${ipKeyGenerator(req.ip || '')}:${canonicalClaimEmail(String(req.body?.email || '').slice(0, 254))}`,
    message: { success: false, error: 'Terlalu banyak ulasan dikirim. Silakan coba lagi dalam beberapa menit.' },
  });
  const reviewIpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => `review-ip:${ipKeyGenerator(req.ip || '')}`,
    message: { success: false, error: 'Terlalu banyak ulasan dikirim. Silakan coba lagi dalam beberapa menit.' },
  });
  app.use('/api/reviews', (req: any, res: any, next: any) => req.method === 'POST' ? reviewIpLimiter(req, res, next) : next());
  app.use('/api/reviews', (req: any, res: any, next: any) => req.method === 'POST' ? reviewPostLimiter(req, res, next) : next());

  // Initialize Gemini server-side client lazily/safely
  // Initialize Gemini server-side client lazily/safely
  const getGeminiClient = () => {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    // Dummy values ('-', placeholder) count as NOT configured, so callers
    // can tell the user honestly instead of failing with a generic error.
    const lower = apiKey.toLowerCase();
    if (!apiKey || apiKey.length < 6 || lower.startsWith('my_') || lower.startsWith('your_') || lower.includes('placeholder')) {
      return null;
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  };

  // API Route: CAPI (Conversions API) Tracker
  app.post('/api/track-event', async (req, res) => {
    try {
      const { eventName, eventData, userData, eventUrl } = req.body;
      
      // Credentials strictly from Environment Variables
      const pixelId = (process.env.META_PIXEL_ID || '').trim();
      const capiToken = (process.env.META_CAPI_TOKEN || '').trim();

      if (!pixelId || !capiToken) {
        return res.json({ success: false, note: 'CAPI not configured in ENV' });
      }

      const fetch = globalThis.fetch;
      const unixTime = Math.floor(Date.now() / 1000);
      
      const payload = {
        data: [
          {
            event_name: eventName,
            event_time: unixTime,
            action_source: 'website',
            event_source_url: eventUrl,
            user_data: {
              client_ip_address: (Array.isArray(req.headers['x-forwarded-for']) ? req.headers['x-forwarded-for'][0] : req.headers['x-forwarded-for']) || req.ip,
              client_user_agent: req.headers['user-agent'],
              ...userData
            },
            custom_data: eventData
          }
        ]
      };

      const fbUrl = `https://graph.facebook.com/v19.0/${pixelId}/events?access_token=${capiToken}`;
      const fbRes = await fetch(fbUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      
      const fbData: any = await fbRes.json();
      console.log('CAPI Event sent:', eventName, fbData);
      if (!fbRes.ok || fbData?.error) {
        recordIntegrationError(pool, {
          integration: 'meta_capi',
          action: 'POST /api/track-event',
          message: fbData?.error?.message || `Meta CAPI HTTP ${fbRes.status}`,
          details: `Event: ${eventName}`,
          severity: 'error',
        }).catch(() => {});
      } else {
        markIntegrationRecovered(pool, 'meta_capi').catch(() => {});
      }
      
      res.json({ success: true, fbData });
    } catch (err) {
      console.error('CAPI Error:', err);
      res.status(500).json({ success: false, error: 'Failed to send CAPI event' });
    }
  });


  // API Route: Marketing Settings (Public)
  app.get('/api/public-marketing', async (req, res) => {
    try {
      const result = await pool.query('SELECT data FROM app_state WHERE id = $1', ['marketing_settings']);
      const raw = result.rows.length > 0 && result.rows[0].data ? result.rows[0].data : null;
      if (raw && typeof raw === 'object') {
        // Allowlist publik: baris marketing_settings tidak boleh bocor utuh
        // (field secret lama seperti capiToken/apiKey tidak ikut terkirim).
        const data: any = {};
        for (const f of ['headline','subHeadline','scarcityEnabled','scarcityText','countdownMinutes','bumpEnabled','bumpTitle','bumpDescription','bumpPrice']) {
          if (raw[f] !== undefined) data[f] = raw[f];
        }
        res.json({ success: true, data });
      } else {
        res.json({ success: true, data: null });
      }
    } catch (err) {
      console.error("Admin settings error:", err); res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // Admin Authentication, 2FA enrollment & IP whitelist.
  // - Instalasi baru (bootstrap admin pertama) WAJIB enrollment QR code
  //   Authenticator sebelum menerima token dashboard.
  // - Admin yang sudah ada tidak terkunci: bila 2FA belum aktif, dashboard
  //   menampilkan banner enrollment (lihat /api/admin/session-check).
  // - Secret 2FA disimpan terenkripsi di database, tidak pernah ditampilkan
  //   ulang setelah enrollment selesai dan tidak pernah dicatat ke log.
  const fallbackAdminSeed = (process.env.ENCRYPTION_KEY || process.env.ADMIN_PASSWORD || process.env.DATABASE_URL || '').trim();
  // Kunci sesi TIDAK boleh acak per proses: restart/deploy Altare dulu
  // meng-logout admin tiap kali. Tanpa ADMIN_SESSION_SECRET env, secret
  // dibuat sekali dan disimpan persisten di Supabase (adminSession.ts).
  // Token lama yang ditandatangani kunci turunan env tetap diterima
  // sebagai kunci legacy sampai kedaluwarsa alaminya.
  const legacyAdminTokenKey = fallbackAdminSeed
    ? crypto.createHmac('sha256', fallbackAdminSeed).update('portal_uang_admin_session_v1').digest('hex')
    : '';
  const getAdminAuthToken = () => resolveAdminSessionSecret(pool);
  const adminSecretSeed = (process.env.ENCRYPTION_KEY || process.env.ADMIN_SESSION_SECRET || fallbackAdminSeed).trim()
    || legacyAdminTokenKey;
  // Sesi admin bertanda tangan + kedaluwarsa. Durasi dari pengaturan
  // dashboard admin (Supabase), berlaku login berikutnya. Token lama
  // deterministik tanpa kedaluwarsa tidak lagi diterima: admin wajib
  // login ulang dengan kode Authenticator 6 digit.
  // Revocation token admin: versi sesi di Supabase. Menaikkan versi
  // (logout semua / tombol cabut / kode pemulihan / enrollment ulang)
  // langsung membatalkan semua token admin lama. Token lama tanpa tv
  // ditolak — admin login ulang sekali dengan Authenticator.
  let adminSessionVersionCache = { version: 1, loadedAt: 0 };
  const loadAdminSessionVersion = async (force = false): Promise<number> => {
    if (!force && Date.now() - adminSessionVersionCache.loadedAt < 5000) {
      return adminSessionVersionCache.version;
    }
    try {
      const r = await pool.query('SELECT data FROM app_state WHERE id = $1', ['admin_session_state']);
      let d = r.rows[0]?.data;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
      const version = Math.max(1, Number(d?.version) || 1);
      adminSessionVersionCache = { version, loadedAt: Date.now() };
      return version;
    } catch {
      return adminSessionVersionCache.version;
    }
  };
  const bumpAdminSessionVersion = async (): Promise<number> => {
    const next = (await loadAdminSessionVersion(true)) + 1;
    await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
      ['admin_session_state', JSON.stringify({ version: next, revokedAt: new Date().toISOString() })],
    );
    adminSessionVersionCache = { version: next, loadedAt: Date.now() };
    return next;
  };
  const issueAdminToken = async (email: string) => {
    const cfg = await loadSessionSettings(pool);
    const ttlMs = cfg.adminMinutes * 60e3;
    const secret = await getAdminAuthToken();
    const signed = signAdminToken(secret, email, ttlMs);
    // signAdminToken (adminSession.ts) tidak mendukung klaim tambahan,
    // jadi tv versi sesi (admin_session_state) disisipkan di sini dengan
    // format tanda tangan yang sama persis (HMAC 'admin-session:<payload>'
    // memakai secret persisten yang sama): jti/exp dari signAdminToken
    // dipertahankan, verifyAdminTokenWithSecret tetap memvalidasi token
    // ini, dan bump versi (revoke-all/kode pemulihan/logout) tetap
    // membatalkan token ini seperti sebelumnya.
    const tv = await loadAdminSessionVersion();
    const claims = JSON.parse(Buffer.from(signed.token.split('.')[0], 'base64url').toString('utf8'));
    const payload = Buffer.from(JSON.stringify({ ...claims, tv })).toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update(`admin-session:${payload}`).digest('base64url');
    const token = `${payload}.${sig}`;
    return { token, expiresAt: signed.expiresAt, adminMinutes: cfg.adminMinutes, cookie: adminSessionCookieHeader(token, ttlMs) };
  };
  const verifyAdminToken = async (raw: string): Promise<{ email: string; exp: number; jti: string } | null> => {
    const secret = await getAdminAuthToken();
    // verifyAdminTokenWithSecret memeriksa tanda tangan (secret persisten,
    // atau kunci legacy turunan env untuk token lama), scope, 2FA, dan
    // kedaluwarsa. Galat DB saat mengambil secret/revocation diteruskan
    // ke pemanggil (middleware menjawab 503 retryable, bukan logout).
    const session = verifyAdminTokenWithSecret(secret, raw)
      || (legacyAdminTokenKey && legacyAdminTokenKey !== secret
        ? verifyAdminTokenWithSecret(legacyAdminTokenKey, raw)
        : null);
    if (!session) return null;
    // tv wajib cocok dengan versi sesi terkini: token tanpa tv (sebelum
    // revocation versi) ditolak, dan bump versi membatalkan semua token
    // lama sekaligus. Payload dibaca hanya setelah tanda tangannya
    // terverifikasi di atas.
    let tv: unknown;
    try { tv = JSON.parse(Buffer.from(String(raw).split('.')[0], 'base64url').toString('utf8'))?.tv; } catch { return null; }
    if (Number(tv) !== await loadAdminSessionVersion()) return null;
    // Rotasi ADMIN_EMAIL eksplisit: token ber-email admin lama mati.
    // Tanpa env tidak dicek agar identitas DB bootstrap tidak terkunci.
    const envAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    if (envAdminEmail && session.email.trim().toLowerCase() !== envAdminEmail) return null;
    // raw diteruskan agar token lama tanpa jti tetap bisa dicabut
    // (identitas pencabutan = hash token, lihat adminSession.ts).
    if (await isAdminTokenRevoked(pool, session.jti, raw)) return null;
    if (!session.jti && await isLegacyAdminTokenRevoked(pool, session.iat)) return null;
    return session;
  };
  // Anti-replay TOTP: kode yang sama tidak bisa dipakai dua kali dalam
  // jendela validasinya. Klaim atomik per langkah waktu di Supabase.
  const claimTotpCode = async (secret: string, code: string): Promise<boolean> => {
    const clean = String(code || '').replace(/\D/g, '');
    if (!/^\d{6}$/.test(clean) || !secret) return false;
    let delta: number | null = null;
    try { delta = buildTotp(secret).validate({ token: clean, window: 1 }); } catch { return false; }
    if (delta === null) return false;
    const step = Math.floor(Date.now() / 30000) + delta;
    const hash = crypto.createHash('sha256').update(`totp-replay:${step}:${clean}`).digest('hex');
    const inserted = await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (id) DO NOTHING RETURNING id`,
      [`admin_totp_replay_${hash}`, JSON.stringify({ exp: Date.now() + 5 * 60e3 })],
    );
    if (!inserted.rows.length) return false;
    // Bersihkan klaim kedaluwarsa sesekali (tidak kritis bila gagal).
    pool.query(
      `DELETE FROM app_state WHERE id LIKE 'admin_totp_replay_%'
         AND COALESCE((data->>'exp')::bigint, 0) < $1`,
      [Date.now()],
    ).catch(() => {});
    return true;
  };
  const envTotpSecretRaw = (process.env.ADMIN_TOTP_SECRET || '').trim();
  const envTotpSecretValid = isValidBase32Secret(envTotpSecretRaw);
  const envTotpSecret = envTotpSecretValid ? normalizeBase32Secret(envTotpSecretRaw) : '';

  interface Admin2faState {
    enabled: boolean;
    secretEnc?: string;
    pendingSecretEnc?: string;
    pendingCreatedAt?: string;
    enrolledAt?: string;
    recoveryCodeHashes?: Array<{ hash: string; usedAt?: string }>;
  }

  const loadAppState = async (id: string): Promise<any> => {
    const result = await pool.query('SELECT data FROM app_state WHERE id = $1', [id]);
    return result.rows.length > 0 ? result.rows[0].data : null;
  };
  const saveAppState = async (id: string, data: any) => {
    await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
      [id, JSON.stringify(data)]
    );
  };

  const loadAdmin2fa = async (): Promise<Admin2faState> => {
    const data = await loadAppState('admin_2fa');
    return data && typeof data === 'object' ? data : { enabled: false };
  };

  // Secret efektif yang dipakai verifikasi login. Env yang valid menang;
  // env tidak valid (mis. mengandung angka 0) diabaikan agar login tidak
  // error dan admin bisa enrollment ulang dari dashboard.
  const getEffectiveTotp = async (): Promise<{ enabled: boolean; secret: string; source: 'env' | 'db' | 'none'; envInvalid: boolean }> => {
    if (envTotpSecret) return { enabled: true, secret: envTotpSecret, source: 'env', envInvalid: false };
    const state = await loadAdmin2fa();
    if (state.enabled && state.secretEnc) {
      const secret = decryptAdminSecret(state.secretEnc, adminSecretSeed);
      if (secret && isValidBase32Secret(secret)) {
        return { enabled: true, secret: normalizeBase32Secret(secret), source: 'db', envInvalid: Boolean(envTotpSecretRaw) };
      }
    }
    return { enabled: false, secret: '', source: 'none', envInvalid: Boolean(envTotpSecretRaw) };
  };

  const buildTotp = (secret: string, label?: string) => new OTPAuth.TOTP({
    issuer: 'Portal Uang Admin',
    label: label || (process.env.ADMIN_EMAIL || 'admin@portaluang.id').trim(),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(normalizeBase32Secret(secret)),
  });

  const verifyTotpCode = (secret: string, code: string, window = 1): boolean => {
    const clean = String(code || '').replace(/\D/g, '');
    if (!/^\d{6}$/.test(clean) || !secret) return false;
    try {
      return buildTotp(secret).validate({ token: clean, window }) !== null;
    } catch {
      return false;
    }
  };

  // Buat/ambil secret pending enrollment. QR hanya ditampilkan selama
  // enrollment belum selesai; setelah aktif secret tidak ditampilkan lagi.
  const getOrCreatePending2fa = async (regenerate: boolean, label?: string) => {
    const state = await loadAdmin2fa();
    let pendingSecret = '';
    if (!regenerate && state.pendingSecretEnc) {
      pendingSecret = decryptAdminSecret(state.pendingSecretEnc, adminSecretSeed);
    }
    if (!pendingSecret || !isValidBase32Secret(pendingSecret)) {
      pendingSecret = new OTPAuth.Secret({ size: 20 }).base32;
      state.pendingSecretEnc = encryptAdminSecret(pendingSecret, adminSecretSeed);
      state.pendingCreatedAt = new Date().toISOString();
      await saveAppState('admin_2fa', state);
    }
    const otpauthUrl = buildTotp(pendingSecret, label).toString();
    const qrCodeUrl = await QRCode.toDataURL(otpauthUrl);
    return { qrCodeUrl, manualKey: normalizeBase32Secret(pendingSecret) };
  };

  // Selesaikan enrollment: secret pending menjadi aktif, kode pemulihan
  // dibuat dan hanya hash-nya yang disimpan. Kode polos dikembalikan
  // sekali ini saja untuk ditampilkan ke admin.
  const complete2faEnrollment = async (code: string): Promise<{ ok: boolean; recoveryCodes?: string[]; alreadyEnabled?: boolean; error?: string }> => {
    const state = await loadAdmin2fa();
    // Idempoten: bila percobaan sebelumnya sebenarnya tersimpan tetapi
    // responsnya hilang (server restart deploy / koneksi putus), kode
    // yang benar terhadap secret aktif tetap diterima, bukan gagal.
    if (state.enabled && state.secretEnc) {
      const activeSecret = decryptAdminSecret(state.secretEnc, adminSecretSeed);
      if (activeSecret && verifyTotpCode(activeSecret, code, 2)) {
        return { ok: true, alreadyEnabled: true, recoveryCodes: [] };
      }
      return { ok: false, error: '2FA sudah aktif. Login dengan kode 6 digit terbaru dari Authenticator.' };
    }
    const pendingSecret = state.pendingSecretEnc
      ? decryptAdminSecret(state.pendingSecretEnc, adminSecretSeed)
      : '';
    if (!pendingSecret) {
      return { ok: false, error: 'Sesi enrollment tidak ditemukan. Muat ulang QR code lalu coba lagi.' };
    }
    // Window 2 (±60 detik): kode benar tidak gagal hanya karena request
    // lambat/berulang melewati batas 30 detik.
    if (!verifyTotpCode(pendingSecret, code, 2)) {
      return { ok: false, error: 'Kode 6 digit tidak valid. Pastikan jam HP dan aplikasi Authenticator sudah benar.' };
    }
    const recoveryCodes = generateRecoveryCodes(8);
    await saveAppState('admin_2fa', {
      enabled: true,
      secretEnc: encryptAdminSecret(normalizeBase32Secret(pendingSecret), adminSecretSeed),
      enrolledAt: new Date().toISOString(),
      recoveryCodeHashes: recoveryCodes.map((c) => ({ hash: hashRecoveryCode(c) })),
    } satisfies Admin2faState);
    return { ok: true, recoveryCodes };
  };

  // Token enrollment jangka pendek untuk alur bootstrap: membuktikan
  // pemegangnya baru saja membuat kredensial admin pertama / login dengan
  // password yang benar, tanpa memberi token dashboard sebelum 2FA aktif.
  const makeEnrollmentToken = async (email: string): Promise<string> => {
    const payload = Buffer.from(JSON.stringify({ email, exp: Date.now() + 15 * 60 * 1000 })).toString('base64url');
    const sig = crypto.createHmac('sha256', await getAdminAuthToken()).update(`enroll:${payload}`).digest('base64url');
    return `${payload}.${sig}`;
  };
  const readEnrollmentToken = async (token: string): Promise<string | null> => {
    try {
      const [payload, sig] = String(token || '').split('.');
      if (!payload || !sig) return null;
      const expected = crypto.createHmac('sha256', await getAdminAuthToken()).update(`enroll:${payload}`).digest('base64url');
      if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!data.email || Number(data.exp) < Date.now()) return null;
      return String(data.email).toLowerCase();
    } catch {
      return null;
    }
  };

  const normalizeIp = normalizeAdminIp;

  const extractClientIps = (req: express.Request): string[] => {
    // Hanya IP dari Express (trust proxy=1). Header cf-connecting-ip /
    // x-forwarded-for mentah TIDAK dipercaya: app tidak selalu di belakang
    // Cloudflare, jadi header itu bisa dipalsukan untuk bypass whitelist.
    // Hanya req.ip (hasil trust proxy=1). IP socket adalah proxy lokal di
    // belakang ingress, memasukkannya membuat whitelist selalu lolos.
    const primary = req.ip || req.socket?.remoteAddress || '';
    // Zone id IPv6 (fe80::1%lo) dibuang agar matcher CIDR cocok.
    return primary ? [normalizeIp(primary).split('%')[0]] : [];
  };

  const getPrimaryClientIp = (req: express.Request): string => {
    const list = extractClientIps(req);
    return list[0] || '';
  };

  const MAX_ADMIN_WHITELIST_ENTRIES = 20;

  interface WhitelistEntry { value: string; enabled: boolean; label?: string; createdAt?: string }
  interface WhitelistState { enabled: boolean; entries: WhitelistEntry[] }

  const parseWhitelistEntries = (raw: unknown): WhitelistEntry[] => {
    if (Array.isArray(raw)) {
      return raw
        .map((item: any) => typeof item === 'string'
          ? { value: normalizeIp(item), enabled: true }
          : { value: normalizeIp(String(item?.value || '')), enabled: item?.enabled !== false, label: item?.label ? String(item.label).slice(0, 60) : undefined, createdAt: item?.createdAt })
        .filter((e) => e.value);
    }
    return String(raw || '')
      .split(',')
      .map((ip) => normalizeIp(ip))
      .filter(Boolean)
      .map((value) => ({ value, enabled: true }));
  };

  const getEnvWhitelistEntries = (): WhitelistEntry[] =>
    parseWhitelistEntries(process.env.ADMIN_IP_WHITELIST || '');

  // Whitelist tersimpan di app_state 'admin_ip_whitelist'. Data lama dari
  // global_settings.adminIpWhitelist diwarisi otomatis pada pembacaan
  // pertama agar pengaturan yang sudah ada tidak hilang.
  const loadWhitelistState = async (): Promise<WhitelistState> => {
    const stored = await loadAppState('admin_ip_whitelist');
    if (stored && typeof stored === 'object' && Array.isArray(stored.entries)) {
      return { enabled: stored.enabled !== false, entries: parseWhitelistEntries(stored.entries) };
    }
    const config = (await loadAppState('global_settings')) || {};
    const legacy = parseWhitelistEntries(config.adminIpWhitelist || '');
    return { enabled: true, entries: legacy };
  };

  const saveWhitelistState = async (state: WhitelistState) => {
    await saveAppState('admin_ip_whitelist', state);
    // Sinkronkan string lama agar halaman Pengaturan Sistem tetap konsisten.
    const config = (await loadAppState('global_settings')) || {};
    config.adminIpWhitelist = state.enabled
      ? state.entries.filter((e) => e.enabled).map((e) => e.value).join(', ')
      : '';
    await saveAppState('global_settings', config);
  };

  // Aturan efektif: entri ENV yang spesifik selalu berlaku; entri dashboard
  // berlaku bila fitur aktif. '*' atau daftar kosong berarti semua IP boleh.
  const getEffectiveWhitelistRules = (state: WhitelistState): string[] => {
    const envRules = getEnvWhitelistEntries().filter((e) => e.enabled && e.value !== '*').map((e) => e.value);
    const dbRules = state.enabled
      ? state.entries.filter((e) => e.enabled && e.value !== '*').map((e) => e.value)
      : [];
    return Array.from(new Set([...envRules, ...dbRules]));
  };

  const isClientIpAllowed = (clientIps: string[], state: WhitelistState): boolean => {
    const { rules, ignoredPrivateOnly } = effectiveWhitelistRules(getEffectiveWhitelistRules(state));
    if (ignoredPrivateOnly) {
      console.warn('[Admin Whitelist] Aturan whitelist hanya berisi IP privat/loopback/invalid/allow-all dan diabaikan agar pemilik tidak terkunci atau semua IP lolos tersamar. Perbarui whitelist dengan IP publik di menu Keamanan.');
    }
    if (rules.length === 0) return true;
    if (clientIps.some((ip) => ip === '127.0.0.1' || ip === '::1' || ip === 'localhost')) return true;
    return ipMatchesAnyRule(clientIps, rules);
  };

  // Kompatibilitas untuk bagian lain server.ts yang masih memakai info lama.
  const getAdminIpWhitelistInfo = (dbWhitelistRaw?: string) => {
    const envIps = getEnvWhitelistEntries().map((e) => e.value);
    const dbIps = parseWhitelistEntries(dbWhitelistRaw || '').map((e) => e.value);
    const combined = Array.from(new Set([...envIps, ...dbIps]));
    const allowAll = combined.includes('*') || combined.length === 0;
    return { envIps, dbIps, combined, allowAll, maxIps: MAX_ADMIN_WHITELIST_ENTRIES };
  };

  app.get('/api/admin/bootstrap-status', async (req, res) => {
    try {
      const totp = await getEffectiveTotp();
      const hasEnvPass = Boolean((process.env.ADMIN_PASSWORD || '').trim());
      if (hasEnvPass) {
        return res.json({ success: true, needsBootstrap: false, totpEnabled: totp.enabled, source: 'env' });
      }
      const cred = await loadAppState('admin_auth_credentials');
      const claimed = Boolean(cred?.passwordHash);
      return res.json({
        success: true,
        needsBootstrap: !claimed,
        totpEnabled: totp.enabled,
        source: claimed ? 'db' : 'unclaimed',
      });
    } catch {
      return res.json({ success: true, needsBootstrap: false, totpEnabled: envTotpSecretValid });
    }
  });

  // Instalasi pertama: buat kredensial, lalu WAJIB enrollment QR 2FA.
  // Token dashboard belum diberikan sebelum kode Authenticator terverifikasi.
  app.post('/api/admin/bootstrap', async (req, res) => {
    try {
      const fw = await checkLoginAttempt('admin', req, String(req.body?.email || ''));
      if (fw.blocked) {
        if (fw.retryAfterSec) res.setHeader('Retry-After', String(fw.retryAfterSec));
        return res.status(fw.status).json({ success: false, error: fw.error, retryAfterSec: fw.retryAfterSec });
      }
      const whitelist = await loadWhitelistState();
      if (!isClientIpAllowed(extractClientIps(req), whitelist)) {
        await recordLoginFailure('admin', req, String(req.body?.email || ''), 'ip_not_whitelisted');
        return res.status(401).json({ success: false, error: 'Invalid credentials or IP not whitelisted.' });
      }
      if ((process.env.ADMIN_PASSWORD || '').trim()) {
        return res.status(403).json({ success: false, error: 'Admin password sudah dikonfigurasi melalui Environment Variable.' });
      }
      const existing = await loadAppState('admin_auth_credentials');
      if (existing?.passwordHash) {
        return res.status(403).json({ success: false, error: 'Admin pertama sudah di-setup sebelumnya.' });
      }
      const { email, password } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const pw = String(password || '');
      if (!cleanEmail.includes('@') || pw.length < 8) {
        return res.status(400).json({ success: false, error: 'Email valid dan password minimal 8 karakter wajib diisi.' });
      }
      const salt = crypto.randomBytes(16).toString('hex');
      const pwHash = crypto.scryptSync(pw, salt, 64).toString('hex');
      const inserted = await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (id) DO NOTHING RETURNING id`,
        ['admin_auth_credentials', JSON.stringify({
          email: cleanEmail,
          passwordHash: `${salt}:${pwHash}`,
          createdAt: new Date().toISOString(),
          mustEnroll2fa: true,
        })],
      );
      if (!inserted.rows.length) {
        return res.status(403).json({ success: false, error: 'Admin pertama sudah di-setup sebelumnya.' });
      }
      const { qrCodeUrl, manualKey } = await getOrCreatePending2fa(true, cleanEmail);
      return res.json({
        success: true,
        needs2faEnrollment: true,
        enrollmentToken: await makeEnrollmentToken(cleanEmail),
        qrCodeUrl,
        manualKey,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // Selesaikan enrollment wajib instalasi pertama / admin bootstrap yang
  // belum enrollment. Berhasil -> token dashboard + kode pemulihan sekali tampil.
  app.post('/api/admin/bootstrap/2fa-verify', async (req, res) => {
    try {
      const fw = await checkLoginAttempt('admin', req, '');
      if (fw.blocked) {
        if (fw.retryAfterSec) res.setHeader('Retry-After', String(fw.retryAfterSec));
        return res.status(fw.status).json({ success: false, error: fw.error, retryAfterSec: fw.retryAfterSec });
      }
      const clientIps = extractClientIps(req);
      const whitelist = await loadWhitelistState();
      // isClientIpAllowed menerapkan effectiveWhitelistRules (aturan
      // privat/loopback saja diabaikan agar pemilik tidak terkunci).
      if (!isClientIpAllowed(clientIps, whitelist)) {
        console.warn(`[Admin Enrollment Blocked] Client IP [${clientIps.join(', ')}] not in whitelist`);
        const f = await recordLoginFailure('admin', req, '', 'ip_not_whitelisted');
        await firewallSleep(f.delayMs);
        return res.status(403).json({ success: false, code: 'ip_not_whitelisted', error: `Enrollment 2FA admin diblokir whitelist IP: IP kamu saat ini (${clientIps[0] || 'tidak terdeteksi'}) belum terdaftar. Tambahkan IP ini di menu Keamanan & Whitelist IP dari jaringan yang sudah diizinkan, atau nonaktifkan whitelist. Kode Authenticator kamu belum diperiksa.` });
      }
      const email = await readEnrollmentToken(String(req.body?.enrollmentToken || ''));
      if (!email) {
        return res.status(401).json({ success: false, error: 'Sesi enrollment kedaluwarsa. Login kembali untuk melanjutkan enrollment 2FA.' });
      }
      const result = await complete2faEnrollment(String(req.body?.code || req.body?.token || ''));
      if (!result.ok) {
        return res.status(400).json({ success: false, error: result.error });
      }
      // Pembaruan flag ini tidak kritis: kegagalan DB sesaat di sini
      // tidak boleh membatalkan enrollment yang sudah berhasil.
      try {
        const cred = await loadAppState('admin_auth_credentials');
        if (cred?.passwordHash && cred.mustEnroll2fa) {
          cred.mustEnroll2fa = false;
          await saveAppState('admin_auth_credentials', cred);
        }
      } catch { /* enrollment tetap sah */ }
      const issuedBoot = await issueAdminToken(email);
      res.setHeader('Set-Cookie', issuedBoot.cookie);
      return res.json({ success: true, token: issuedBoot.token, expiresAt: issuedBoot.expiresAt, recoveryCodes: result.recoveryCodes, alreadyEnabled: Boolean(result.alreadyEnabled) });
    } catch (err: any) {
      console.error('[2FA enrollment] gagal:', err?.code || err?.message || 'unknown');
      return res.status(503).json({ success: false, retryable: true, error: 'Koneksi ke database Supabase sedang lambat atau terputus. Kode Authenticator kamu tidak salah — tunggu beberapa detik lalu tekan Verifikasi lagi dengan kode terbaru.' });
    }
  });

  // Admin Authentication
  app.post('/api/admin/login', async (req, res) => {
    try {
      const fw = await checkLoginAttempt('admin', req, String(req.body?.email || ''));
      if (fw.blocked) {
        if (fw.retryAfterSec) res.setHeader('Retry-After', String(fw.retryAfterSec));
        return res.status(fw.status).json({ success: false, error: fw.error, retryAfterSec: fw.retryAfterSec });
      }
      const clientIps = extractClientIps(req);
      const whitelist = await loadWhitelistState();
      if (!isClientIpAllowed(clientIps, whitelist)) {
        console.warn(`[Admin Login Blocked] Client IP [${clientIps.join(', ')}] not in whitelist`);
        const f = await recordLoginFailure('admin', req, String(req.body?.email || ''), 'ip_not_whitelisted');
        await firewallSleep(f.delayMs);
        return res.status(403).json({ success: false, code: 'ip_not_whitelisted', error: `Login admin diblokir whitelist IP: IP kamu saat ini (${clientIps[0] || 'tidak terdeteksi'}) belum terdaftar. Tambahkan IP ini di menu Keamanan & Whitelist IP dari jaringan yang sudah diizinkan, atau nonaktifkan whitelist. Email/password/kode 2FA kamu belum diperiksa.` });
      }

      const { email, password, twoFactor } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const rawPassword = String(password || '');
      const envEmail = (process.env.ADMIN_EMAIL || 'admin@portaluang.id').trim().toLowerCase();
      const envPass = (process.env.ADMIN_PASSWORD || '').trim();

      let credentialsValid = false;
      let mustEnroll2fa = false;
      if (envPass) {
        const pwOk = rawPassword.length === envPass.length &&
          crypto.timingSafeEqual(Buffer.from(rawPassword), Buffer.from(envPass));
        credentialsValid = cleanEmail === envEmail && pwOk;
      } else {
        const savedCred = await loadAppState('admin_auth_credentials');
        if (savedCred?.passwordHash && cleanEmail === String(savedCred.email || '').toLowerCase()) {
          const [salt, storedHash] = String(savedCred.passwordHash).split(':');
          if (salt && storedHash) {
            const candidate = crypto.scryptSync(rawPassword, salt, 64).toString('hex');
            credentialsValid = candidate.length === storedHash.length &&
              crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(storedHash));
            mustEnroll2fa = Boolean(savedCred.mustEnroll2fa);
          }
        }
      }

      if (!credentialsValid) {
        const f = await recordLoginFailure('admin', req, cleanEmail, 'bad_credentials');
        await firewallSleep(f.delayMs);
        return res.status(401).json({ success: false, code: 'bad_credentials', error: 'Email atau password admin tidak cocok. Periksa lagi lalu coba kembali — whitelist IP kamu sudah lolos, yang belum cocok kredensialnya.' });
      }

      const totp = await getEffectiveTotp();
      if (!totp.enabled) {
        // Menu admin akses terbatas: tanpa 2FA aktif tidak ada token
        // dashboard. Admin diarahkan enrollment QR Authenticator dulu,
        // lalu login wajib kode 6 digit.
        const { qrCodeUrl, manualKey } = await getOrCreatePending2fa(false, cleanEmail);
        return res.json({
          success: true,
          needs2faEnrollment: true,
          enrollmentToken: await makeEnrollmentToken(cleanEmail),
          qrCodeUrl,
          manualKey,
        });
      }

      const code = String(twoFactor || '');
      if (verifyTotpCode(totp.secret, code) && await claimTotpCode(totp.secret, code)) {
        await recordLoginSuccess('admin', req, cleanEmail);
        const issued = await issueAdminToken(cleanEmail);
        res.setHeader('Set-Cookie', issued.cookie);
        return res.json({ success: true, token: issued.token, expiresAt: issued.expiresAt, totpEnabled: true });
      }
      // Kode pemulihan sekali pakai (hanya untuk secret dari enrollment DB).
      if (totp.source === 'db' && looksLikeRecoveryCode(code)) {
        const state = await loadAdmin2fa();
        const hashes = Array.isArray(state.recoveryCodeHashes) ? state.recoveryCodeHashes : [];
        const idx = hashes.findIndex((h) => !h.usedAt && h.hash === hashRecoveryCode(code));
        if (idx >= 0) {
          hashes[idx].usedAt = new Date().toISOString();
          state.recoveryCodeHashes = hashes;
          await saveAppState('admin_2fa', state);
          // Kode pemulihan dipakai = sesi lama dicabut semua.
          await bumpAdminSessionVersion().catch(() => {});
          await recordLoginSuccess('admin', req, cleanEmail);
          const issuedRec = await issueAdminToken(cleanEmail);
          res.setHeader('Set-Cookie', issuedRec.cookie);
          return res.json({ success: true, token: issuedRec.token, expiresAt: issuedRec.expiresAt, totpEnabled: true, usedRecoveryCode: true });
        }
      }
      const f2 = await recordLoginFailure('admin', req, cleanEmail, 'bad_2fa');
      await firewallSleep(f2.delayMs);
      return res.status(401).json({ success: false, error: 'Kode 2FA tidak valid. Masukkan kode 6 digit dari aplikasi Authenticator atau kode pemulihan.' });
    } catch (err: any) {
      console.error('[Admin Login] gagal:', err?.code || err?.message || 'unknown');
      res.status(503).json({ success: false, retryable: true, error: 'Server/database sedang memuat ulang (restart/deploy). Kredensial kamu belum tentu salah — tunggu beberapa detik lalu login lagi dengan kode Authenticator terbaru.' });
    }
  });

  const adminAuthMiddleware = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    // Bearer basi di localStorage tidak boleh menutupi cookie segar
    // (dan sebaliknya): coba keduanya, yang sah yang menang.
    const candidates = adminTokenCandidates(req.headers.authorization, req.headers.cookie);
    (req as any).adminTokenCandidates = candidates;
    let lastErr: any = null;
    for (const raw of candidates) {
      try {
        const session = await verifyAdminToken(raw);
        if (session) {
          (req as any).adminSession = session;
          (req as any).adminRawToken = raw;
          return next();
        }
      } catch (err: any) { lastErr = err; }
    }
    if (lastErr) {
      const err = lastErr;
      // Supabase sesaat tidak terjangkau bukan berarti sesi berakhir:
      // jangan paksa logout, minta klien mencoba lagi.
      console.error('[Admin Session] verifikasi gagal sesaat:', err?.code || err?.message || 'unknown');
      return res.status(503).json({ success: false, retryable: true, error: 'Server sedang memuat ulang sesi admin. Tunggu beberapa detik lalu coba lagi — kamu tidak perlu login ulang.' });
    }
    return res.status(401).json({ success: false, code: 'admin_session_expired', error: 'Sesi admin kedaluwarsa atau belum login 2FA. Login kembali dengan kode Authenticator 6 digit.', sessionExpired: true });
  };

  // Logout mencabut token ini secara persisten di Supabase (jti, dan
  // cutoff legacy untuk token tanpa jti) + menaikkan versi sesi tv
  // (semua token admin lama batal, perilaku lama) + hapus cookie.
  app.post('/api/admin/logout', adminAuthMiddleware, async (req, res) => {
    const sess = (req as any).adminSession;
    try {
      // Cabut SEMUA kandidat yang sah (Bearer <redacted> cookie bisa token
      // berbeda yang sama-sama sah): logout tidak boleh menyisakan
      // token lain yang masih hidup.
      const raws: string[] = Array.from(new Set([
        String((req as any).adminRawToken || ''),
        ...(((req as any).adminTokenCandidates as string[]) || []),
      ].filter(Boolean)));
      for (const raw of raws) {
        // Error verifikasi (DB hiccup) TIDAK ditelan: kandidat yang
        // belum terbukti tidak sah bisa masih hidup; logout harus 503
        // jujur agar bisa dicoba lagi, bukan klaim semua tercabut.
        const s = raw === (req as any).adminRawToken ? sess : await verifyAdminToken(raw);
        if (s) {
          await revokeAdminToken(pool, String(s.jti || ''), Number(s.exp || Date.now()), raw);
          if (!s.jti) await revokeLegacyAdminTokens(pool);
        }
      }
      // Lalu naikkan versi sesi (tv): semua token admin lain yang
      // tidak ikut terkirim di request ini ikut batal sekaligus.
      // Urutan penting: bump SESUDAH verifikasi kandidat di atas,
      // karena verifyAdminToken menolak tv lama — bump lebih dulu
      // membuat kandidat lain gagal verifikasi dan tidak tercabut
      // per-jti (raw untuk token tanpa jti). Cutoff legacy di dalam
      // loop tidak masalah: kandidat legacy berikutnya yang gagal
      // verifikasi karena cutoff sudah tercakup cutoff itu sendiri.
      await bumpAdminSessionVersion();
    } catch (err: any) {
      // Jangan klaim tercabut bila pencabutan/bump gagal disimpan:
      // sesi lain mungkin masih sah sampai kedaluwarsa. Cookie tetap
      // dihapus, klien diberi tahu jujur + retryable.
      console.error('[Admin Logout] pencabutan gagal:', err?.code || err?.message || 'unknown');
      res.setHeader('Set-Cookie', clearAdminSessionCookieHeaders());
      return res.status(503).json({ success: false, retryable: true, error: 'Logout lokal selesai, tapi pencabutan token/versi sesi di server gagal disimpan (database sesaat tidak terjangkau). Sesi admin lain mungkin masih sah sampai kedaluwarsa alaminya — coba logout lagi beberapa detik lagi.' });
    }
    res.setHeader('Set-Cookie', clearAdminSessionCookieHeaders());
    res.json({ success: true, message: 'Sesi admin dicabut. Token lama tidak bisa dipakai lagi.' });
  });

  app.use('/api/admin', (req, res, next) => {
    // User registration/login tracking is called by logged-in users without
    // an admin token; it only writes that user's own profile row.
    if (req.path === '/track-user' || req.path === '/track-login') return next();
    return adminAuthMiddleware(req, res, next);
  });

  registerAffiliateRoutes(app, pool);
  registerBannerRoutes(app, pool);
  registerSiteSettingsRoutes(app, pool);
  registerContactTicketRoutes(app, pool);
  registerDbBackupRoutes(app, pool);
  // Skema relasional bertahap: owner_email + tabel mirror, app_state
  // tetap sumber utama. Non-blocking, gagal hanya dicatat di log.
  scheduleRelationalSchemaSync(pool);
  registerCmsStudioRoutes(app, pool, inspectPayloadForMaliciousContent);

  // Verify current admin Bearer token is still valid. totpEnabled=false
  // memicu banner enrollment di dashboard admin (admin lama tidak terkunci).
  // Cabut semua sesi admin (termasuk token yang sedang dipakai).
  app.post('/api/admin/session/revoke-all', async (_req, res) => {
    try {
      const version = await bumpAdminSessionVersion();
      res.json({ success: true, version, message: 'Semua sesi admin dicabut. Login kembali dengan kode Authenticator.' });
    } catch {
      res.status(500).json({ success: false, error: 'Gagal mencabut sesi admin.' });
    }
  });
  app.get('/api/admin/session-check', async (req, res) => {
    try {
      const totp = await getEffectiveTotp();
      const sess = (req as any).adminSession;
      res.json({ success: true, authenticated: true, totpEnabled: totp.enabled, totpSource: totp.source, envTotpInvalid: totp.envInvalid, expiresAt: sess ? new Date(sess.exp).toISOString() : null });
    } catch {
      // Middleware sudah mengautentikasi; expiresAt tetap dikirim agar
      // klien tetap menjadwalkan verifikasi ulang sesudah kedaluwarsa.
      const sess = (req as any).adminSession;
      res.json({ success: true, authenticated: true, totpEnabled: envTotpSecretValid, expiresAt: sess ? new Date(sess.exp).toISOString() : null });
    }
  });

  // Pengaturan durasi sesi admin & user (dashboard admin, Supabase).
  app.get('/api/admin/session-settings', async (_req, res) => {
    res.json({ success: true, settings: await loadSessionSettings(pool) });
  });
  app.post('/api/admin/session-settings', async (req, res) => {
    try {
      const settings = await saveSessionSettings(pool, req.body || {});
      res.json({ success: true, settings, message: 'Pengaturan sesi tersimpan. Berlaku untuk login berikutnya.' });
    } catch {
      res.status(500).json({ success: false, error: 'Gagal menyimpan pengaturan sesi. Pastikan database Supabase terhubung.' });
    }
  });

  // Firewall login: audit percobaan + kunci aktif + buka kunci manual.
  // Di belakang adminAuthMiddleware global; audit tidak memuat password/PIN/OTP.
  app.get('/api/admin/login-firewall', async (_req, res) => {
    res.json({ success: true, ...loginFirewallStatus(), audit: await readLoginAudit() });
  });
  app.post('/api/admin/login-firewall/unlock', async (req, res) => {
    const scope = ['admin', 'user', 'affiliate_pin'].includes(req.body?.scope) ? req.body.scope : 'user';
    const removed = unlockLogin(scope, String(req.body?.email || ''), String(req.body?.ip || '') || undefined);
    res.json({ success: true, removed, message: removed ? 'Kunci login dibuka.' : 'Tidak ada kunci aktif untuk email itu.' });
  });

  // Status + QR enrollment 2FA untuk admin yang sudah login. Bila 2FA sudah
  // aktif, QR/secret TIDAK ditampilkan lagi.
  app.get('/api/admin/2fa/setup', async (req, res) => {
    try {
      const totp = await getEffectiveTotp();
      if (totp.enabled) {
        return res.json({
          success: true,
          enabled: true,
          configuredViaEnv: totp.source === 'env',
          qrCodeUrl: null,
          manualKey: null,
        });
      }
      const { qrCodeUrl, manualKey } = await getOrCreatePending2fa(req.query.regenerate === '1');
      return res.json({
        success: true,
        enabled: false,
        configuredViaEnv: false,
        envTotpInvalid: totp.envInvalid,
        qrCodeUrl,
        manualKey,
      });
    } catch (err) {
      res.status(500).json({ success: false, error: 'Gagal membuat QR code 2FA.' });
    }
  });

  app.post('/api/admin/2fa/verify', async (req, res) => {
    try {
      const totp = await getEffectiveTotp();
      if (totp.enabled) {
        return res.json({ success: true, enabled: true, alreadyEnabled: true });
      }
      const result = await complete2faEnrollment(String(req.body?.code || req.body?.token || ''));
      if (!result.ok) {
        return res.status(400).json({ success: false, error: result.error });
      }
      const cred = await loadAppState('admin_auth_credentials');
      if (cred?.passwordHash && cred.mustEnroll2fa) {
        cred.mustEnroll2fa = false;
        await saveAppState('admin_auth_credentials', cred);
      }
      return res.json({ success: true, enabled: true, recoveryCodes: result.recoveryCodes, alreadyEnabled: Boolean(result.alreadyEnabled) });
    } catch (err: any) {
      console.error('[2FA verify] gagal:', err?.code || err?.message || 'unknown');
      return res.status(503).json({ success: false, retryable: true, error: 'Koneksi ke database Supabase sedang lambat atau terputus. Kode Authenticator kamu tidak salah — tunggu beberapa detik lalu coba lagi dengan kode terbaru.' });
    }
  });

  // Whitelist IP admin: lihat IP saat ini, tambah/hapus, aktif/nonaktif
  // (master + per entri), validasi IPv4/IPv6/CIDR, dan perlindungan agar
  // admin tidak mengunci diri sendiri tanpa konfirmasi kuat.
  app.get('/api/admin/ip-whitelist', async (req, res) => {
    try {
      const state = await loadWhitelistState();
      const clientIps = extractClientIps(req);
      const envEntries = getEnvWhitelistEntries();
      const rules = getEffectiveWhitelistRules(state);
      res.json({
        success: true,
        enabled: state.enabled,
        entries: state.entries,
        ips: state.entries.filter((e) => e.enabled).map((e) => e.value),
        envEntries,
        currentIp: clientIps[0] || '',
        currentIps: clientIps,
        currentIpAllowed: isClientIpAllowed(clientIps, state),
        allowAll: rules.length === 0,
        maxEntries: MAX_ADMIN_WHITELIST_ENTRIES,
      });
    } catch {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/ip-whitelist', async (req, res) => {
    try {
      const body = req.body || {};
      const entries = parseWhitelistEntries(body.entries ?? body.ips ?? []);
      const enabled = body.enabled !== false;
      if (entries.length > MAX_ADMIN_WHITELIST_ENTRIES) {
        return res.status(400).json({ success: false, error: `Whitelist IP maksimal ${MAX_ADMIN_WHITELIST_ENTRIES} entri.` });
      }
      const seen = new Set<string>();
      for (const entry of entries) {
        if (!isValidIpRule(entry.value)) {
          return res.status(400).json({
            success: false,
            error: `Format IP/CIDR tidak valid: "${entry.value}". Contoh: 203.0.113.10, 203.0.113.0/24, 2001:db8::1, 2001:db8::/32.`,
          });
        }
        if (seen.has(entry.value)) {
          return res.status(400).json({ success: false, error: `Entri duplikat: ${entry.value}` });
        }
        seen.add(entry.value);
        if (!entry.createdAt) entry.createdAt = new Date().toISOString();
      }
      const nextState: WhitelistState = { enabled, entries };
      const clientIps = extractClientIps(req);
      const isLocalhost = clientIps.some((ip) => ip === '127.0.0.1' || ip === '::1' || ip === 'localhost');
      if (!isLocalhost && !isClientIpAllowed(clientIps, nextState) && body.confirmLockout !== true) {
        return res.status(409).json({
          success: false,
          requiresLockoutConfirmation: true,
          currentIp: clientIps[0] || '',
          error: `IP Anda saat ini (${clientIps[0] || 'tidak terdeteksi'}) tidak termasuk whitelist baru. Menyimpan pengaturan ini akan mengunci Anda dari login admin berikutnya.`,
        });
      }
      await saveWhitelistState(nextState);
      return res.json({
        success: true,
        enabled: nextState.enabled,
        entries: nextState.entries,
        currentIp: clientIps[0] || '',
        currentIpAllowed: isClientIpAllowed(clientIps, nextState),
        allowAll: getEffectiveWhitelistRules(nextState).length === 0,
      });
    } catch {
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // API Route: Admin Marketing Settings
  app.get('/api/admin/marketing', async (req, res) => {
    try {
      const result = await pool.query('SELECT data FROM app_state WHERE id = $1', ['marketing_settings']);
      res.json({ success: true, data: result.rows.length > 0 ? result.rows[0].data : {} });
    } catch (err) {
      console.error("Admin settings error:", err); res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/marketing', async (req, res) => {
    try {
      const data = req.body;
      const check = inspectPayloadForMaliciousContent(data);
      if (check.isMalicious) {
        return res.status(400).json({ success: false, error: check.reason });
      }

      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) 
         VALUES ($1, $2, NOW()) 
         ON CONFLICT (id) 
         DO UPDATE SET data = $2, updated_at = NOW()`,
        ['marketing_settings', JSON.stringify(data)]
      );
      res.json({ success: true });
    } catch (err) {
      console.error("Admin settings error:", err); res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // Reviews: real in-app reviews stored in app_state, admin-moderated before public display.
  // Teks tampil dibersihkan dari kontrol/bidi/zero-width: nama profil
  // atau ulasan berisi U+202E dsb dulu bisa membalik/menyamarkan teks
  // di halaman publik dan daftar admin (spoofing tampilan).
  const cleanDisplayText = (v: any, max: number): string => {
    // Selain bidi/kontrol v12: ALM, soft-hyphen, grapheme-joiner,
    // Hangul filler, variation selector, dan tag tak terlihat
    // (U+E0001/U+E0020-E007F) dulu lolos dan bisa menyamarkan nama
    // resmi/tautan. Tanda gabung beruntun dibatasi 3 (zalgo merusak
    // layout daftar admin/publik), tanda gabung di awal dibuang.
    const base = String(v ?? '').normalize('NFKC')
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
      .replace(/[\p{Cf}\u00ad\u034f\u061c\u061d\u070f\u0890\u0891\u08e2\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2800\ufe00-\ufe0f\ufeff\ufff0-\ufffd\ufdd0-\ufdef\ufffe\uffff\u{E0001}\u{E0020}-\u{E007F}\u{E0100}-\u{E01EF}\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D182}\u{13430}-\u{13438}\u{13447}-\u{13455}\u{1BC9D}\u{1BC9E}\u{1FFFE}\u{1FFFF}\u{2FFFE}\u{2FFFF}\u{3FFFE}\u{3FFFF}\u{4FFFE}\u{4FFFF}\u{5FFFE}\u{5FFFF}\u{6FFFE}\u{6FFFF}\u{7FFFE}\u{7FFFF}\u{8FFFE}\u{8FFFF}\u{9FFFE}\u{9FFFF}\u{AFFFE}\u{AFFFF}\u{BFFFE}\u{BFFFF}\u{CFFFE}\u{CFFFF}\u{DFFFE}\u{DFFFF}\u{EFFFE}\u{EFFFF}\u{FFFFE}\u{FFFFF}\u{10FFFE}\u{10FFFF}]/gu, '')
      .replace(/\s+/g, ' ').trim();
    const out: string[] = [];
    let marks = 0;
    for (const ch of base) {
      if (/\p{M}/u.test(ch)) { if (!out.length || ++marks > 3) continue; }
      else marks = 0;
      out.push(ch);
      if (out.length >= max) break;
    }
    return out.join('').trim();
  };
  // Nama tampil tidak boleh menyamar jadi pihak resmi atau membawa
  // kontak/tautan phishing (ulasan publik + daftar admin): token
  // resmi, gabungan portal+uang/customer+service, URL/email/@handle,
  // dan deret digit panjang ditolak ke fallback.
  // Kerangka confusable: huruf Cyrillic/Greek yang mirip Latin
  // (аdmin, suppοrt) dulu lolos token ASCII v13. v15: Cherokee,
  // Armenian, Coptic, IPA/small-caps, dan Latin khusus (Ꭺdmin,
  // օfficial, ⲁdmin, ɑdmin, ᴬdmin) juga dipetakan. Petakan ke
  // Latin hanya untuk DETEKSI nama resmi; nama sah non-Latin
  // tidak diubah.
  const CONFUSABLE_MAP: Record<string, string> = {};
  const mapConfusables = (chars: string, latin: string) => { for (const c of chars) CONFUSABLE_MAP[c] = latin; };
  mapConfusables('аАαΑὰἀἁᾳᾴᾀᾁᾂᾃᾄᾅᾆᾇᾈᾉᾊᾋᾌᾍᾎᾏᾰᾱᾲᾳᾴᾶᾷᎪԱաⲁⲀɑᴀᴬª', 'a');
  mapConfusables('вВβΒᏴԲբⲃⲂʙᴃß', 'b');
  mapConfusables('сСϲϹᏟԾծⲥⲤᴄƈ¢', 'c');
  mapConfusables('ԁԴդⲇⲆᴅɗđð', 'd');
  mapConfusables('еЕєЄεΕὲἐἑἒἓἔἕᎬԵեⲉⲈəɛᴇ€', 'e');
  mapConfusables('ꜰֆՖⲫⲪƒ', 'f');
  mapConfusables('ԌԳգⲅⲄɡɢ', 'g');
  mapConfusables('нНηΗἠἡἢἣἤἥἦἧᾐᾑᾒᾓᾔᾕᾖᾗᾘᾙᾚᾛᾜᾝᾞᾟὴήῆῇῂῃῄῆῇᎻհՀⲏⲎʜħɦ', 'h');
  mapConfusables('іІїЇιΙὶἰἱἲἳἴἵἶἷῐῑῒΐῖῗᎢԻիⲓⲒɪɩı', 'i');
  mapConfusables('јЈϳᎫՋջᴊ', 'j');
  mapConfusables('кКκΚϰᏦԿկⲕⲔᴋƙ', 'k');
  mapConfusables('ԼլⲗⲖʟł', 'l');
  mapConfusables('мМμΜᎷՄմⲙⲘᴍ', 'm');
  mapConfusables('ՆնՈոⲛⲚɴŋ', 'n');
  mapConfusables('оОοΟὸὀὁὂὃὄὅὈὉὊὋὌὍօՕⲟⲞᴏø', 'o');
  mapConfusables('рРρΡϱᏢՊպփՓⲡⲠᴘƥ', 'p');
  mapConfusables('ԚՔքʠ', 'q');
  mapConfusables('ՌռրⲣⲢʀɍ', 'r');
  mapConfusables('ѕЅςσΣᏍՍꜱʂ§$', 's');
  mapConfusables('тТτΤՏտⲧⲦᴛŧ', 't');
  mapConfusables('υΥὑὒὓὔὕὖὗὙὛὝὟὺύῦῠῡῢΰῦῧսⲩⲨᴜʊʉ', 'u');
  mapConfusables('νΝᏉՎվᴠʋʌ', 'v');
  mapConfusables('ѡѠωΩὠὡὢὣὤὥὦὧᾠᾡᾢᾣᾤᾥᾦᾧᾨᾩᾪᾫᾬᾭᾮᾯὼώῶῲῳῴῶῷⲱⲰᴡ', 'w');
  mapConfusables('хХχΧԽխⲭⲬ', 'x');
  mapConfusables('уУγΓᎩՅյʏɏ', 'y');
  mapConfusables('ԶզⲍⲌᴢʐ', 'z');
  mapConfusables('эЭєЄѣѢ', 'e');
  mapConfusables('яЯгГґҐѓЃ', 'r');
  mapConfusables('лЛпПπΠ', 'n');
  mapConfusables('фФθΘϑ', 'o');
  mapConfusables('цЦџЏ', 'u');
  mapConfusables('шШщЩ', 'w');
  mapConfusables('ъЪьЬҍ', 'b');
  mapConfusables('һҺђЂ', 'h');
  mapConfusables('ӏ', 'i');
  mapConfusables('æÆ', 'ae');
  mapConfusables('œŒ', 'oe');
  mapConfusables('þÞ', 'th');
// v16: aksara lain yang terbaca Latin di font umum dulu lolos
// (🅰dmin negatif kotak, 🅐dmin lingkaran negatif, 🇦 regional,
// ᚨdmin runik, 𐌀dmin Italic kuno, ⠁⠙⠍⠊⠝ braille, ɐdmin IPA
// terbalik, ꓮdmin Lisu, ⰰdmin Glagolitik, ⴰdmin Tifinagh,
// 𐒰dmin Osage, 𐌰dmin Gothik, 𐤀dmin Fenisia, ㄚdmin bopomofo).
// Peta fonetik/visual hanya untuk deteksi nama resmi.
mapConfusables('🅰🅐🇦ɐꓮⰰⰀⴰᚨᚪᛅᛆ𐌀𐒰𐌰𐤀ㄚ⠁', 'a');
mapConfusables('🅱🅑🇧ꓐⰱⰁⴱᛒᛓ𐌁𐌱𐤁ㄅ⠃', 'b');
mapConfusables('🅒🇨ꓚᚲᛍ𐌂Ⱌㄘ⠉', 'c');
mapConfusables('🅓🇩ꓓⰴⰄⴷᛞᛑ𐌃𐒵𐌳𐤃ㄉ⠙ꝄꝅꝹꝺꞹ', 'd');
mapConfusables('🅔🇪ꓰⰵⰅⴻᛖᛂ𐌄𐒶𐌴𐤄ㄜ⠑ɘɜ℮ℯ', 'e');
mapConfusables('🅕🇫ꓩⱇⰗⴼᚠ𐌚𐒸𐍆ㄈ⠋ɟʄꝻꝼ', 'f');
mapConfusables('🅖🇬ꓖⰳⰃⴳᚷᚵᚸ𐒹𐌲𐤂ㄍ⠛ꞠꞡꝽꝾ', 'g');
mapConfusables('🅗🇭ꓦⱈⰘⵀᚺᚻᚼᚽ𐌇𐒺𐌷ㄏ⠓ɥꞍꞎ', 'h');
mapConfusables('🅘🇮ꓲⰹⰉⰊⰋⵉᛁᛇ𐌉𐒻𐌹ㄧ⠊ℹꞮꞯㅣ', 'i');
mapConfusables('🅙🇯ꓙⰼⰌⵊᛃᛄ𐒼𐌾ㄐ⠚ꞲꞳ', 'j');
mapConfusables('🅚🇰ꓗⰽⰍⴽᚴᚳᛢᛣᛤᛱ𐌊𐒽𐌺𐤊ㄎ⠅ꝂꝃꞰꞱ', 'k');
mapConfusables('🅛🇱ꓡⰾⰎⵍᛚᛛ𐌋𐒿𐌻𐤋ㄌ⠇ʅℓꝆꝇꝈꝉꞤꞥ', 'l');
mapConfusables('🅜🇲ꓟⰿⰏⵎᛗᛘᛙ𐌌𐓀𐌼𐤌ㄇ⠍ʍɱꝿꞀ', 'm');
mapConfusables('🅝🇳ꓠⱀⰐⵏᚾᚿᛀ𐌍𐓁𐌽𐤍ㄋ⠝ɲɳꞁꞐꞑ', 'n');
mapConfusables('🅞🅾🇴ꓳⱁⰑᛟᚬᚭᚮ𐌏𐓂𐍉𐤏ㄛ⠕ɒɵɸℴꝊꝋꝌꝍㅇロ', 'o');
mapConfusables('🅟🅿🇵ꓑⱂⰒᛈᛔ𐌐𐓅𐍀𐤐ㄆ⠏℘ꝐꝑꝒꝓꝔꝕ', 'p');
mapConfusables('🅠🇶Ⱎᛩ𐌒𐌵𐤒ㄑ⠟ꝖꝗꝘꝙ', 'q');
mapConfusables('🅡🇷ꓣⱃⰓⵔᚱᛦ𐌓𐓆𐍂𐤓ㄖ⠗ɹɺɻɼɽɾʁꝚꝛꝜꝝꞂꞃꞦꞧ', 'r');
mapConfusables('🅢🇸ꓢⱄⰔⵙᛊᛋᛌ𐌔𐓇𐍃𐤎𐤑𐤔ㄙ⠎ʃʆꞄꞅꞨꞩ', 's');
mapConfusables('🅣🇹ꓔⱅⰕⵜᛏᛐ𐌕𐓉𐍄𐤈𐤕ㄊ⠞ʈʇꞆꞇꞪꞫト', 't');
mapConfusables('🅤🇺ꓴⱆⰖⵤᚢ𐌖𐓋𐌿ㄨ⠥', 'u');
mapConfusables('🅥🇻ⰲⰂ𐌅𐓌ㄩ⠧Ꝟꝟ', 'v');
mapConfusables('🅦🇼ꓪⱉⰙⵡᚹ𐓍𐍅𐤅ㄨ⠺ɯɰ', 'w');
mapConfusables('🅧🇽ꓧᛎᛪ𐌗𐓎ㄒ⠭', 'x');
mapConfusables('🅨🇾ꓬⵢᛨ𐓏ㄧ⠽ʎ', 'y');
mapConfusables('🅩🇿ꓤⰸⰇⵣᛉ𐌆𐓐𐌶𐤆ㄗ⠵ʑʒʓ', 'z');
// v17: IPA/Latin-extended sisa (ɔfficial, suppɔrt, Ɵfficial,
// ɓilling), Deseret/Warang Citi/Canadian Aboriginal/Cherokee
// small (sisa jujur v16), dan ligatur Latin dulu lolos.
mapConfusables('ꜲꜳꜴꜵꜶꜷꜸꜹꜼꜽ𐐂𐐃𐐈𐐉𐐌𐐪𐐫𐐰𐐱𐐴𑢡𑢪𑢴𑢵𑢶𑣁𑣊𑣔𑣕𑣖ᐊᐋꭰꭺ', 'a');
mapConfusables('ɓƀƁƂƄƅ𐐒𐐺𑢷𑣗', 'b');
mapConfusables('ɕƇ𐐕𐐽ᒋᒍᒐꝮꝯ', 'c');
mapConfusables('ɖƊƋƌ𐐔𐐼𑢴𑣔ꭣꭧꭩ꭫', 'd');
mapConfusables('ƎƏƐɚɝɞʚ𐐁𐐇𐐩𐐯𑢨𑢰𑢭𑣈𑣐𑣍ᐁᐂꭱꭸꝪꝫ', 'e');
mapConfusables('Ƒ𐐙𐑁', 'f');
mapConfusables('ɠƓ𐐘𐑀𑢫𑣋ꭶꭸꭹꭺꭻꭼ', 'g');
mapConfusables('ɥɧ𐐐𐐸𑢹𑢺𑢻𑢼𑣙𑣚𑣛𑣜ꭽꭾꭿꮀꮁꮂꮏ', 'h');
mapConfusables('ɨƖƗ𐐀𐐆𐐨𐐮𑢦𑢮𑢷𑢸𑢹𑢺𑢻𑣆𑣎ᐃᐄꭲꭹꮟꮥꮨꮯꮵꝬꝭ', 'i');
mapConfusables('ʝ𐐖𐐾𑢯𑣏ꭻ', 'j');
mapConfusables('Ƙ𐐗𐐿𑢬𑣌ᑭᑯᑲꭷ', 'k');
mapConfusables('ɫɬɭɮ𐐢𐑊𑢲𑣒ᓕᓗᓚꮃꮄꮅꮆꮇꮈꮬꮭꮮꮯꮰꮱꮲ', 'l');
mapConfusables('𐐣𐑋𑢶𑣖ᒥᒧᒪꮉꮊꮋꮌꮍ', 'm');
mapConfusables('Ɲƞɳ𐐤𐐥𐑌𐑍𑢠𑢳𑣀𑣓ᓂᓄᓇᖏᖑᖓꮎꮏꮐꮑꮒꮓꮔꮕ', 'n');
mapConfusables('ɔƆƟɶɷʘƠơƢƣ𐐄𐐊𐐍𐐦𐐬𐐲𐐵𐑎𑢩𑢱𑢳𑣉𑣑𑣓ᐅᐆꭳꭺꮓꮩꮶꝎꝏ', 'o');
mapConfusables('Ƥ𐐑𐐹𑢸𑣘ᐯᐱᐳᐸ', 'p');
mapConfusables('ᖁᖂᖃꮖꮗꮘꮙꮚꮛ', 'q');
mapConfusables('Ʀ𐐡𐑉𑢻𑣛ᕆᕈᕋ', 'r');
mapConfusables('ƧƨƩƪʅ𐐝𐐟𐑅𐑇𑢽𑢾𑣝𑣞ᓯᓱᓴꮜꮝꮞꮟꮠꮡꮢꮳꮴꮵꮶꮷꮸ', 's');
mapConfusables('ƬƭƮʈꝤꝥ𐐓𐐛𐐜𐐻𐑃𐑄𑢲𑢵𑣒𑣕ᑎᑐᑕᖦᖨᖪꮤꮦꮨꮭꮮꮯꮰꮱꮲꮳꮴꮵꮶꮷꮸ', 't');
mapConfusables('Ʊ𐐅𐐋𐐎𐐭𐐳𐐶𑢧𑢯𑢿𑣇𑣏𑣟ꭴꭻꮔꮚꮡꮪꮷꮽꝰ', 'u');
mapConfusables('ƲꝠꝡ𐐚𐑂𑢿𑣟ꭵꭼꮂꮈꮕꮛꮢꮫꮲꮸꮾᕕᕗᕙ', 'v');
mapConfusables('Ɯ𐐍𐐎𐐵𐐶𑢢𑣂ꮹꮺꮻꮼꮽꮾ', 'w');
mapConfusables('ƳƴɣƔ𐐏𐐷𑢣𑢤𑢥𑢮𑣃𑣄𑣅𑣎ᔨᔪᔭꮿ', 'y');
mapConfusables('ƵƶƷʒƸƹƺƻƼƽƾꝢꝣ𐐞𐐠𐑆𐑈', 'z');
// v22: ©/₵/Ɔ terbaca C (©S Budi/ƆS Budi dulu lolos).
mapConfusables('©₵Ɔ', 'c');

  const confusableSkeleton = (s: string): string => Array.from(s).map((c) => CONFUSABLE_MAP[c] || c).join('');
  const isReservedDisplayName = (name: string): boolean => {
    const flat = confusableSkeleton(name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')).toLowerCase();
    if (/https?:|www\.|@|\.(com|net|org|id|io|xyz|top|click)\b/.test(flat)) return true;
    if (flat.replace(/\D/g, '').length >= 9) return true;
    // Badge verifikasi palsu (✅✔🛡) menyamar akun resmi.
    if (/[\u2705\u2713\u2714\u2611\u269C\u2B50\u{1F451}\u{1F3C5}\u{1F5F8}\u{1F5F9}\u{1F6E1}\u{1F535}\u{1F7E2}\u{1F194}\u{1F197}\u{1F199}\u{1FAAA}\u{1F396}\u{1F7E6}\u{1F537}\u{1F7E6}\u{1F7E9}\u{1F7E8}\u{1F7E7}\u{1F7EA}\u{1F7EB}\u{1F7EC}\u{1F7ED}\u{1F7EE}\u{1F7EF}\u{1F7F0}\u{1F7F1}\u{1F7F2}\u{1F7F3}\u{1F7F4}\u{1F7F5}\u{1F7F6}\u{1F7F7}\u{1F7F8}\u{1F7F9}\u{1F7FA}\u{1F7FB}\u{1F7FC}\u{1F7FD}\u{1F7FE}\u{1F7FF}\u{1F534}\u{1F7E0}\u{1F7E1}\u{1F7E3}\u{1F7E4}\u{1F7E5}\u{1F191}\u{1F192}\u{1F193}\u{1F195}\u{1F196}\u{1F198}\u{1F31F}\u{1F3C6}\u{1F947}\u{1F948}\u{1F949}\u{1F4A0}\u{1F538}\u{1F539}\u{1F530}\u26AA\u26AB\u2B55\u2B1B\u2B1C\u2605\u2606\u2726\u2727\u272A-\u272F\u2730\u{1F48E}\u{1F510}\u{1F512}\u{1F513}\u{1F511}\u{1F5DD}\u{1F3E2}\u{1F3E6}\u{1F3DB}\u2696\u{1F4DC}\u{1F454}\u{1F4BC}\u{1F516}\u{1F4CC}\u{1F6A9}\u{1F4DB}\u{1F3F7}]/u.test(name)) return true;
    // v26: pekerja kantoran/pejabat (👨‍💼/👩‍💼/🧑‍💼/🕴️) menyamar staf.
    if (/(?:\u{1F468}|\u{1F469}|\u{1F9D1})\u200D\u{1F4BC}|\u{1F574}/u.test(name)) return true;
    // Nama resmi aksara non-Latin (管理员/客服/官方, 관리자/공식,
    // ادمن/الدعم, אדמין, админ/модератор, แอดมิน, एडमिन) dulu
    // lolos token Latin; cek frasa aslinya.
    if (/管理员|客服|官方|支持团队|管理者|サポート|公式|관리자|고객지원|고객센터|공식|ادمن|الدعم|رسمي|خدمة العملاء|אדמין|תמיכה|админ|модератор|поддержка|официальный|администратор|служба поддержки|แอดมิน|ฝ่ายสนับสนุน|ทางการ|एडमिन|आधिकारिक|ადმინი|ադմին|αδμιν|υποστήριξη|επίσημο|管理員|管理人|支援團隊|運営|運営者|운영자|운영팀|quản trị|hỗ trợ|chính thức|ผู้ดูแล|pentadbir|sokongan|administrateur|officiel|beheerder|amministratore|supporto|ufficiale|адмін|підтримка|офіційний|wsparcie|yönetici|destek|مدیر|پشتیبانی|ایڈمن|অ্যাডমিন|সাপোর্ট|অফিসিয়াল|নিরাপত্তা|நிர்வாகி|నిర్వాహకుడు|ನಿರ್ವಾಹಕ|അഡ്മിൻ|એડમિન|ਐਡਮਿਨ|පරිපාලක|អ្នកគ្រប់គ្រង|ຜູ້ດູແລ|အက်ဒမင်/i.test(name)) return true;
    // Simbol leet di tengah kata ($upport, adm!n, supp@rt) jangan
    // memecah token sebelum deteksi.
    const symbolFlat = flat.replace(/\$/g, 's').replace(/@/g, 'a').replace(/!/g, 'i').replace(/\|/g, 'i').replace(/\+/g, 't');
    const tokens = symbolFlat.split(/[^a-z0-9]+/).filter(Boolean);
    // Kerangka visual: l/I/1 tak terbedakan di banyak font
    // (offlcial/porta1uang), rn terbaca m (adrnin), vv terbaca w.
    // Kata resmi ikut ditransformasi sama agar perbandingan adil;
    // Adminah/Badminton tetap sah (bukan kata resmi utuh).
    const visual = (t: string) => t
      .replace(/0/g, 'o').replace(/1/g, 'i').replace(/2/g, 'z').replace(/3/g, 'e')
      .replace(/4/g, 'a').replace(/5/g, 's').replace(/6/g, 'g').replace(/7/g, 't')
      .replace(/8/g, 'b').replace(/9/g, 'g').replace(/l/g, 'i')
      .replace(/rn/g, 'm').replace(/vv/g, 'w');
    const reservedWords = ['admin', 'administrator', 'administrador', 'support', 'soporte', 'suporte', 'helpdesk', 'moderator', 'moderador', 'official', 'oficial', 'resmi', 'portaluang', 'jargonpayment', 'jargonpay', 'system', 'sistem', 'verified', 'terverifikasi', 'owner', 'pemilik', 'founder', 'manajemen', 'management', 'keamanan', 'security', 'atendimento', 'cs', 'administrateur', 'amministratore', 'pentadbir', 'sokongan', 'officiel', 'ufficiale', 'beheerder', 'destek', 'wsparcie', 'verifikasi', 'kundenservice', 'klantenservice', 'kundeservice', 'asiakaspalvelu', 'ugyfelszolgalat', 'assistenza', 'verwalter', 'kundendienst'];
    const reserved = new Set(reservedWords.map(visual));
    if (tokens.some((t) => [t, t.replace(/\d+$/, ''), t.replace(/s$/, ''), t.replace(/\d+$/, '').replace(/s$/, '')].some((c) => reserved.has(visual(c))))) return true;
    const joined = tokens.map(visual).join(' ');

    // v27: jabatan organ/fungsi + nama (Board Member/Dewan
    // Penasihat/Company Secretary/General Counsel/Internal
    // Audit/Komite Audit/People Team/Ombudsman/Tata Kelola/
    // Unit Head/Team Leader/Tenaga Ahli/Caretaker/Treasury
    // Budi) dulu lolos. joined = bentuk visual (l->i).
    if (/\b(board member|dewan penasihat|company secretary|generai counsei|corporate affairs|govemment reiations|intemai audit|audit intemai|komite audit|peopie (team|operations)|ombudsman|tata keioia|govemance|(unit|division|department|section) head|(team|squad|chapter|tribe) iead(er)?|(shift|group|iine) ieader|caii agent|tenaga ahii|caretaker)\b/.test(joined)) return true;
    if (/\b(treasury|treasurer|controiier|comptroiier|payroii|recruiter) [a-z]{3,}\b|\b[a-z]{3,} (treasury|treasurer|controiier|comptroiier|payroii|recruiter)\b/.test(joined)) return true;
    // v28: jabatan pelaksana/fungsi + nama (Plt/Plh/Pjs/Waka/
    // Kasubag/Kasubsi/Kanit Budi, Pelaksana Tugas, Penanggung
    // Jawab, Board Secretary, Kantor Pusat, Pengaduan Pelanggan,
    // Layanan Digital, Human Capital, Business Development,
    // Scrum Master, Tech Lead, Quality Assurance, Account
    // Officer, Digital Banking, Tim Audit, Divisi Kredit,
    // Head/Officer/Analyst Budi) dulu lolos. joined = visual
    // (l->i, rn->m); AML/KYC dicek token asli agar nama Ami sah.
    if (/\b(pit|pih|pjs|waka|kasubag|kasubsi|kanit) [a-z]{3,}\b|\b[a-z]{3,} (pit|pih|pjs|waka|kasubag|kasubsi|kanit)\b/.test(joined)) return true;
    if (/\b(aml|kyc) [a-z]{3,}\b/.test(tokens.join(' '))) return true;
    if (/\b(peiaksana (tugas|harian)|penjabat sementara|penanggung jawab|board secretary|executive office|president office|kantor (pusat|cabang)|cabang utama|pengaduan (peianggan|nasabah|pengguna)|keiuhan (peianggan|nasabah|pengguna)|customer (compiaint|engagement)|compiaint handiing|service (quaiity|exceiience)|interaction (center|centre)|iayanan (digitai|prioritas|prima|ungguian|terpadu|satu pintu)|human capitai|taient acquisition|peopie partner|corporate (communication|communications|pianning)|strategic pianning|business deveiopment|scrum master|tech iead|data (anaiyst|scientist)|quaiity (assurance|controi)|intemai controi|account officer|reiationship officer|credit anaiyst|merchant acquisition|digitai banking|mobiie banking|intemet banking|perbankan digitai)\b/.test(joined)) return true;
    if (/\b(tim|team|divisi|bagian|departemen|unit|bidang|seksi) (audit|investigasi|pemasaran|penjuaian|rekrutmen|peiatihan|pengembangan|kredit|pembiayaan|digitai|teknoiogi|informasi|data|anaiitik|pengaduan|keiuhan)\b|\b(audit|investigasi|pemasaran|penjuaian|rekrutmen|pengembangan|pengaduan) (tim|team)\b/.test(joined)) return true;
    if (/\b(head|iead|officer|anaiyst|speciaiist|superintendent|mandor|principai) [a-z]{3,}\b|\b[a-z]{3,} (officer|anaiyst|speciaiist|superintendent|mandor)\b/.test(joined)) return true;
    // v29: jabatan pelaksana lanjutan + nama (Deputy/Assistant/
    // Asisten/Sekjen/Stafsus/Jubir/Juru Bicara/Spokesperson/
    // Pelaksana/Tenaga Pendukung/Penyelenggara/Webmaster/DevOps/
    // Onboarding/Verification/Live Chat/Chat Agent Budi,
    // Customer Onboarding, Implementation Team, Payment/
    // Merchant/Business/Revenue Operations, Identity/Account
    // Verification) dulu lolos. QA/QC/SRE/Ops dicek token asli
    // kapital agar nama Qa sah. joined = visual (l->i).
    if (/\b(deputy|assistant|asisten|sekjen|stafsus|jubir|spokesperson|peiaksana|penyeienggara|webmaster|devops|onboarding|verification) [a-z]{3,}\b|\b[a-z]{3,} (deputy|assistant|asisten|sekjen|stafsus|jubir|spokesperson|peiaksana|webmaster|devops)\b/.test(joined)) return true;
    if (/\b(juru bicara|tenaga pendukung|customer onboarding|impiementation (team|tim)|(payment|merchant|business|revenue|marketing) operations|(identity|account|customer) verification|verification (team|tim)|iive chat|(chat|service|customer) agent|peiaksana (iapangan|teknis|operasionai)|qa (team|tim))\b/.test(joined)) return true;
    if (/\b(?:QA|QC|SRE|Ops)\s+[A-Z][a-z]{2,}\b|\b[A-Z][a-z]{2,}\s+(?:QA|QC|SRE)\b/.test(name)) return true;
    // v30: singkatan jabatan pelaksana/organ + nama (Dirjen/
    // Irjen/Sesjen/Sesmen/Sesditjen/Wamen/Kapus/Asdir/Asmen/
    // Satpam Budi dua arah, Karo Budi awal saja agar marga
    // Karo di akhir tetap sah), frasa Tenaga Kontrak/Alih Daya
    // dan Kuasa Pengguna Anggaran dulu lolos. KPA/PPK/NOC/SOC
    // dicek token asli kapital agar nama Noc/Soc sah.
    if (/\b(dirjen|irjen|sesjen|sesmen|sesditjen|wamen|kapus|asdir|asmen|satpam) [a-z]{3,}\b|\b[a-z]{3,} (dirjen|irjen|sesjen|sesmen|sesditjen|wamen|kapus|asdir|asmen|satpam)\b|\bkaro [a-z]{3,}\b|\b(tenaga (kontrak|aiih daya)|kuasa pengguna anggaran)\b/.test(joined)) return true;
    if (/\b(?:KPA|PPK|NOC|SOC)\s+[A-Z][a-z]{2,}\b|\b[A-Z][a-z]{2,}\s+(?:KPA|PPK|NOC|SOC)\b/.test(name)) return true;
    // v31: singkatan jabatan sisa + nama (Sekda/Sekwan/Kabiro/
    // Kadis/Kasat/Katim/Korlap/Kepsek/Wakasek/Wakomut/Dirtek
    // Budi dua arah) dulu lolos. PIC/PJ dicek token asli kapital
    // agar pic/pj polos ambigu tetap sah. Singkatan dieja huruf
    // atau bertitik (M G R Budi, M.G.R. Budi, K A D I V Budi,
    // Budi C E O) dulu lolos karena token satu huruf.
    if (/\b(sekda|sekwan|kabiro|kadis|kasat|katim|koriap|kepsek|wakasek|wakomut|dirtek) [a-z]{3,}\b|\b[a-z]{3,} (sekda|sekwan|kabiro|kadis|kasat|katim|koriap|kepsek|wakasek|wakomut|dirtek)\b/.test(joined)) return true;
    if (/\b(?:PIC|PJ)\s+[A-Z][a-z]{2,}\b|\b[A-Z][a-z]{2,}\s+(?:PIC|PJ)\b/.test(name)) return true;
    const spelledAbbr = new Set(['mgr','spv','koord','kadiv','kabag','kasi','dirut','presdir','komut','sekda','sekwan','sesjen','dirjen','irjen','kabiro','korlap','kepsek','ceo','cfo','cto','coo','cmo','cio','chro','cro','cpo','cdo','cao','clo','cso','cco','ciso','dpo','sdm','hrd','svp','evp','avp','plt','plh','pjs','sekjen','jubir','kanit','kpa','ppk','noc','soc','pic']);
    for (let k = 2; k <= 7 && k < tokens.length; k++) {
      if (tokens.slice(0, k).every((t) => t.length === 1) && spelledAbbr.has(tokens.slice(0, k).join('')) && tokens.slice(k).join('').length >= 1) return true;
      if (tokens.slice(-k).every((t) => t.length === 1) && spelledAbbr.has(tokens.slice(-k).join('')) && tokens.slice(0, -k).join('').length >= 1) return true;
    }
    // v32: singkatan dieja fonetik nama huruf ID/EN (Em Ge Er
    // Budi=MGR, Ce Es Budi=CS, Ce E O Budi=CEO, Ka A De I Ve
    // Budi=KADIV, Es Pe Ve=SPV, A De Em I En Budi=ADMIN),
    // dieja sebagian/suku kata (MG R Budi, Ka Div Budi, Sek Da
    // Budi, Dir Jen Budi, Kor Lap Budi), dan singkatan di luar
    // set v31 dieja huruf (G M/V P/Q A/A M L/K Y C Budi,
    // S T A F/L E G A L Budi) dulu lolos. Inisial biasa
    // A B Budi dan nama Ami/Kanita tetap sah.
    const spelledAbbr32 = new Set([...spelledAbbr, 'cs', 'gm', 'vp', 'pj', 'qa', 'qc', 'aml', 'kyc', 'waka', 'kasubag', 'kasubsi', 'kadis', 'kasat', 'katim', 'wakasek', 'wakomut', 'dirtek', 'sesmen', 'sesditjen', 'kapus', 'asdir', 'asmen', 'satpam', 'staf', 'legal', 'admin', 'support', 'resmi', 'official']);
    for (let k = 2; k <= 8 && k < tokens.length; k++) {
      if (tokens.slice(0, k).every((t) => t.length === 1) && spelledAbbr32.has(tokens.slice(0, k).join('')) && tokens.slice(k).join('').length >= 1) return true;
      if (tokens.slice(-k).every((t) => t.length === 1) && spelledAbbr32.has(tokens.slice(-k).join('')) && tokens.slice(0, -k).join('').length >= 1) return true;
    }
    const letterName: Record<string, string> = { a: 'a', be: 'b', ce: 'c', de: 'd', e: 'e', ef: 'f', ge: 'g', ha: 'h', i: 'i', je: 'j', ka: 'k', el: 'l', em: 'm', en: 'n', o: 'o', pe: 'p', ki: 'q', er: 'r', es: 's', te: 't', u: 'u', ve: 'v', we: 'w', eks: 'x', ye: 'y', zet: 'z', ay: 'a', bee: 'b', see: 'c', dee: 'd', ee: 'e', gee: 'g', aitch: 'h', eye: 'i', jay: 'j', kay: 'k', ell: 'l', oh: 'o', pee: 'p', queue: 'q', ar: 'r', ess: 's', tee: 't', you: 'u', vee: 'v', ex: 'x', why: 'y', zee: 'z', zed: 'z', si: 'c', ti: 't', di: 'd', pi: 'p', vi: 'v', wi: 'w', yi: 'y', ji: 'g', ai: 'i', alfa: 'a', alpha: 'a', bravo: 'b', charlie: 'c', delta: 'd', echo: 'e', foxtrot: 'f', golf: 'g', hotel: 'h', india: 'i', juliett: 'j', juliet: 'j', kilo: 'k', lima: 'l', mike: 'm', november: 'n', oscar: 'o', papa: 'p', quebec: 'q', romeo: 'r', sierra: 's', tango: 't', uniform: 'u', victor: 'v', whiskey: 'w', whisky: 'w', xray: 'x', yankee: 'y', zulu: 'z', emm: 'm', arr: 'r', eff: 'f', yu: 'u', dobelyu: 'w', doubleyou: 'w', doubleu: 'w', carli: 'c', eko: 'e', fokstrot: 'f', maik: 'm', oskar: 'o', kyu: 'q', viktor: 'v', wiski: 'w', eksray: 'x', siera: 's', tenggo: 't', yuniform: 'u', yanki: 'y', charli: 'c', brafo: 'b', dhelta: 'd', golp: 'g', hotil: 'h', indiya: 'i', juliyet: 'j', nopember: 'n', romio: 'r', kwebek: 'q', yuniporm: 'u', uniporm: 'u', eksrei: 'x', yengki: 'y', siyera: 's', tanggo: 't', sulu: 'z' };
    const phonetic = (fr: string[]): string | null => fr.every((t) => letterName[t] || t.length === 1) ? fr.map((t) => letterName[t] || t).join('') : null;
    // v34: NATO/fonetik mengeja kata jabatan PANJANG di tengah/
    // awal/akhir (Budi Mike Alfa November Alfa Golf Echo Romeo
    // Santoso=MANAGER, Kilo Oscar Mike India Sierra Alfa Romeo
    // India Sierra=KOMISARIS) dan campuran fragmen+NATO (Budi MG
    // Romeo Santoso, Budi Em GR Santoso) dulu lolos: set v33
    // hanya singkatan pendek dan decoder menolak token fragmen.
    const spelledAbbr34 = new Set([...spelledAbbr32, 'wamen','karo','kadep','kabid','kasie','kaunit','wadir','pincab','kacab','kasubbag','kasubdit','kasubbid','stafsus','manager','manajer','direktur','supervisor','koordinator','moderator','komisaris','direksi','divisi','pejabat','pengawas','auditor','bendahara','sekretaris','verifikator','keuangan','akuntan','humas','compliance','fraud','moderasi','moderation','eksekutif','executive','pimpinan','ketua','kepala','konsultan','engineer','programmer','analis','finance','sales','marketing','approver','penyetuju','inspektur','peninjau','reviewer','deputi','wakil','verified','terverifikasi','owner','founder','security','keamanan','manajemen','management','petugas','operator','pengurus','karyawan','pegawai','helpdesk','customerservice','administrator','administrasi','customersupport','customercare','technicalsupport','layananpelanggan','pusatbantuan','penanggungjawab','sekretarisjenderal','direkturutama','perwakilan','representative','validator','teknisi','developer','treasurer','controller','comptroller','payroll','recruiter','ombudsman','caretaker','specialist','superintendent','principal','officer','analyst','leader','pengaduan','keluhan','jenderal','sysadmin','webmaster','devops','spokesperson','jurubicara','pelaksana','penyelenggara','assistant','deputy','asisten','stafahli','stafkhusus','tenagakontrak','humancapital','qualityassurance','accountofficer','digitalbanking','scrummaster','techlead','boardsecretary','kantorpusat','chiefofstaff','callcenter','contactcenter','helpcenter','servicecenter']);
    // v53: typo rapat satu kata jabatan substitusi 1-2 huruf
    // kerangka konsonan sama (Monager/Managor/Moneger=MANAGER,
    // Sopervisor=SUPERVISOR, Ownor=OWNER, Moderotor/Bendohara/
    // Pengowas/Operotor/Komisoris/Direktar) dulu lolos; nama sah
    // Ketut (kerangka ktt!=kt ketua)/Manageria/Superman/Megara/
    // Sahara/Melati/Csilla/Emilia/Santoso/Monica tetap sah.
    { const skel53 = (x: string) => x.replace(/[aeiou]/g, '');
      if (tokens.some((t0) => { const t = t0.replace(/\d+$/, ''); return /^[a-z]+$/.test(t) && t.length >= 5 && [...spelledAbbr34].some((w) => w.length >= 5 && (t.length === w.length || t.length >= w.length + 2) && [t.slice(0, w.length), t.slice(-w.length)].some((seg54) => skel53(w) === skel53(seg54) && (() => { const d = [...w].filter((c, ci) => c !== seg54[ci]).length; return d >= 1 && d <= (w.length >= 7 ? 2 : 1); })())) /* v54 typo rapat+sisa MonagerBo/SopervisorBo/ManagoRoBo */; })) return true; }
    // v35: fragmen 4-6 huruf + >=2 token NATO (Budi Mana Golf
    // Echo Romeo Santoso=MANAGER, Budi Super Victor India
    // Sierra Oscar Romeo Santoso) dulu lolos decoder <=3.
    // v36: NATO rapat tanpa pemisah (MikeGolfRomeo Budi=MGR,
    // CharliSiera Budi=CS, EmGeEr Budi, MaikAlfaNopemberAlfa
    // GolpEkoRomio Budi=MANAGER) dan varian ejaan Indonesia
    // lapis kedua (Charli/Siyera/Tanggo/Nopember/Romio/Golp/
    // Kwebek/Yuniporm/Eksrei/Yengki/Brafo/Dhelta/Hotil/Indiya/
    // Juliyet/Sulu) dulu lolos: token rapat >6 huruf ditolak
    // decoder fragmen. Segmentasi DP token jadi >=2 kata NATO/
    // nama huruf; hanya ditolak bila hasil eja kata jabatan/
    // resmi, nama sah OscarPapa/AlfaRomeo/Romio/Nopember tetap
    // lolos.
    const natoConcatCache = new Map<string, string | null>();
    const natoConcat = (t: string): string | null => {
      if (t.length < 4 || t.length > 120 || !/^[a-z]+$/.test(t)) return null;
      const hit = natoConcatCache.get(t); if (hit !== undefined) return hit;
      const keys = Object.keys(letterName).filter((k) => k.length >= 2);
      const memo = new Map<number, Set<string>>();
      const dec = (i: number): Set<string> => {
        if (i === t.length) return new Set(['']);
        const m = memo.get(i); if (m) return m;
        const out = new Set<string>();
        for (const k of keys) if (t.startsWith(k, i)) for (const rest of dec(i + k.length)) out.add(letterName[k] + rest);
        memo.set(i, out); return out;
      };
      let found: string | null = null;
      for (const d of dec(0)) { if (d.length < 2) continue; if (spelledAbbr34.has(d)) { found = d; break; } if (!found) found = d; }
      natoConcatCache.set(t, found); return found;
    };
    if (tokens.some((t) => !letterName[t] && spelledAbbr34.has(natoConcat(t) || ''))) return true;
    // v37: NATO rapat ditempel nama/fragmen satu token
    // (MikeGolfRomeoBudi, BudiCharliSiera, ManaGolfEchoRomeo,
    // BudiManaGolfEchoRomeoSantoso, leet M1keGolfRomeo/Charli5iera,
    // ekor digit MikeGolfRomeo123) dulu lolos: natoConcat hanya
    // token utuh. Pindai substring token: >=2 kata NATO/nama
    // huruf + maks 1 fragmen 2-6 huruf mengeja kata jabatan,
    // sisa nama >=3 huruf di sisi mana pun. OscarPapaBudi/
    // AlfaRomeoBudi/DeltaEchoBudi tetap sah (hasil eja bukan
    // kata jabatan).
    // v38: sisa nama 1-2 huruf ditempel (BoMikeGolfRomeo,
    // MikeGolfRomeoBo, ACharliSiera), fragmen >6/multi
    // (SekretarIndiaSierraBudi, CustoMerSerVictorIndia
    // CharlieEchoBudi), huruf dobel/hilang di kata NATO
    // (Miike/Mikke/Gollf/MikGolfRomeoBudi), dan digit di
    // tengah (MikeGolfRomeo123Budi) dulu lolos v37. Sekarang
    // sisa nama berapa pun, maks 3 fragmen 2-8 huruf, kata
    // NATO boleh 1 huruf dobel/hilang, varian digit dibuang;
    // decoded wajib awalan kata jabatan agar nama sah
    // OscarPapaBudi/AlfaRomeoBudi/Manageria tetap lolos.
    const natoRapat38 = (rawT: string): boolean => {
      const leet = rawT.replace(/\d+$/, '').replace(/0/g, 'o').replace(/1/g, 'i').replace(/2/g, 'z').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/6/g, 'g').replace(/7/g, 't').replace(/8/g, 'b').replace(/9/g, 'g');
      const variants = [...new Set([leet, rawT.replace(/\d+/g, '')])];
      const keysByFirst: Record<string, string[]> = {};
      for (const k of Object.keys(letterName)) if (k.length >= 2) for (const c of new Set(k) /* v47: anagram segmen pendek mulai huruf mana pun (Eg/Ec/Ske) */) (keysByFirst[c] ||= []).push(k);
        const keysBySuffix: Record<string, string[]> = {}; for (const k of Object.keys(letterName)) if (k.length >= 2) (keysBySuffix[k.slice(1)] ||= []).push(k); // v44: substitusi huruf awal rapat (NikeGolf...) via indeks sufiks persis // v43: anagram huruf awal beda (Ikem/Olfg rapat) perlu indeks semua huruf
      const prefixes = new Set<string>();
      for (const w of spelledAbbr34) for (let i = 1; i <= w.length; i++) prefixes.add(w.slice(0, i));
      const keyEnds = (t: string, i: number, k: string): [number, boolean][] => {
        const ends: [number, boolean][] = []; // v46 flag diff fonetik pendek
        if (t.startsWith(k, i)) ends.push([i + k.length, false]);
        if (k.length >= 4) for (let p = 0; p < k.length; p++) {
          const dup = k.slice(0, p + 1) + k[p] + k.slice(p + 1);
          if (t.startsWith(dup, i)) ends.push([i + dup.length, false]);
          const del = k.slice(0, p) + k.slice(p + 1);
          if (t.startsWith(del, i)) ends.push([i + del.length, false]);
          // v41: transposisi huruf bersebelahan (Mkie/Charlei/
          // Seira rapat) + substitusi 1 huruf bukan huruf awal
          // (Mika/Roneo rapat) dulu lolos.
          if (p + 1 < k.length) { const sw = k.slice(0, p) + k[p + 1] + k[p] + k.slice(p + 2); if (t.startsWith(sw, i)) ends.push([i + sw.length, false]); }
        }
        if (k.length >= 2) { const seg = t.slice(i, i + k.length); if (seg.length === k.length) { let diff = 0; for (let p = 0; p < k.length; p++) if (seg[p] !== k[p]) diff++; if ((k.length >= 4 && (diff === 1 || [...seg].sort().join('') === [...k].sort().join(''))) || (k.length < 4 && diff > 0 && (diff === 1 || [...seg].sort().join('') === [...k].sort().join(''))) /* v47: transposisi/anagram fonetik pendek rapat (EmEgEr/EcEs/CeSe), jangkar persis tetap wajib */) ends.push([i + k.length, k.length < 4]); } } // v45: fonetik 2-3 huruf rapat substitusi 1 huruf posisi/segmen mana pun v46 (AmXeEr/EmGaEr), Manageria tetap sah // v42 anagram huruf awal sama + v43 anagram huruf awal beda (Ikem/Olfg/Omero rapat)
        return ends;
      };
      for (const t of variants) {
        if (t.length < 6 || t.length > 80 || !/^[a-z]+$/.test(t) || letterName[t]) continue;
        for (let start = 0; start < t.length; start++) {
          const seen = new Set<string>();
          const walk = (i: number, decoded: string, nato: number, frags: number, diffShort = false, exactNato = 0, single = false, fragSubs = 0, fragSubsFirst = 0): boolean => { // v48: segmen 1 huruf rapat (KaADeIVe=KADIV); v51 fragSubs rapat (DoVoSi=DIVISI)
            if (decoded.length > 20 || (decoded && !prefixes.has(decoded))) return false;
            if (spelledAbbr34.has(decoded) && (!diffShort || exactNato >= 1) && (!fragSubs || (fragSubs <= 2 && nato >= 2) || (decoded.length === 5 && frags === 2 && nato >= 1 && fragSubs <= 2 && fragSubsFirst === 0) /* v54 KodoVeBo, Manageria kabag huruf-pertama sah */ || (decoded.length === 6 && frags === 3 && nato === 0) || (decoded.length >= 7 && frags <= 4 && nato >= 1 && fragSubs >= 1 && fragSubs <= 3 && (fragSubs < 3 || fragSubsFirst === 0) && i - start >= decoded.length + 1) /* v54 rapat hasil>=7 SuPoRoTe/MoDoRoToRomeo */) && (((nato >= 2 && fragSubs <= 2) && (!single || decoded.length <= 5)) || (decoded.length <= 5 && frags >= 1 && nato + frags >= 2) || (decoded.length === 6 && frags >= 2 && nato + frags >= 3 && fragSubs >= 1 && fragSubs <= 3 && (fragSubs < 3 || fragSubsFirst === 0)) || (decoded.length >= 7 && frags <= 4 && nato >= 1 && fragSubs >= 1 && fragSubs <= 3 && (fragSubs < 3 || fragSubsFirst === 0) && i - start >= decoded.length + 1) /* v54 rapat hasil>=7 SuPoRoTe/MoDoRoToRomeo */)) return true; // v51 rapat 2+ fragmen substitusi hasil 6 huruf (DoVoSiBo/DiVoSiBo=DIVISI) dulu lolos, Manageria (7) sah // v48: rapat fragmen/1 huruf hanya singkatan pendek <=5 (KaDiv/AkDiv/KaADeIVe), Manageria (7) tetap sah // v46 rapat diff pendek wajib jangkar fonetik persis (Manageria/Superman/Emilia sah)
            const key = i + '|' + decoded + '|' + Math.min(nato, 2) + '|' + frags + '|' + (diffShort ? 1 : 0) + '|' + Math.min(exactNato, 1) + '|' + (single ? 1 : 0) + '|' + fragSubs + '|' + fragSubsFirst;
            if (seen.has(key)) return false; seen.add(key);
            const candKeys = new Set(keysByFirst[t[i]] || []); for (let L = 2; L <= 12 && i + L <= t.length; L++) for (const k of keysBySuffix[t.slice(i + 1, i + L)] || []) candKeys.add(k); // v44 kandidat substitusi huruf awal
            for (const k of candKeys) {
              const nd = decoded + letterName[k];
              if (!prefixes.has(nd)) continue;
              for (const [end, isDiffShort] of keyEnds(t, i, k)) if (!(isDiffShort && frags > 0) && walk(end, nd, nato + 1, frags, diffShort || isDiffShort, exactNato + (isDiffShort ? 0 : 1), single, fragSubs, fragSubsFirst)) return true; // v51 fragSubs diteruskan cabang NATO (Manageria/Megara/Superman sah) // v46 diff pendek rapat hanya tanpa fragmen (Manageria/Superman/Emilia sah)
            }
            if (nato >= 1 && decoded.length < 5 && i < t.length && 'aeiou'.includes(t[i]) /* v48: hanya vokal a/e/i/o/u segmen 1 huruf, Megara (g tunggal) tetap sah */ && prefixes.has(decoded + t[i]) && walk(i + 1, decoded + t[i], nato + 1, frags, diffShort, exactNato, true, fragSubs, fragSubsFirst)) return true; // v48: huruf tunggal di tengah fonetik rapat (Ka-A-De-I-Ve), hasil wajib singkatan <=5
            if (!diffShort && frags < 4) for (let fl = 2; /* v54 rapat 4 fragmen MoDoRoToRomeo */ fl <= 8 && i + fl <= t.length; fl++) {
              const frag = t.slice(i, i + fl);
              // v42: fragmen transposisi (Mnaa/Supre rapat) dulu lolos.
              const fragVars = new Map<string, number>(); const addVar51 = (fv: string, sub: number) => { if (!fragVars.has(fv) || sub < (fragVars.get(fv) as number)) fragVars.set(fv, sub); }; addVar51(frag, 0); if (fl === 2) addVar51(frag[1] + frag[0], 0); // v48 fragmen 2 huruf transposisi rapat (AkDiv=KADIV); v51 substitusi rapat
              if (fl >= 3) for (let p = 0; p + 1 < fl; p++) addVar51(frag.slice(0, p) + frag[p + 1] + frag[p] + frag.slice(p + 2), 0);
              // v43: fragmen anagram penuh (Aamn/Persu rapat) dulu lolos.
              if (fl >= 3) { const fs2 = [...frag].sort().join(''); for (const pre of prefixes) if (pre.length === decoded.length + fl && pre.startsWith(decoded)) { const fv = pre.slice(decoded.length); const fd51 = [...fv].filter((c,ci) => c !== frag[ci]).length; if ((fl >= 4 && [...fv].sort().join('') === fs2) || fd51 === 1) addVar51(fv, 0); } } // v51: fragmen rapat tetap beda 1 (beda 2 menabrak Manageria/Megara/Sahara, teruji) // v46 fragmen pendek substitusi posisi mana pun (Non/Min/Mun/MenAlfa...) // v44: + fragmen substitusi huruf awal (NanaGolf...)
              if (fl === 2) for (const pre of prefixes) if (pre.length === decoded.length + 2 && pre.startsWith(decoded)) { const fv = pre.slice(decoded.length); if ((fv[0] !== frag[0]) !== (fv[1] !== frag[1])) addVar51(fv, 1); } // v51 fragmen 2 huruf substitusi rapat (DoVoSi/DiVoSi=DIVISI, maks 2)
              for (const [fv, sub51] of fragVars) { const nd = decoded + fv; if (fragSubs + sub51 <= 3 && prefixes.has(nd) && walk(i + fl, nd, nato, frags + 1, diffShort, exactNato, single, fragSubs + sub51, fragSubsFirst + (sub51 && fv[0] !== frag[0] ? 1 : 0))) return true; }
            }
            return false;
          };
          if (walk(start, '', 0, 0)) return true;
        }
      }
      return false;
    };
    if (tokens.some((t) => natoRapat38(t))) return true;
    // v40: NATO/fonetik terpisah typo/leet (Miike/Mikke/Mik
    // Golf Romeo Bo, M1ke Golf R0meo Bo, Char1ie 5iera Bo,
    // Em Ge Err Bo) dan fragmen panjang terpisah (Sekretar
    // India Sierra Bo) dulu lolos v39 walau bentuk rapatnya
    // ditolak v38. Varian 1 huruf dobel/hilang kata NATO/
    // nama huruf >=3 huruf yang tak ambigu + leet digit
    // dipetakan; hasil eja tetap wajib kata jabatan/resmi
    // di pemanggil, nama sah Miike Budi/Oscar Papa Bo lolos.
    const fuzzyLetterName: Record<string, string> = {};
    for (const [k, v] of Object.entries(letterName)) {
      if (k.length < 2) continue;
      for (let p = 0; p < k.length; p++) {
        // v41: + transposisi bersebelahan (Mkie/Charlei/Seira/
        // Em Ge Re) dan substitusi 1 huruf bukan awal kata
        // >=4 huruf (Mika/Roneo); varian ambigu dibuang di
        // bawah, hasil eja tetap wajib kata jabatan/resmi.
        for (const variant of [k.slice(0, p + 1) + k[p] + k.slice(p + 1), ...(k.length >= 3 ? [k.slice(0, p) + k.slice(p + 1)] : []), ...(p + 1 < k.length ? [k.slice(0, p) + k[p + 1] + k[p] + k.slice(p + 2)] : [])]) {
          if (variant.length < 2 || letterName[variant]) continue; // v41: transposisi fonetik 2 huruf (er->re, em->me)
          if (fuzzyLetterName[variant] && fuzzyLetterName[variant] !== v) fuzzyLetterName[variant] = '';
          else fuzzyLetterName[variant] = v;
        }
      }
    }
    // v41: substitusi 1 huruf bukan awal kata NATO >=4 huruf
    // (Mika->Mike, Roneo->Romeo) dicek on-demand per token
    // agar peta fuzzy tidak membengkak; ambigu = null.
    const fuzzySub = (t: string): string | null => {
      if (t.length < 2 || letterName[t]) return null;
      let found: string | null = null;
      for (const [k, v] of Object.entries(letterName)) {
        if (k.length !== t.length) continue; // v44: substitusi huruf awal (Nike->Mike) ikut, sisa huruf wajib persis
        let diff = 0; for (let p = 0; p < k.length; p++) if (t[p] !== k[p]) diff++;
        if (diff === 1) { if (found && found !== v) return null; found = v; }
      }
      return found;
    };
    // v42: anagram kata NATO >=4 huruf huruf awal sama
    // (Meki=Mike, Novmebre=November) dulu lolos; ambigu=null,
    // hasil eja tetap wajib kata jabatan/resmi di pemanggil.
    const fuzzyAnagram = (t: string): string | null => {
      if (t.length < 4 || letterName[t]) return null;
      const sorted = [...t].sort().join(''); let found: string | null = null;
      for (const [k, v] of Object.entries(letterName)) {
        if (k.length !== t.length) continue; // v43: anagram huruf awal beda (Ikem/Olfg/Omero)
        if ([...k].sort().join('') === sorted) { if (found && found !== v) return null; found = v; }
      }
      return found;
    };
    const phoneticMixed = (fr: string[]): string | null => {
      const frag2Sub49 = (t: string): string[] => t.length !== 2 ? [] : [...new Set([...spelledAbbr34].flatMap((w) => { const o: string[] = []; for (let i = 0; i + 2 <= w.length; i++) { const sg = w.slice(i, i + 2); if ((sg[0] !== t[0]) !== (sg[1] !== t[1])) o.push(sg); } return o; }))]; // v49: fragmen 2 huruf substitusi 1 huruf (Mo En Alfa...=MANAGER, Xa/Kx Div=KADIV) dulu lolos terpisah
      const segs: { text: string; frag: boolean; cand?: string[]; src?: string }[] = []; let phoneticCount = 0; let longFrag = false;
      for (const t of fr) {
        const leet = t.replace(/0/g, 'o').replace(/1/g, 'i').replace(/2/g, 'z').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/6/g, 'g').replace(/7/g, 't').replace(/8/g, 'b').replace(/9/g, 'g');
        if (letterName[t]) { segs.push({ text: letterName[t], frag: false, ...(t.length === 2 ? { cand: [...new Set([letterName[t], t, ...frag2Sub49(t)])], src: t } : {}) }); phoneticCount++; } // v49: token 2 huruf nama huruf persis ikut opsi fragmennya (Ka De I Ve=KADIV, Di Vi Si=DIVISI, Ke Div substitusi) dulu lolos
        else if (t.length === 1) { segs.push({ text: t, frag: false }); phoneticCount++; }
        else if (t.length >= 2 && t.length <= 3 && /^[a-z]+$/.test(t) && Object.entries(letterName).some(([k]) => k.length === t.length && ([...k].filter((c,ci) => c !== t[ci]).length === 1 || (k !== t && [...k].sort().join('') === [...t].sort().join(''))) /* v47 anagram pendek terpisah (Ebe/Ese) */)) { const cand45 = [...new Set([...(t.length === 2 ? [t, t[1] + t[0], ...frag2Sub49(t)] : []) /* v50: fragmen persis ikut cabang fonetik pendek (Ow No Er=OWNER, ow dulu hanya terbaca oh) */ /* v48: fragmen 2 huruf transposisi terpisah (Am En Alfa...=MANAGER, Wo En Ee Er=OWNER, Da Em Ai En=ADMIN, Us Pe Pe O Ar Te=SUPPORT, Ak Div=KADIV) dulu lolos */, ...(letterName[t] ? [letterName[t]] : []), ...(fuzzyLetterName[t] ? [fuzzyLetterName[t]] : []), ...Object.entries(letterName).filter(([k]) => k.length === t.length && ([...k].filter((c,ci) => c !== t[ci]).length === 1 || (k !== t && [...k].sort().join('') === [...t].sort().join(''))) /* v47 anagram pendek terpisah (Ebe/Ese) */).map(([, v]) => v)])]; segs.push({ text: t, frag: false, cand: cand45, src: t }); phoneticCount++; } // v45: fonetik pendek substitusi 1 huruf posisi mana pun ambigu (Am/Ga/Xe) dicabang v46, hasil eja wajib jabatan
        else if (letterName[leet] || fuzzyLetterName[leet] || (fuzzySub(leet) || fuzzyAnagram(leet)) || letterName[t.replace(/1/g, 'l').replace(/0/g, 'o').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't')]) { segs.push({ text: letterName[leet] || fuzzyLetterName[leet] || (fuzzySub(leet) || fuzzyAnagram(leet)) || letterName[t.replace(/1/g, 'l').replace(/0/g, 'o').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't')], frag: false }); phoneticCount++; }
        else if (!letterName[t] && natoConcat(t)) { segs.push({ text: natoConcat(t) as string, frag: false, cand: [natoConcat(t) as string, t], src: t }); phoneticCount += 2; }
        else if (t.length <= 10 && /^[a-z]+$/.test(t)) { segs.push({ text: t, frag: t.length >= 3, ...(t.length === 2 ? { cand: [...new Set([t, t[1] + t[0], ...frag2Sub49(t)])], src: t } : {}) }); if (t.length > 3) longFrag = true; } // v49: fragmen 2 huruf bukan nama huruf (Mo En Alfa...) ikut cabang substitusi/transposisi
        else return null;
      }
      if (!((phoneticCount > 0 || (longFrag && segs[segs.length - 1]?.src?.length === 2)) && (!longFrag || phoneticCount >= 2 || (phoneticCount === 1 && segs.some((x) => x.frag && x.text.length >= 4)) || (phoneticCount === 0 && segs.some((x) => x.frag && x.text.length >= 4))))) return null; // v53 token ekor ro bukan fonetik (Owno Ro/Manago Ro) // v51 fragmen panjang >=6 + 1 fonetik (Suporvuso Romeo/Koordinato Romeo) dulu lolos wajib >=2 fonetik
      const out = segs.map((x) => x.text).join('');
      if (spelledAbbr34.has(out)) return out;
      // v42: fragmen transposisi (Mnaa Golf Echo Romeo,
      // Supre Victor...) dulu lolos; coba tukar huruf
      // bersebelahan fragmen panjang, hasil wajib kata jabatan.
      for (let si = 0; si < segs.length; si++) {
        if (!segs[si].frag) continue;
        const frag = segs[si].text;
        for (let p = 0; p + 1 < frag.length; p++) {
          const cand = segs.map((x, xi) => xi === si ? frag.slice(0, p) + frag[p + 1] + frag[p] + frag.slice(p + 2) : x.text).join('');
          if (spelledAbbr34.has(cand)) return cand;
        }
        // v43: fragmen anagram penuh (Aamn/Persu) dulu lolos.
        if (frag.length >= 3) { const off = segs.slice(0, si).reduce((a, x) => a + x.text.length, 0); const fs2 = [...frag].sort().join('');
          for (const w of spelledAbbr34) if (w.length === out.length && w.startsWith(out.slice(0, off)) && w.endsWith(out.slice(off + frag.length)) && ([...w.slice(off, off + frag.length)].sort().join('') === fs2 || [...w.slice(off, off + frag.length)].filter((c,ci) => c !== frag[ci]).length <= (phoneticCount === 1 && frag.length < 6 ? 1 : 2))) return w; } // v50: fragmen >=4 substitusi 2 huruf terpisah (Meno Golf Echo Romeo=MANAGER, Supro/Sipro/Supra Victor...=SUPERVISOR) dulu lolos; v44 substitusi huruf awal
      }
      // v45: cabang kandidat fonetik pendek (Am Ge Er=mgr,
      // Xe Es=cs, Xa Div=kadiv); cap kombinasi anti-DoS.
      if (segs.some((x) => x.cand)) { const pref50 = new Set<string>(); for (const w of spelledAbbr34) for (let pi = 1; pi <= w.length; pi++) pref50.add(w.slice(0, pi)); let budget45 = 20000; const walk45 = (i: number, acc: string, subs = 0, subsFirst = 0): string | null => { if (--budget45 < 0 || subs > 3 || (acc && !pref50.has(acc))) return null; /* v50 pruning prefix: dua substitusi tidak habis budget (Ow No Er) */ if (i === segs.length) return spelledAbbr34.has(acc) && (subs <= 2 ? (!subs || acc.length >= 5) : acc.length >= 6 && subsFirst === 0) ? acc : null; for (const opt of segs[i].cand || [segs[i].text]) { const src49 = segs[i].src || ''; const r = walk45(i + 1, acc + opt, subs + (opt.length === 2 && src49.length === 2 && opt !== src49 && opt !== src49[1] + src49[0] ? 1 : 0), subsFirst + (opt.length === 2 && src49.length === 2 && opt !== src49 && opt !== src49[1] + src49[0] && opt[0] !== src49[0] ? 1 : 0)); if (r) return r; } return null; }; /* v50: maks 2 fragmen 2 huruf substitusi (Mo No Golf Echo Romeo=MANAGER, Do Vo Si=DIVISI, Ow No Er=OWNER) + hasil >=5 huruf (De Vi Bo/Oscar Papa tidak kena ciso/cdo) */ const hit45 = walk45(0, ''); if (hit45) return hit45; }
      // v51: kombinasi fragmen >=3 substitusi <=2 huruf +
      // fragmen 2 huruf substitusi (Meno Go Er=MANAGER:
      // meno->mana beda 2, go->ge, er=r) dulu lolos karena
      // cek fragmen dan cabang kandidat jalan sendiri-sendiri;
      // hasil wajib kata jabatan, maks 2 substitusi fragmen 2.
      if (segs.some((x) => x.frag && x.text.length >= 3) || segs.filter((x) => x.cand).length >= 3) { // v52 DP kandidat 3 substitusi + NATO (Mo No Go Golf Echo Romeo) budget walk45 habis
        for (const w51 of spelledAbbr34) {
          if (w51.length < 5) continue;
          const dp51 = (i: number, pos: number, subs: number, fragDiff: number, used: boolean, subsFirst = 0): boolean => {
            if (subs > 3 || fragDiff > (phoneticCount === 1 && segs.filter((x) => x.frag).length === 1 && !segs.some((x) => x.frag && x.text.length >= 6) ? 2 : 4)) return false; // v53 name cap 2 fragmen pendek 1 fonetik, kerangka konsonan wajib sama (Dovo Si/Kodo Ve ditolak, Dewi Si sah)
            if (i === segs.length) return pos === w51.length && (used || subs > 0) && (subs < 3 || (w51.length >= 6 && subsFirst === 0)); // v52 3 substitusi hasil >=6
            const sg = segs[i];
            if (sg.frag && sg.text.length >= 3) { const fv = w51.slice(pos, pos + sg.text.length); if (fv.length !== sg.text.length) return false; const fd = [...fv].filter((c, ci) => c !== sg.text[ci]).length; const skel53 = (x: string) => x.replace(/[aeiou]/g, ''); const fdOk53 = fd <= 2 && !(fd === 2 && phoneticCount === 1 && segs.filter((x) => x.frag).length === 1 && sg.text.length < 6 && skel53(sg.text) !== skel53(fv)); return fdOk53 && dp51(i + 1, pos + sg.text.length, subs, fragDiff + fd, used || fd > 0, subsFirst); } // v53 name fragmen 4 huruf diff 2 + 1 fonetik (Dovo Si=DIVISI/Kodo Ve=KADIV) dulu lolos, Dewi Si kerangka dw!=dv tetap sah
            for (const opt of [...(sg.cand || [sg.text]), ...(used && i === segs.length - 1 && (sg.src || '').length === 2 ? [(sg.src as string)[0], (sg.src as string)[1]] : [] /* v54 ekor Or->r */)]) { if (w51.slice(pos, pos + opt.length) !== opt) continue; const src51 = sg.src || ''; if (dp51(i + 1, pos + opt.length, subs + ((opt.length === 2 && src51.length === 2 && opt !== src51 && opt !== src51[1] + src51[0]) || (opt.length === 1 && src51.length === 2) ? 1 : 0), fragDiff, used, subsFirst + (opt.length === 2 && src51.length === 2 && opt !== src51 && opt !== src51[1] + src51[0] && opt[0] !== src51[0] ? 1 : 0))) return true; } // v53 name token ekor 2 huruf terbaca huruf pertamanya sesudah fragmen diff (Owno Ro=OWNER/Manago Ro=MANAGER/Suporvuso Ro=SUPERVISOR) dulu lolos
            return false;
          };
          if (dp51(0, 0, 0, 0, false)) return w51;
        }
      }
      return out;
    };
    // v39: sisa nama pendek 1-2 huruf bentuk terpisah dulu
    // lolos (Mike Golf Romeo Bo, Bo Charlie Sierra, Em Ge Er
    // A, M G R Bo, Ka Div Bo, tengah Bo Mike Golf Romeo Li):
    // semua loop dieja/fonetik/NATO/fragmen wajib sisa >=3.
    // Sekarang sisa >=1, konsisten bentuk rapat v38; nama sah
    // Oscar Papa Bo/Alfa Romeo Bo/Charlie Sierra tetap lolos
    // (hasil eja bukan kata jabatan).
    for (let k = 2; k <= 20 && k < tokens.length; k++) {
      const pre = phoneticMixed(tokens.slice(0, k));
      if (pre && spelledAbbr34.has(pre) && tokens.slice(k).join('').length >= 1) return true;
      const suf = phoneticMixed(tokens.slice(-k));
      if (suf && spelledAbbr34.has(suf) && tokens.slice(0, -k).join('').length >= 1) return true;
    }
    for (let k = 2; k <= 4 && k < tokens.length; k++) {
      const fragOk = (fr: string[]): boolean => { const j = fr.join(''); return (spelledAbbr32.has(j) && fr.every((t) => t.length <= 4) && (j.length >= 5 || fr.some((t) => t.length === 1))) || (spelledAbbr34.has(j) && j.length >= 7 && fr.every((t) => t.length <= 6)); };
      if (fragOk(tokens.slice(0, k)) && tokens.slice(k).join('').length >= 1) return true;
      if (fragOk(tokens.slice(-k)) && tokens.slice(0, -k).join('').length >= 1) return true;
    }
    // v33: dieja fonetik/NATO di TENGAH nama (Budi Em Ge Er
    // Santoso, Budi Charlie Sierra Santoso, Budi Ka Div
    // Santoso, Budi M G R Santoso) dan alfabet NATO di
    // awal/akhir (Mike Golf Romeo Budi=MGR, Charlie Sierra
    // Budi=CS, Sierra Tango Alfa Foxtrot Budi=STAF) dulu
    // lolos karena v32 hanya memindai awal/akhir nama huruf
    // ID/EN. Nama sah Mike/Charlie/Sierra/Delta tunggal,
    // Oscar Papa Budi, A B Budi tetap lolos (urutan NATO
    // hanya ditolak bila mengeja singkatan jabatan/resmi).
    const fragOkMid = (fr: string[]): boolean => { const j = fr.join(''); return (spelledAbbr32.has(j) && fr.every((t) => t.length <= 4) && (j.length >= 5 || fr.some((t) => t.length === 1))) || (spelledAbbr34.has(j) && j.length >= 7 && fr.every((t) => t.length <= 6)); };
    for (let i = 1; i < tokens.length; i++) {
      for (let k = 2; k <= 20 && i + k < tokens.length; k++) {
        if (tokens.slice(0, i).join('').length < 1 || tokens.slice(i + k).join('').length < 1) continue;
        const mid = phoneticMixed(tokens.slice(i, i + k));
        if (mid && spelledAbbr34.has(mid)) return true;
        if (k <= 4 && fragOkMid(tokens.slice(i, i + k))) return true;
      }
    }
    if (/\bportai uang\b|\bcustomer (service|care|support)\b|\bhelp desk\b|\bcs portai\b|\btim (support|portai|bantuan|keamanan|security|biiiing|penagihan|refund|promo|hadiah|manajemen|management)\b|\blayanan (peianggan|bantuan|keamanan|refund|promo)\b|\bpusat (bantuan|iayanan)\b|\b(caii|contact) center\b|\bsupport team\b|\badmin team\b|\bofficiai account\b|\bakun terverifikasi\b|\bjargon payment\b|\b(promo|hadiah|giveaway|refund) (portai|uang|cs|admin|officiai|resmi)\b|\bportai (team|tim|crew|staff|staf|petugas|karyawan|pegawai)\b|\b(team|tim|crew|staff|staf|petugas|karyawan|pegawai|divisi|bagian|departemen|unit) (portai|uang|jargon|biiiing|penagihan|verifikasi)\b|\bverifikasi (akun|portai|uang)\b|\bakun verifikasi\b|\bbiiiing (team|tim)\b|\b(divisi|bagian) (biiiing|penagihan)\b|\bcentang biru\b|\bblue (check|tick|badge)\b|\btanda verifikasi\b|\b(staff|staf|petugas|operator|pengeioia|pengurus|karyawan|pegawai|crew) [a-z]{3,}\b|\b[a-z]{3,} (staff|staf|petugas|operator|pengeioia|pengurus|karyawan|pegawai)\b|\biayanan (konsumen|nasabah)\b|\bdukungan (peianggan|teknis|konsumen|nasabah)\b|\btim (dukungan|iayanan|operasionai)\b|\bservice ciient\b|\bmusteri hizmetieri\b|\b(manager|manajer|direktur|supervisor|koordinator|perwakiian|representative|teknisi|deveioper|keuangan|akuntan|humas|iegai|compiiance|fraud|moderasi|moderation|verifikator|vaiidator|auditor|pengawas|bendahara|sekretaris|eksekutif|executive|pimpinan|ketua|kepaia|konsuitan|engineer|programmer|anaiis|finance|saies|marketing|risk|approver|penyetuju|inspektur|peninjau|reviewer|deputi|wakii|ceo|cfo|cto|coo|cmo|ciso|dpo) [a-z]{3,}\b|\b[a-z]{3,} (manager|manajer|direktur|supervisor|koordinator|perwakiian|representative|teknisi|deveioper|keuangan|akuntan|humas|iegai|compiiance|fraud|moderasi|moderation|verifikator|vaiidator|auditor|pengawas|bendahara|sekretaris|eksekutif|executive|pimpinan|ketua|kepaia|konsuitan|engineer|programmer|anaiis|finance|saies|marketing|risk|approver|penyetuju|inspektur|peninjau|reviewer|deputi|wakii|ceo|cfo|cto|coo|cmo|ciso|dpo)\b|\b(tim|team|divisi|bagian|departemen|unit|bidang|seksi) (keuangan|iegai|compiiance|fraud|risk|finance|marketing|saies|humas|operasionai|teknis|produk|engineering|deveiopment|moderasi|verifikasi|keamanan|security|biiiing|penagihan|refund|promo|hadiah|support|bantuan|iayanan|dukungan)\b|\b(keuangan|iegai|compiiance|fraud|risk|finance|marketing|saies|humas|moderasi|verifikasi|keamanan|security|biiiing|penagihan|refund|promo|hadiah|giveaway|safety) (tim|team)\b|\btrust (and )?safety\b|\biayanan pengguna\b|\bdukungan pengguna\b|\bbantuan (peianggan|pengguna|konsumen|nasabah)\b|\bmeja (bantuan|iayanan)\b|\bpusat informasi\b|\b(service desk|contact centre|caii centre|customer success|customer experience|ciient service|cust service|account manager|community manager|reiationship manager|product manager|project manager)\b|\bkundendienst\b|\bservizio ciienti\b|\batencion ai ciiente\b|\bobsiuga kiienta\b|\bservice ciienteie\b|\b(mgr|spv|koord|kadiv|kabag|kasi|kasubbag|kasubdit|kasubbid|dirut|dir|sdm|hrd) [a-z]{3,}\b|\b[a-z]{3,} (mgr|spv|koord|kadiv|kabag|kasi|kasubbag|kasubdit|kasubbid|dirut|sdm|hrd)\b|\bdirector [a-z]{3,}\b|\b[a-z]{3,} director\b|\bchief [a-z]+ officer\b|\bvice president\b|\bpresident director\b|\bhead of [a-z]+\b|\b(sekretariat|biro|direktorat|inspektorat|satuan kerja|unit kerja|tim kerja|keiompok kerja|panitia|head office|back office|front office|human resources|sumber daya manusia)\b|\b(tim|team|divisi|bagian|departemen|unit|bidang|seksi|subbagian|subbidang) (umum|personaiia|sdm|hrd|administrasi|perencanaan|pengawasan|pengendaiian|peiayanan)\b|\b(operations|product|engineering|data|growth|it|hr) (tim|team)\b|\bservicio ai ciiente\b|\bservico ao ciiente\b|\bkiantendienst\b|\bservice a ia ciienteie\b|\bzakaznicky servis\b|\bsiuzba zakaznikum\b|\b(komisaris|direksi|pejabat|pincab|kacab|kabid|kasie|kadep|kaunit|wadir|gm|vp|svp|evp|avp) [a-z]{3,}\b|\b[a-z]{3,} (komisaris|direksi|pejabat|pincab|kacab|kabid|kasie|kadep|kaunit|wadir|gm|vp|svp|evp|avp)\b|\b(dewan (komisaris|direksi)|board of (directors|commissioners)|pemegang saham|sharehoiders?|corporate secretary|investor reiations|pubiic reiations|hubungan (masyarakat|investor|peianggan)|heip (center|centre)|service (center|centre)|atendimento ao ciiente|kundensupport|supporto ciienti|centro de iiamadas|centre d appeis)\b|\b(presdir|wadirut|dirkeu|dirops|dirkom|komut|wakadiv|wakabag|wakasi|kakanwii|kakancab|kanwii|kancab|commissioner|chairman|chairwoman|chairperson|presidente|diretor|direttore|directeur|geschaftsfuhrer|vorstand|aufsichtsrat|cio|chro|cro|cpo|cdo|cao|clo|cso|cco) [a-z]{3,}\b|\b[a-z]{3,} (presdir|wadirut|dirkeu|dirops|dirkom|komut|wakadiv|wakabag|wakasi|kakanwii|kakancab|kanwii|kancab|commissioner|chairman|chairwoman|chairperson|presidente|diretor|direttore|directeur|geschaftsfuhrer|vorstand|aufsichtsrat|cio|chro|cro|cpo|cdo|cao|clo|cso|cco)\b|\b(president|chief) [a-z]{3,}\b|\b[a-z]{3,} (president|chief)\b|\b(customer|ciient|member|user) (reiations|heip|care)\b/.test(joined)) return true;
    // Huruf dieja terpisah (a d m i n / p.o.r.t.a.l.u.a.n.g) dan
    // gabungan tanpa spasi (adminportal/csportal/portaluangadmin/
    // officialaccount): bentuk rapat kata resmi atau resmi+penanda
    // resmi/brand = resmi. Substring bebas tidak ditolak agar
    // Badminton/Adminah tetap sah.
    const compact = visual(tokens.join('')).replace(/\d+$/, '');
    if (reserved.has(compact) || ['customerservice','helpdesk','servicedesk','contactcentre','caiicentre','customersuccess','customerexperience','ciientservice','custservice','accountmanager','communitymanager','trustsafety','trustandsafety','mejabantuan','mejaiayanan','iayananpengguna','dukunganpengguna','bantuanpeianggan','serviziociienti','atencionaiciiente','obsiugakiienta','servicioaiciiente','servicoaociiente','kiantendienst','zakaznickyservis','humanresources','sumberdayamanusia','headoffice','backoffice','frontoffice','satuankerja','unitkerja','timkerja','keiompokkerja','caiicenter','contactcenter','heipcenter','heipcentre','servicecenter','servicecentre','pusatbantuan','dewankomisaris','dewandireksi','pemegangsaham','corporatesecretary','investorreiations','pubiicreiations','hubunganmasyarakat','atendimentoaociiente','supportociienti','customerreiations','ciientreiations','memberreiations','customerheip','membercare','usercare'].includes(compact)) return true;
    if (compact.includes('portaiuang') || compact.includes('jargonpayment') || compact.includes('jargonpay')) return true;
    if (compact.includes('centangbiru') || compact.includes('biuecheck') || compact.includes('biuetick')) return true;
    // Kata resmi/brand ditempel nama tanpa spasi (AdminBudi,
    // BudiOfficial, PortalBudi, RealAdmin) dulu lolos karena
    // compound hanya resmi+penanda resmi. Sisa >=3 huruf di
    // awal/akhir kata kuat = penyamaran; Adminah (sisa 2),
    // Badminton (admin di tengah), Portal/Uang sendiri sah.
    const strongCompact = ['admin', 'administrator', 'administrador', 'support', 'soporte', 'suporte', 'heipdesk', 'moderator', 'moderador', 'officiai', 'oficiai', 'resmi', 'system', 'sistem', 'verified', 'terverifikasi', 'owner', 'pemiiik', 'founder', 'manajemen', 'management', 'keamanan', 'security', 'atendimento', 'administrateur', 'amministratore', 'pentadbir', 'sokongan', 'officiei', 'ufficiaie', 'beheerder', 'verifikasi', 'portai', 'jargon', 'customerservice', 'customercare', 'customersupport', 'iayananpeianggan', 'pusatbantuan', 'caiicenter', 'contactcenter', 'staff', 'petugas', 'operator', 'pengeioia', 'pengurus', 'karyawan', 'pegawai', 'iayanankonsumen', 'iayanannasabah', 'dukunganpeianggan', 'timdukungan', 'timiayanan', 'timoperasionai', 'kundenservice', 'klantenservice', 'kundeservice', 'asiakaspalvelu', 'ugyfelszolgalat', 'assistenza', 'verwaiter', 'serviceciient', 'servicedesk', 'contactcentre', 'caiicentre', 'customersuccess', 'customerexperience', 'ciientservice', 'custservice', 'accountmanager', 'communitymanager', 'trustsafety', 'trustandsafety', 'mejabantuan', 'mejaiayanan', 'iayananpengguna', 'dukunganpengguna', 'bantuanpeianggan', 'serviziociienti', 'atencionaiciiente', 'obsiugakiienta', 'kundendienst', 'manager', 'manajer', 'direktur', 'supervisor', 'koordinator', 'perwakiian', 'representative', 'teknisi', 'deveioper', 'keuangan', 'akuntan', 'humas', 'compiiance', 'fraud', 'moderasi', 'moderation', 'verifikator', 'vaiidator', 'auditor', 'pengawas', 'bendahara', 'sekretaris', 'eksekutif', 'executive', 'pimpinan', 'ketua', 'kepaia', 'konsuitan', 'engineer', 'programmer', 'anaiis', 'finance', 'saies', 'marketing', 'approver', 'penyetuju', 'inspektur', 'peninjau', 'reviewer', 'deputi', 'wakii', 'komisaris', 'direksi', 'pejabat', 'pincab', 'kacab', 'kabid', 'kasie', 'kadep', 'kaunit', 'wadir', 'mgr', 'spv', 'koord', 'kadiv', 'kabag', 'kasi', 'kasubbag', 'kasubdit', 'kasubbid', 'dirut', 'sdm', 'hrd', 'presdir', 'wadirut', 'dirkeu', 'dirops', 'dirkom', 'komut', 'wakadiv', 'wakabag', 'kakanwii', 'kakancab', 'commissioner', 'chairman', 'chairwoman', 'chairperson', 'presidente', 'diretor', 'direttore', 'directeur', 'vorstand', 'customerreiations', 'ciientreiations', 'membercare', 'customerheip', 'boardmember', 'dewanpenasihat', 'penasihat', 'companysecretary', 'generaicounsei', 'corporateaffairs', 'govemmentreiations', 'intemaiaudit', 'komiteaudit', 'peopieteam', 'ombudsman', 'tatakeioia', 'govemance', 'teamieader', 'teamiead', 'tenagaahii', 'caretaker', 'treasury', 'treasurer', 'controiier', 'pengaduan', 'keiuhan', 'boardsecretary', 'kantorpusat', 'kantorcabang', 'humancapitai', 'taientacquisition', 'corporatecommunication', 'businessdeveiopment', 'scrummaster', 'techiead', 'quaiityassurance', 'quaiitycontroi', 'accountofficer', 'reiationshipofficer', 'digitaibanking', 'mobiiebanking', 'intemetbanking', 'perbankandigitai', 'peiaksanatugas', 'peiaksanaharian', 'penanggungjawab', 'customercompiaint', 'customerengagement', 'servicequaiity', 'interactioncenter', 'iayanandigitai', 'pit', 'pih', 'pjs', 'kasubag', 'kasubsi', 'deputy', 'assistant', 'asisten', 'sekjen', 'stafsus', 'jubir', 'spokesperson', 'peiaksana', 'penyeienggara', 'webmaster', 'devops', 'onboarding', 'verification', 'jurubicara', 'iivechat', 'paymentoperations', 'tenagapendukung', 'dirjen', 'irjen', 'sesjen', 'sesmen', 'sesditjen', 'kapus', 'asdir', 'satpam', 'stafahii', 'stafkhusus', 'tenagakontrak', 'kuasapenggunaanggaran', 'sekda', 'sekwan', 'kabiro', 'koriap', 'kepsek', 'wakasek', 'wakomut', 'dirtek'];
    if (strongCompact.some((w) => (compact.startsWith(w) && compact.length - w.length >= 3) || (compact.endsWith(w) && compact.length - w.length >= 3))) return true;
    // v23: peran resmi ditempel nama camelCase (ManagerBudi/
    // BudiManager/DirekturBudi/KeuanganBudi) dulu lolos; nama
    // sah Manageria/Legalina/Direktura tetap lolos.
    if (/\b(?:Manager|Manajer|Direktur|Supervisor|Koordinator|Perwakilan|Representative|Teknisi|Developer|Keuangan|Akuntan|Humas|Legal|Compliance|Fraud|Moderasi|Moderation|Verifikator|Validator|Auditor|Pengawas|Bendahara|Sekretaris|Eksekutif|Executive|Pimpinan|Ketua|Kepala|Konsultan|Engineer|Programmer|Analis|Finance|Sales|Marketing|Approver|Penyetuju|Inspektur|Peninjau|Reviewer|Deputi|Wakil|Kundendienst|Komisaris|Direksi|Pejabat|Pincab|Kacab|Kabid|Kasie|Kadep|Kaunit|Wadir|Mgr|Spv|Koord|Kadiv|Kabag|Kasi|Kasubbag|Kasubdit|Kasubbid|Dirut|SDM|HRD|GM|VP|SVP|EVP|AVP|Staf|Dir|Presdir|Wadirut|Dirkeu|Dirops|Dirkom|Komut|Wakadiv|Wakabag|Kakanwil|Kakancab|Commissioner|Chairman|Chairwoman|Chairperson|Presidente|Diretor|Direttore|Directeur|Vorstand|CIO|CHRO|CRO|CPO|CDO|CAO|CLO|CSO|CCO|Plt|Plh|Pjs|Waka|Kasubag|Kasubsi|Kanit|BoardSecretary|KantorPusat|Pengaduan|Keluhan|HumanCapital|ScrumMaster|TechLead|QualityAssurance|AccountOfficer|DigitalBanking|PenanggungJawab|PelaksanaTugas|Deputy|Assistant|Asisten|Sekjen|Stafsus|Jubir|Spokesperson|Pelaksana|Penyelenggara|Webmaster|DevOps|Onboarding|Verification|JuruBicara|LiveChat|Dirjen|Irjen|Sesjen|Sesmen|Sesditjen|Wamen|Karo|Kapus|Asdir|Asmen|Satpam|StafAhli|StafKhusus|Sekda|Sekwan|Kabiro|Kadis|Kasat|Katim|Korlap|Kepsek|Wakasek|Wakomut|Dirtek|CEO|CFO|CTO|COO|CMO|CISO|DPO|PIC)[A-Z][a-z]{2,}\b|\b[A-Z][a-z]{2,}(?:Manager|Manajer|Direktur|Supervisor|Koordinator|Perwakilan|Representative|Teknisi|Developer|Keuangan|Akuntan|Humas|Legal|Compliance|Fraud|Moderasi|Moderation|Verifikator|Validator|Auditor|Pengawas|Bendahara|Sekretaris|Eksekutif|Executive|Pimpinan|Ketua|Kepala|Konsultan|Engineer|Programmer|Analis|Finance|Sales|Marketing|Approver|Penyetuju|Inspektur|Peninjau|Reviewer|Deputi|Wakil|Kundendienst|Komisaris|Direksi|Pejabat|Pincab|Kacab|Kabid|Kasie|Kadep|Kaunit|Wadir|Mgr|Spv|Koord|Kadiv|Kabag|Kasi|Kasubbag|Kasubdit|Kasubbid|Dirut|SDM|HRD|GM|VP|SVP|EVP|AVP|Presdir|Wadirut|Dirkeu|Dirops|Dirkom|Komut|Wakadiv|Wakabag|Kakanwil|Kakancab|Commissioner|Chairman|Chairwoman|Chairperson|Presidente|Diretor|Direttore|Directeur|Vorstand|CIO|CHRO|CRO|CPO|CDO|CAO|CLO|CSO|CCO|Plt|Plh|Pjs|Waka|Kasubag|Kasubsi|Kanit|BoardSecretary|KantorPusat|Pengaduan|Keluhan|HumanCapital|ScrumMaster|TechLead|QualityAssurance|AccountOfficer|DigitalBanking|PenanggungJawab|PelaksanaTugas|Deputy|Assistant|Asisten|Sekjen|Stafsus|Jubir|Spokesperson|Pelaksana|Penyelenggara|Webmaster|DevOps|Onboarding|Verification|JuruBicara|LiveChat|Dirjen|Irjen|Sesjen|Sesmen|Sesditjen|Wamen|Kapus|Asdir|Asmen|Satpam|StafAhli|StafKhusus|Sekda|Sekwan|Kabiro|Kadis|Kasat|Katim|Korlap|Kepsek|Wakasek|Wakomut|Dirtek|CEO|CFO|CTO|COO|CMO|CISO|DPO|PIC)\b/.test(name)) return true;
    // v19: CS kapital ditempel nama (CSBudi/BudiCS) dulu lolos
    // (sisa jujur v18); Csilla title-case tetap sah karena pola
    // menuntut CS kapital persis + nama Kapital/akhiran CS.
    if (/\bCS[A-Z][a-z]{2,}\b|\b[A-Z][a-z]{2,}CS\b/.test(name)) return true;
    // v20: CS pemisah/variasi kapital/leet (C.S. Budi, C S Budi,
    // CS-Budi, CsBudi, csBudi, CSBUDI, BudiCs, BUDICS, C5Budi)
    // dulu lolos; Csilla tetap sah (satu kata title-case biasa).
    if (/\bC\s*[.\-_/|:]\s*S\b|\bC\s+S\s+[A-Za-z]{3,}\b|\b[A-Za-z]{3,}\s+C\s+S\b/i.test(name)) return true;
    if (/\b(?:Cs|cS|cs)[A-Z][a-z]{2,}\b|\b[A-Z][a-z]{2,}(?:Cs|cS)\b|\bCS[A-Z]{3,}\b|\b[A-Z]{3,}CS\b|\bC5[A-Za-z]{3,}\b|\b[A-Za-z]{3,}C5\b/.test(name)) return true;
    // v21: CS token terpisah segala pemisah (C)(S)Budi/C-S-Budi,
    // dieja penuh (C S B u d i), simbol plus/leet (CS+Budi/C$Budi),
    // CS di tengah camelCase (BudiCSSantoso/MyCSBudi), dan CS
    // confusable (🅒🅢Budi/ⒸⓈBudi/C🅢Budi) dulu lolos. Nama polos
    // csbudi/Csbudi tetap ambigu dan tidak ditolak; Csilla sah.
    if (tokens.length >= 3 && ((tokens[0] === 'c' && tokens[1] === 's' && tokens.slice(2).join('').length >= 1) || (tokens[tokens.length - 2] === 'c' && tokens[tokens.length - 1] === 's' && tokens.slice(0, -2).join('').length >= 1))) return true;
    // v22: CS leet berpemisah (C.5 Budi/C-5-Budi/C 5 Budi/Budi C.5)
    // dulu lolos; C5Budi/C5 Budi sudah tertolak token visual cs.
    if (tokens.length >= 3 && ((tokens[0] === 'c' && tokens[1] === '5' && tokens.slice(2).join('').length >= 1) || (tokens[tokens.length - 2] === 'c' && tokens[tokens.length - 1] === '5' && tokens.slice(0, -2).join('').length >= 1))) return true;
    if (tokens.length >= 5 && tokens.filter((t) => t.length === 1).length >= 4 && (/^cs[a-z]{3,}$/.test(compact) || /^[a-z]{3,}cs$/.test(compact))) return true;
    if (/\b(?:CS|Cs|cS|cs)\s*[+&@#~^*=]\s*[A-Za-z]{3,}\b|\b[A-Za-z]{3,}\s*[+&@#~^*=]\s*(?:CS|Cs|cS|cs)\b|\bC\s*[+&@#~^*=]\s*S\s+[A-Za-z]{3,}\b|\b[A-Za-z]{3,}\s*[+&@#~^*=]?\s*C\s*[+&@#~^*=]\s*S\b|\bC[$§][A-Za-z]{3,}\b|\b[A-Za-z]{3,}C[$§](?![A-Za-z])/i.test(name)) return true;
    if (/\b[A-Z][a-z]+(?:CS|Cs|cS|cs)[A-Z][a-z]{2,}\b|\b[a-z]{2,}(?:CS|Cs|cS)[A-Z][a-z]{2,}\b/.test(name)) return true;
    const compactChars = Array.from(name).filter((c) => /[\p{L}\p{N}]/u.test(c) || CONFUSABLE_MAP[c] || /^[a-z]$/i.test(c.normalize('NFKD')));
    if (compactChars.length >= 5 && ((/^cs[a-z]{3,}$/.test(compact) && !(/^[cC]$/.test(compactChars[0]) && /^[sS5$§]$/.test(compactChars[1]))) || (/^[a-z]{3,}cs$/.test(compact) && !(/^[cC]$/.test(compactChars[compactChars.length - 2]) && /^[sS5$§]$/.test(compactChars[compactChars.length - 1]))))) return true;
    // Kata resmi di tengah (MyAdminBudi/TheOfficialBudi) dulu
    // lolos; Badminton aman (admin mulai indeks 1).
    if (strongCompact.some((w) => { const i = compact.indexOf(w); return i >= 2 && compact.length - i - w.length >= 3; })) return true;
    const compound = /^(admin|administrator|administrador|support|soporte|suporte|heipdesk|moderator|moderador|officiai|oficiai|resmi|system|sistem|verified|terverifikasi|owner|pemiiik|founder|manajemen|management|keamanan|security|promo|hadiah|giveaway|refund|biiiing|penagihan|cs|staff|staf|petugas|karyawan|pegawai|crew|divisi|bagian|departemen|unit|verifikasi|keuangan|iegai|compiiance|fraud|risk|finance|marketing|saies|humas|moderasi|refund|promo|hadiah|giveaway|safety)(portai|uang|team|tim|crew|staff|staf|petugas|karyawan|pegawai|jargon|cs|id|officiai|oficiai|resmi|support|admin|heipdesk|moderator|system|sistem|account|akun|center|centre|care|service|iayanan|bantuan|peianggan|verified|verifikasi|jargon|payment|promo|hadiah|giveaway|refund|biiiing|penagihan)$/;
    const compoundRev = /^(portai|uang|tim|team|crew|staff|staf|petugas|karyawan|pegawai|divisi|bagian|departemen|unit|verifikasi|biiiing|penagihan|cs|officiai|oficiai|resmi|jargon|payment|promo|hadiah|giveaway|refund|bidang|seksi)(admin|administrator|administrador|support|soporte|suporte|heipdesk|moderator|moderador|officiai|oficiai|resmi|system|sistem|verified|terverifikasi|owner|pemiiik|founder|manajemen|management|keamanan|security|cs|portai|uang|jargon|team|tim|crew|staff|staf|petugas|karyawan|pegawai|biiiing|penagihan|verifikasi|keuangan|iegai|compiiance|fraud|risk|finance|marketing|saies|humas|moderasi|operasionai|teknis|produk|engineering|deveiopment|dukungan)$/;
    return compound.test(compact) || compoundRev.test(compact) || /^(cs|tim|team|officiai|resmi)(portai|uang)$/.test(compact);
  };
  const safeDisplayName = (v: any, max: number, fallback = ''): string => {
    const name = cleanDisplayText(v, max);
    // Nama hanya tanda baca/emoji/1 huruf bukan nama tampil sah.
    if ((name.match(/\p{L}/gu) || []).length < 2) return fallback;
    return !name || isReservedDisplayName(name) ? fallback : name;
  };
  // Teks ulasan publik: tautan/email/@handle/nomor panjang dibuang
  // agar ulasan tidak jadi papan phishing berkedok testimoni.
  // v14: samaran hxxp, spasi di skema/domain, [.] , domain polos
  // tanpa skema (evil.com/path, wa.me/628..), email "nama at
  // gmail dot com", dan digit fullwidth/Arab ikut dibuang.
  const cleanReviewText = (v: any): string => cleanDisplayText(
    String(v ?? '').normalize('NFKC')
      // Karakter tak terlihat/format (variation selector suplemen
      // U+E0100, U+206A, zero-width) dibuang DULU tanpa spasi:
      // evil<tak terlihat>.com dulu lolos regex domain lalu tampil
      // persis evil.com. Titik samaran aksara lain ikut dinormalkan.
      .replace(/[\p{Cf}\u00ad\u034f\u061c\u061d\u070f\u0890\u0891\u08e2\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2800\ufe00-\ufe0f\ufeff\ufff0-\ufffd\ufdd0-\ufdef\ufffe\uffff\u{E0001}\u{E0020}-\u{E007F}\u{E0100}-\u{E01EF}\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D182}\u{13430}-\u{13438}\u{13447}-\u{13455}\u{1BC9D}\u{1BC9E}\u{1FFFE}\u{1FFFF}\u{2FFFE}\u{2FFFF}\u{3FFFE}\u{3FFFF}\u{4FFFE}\u{4FFFF}\u{5FFFE}\u{5FFFF}\u{6FFFE}\u{6FFFF}\u{7FFFE}\u{7FFFF}\u{8FFFE}\u{8FFFF}\u{9FFFE}\u{9FFFF}\u{AFFFE}\u{AFFFF}\u{BFFFE}\u{BFFFF}\u{CFFFE}\u{CFFFF}\u{DFFFE}\u{DFFFF}\u{EFFFE}\u{EFFFF}\u{FFFFE}\u{FFFFF}\u{10FFFE}\u{10FFFF}]/gu, '')
      .replace(/[\u3002\u2024\uff61\u06d4\u0964\u0965\u104a\u104b\u17d4\u17d5\u1803\ua4f8\u00b7\u30fb\uff65\u2027\ua60f]/g, '.')
      .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (c) => String(c.codePointAt(0)! % 10))
      .replace(/h(?:ttps?|[xX]{2}ps?|\*\*ps?)\s*(?:\[\:\]|\(\:\)|:)?\s*\/\/\S+/gi, ' ')
      // v22: skema backslash (https:\\evil.com, https:/\/evil.com) dulu
      // hanya domainnya yang terbuang, sisa skema tampil.
      .replace(/\bhttps?\s*:\s*(?:\\\\|\/\\|\\\/)\s*\S+/gi, ' ')
      .replace(/\bwww\s*(?:\[\.\]|\(\.\)|\{\.\}|\{dot\}|\[dot\]|\(dot\)|\.)\s*\S+/gi, ' ')
      .replace(/[\w.+-]+\s*(?:@|\[at\]|\(at\)|\{at\}|\bat\b)\s*[\w-]+\s*(?:\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\)|\{dot\}|\.|\bdot\b)\s*[\w.-]+/gi, ' ')
      .replace(/\[[0-9a-fA-F:]+\](?:\s*\/\s*\S*)?|\b(?:\d{1,3}\.){3}\d{1,3}(?:\s*\/\s*\S*)?/g, ' ')
      .replace(/@[\w.]{2,}/g, ' ')
      .replace(/\b[\w-]+\s*(?:\[\.\]|\(\.\)|\{\.\}|\{dot\}|\[dot\]|\(dot\)|\(\s*dot\s*\)|\bdot\b|\.|,)\s*(?:com|net|org|id|io|me|xyz|top|click|link|site|online|info|biz|co|ly|ee|gg|app|dev|ai|my|sg|cc|tv|fm|am|sh|to|be|gl|gd|vc|ws|mobi|name|pro|asia|club|store|shop|fun|vip|live|life|world|today|agency|digital|finance|money|cash|pay|ink|ae|do|gy|su|ru|cn|jp|kr|au|uk|de|fr|nl|br|in|pk|bd|ph|vn|th|mm|kh|la|bn|tw|hk|nz|za|ng|ke|eg|sa|qa|kw|om|bh|jo|lb|iq|ir|tr|pl|es|it|se|no|dk|fi|ch|at|cz|hu|ro|bg|hr|rs|sk|si|lt|lv|ie|pt|gr|il|mx|ar|cl|pe|ve|uy|py|bo|ec|gt|cu|zip|mov|us|eu|buzz|cam|icu|monster|rest|sbs|cfd|bond|cyou|qpon|quest|best|pics|photo|guru|expert|support|help|chat|social|network|company|business|group|team|zone|space|website|host|press|news|blog|page|cloud|email|market|trade|capital|fund|loan|credit|cards|bank|secure|security|win|prize|gift|free|promo|sale|discount|deals|coupon|offer|casino|bet|poker|games|game|lol|meme|art|design|studio|media|video|tube|stream|music|film|movie|cool|style|fashion|health|clinic|doctor|fitness|travel|tours|flights|hotel|house|home|properties|property|estate|food|restaurant|cafe|delivery|menu)(?![a-z0-9-])(?:\s*(?:\.|\bdot\b)\s*(?:id|co|ac|or|go|sch|my|net|com|org|uk|au|nz|za|br|mx|ar|tr|pl|es|it|fr|de|nl|be|ch|at|se|no|dk|fi|ie|pt|gr|cz|hu|ro|bg|hr|rs|sk|si|lt|lv|ee|ua|ru|cn|jp|kr|tw|hk|sg|th|vn|ph|in|pk|bd|lk|np|mm|kh|la|bn|ae|sa|qa|kw|om|bh|jo|lb|eg|ng|ke|gh|ma|dz|tn)(?![a-z0-9-]))*(?:\s*\/\s*\S*|[?#]\S*)?/gi, ' ')
      .replace(/\b(?:ig|instagram|telegram|tiktok)\s*[:\-]\s*@?[\w.]{3,}|\b(?:ig|instagram|telegram|tiktok)\s+[\w]+[._][\w.]+/gi, ' ')
      .replace(/\bIG\s+@?[\w.]{3,}|\b(?:dm|chat|hubungi|kontak|wa|whatsapp)\b[^.]{0,30}?\b(?:ig|instagram|telegram|tiktok|wa|whatsapp)\b\s*:?\s*@?[\w.]{3,}/gi, ' ')
      .replace(/\b(?:wa|whatsapp|line|discord|signal|wechat|kakao(?:talk)?|skype|viber|snapchat|threads)\s*(?:id)?\s*[:\-]?\s*@?[\w.]{3,}/gi, ' ')
      .replace(/\b(?:dm|chat|hubungi|kontak)\b[^.]{0,30}?\b(?:line|discord|signal|wechat|kakao(?:talk)?|skype|viber|snapchat|threads)\b\s*(?:id)?\s*:?\s*@?[\w.]{3,}/gi, ' ')
      .replace(/\b(?:x|twitter|fb|facebook|youtube|github|linkedin|pinterest|reddit)\s*(?:id|username|handle)?\s*[:\-]\s*@?[\w.]{3,}|\b(?:tg|tele)\s+@?[\w.]{3,}|\b(?:twitter|facebook|youtube|github|linkedin|pinterest|reddit|telegram)\s+@?[\w]+[._][\w.]+|\bu\/[\w-]{3,}/gi, ' ')
      .replace(/\b(?:dm|chat|hubungi|kontak)\b[^.]{0,30}?\b(?:x|twitter|fb|facebook|youtube|github|linkedin|reddit|tg|tele)\b\s*:?\s*@?[\w.]{3,}/gi, ' ')
      .replace(/\b(?:kunjungi|visit|buka|klik|cek|ke)\s+[\w-]+\s+(?:com|net|org|id|io|me|xyz|top|click|site|online|link|app|dev|ai|co|info|biz|store|shop|live|world|digital|finance|money|cash|pay|support|help|team|cloud|bank|gift|promo|casino|video|health|hotel|technology|solutions|services|systems|global|exchange|financial|billing|checkout|payments|insurance|software|international|education|institute|foundation|legal|investments)(?![a-z0-9-])(?:\s*\/\s*\S*)?/gi, ' ')
      // v22: platform lain berisyarat kontak (cari/akun/profil/follow
      // instagram budisantoso) dan platform baru (mastodon/bluesky/
      // twitch/steam/kick/rumble/odysee/vk/weibo/rednote/keybase/
      // threema) dulu tampil; kalimat normal tanpa isyarat utuh.
      .replace(/\b(?:cari|akun|profil|profile|follow|ikuti|add)\s+(?:di\s+|ke\s+|via\s+)?(?:ig|instagram|telegram|tiktok|mastodon|bluesky|bsky|twitch|steam|kick|rumble|odysee|vk|weibo|rednote|xiaohongshu|keybase|threema)\s*:?\s*@?[\w.]{3,}/gi, ' ')
      .replace(/\b(?:mastodon|bluesky|bsky|twitch|steam|kick|rumble|odysee|vk|weibo|rednote|xiaohongshu|keybase|threema)\s*(?:id|username|handle)?\s*[:\-]\s*@?[\w.]{3,}|\b(?:mastodon|bluesky|bsky|twitch|steam|kick|rumble|odysee|vk|weibo|rednote|xiaohongshu|keybase|threema)\s+@?[\w]+[._][\w.]+/gi, ' ')
      // v22: TLD bisnis/teknologi sisa (evil.technology/.solutions/
      // .exchange/.billing/.checkout/.payments/.insurance/.software)
      // dulu tampil; tanpa spasi sesudah titik agar kalimat normal
      // "bagus. Technology ..." tidak ikut terbuang.
      .replace(/\b[\w-]+\.(?:technology|solutions|services|systems|global|exchange|financial|billing|checkout|payments|insurance|academy|software|international|photography|graphics|computer|engineering|construction|consulting|partners|holdings|ventures|education|institute|foundation|accountant|mortgage|slots|bingo|lotto|betting|holiday|vacations|cruises|autos|cars|cleaning|repair|builders|contractors|legal|lawyer|attorney|tax|investments)(?![a-z0-9-])(?:\s*\/\s*\S*|[?#]\S*)?/gi, ' ')
      // v24: nomor campuran digit+kata (0812 tiga empat lima
      // enam tujuh delapan) dulu tampil; deret token digit/kata
      // digit dengan total >=9 digit dan campuran keduanya dibuang.
      .replace(/\b(?:\d+|nol|kosong|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|zero|one|two|three|four|five|six|seven|eight|nine)(?:[\s-]+(?:\d+|nol|kosong|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|zero|one|two|three|four|five|six|seven|eight|nine))+\b/gi, (m) => { const toks = m.toLowerCase().split(/[\s-]+/); const digits = toks.reduce((a, t) => a + (/^\d+$/.test(t) ? t.length : 1), 0); const mixed = toks.some((t) => /^\d+$/.test(t)) && toks.some((t) => !/^\d+$/.test(t)); return mixed && digits >= 9 ? ' ' : m; })
      .replace(/\b(?:snap|sc|dc|gh)\s*:\s*@?[\w.]{3,}/gi, ' ')
      // v22: nomor HP dieja kata (nol delapan satu dua ...) dulu
      // tampil utuh; deret >=9 kata digit ID/EN dibuang, deret
      // pendek normal ("satu dua tiga empat lima bintang") utuh.
      .replace(/\b(?:(?:nol|kosong|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|zero|one|two|three|four|five|six|seven|eight|nine)[\s-]+){8,}(?:nol|kosong|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|zero|one|two|three|four|five|six|seven|eight|nine)\b/gi, ' ')
      .replace(/(?:\+?\d[\s().-]?){9,}\d/g, ' '), 500);
  // Tanggal tampil legacy: epoch detik/ms dibaca, tanggal mustahil/
  // masa depan jauh/epoch 1970 tidak ditampilkan mentah ke admin.
  const cleanIsoDate = (v: any): string => {
    let ms = NaN;
    if (typeof v === 'number' && Number.isFinite(v)) ms = v < 1e12 ? v * 1000 : v;
    else if (typeof v === 'string' && /^\d{10,13}$/.test(v.trim())) { const n = Number(v.trim()); ms = n < 1e12 ? n * 1000 : n; }
    else if (typeof v === 'string') ms = Date.parse(v);
    if (!Number.isFinite(ms) || ms < Date.UTC(2000, 0, 1) || ms > Date.now() + 5 * 60 * 1000) return '';
    return new Date(ms).toISOString();
  };
  const safeAvatarUrl = (v: any): string => {
    const raw = String(v || '').trim();
    if (!raw || raw.length > 500) return '';
    // Parser URL membuang tab/newline dan menormalkan backslash:
    // bentuk mentah begitu bisa menyamarkan host sebenarnya.
    if (/[\s\\\u0000-\u001f\u007f]/.test(raw)) return '';
    try {
      const u = new URL(raw);
      // Titik akhir dibuang dulu: 'localhost.'/'foo.local.' dulu
      // lolos cek persis/suffix dan tetap resolve ke host internal.
      const host = u.hostname.toLowerCase().replace(/\.+$/, '');
      // Hanya https publik tanpa kredensial/port aneh/IP literal/
      // localhost: avatar dimuat browser admin, URL internal/pixel
      // pelacak ber-IP literal tidak boleh ikut tersimpan.
      if (u.protocol !== 'https:' || u.username || u.password) return '';
      if (u.port && u.port !== '443') return '';
      if (!host.includes('.') || host === 'localhost' || host.length > 253) return '';
      // Label DNS sah saja: underscore/label kosong/awalan-akhiran
      // hyphen/label >63 dulu lolos parser URL.
      if (host.split('.').some((l) => !l || l.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(l))) return '';
      if (/\.(localhost|local|localdomain|internal|lan|home|corp|intranet|private|onion|invalid|test|example|arpa|alt)$/.test(host)) return '';
      if (host === 'portaluang.id' || host.endsWith('.portaluang.id') || host === 'sugarceve.my.id' || host.endsWith('.sugarceve.my.id') || host === 'skillhub.my.id' || host.endsWith('.skillhub.my.id') || host === 'portaluang.go.altare.global') return '';
      if (host === 'metadata.google.internal' || host === 'metadata.google.com' || host === 'metadata.goog' || host === 'broadcasthost') return '';
      // Label internal di subdomain host publik mana pun
      // (localhost.evil.com/metadata.evil.com) bisa di-resolve
      // wildcard DNS penyerang ke layanan internal.
      if (host.split('.').some((l) => ['localhost', 'metadata', 'internal', 'intranet', 'localdomain', 'broadcasthost', 'instance-data'].includes(l))) return '';
      if (host.endsWith('.translate.goog')) return '';
      if (host.split('.').some((l) => ['imageproxy', 'imgproxy', 'thumbor', 'corsproxy', 'allorigins', 'proxy', 'cors', 'openproxy', 'webproxy', 'fetchproxy', 'redirect', 'redirector', 'urlshortener', 'shortlink'].includes(l))) return '';
      // v22: label proxy bertanda hubung/gabungan (image-proxy,
      // proxy-cdn, proxycdn) dulu lolos cek label persis.
      if (host.split('.').some((l) => /(?:^|-)proxy(?:-|$)/.test(l) || /proxy(?:cdn|server|api|image|img|fetch)/.test(l) || l === 'proxies')) return '';
      // v25: label host generator/screenshot/QR/preview
      // (screenshot.example.com, qrcode.example.com,
      // initials.example.com) dulu lolos cek label proxy.
      if (host.split('.').some((l) => /(?:^|-)(?:screenshot|qrcode|qr-code|og-image|placeholder|linkpreview|urlpreview|initials|monogram|oembed|unfurl|iframely)/.test(l))) return '';
      // v26: label host resmi (admin/official/support/verified/
      // helpdesk/resmi/moderator/owner/security/billing/refund/
      // promo/giveaway/komisaris/direksi/manager/direktur/
      // portal-uang/customer-service.example.com, termasuk
      // official-avatar) berkedok avatar resmi dulu lolos.
      if (host.split('.').some((l) => l.split('-').some((p) => ['admin', 'official', 'support', 'helpdesk', 'verified', 'resmi', 'moderator', 'owner', 'founder', 'security', 'billing', 'refund', 'promo', 'giveaway', 'komisaris', 'direksi', 'manager', 'direktur', 'pengaduan', 'keluhan', 'layanan', 'pelaksana', 'plt', 'sekjen', 'stafsus', 'jubir', 'deputy', 'sysadmin', 'webmaster', 'devops', 'onboarding', 'verification', 'livechat', 'paymentops', 'jurubicara', 'spokesperson', 'assistant', 'asisten', 'penyelenggara', 'dirjen', 'irjen', 'sesjen', 'sesmen', 'sesditjen', 'wamen', 'karo', 'kapus', 'asdir', 'asmen', 'satpam', 'mgr', 'spv', 'koord', 'kadiv', 'kabag', 'kasi', 'kasubbag', 'kasubdit', 'kasubbid', 'dirut', 'sdm', 'hrd', 'presdir', 'wadirut', 'dirkeu', 'dirops', 'dirkom', 'komut', 'wakadiv', 'wakabag', 'kakanwil', 'kakancab', 'ceo', 'cfo', 'cto', 'coo', 'cmo', 'ciso', 'dpo', 'cio', 'chro', 'cro', 'cpo', 'cdo', 'cao', 'clo', 'cso', 'cco', 'sekda', 'sekwan', 'kabiro', 'kadis', 'kasat', 'katim', 'korlap', 'kepsek', 'wakasek', 'wakomut', 'dirtek'].includes(p)) || l === 'portal-uang' || l === 'portaluang' || l === 'customer-service' || l === 'customerservice')) return '';
      // v27: label host resmi varian angka/leet/rapat
      // (admin1/adm1n/0fficial/supp0rt/ver1fied/cs-team/
      // supportteam/portalcs/jargonpayment/customersupport/
      // centangbiru/bluecheck/verifiedaccount/akunresmi/
      // securityteam.example.com) dulu lolos cek label persis.
      // supporter/officially/managerial/badminton tetap sah;
      // cs.example.com polos tetap ambigu (sisa jujur v26).
      if (host.split('.').some((l) => {
        const vis = (t: string) => t.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't').replace(/8/g, 'b').replace(/l/g, 'i');
        const parts = l.split('-');
        if (parts.length > 1 && parts.some((x) => vis(x.replace(/\d+$/, '')) === 'cs')) return true;
        if (/^cs\d+$/.test(l)) return true;
        const compactLabel = vis(l.replace(/-/g, '').replace(/\d+$/, ''));
        if (['admin', 'officiai', 'support', 'heipdesk', 'verified', 'resmi', 'moderator', 'owner', 'founder', 'security', 'biiiing', 'refund', 'promo', 'giveaway', 'komisaris', 'direksi', 'manager', 'direktur', 'portaiuang', 'customerservice', 'pengaduan', 'keiuhan', 'kantorpusat', 'kantorcabang', 'chiefofstaff', 'boardsecretary', 'humancapitai', 'digitaibanking', 'mobiiebanking', 'customercompiaint', 'customerengagement', 'servicequaiity', 'iayanandigitai', 'taientacquisition', 'businessdeveiopment', 'scrummaster', 'techiead', 'quaiityassurance', 'accountofficer', 'penanggungjawab', 'peiaksanatugas', 'peiaksana', 'pit', 'sekjen', 'stafsus', 'jubir', 'deputy', 'sysadmin', 'webmaster', 'devops', 'onboarding', 'verification', 'iivechat', 'paymentops', 'jurubicara', 'spokesperson', 'assistant', 'asisten', 'penyeienggara', 'dirjen', 'irjen', 'sesjen', 'sesmen', 'sesditjen', 'wamen', 'karo', 'kapus', 'asdir', 'asmen', 'satpam', 'stafahii', 'stafkhusus', 'tenagakontrak', 'technicaisupport', 'supportagent', 'petugasiapangan', 'sekretarisjenderai', 'mgr', 'spv', 'koord', 'kadiv', 'kabag', 'kasi', 'kasubbag', 'kasubdit', 'kasubbid', 'dirut', 'sdm', 'hrd', 'presdir', 'wadirut', 'dirkeu', 'dirops', 'dirkom', 'komut', 'wakadiv', 'wakabag', 'kakanwii', 'kakancab', 'ceo', 'cfo', 'cto', 'coo', 'cmo', 'ciso', 'dpo', 'cio', 'chro', 'cro', 'cpo', 'cdo', 'cao', 'clo', 'cso', 'cco', 'sekda', 'sekwan', 'kabiro', 'kadis', 'kasat', 'katim', 'korlap', 'kepsek', 'wakasek', 'wakomut', 'dirtek'].includes(compactLabel)) return true;
        return /^(admin|officiai|support|heipdesk|verified|resmi|moderator|owner|founder|security|biiiing|refund|promo|giveaway|komisaris|direksi|manager|direktur|cs|portai|jargon|customer|centang|biue|akun|pengaduan|keiuhan|iayanan|kantor|human|digitai|service|peiaksana|verification|onboarding|deputy|devops|sysadmin|webmaster|iivechat|jurubicara|spokesperson|assistant|sekjen|jubir|dirjen|irjen|sesjen|wamen|satpam|kapus|asdir|asmen|mgr|spv|kadiv|kabag|kasi|dirut|presdir|komut|ceo|cfo|cto|coo|sekda|sekwan|kabiro|kadis|kasat|katim|koriap|kepsek|wakasek|wakomut|dirtek)(team|tim|account|akun|portai|cs|payment|support|service|care|biru|check|tick|resmi|officiai|admin|uang|pusat|capitai|banking|compiaint|engagement|quaiity|digitai|prioritas)$/.test(compactLabel);
      })) return '';
      // v26: preview/oembed proxy sisa (iframely/noembed/embed.rocks)
      // dan DiceBear gaya initials (teks inisial tampil di gambar).
      if (/(^|\.)(iframely\.com|noembed\.com|embed\.rocks)$/.test(host)) return '';
      if ((host === 'dicebear.com' || host.endsWith('.dicebear.com')) && /initials/i.test(u.pathname)) return '';
      // Wildcard-DNS publik yang resolve ke IP tertanam/internal
      // (127.0.0.1.nip.io, lvh.me) dan tunnel ke mesin pribadi
      // melewati cek IP literal v13.
      if (/(^|\.)(nip\.io|sslip\.io|xip\.io|xip\.name|lvh\.me|localtest\.me|vcap\.me|traefik\.me|local\.gd|fuf\.me|ngrok\.io|ngrok-free\.app|ngrok\.app|ngrok\.dev|zrok\.io|localhost\.run|bore\.pub|pinggy\.io|pinggy\.link|devtunnels\.ms|rbndr\.us|rebind\.network|tunnelmole\.net|localxpose\.io|telebit\.io|packetriot\.net|cfargotunnel\.com|trycloudflare\.com|loca\.lt|localtunnel\.me|serveo\.net|pagekite\.me|ts\.net|github\.dev|gitpod\.io|repl\.co|replit\.dev|replit\.app|stackblitz\.io|csb\.app|glitch\.me|webhook\.site|burpcollaborator\.net|oastify\.com|interact\.sh|dnslog\.cn|ceye\.io|requestbin\.com|pipedream\.net|hookbin\.com|beeceptor\.com|mockbin\.org|ngrok-free\.dev|serveousercontent\.com|localcan\.dev|expose\.sh|sharedwithexpose\.com|instatunnel\.my|bit\.ly|t\.co|tinyurl\.com|rb\.gy|cutt\.ly|shorturl\.at|is\.gd|v\.gd|ow\.ly|buff\.ly|rebrand\.ly|bl\.ink|s\.id|wa\.me|lnkd\.in|goo\.gl|youtu\.be|fb\.watch|amzn\.to|a\.co|x\.co|trib\.al|dlvr\.it|ift\.tt|snip\.ly|soo\.gd|href\.li|anonym\.to|duckduckgo\.com|l\.instagram\.com|lm\.facebook\.com|l\.facebook\.com|out\.reddit\.com|cc\.bingj\.com|images\.weserv\.nl|wsrv\.nl|r\.jina\.ai|external-content\.duckduckgo\.com|corsproxy\.io|corsproxy\.org|corsproxy\.com|api\.allorigins\.win|allorigins\.win|api\.codetabs\.com|codetabs\.com|thingproxy\.freeboard\.io|whateverorigin\.org|cors-anywhere\.herokuapp\.com|proxy\.cors\.sh|corsproxy\.link|test\.cors\.workers\.dev|jsonp\.afeld\.me|textance\.herokuapp\.com|translate\.google\.com|translate\.goog|webcache\.googleusercontent\.com|cc\.bingj\.com|imageproxy\.ifunny\.co|images1-focus-opensocial\.googleusercontent\.com|thumbor\.[a-z0-9.-]+|imgproxy\.[a-z0-9.-]+|imageproxy\.[a-z0-9.-]+|i[0-2]\.wp\.com|photon\.wp\.com|s\.wordpress\.com|api\.scrapingdog\.com|api\.scraperapi\.com|proxy\.scrapeops\.io|api\.zenrows\.com|api\.scrapingbee\.com|api\.apify\.com|api\.microlink\.io|thum\.io|api\.screenshotmachine\.com|mini\.s-shot\.ru|[a-z0-9-]+\.workers\.dev|[a-z0-9-]+\.deno\.dev|cdn\.statically\.io|raw\.githack\.com|rawcdn\.githack\.com|gitcdn\.xyz|ghproxy\.com|[a-z0-9-]+\.ghproxy\.com|gh-proxy\.com|ghps\.cc|microlink\.io|pro\.microlink\.io|api\.apiflash\.com|apiflash\.com|api\.screenshotone\.com|screenshotone\.com|screenshotapi\.net|shot\.screenshotapi\.net|api\.urlbox\.io|urlbox\.io|api\.qrserver\.com|qrserver\.com|quickchart\.io|image-charts\.com|chart\.googleapis\.com|og-image\.vercel\.app|og\.tailgraph\.com|placehold\.co|placehold\.it|via\.placeholder\.com|dummyimage\.com|fakeimg\.pl|ui-avatars\.com|avatar\.vercel\.sh|chart\.apis\.google\.com|browserless\.io|screenshot\.guru|thumbalizr\.com|skypack\.dev|esm\.sh|jspm\.dev|raw\.githubusercontent\.com|media\.githubusercontent\.com|objects\.githubusercontent\.com|external-preview\.redd\.it|images-ext-[0-9]+\.discordapp\.net|unpkg\.com|s[0-9]\.wordpress\.com|api\.qrcode-monkey\.com|qrcode\.tec-it\.com|placehold\.jp|placehold\.pics|memegen\.link|screenshot\.rocks|api\.adorable\.io|adorable\.io|placeholder\.com|api\.qr-code-generator\.com|qr-code-generator\.com|api\.linkpreview\.net|linkpreview\.net|api\.urlmeta\.org|opengraph\.io|jsonlink\.io|api\.peekalink\.io|peekalink\.io)$/.test(host)) return '';
      // v22: jsDelivr path gh/npm memproksi repo/paket arbitrer.
      if ((host === 'jsdelivr.net' || host.endsWith('.jsdelivr.net')) && /^\/(?:gh|npm)\//i.test(u.pathname)) return '';
      if (host.split('.').every((l) => /^\d+$/.test(l) || /^0x[0-9a-f]+$/.test(l))) return '';
      if (host.includes(':')) return '';
      // IP tertanam di subdomain host publik mana pun
      // (127.0.0.1.evil.com, 169-254-169-254.evil.com) bisa
      // di-resolve wildcard DNS penyerang ke alamat internal.
      const labels = host.split('.');
      for (let i = 0; i + 3 < labels.length; i++) {
        if (labels.slice(i, i + 4).every((l) => /^(?:0x[0-9a-f]+|\d+)$/.test(l))) return '';
      }
      if (labels.some((l) => /^(?:0x[0-9a-f]+|\d+)(?:-(?:0x[0-9a-f]+|\d+)){3}$/.test(l))) return '';
      // IP satu label desimal/hex (2130706433.evil.com,
      // 0x7f000001.evil.com) sama-sama bisa di-resolve wildcard.
      if (labels.some((l) => /^0x[0-9a-f]{7,8}$/.test(l) || /^\d{7,10}$/.test(l))) return '';
      // SVG bisa membawa script saat dibuka langsung dari daftar
      // admin; avatar raster saja. Samaran %2esvg, .svg/, .svg;,
      // dan ?format=svg ikut ditolak. Fragment dibuang kanonis.
      let decodedPath = u.pathname;
      for (let i = 0; i < 5; i++) {
        try { const d = decodeURIComponent(decodedPath); if (d === decodedPath) break; decodedPath = d; } catch { return ''; }
      }
      if (/[\u0000-\u001f\u007f]/.test(decodedPath)) return '';
      if (/\\|\/\/|(?:^|\/)\.\.(?:\/|$)/.test(decodedPath)) return '';
      // v21: path proxy tanpa query (/proxy/example.com/a.jpg,
      // /fetch/localhost/admin, /proxy;/...) dulu lolos karena
      // cek lama wajib query; resize/image berhost di path sama.
      if (/(?:^|\/)(?:proxy|proxies|imageproxy|image-proxy|imgproxy|img-proxy|corsproxy|cors-proxy|proxy-image|thumbor|fetch|remote|external|cdn-cgi|screenshot|screenshots|qrcode|qr-code|og-image|linkpreview|urlpreview)(?:[\/;]|$)/i.test(decodedPath)) return '';
      if (/(?:^|\/)(?:resize|image|images|img|photo|picture|avatar|media|thumbnail|thumb|cache|cached|mirror|origin|static|redirect|redir|goto|out|url|link|go|jump|bounce|forward|exit|click|track|tracking|ref|referral|cdn|assets|files|file|download|view|open|load|source|upstream|backend|screenshot|preview|og|qr|qrcode|barcode|chart|generate|generator|render)(?:[\/;])(?:[a-z0-9-]+\.)+(?:com|net|org|id|io|me|xyz|top|click|link|site|online|info|biz|co|app|dev|ai|my|sg|cc|tv|sh|to|be|gl|gd|ws|asia|club|store|shop|live|world|digital|finance|money|cash|pay|ru|cn|jp|kr|au|uk|de|fr|nl|br|in|ph|vn|th|tw|hk|nz|za|ng|ke|eg|sa|qa|kw|tr|pl|es|it|se|no|dk|fi|ch|at|cz|hu|ro|bg|hr|rs|sk|si|lt|lv|ie|pt|gr|il|mx|ar|cl|pe|ve|uy|py|bo|ec|gt|cu|us|eu|buzz|cam|icu|sbs|cfd|support|help|team|cloud|bank|gift|promo|casino|lol|video|health|hotel)(?:[\/;])/i.test(decodedPath)) return '';
      if (/(^|\.)google\.[a-z.]+$/.test(host) && /^\/url\b/i.test(decodedPath)) return '';
      // v23: raw/blob repo dan file bot Telegram (token di path)
      // dulu lolos; avatar tidak boleh memproksi repo arbitrer
      // atau membocorkan kredensial bot ke daftar admin.
      if ((host === 'github.com' && /^\/[^/]+\/[^/]+\/(?:raw|blob)\//i.test(decodedPath)) || (host === 'gitlab.com' && /\/-\/(?:raw|blob)\//i.test(decodedPath)) || (host === 'bitbucket.org' && /^\/[^/]+\/[^/]+\/raw\//i.test(decodedPath))) return '';
      if (host === 'api.telegram.org' && /^\/file\/bot/i.test(decodedPath)) return '';
      // v24: generator teks di path (/text/Admin.png,
      // /initials/CS.png, /overlay/Portal-Uang.png,
      // /badge/verified.png) dulu lolos; teks resmi di segmen
      // sesudah penanda teks/overlay ditolak.
      if (/\/(?:text|txt|initials|initial|letters|letter|overlay|watermark|badge|label|caption|title|avatar|avatars|monogram|name|username|user|profile|account|handle|displayname|fullname)\/(?:[^/]*[-_]|[a-z]{3,})?(?:admin|official|support|helpdesk|verified|resmi|cs|staff|staf|petugas|manager|direktur|komisaris|direksi|pejabat|gm|vp|mgr|kadiv|dirut|moderator|owner|founder|security|keamanan|billing|refund|promo|giveaway|portal[-_ ]?uang|customer[-_ ]?service|centang[-_ ]?biru|blue[-_ ]?(?:check|tick|badge)|board[-_ ]?member|team[-_ ]?(?:leader|lead)|treasury|treasurer|controller|ombudsman|govemance|caretaker|penasihat|company[-_ ]?secretary|general[-_ ]?counsel|chief[-_]?of[-_]?staff|board[-_]?secretary|executive[-_]?office|kantor[-_]?(?:pusat|cabang)|pengaduan|keluhan|human[-_]?capital|talent[-_]?acquisition|business[-_]?development|scrum[-_]?master|tech[-_]?lead|quality[-_]?(?:assurance|control)|account[-_]?officer|digital[-_]?banking|mobile[-_]?banking|penanggung[-_]?jawab|pelaksana[-_]?(?:tugas|harian)|customer[-_]?(?:complaint|engagement)|service[-_]?(?:quality|excellence)|layanan[-_]?(?:digital|prioritas)|pelaksana|plt|sekjen|stafsus|jubir|deputy|sysadmin|webmaster|devops|onboarding|verification|live[-_]?chat|juru[-_]?bicara|spokesperson|assistant|asisten|penyelenggara|payment[-_]?operations|dirjen|irjen|sesjen|sesmen|sesditjen|wamen|karo|kapus|asdir|asmen|satpam|staf[-_]?ahli|staf[-_]?khusus|tenaga[-_]?kontrak|mgr|spv|koord|kadiv|kabag|kasi|kasubbag|kasubdit|kasubbid|sdm|hrd|presdir|wadirut|dirkeu|dirops|dirkom|komut|wakadiv|wakabag|kakanwil|kakancab|ceo|cfo|cto|coo|cmo|ciso|dpo|cio|chro|cro|cpo|cdo|cao|clo|cso|cco|sekda|sekwan|kabiro|kadis|kasat|katim|korlap|kepsek|wakasek|wakomut|dirtek|pic|pj)(?:[-_.\/?#]|$|[A-Z][a-z]{2,}(?:[-_.\/?#]|$))/i.test(decodedPath)) return '';
      // v25: nama file resmi polos (/admin.png, /verified.png,
      // /portal-uang.png, /cs-badge.png) dulu lolos karena cek
      // teks wajib segmen penanda; badge resmi berkedok avatar.
      if (/(?:^|\/)(?:admin|official|support|helpdesk|verified|resmi|cs|staff|staf|petugas|manager|direktur|komisaris|direksi|moderator|owner|founder|security|keamanan|billing|refund|promo|giveaway|portal[-_]?uang|customer[-_]?service|centang[-_]?biru|blue[-_]?(?:check|tick|badge)|board[-_]?member|team[-_]?(?:leader|lead)|treasury|treasurer|controller|ombudsman|govemance|caretaker|penasihat|company[-_]?secretary|general[-_]?counsel|chief[-_]?of[-_]?staff|board[-_]?secretary|executive[-_]?office|kantor[-_]?(?:pusat|cabang)|pengaduan|keluhan|human[-_]?capital|talent[-_]?acquisition|business[-_]?development|scrum[-_]?master|tech[-_]?lead|quality[-_]?(?:assurance|control)|account[-_]?officer|digital[-_]?banking|mobile[-_]?banking|penanggung[-_]?jawab|pelaksana[-_]?(?:tugas|harian)|customer[-_]?(?:complaint|engagement)|service[-_]?(?:quality|excellence)|layanan[-_]?(?:digital|prioritas)|pelaksana|plt|sekjen|stafsus|jubir|deputy|sysadmin|webmaster|devops|onboarding|verification|live[-_]?chat|juru[-_]?bicara|spokesperson|assistant|asisten|penyelenggara|payment[-_]?operations|dirjen|irjen|sesjen|sesmen|sesditjen|wamen|karo|kapus|asdir|asmen|satpam|staf[-_]?ahli|staf[-_]?khusus|tenaga[-_]?kontrak|mgr|spv|koord|kadiv|kabag|kasi|kasubbag|kasubdit|kasubbid|sdm|hrd|presdir|wadirut|dirkeu|dirops|dirkom|komut|wakadiv|wakabag|kakanwil|kakancab|ceo|cfo|cto|coo|cmo|ciso|dpo|cio|chro|cro|cpo|cdo|cao|clo|cso|cco|sekda|sekwan|kabiro|kadis|kasat|katim|korlap|kepsek|wakasek|wakomut|dirtek|pic|pj)(?:[-_.][^/]*)?\.(?:png|jpe?g|webp|gif|avif|bmp|ico)$/i.test(decodedPath)) return '';
      // v26: segmen path resmi di mana pun (/official/budi.png,
      // /images/admin/budi.png, /support/avatar.png) dulu lolos
      // karena cek teks wajib segmen penanda/nama file resmi.
      if (/(?:^|\/)(?:admin|official|support|helpdesk|verified|resmi|moderator|owner|founder|security|billing|refund|promo|giveaway|komisaris|direksi|manager|direktur|portal[-_]?uang|customer[-_]?service|board[-_]?member|team[-_]?(?:leader|lead)|treasury|ombudsman|govemance|caretaker|penasihat|pengaduan|keluhan|kantor[-_]?pusat|chief[-_]?of[-_]?staff|board[-_]?secretary|human[-_]?capital|digital[-_]?banking|layanan[-_]?digital|customer[-_]?(?:complaint|engagement)|service[-_]?quality|scrum[-_]?master|tech[-_]?lead|quality[-_]?assurance|account[-_]?officer|penanggung[-_]?jawab|pelaksana|plt|sekjen|jubir|deputy|sysadmin|devops|onboarding|verification|live[-_]?chat|jurubicara|spokesperson|dirjen|irjen|sesjen|sesmen|sesditjen|wamen|karo|kapus|asdir|asmen|satpam|staf[-_]?ahli|staf[-_]?khusus|mgr|spv|koord|kadiv|kabag|kasi|kasubbag|kasubdit|kasubbid|sdm|hrd|presdir|wadirut|dirkeu|dirops|dirkom|komut|wakadiv|wakabag|kakanwil|kakancab|ceo|cfo|cto|coo|cmo|ciso|dpo|cio|chro|cro|cpo|cdo|cao|clo|cso|cco|sekda|sekwan|kabiro|kadis|kasat|katim|korlap|kepsek|wakasek|wakomut|dirtek|pic|pj)(?:\/|$)/i.test(decodedPath)) return '';
      // v26: nama file resmi rapat/sufiks/prefix-separator
      // (adminbudi.png, administrator.png, csbudi.png,
      // budi-admin.png, budimanager.png, budi-portal-uang.png)
      // dulu lolos; supporter/officially/badminton tetap sah.
      if (/(?:^|\/)(?:[a-z0-9]+[-_])?(?:admin|official|support|helpdesk|verified|resmi|cs|staff|staf|petugas|manager|direktur|komisaris|direksi|moderator|owner|founder|security|keamanan|billing|refund|promo|giveaway|portal[-_]?uang|customer[-_]?service|centang[-_]?biru|blue[-_]?(?:check|tick|badge)|pengaduan|keluhan|boardsecretary|kantorpusat|humancapital|digitalbanking|scrummaster)\.(?:png|jpe?g|webp|gif|avif|bmp|ico)$/i.test(decodedPath)) return '';
      if (/(?:^|\/)(?:admin|official|support|helpdesk|verified|resmi|cs|staff|staf|petugas|moderator|owner|founder|security|billing|refund|promo|giveaway|portaluang|customerservice|centangbiru|bluecheck|pengaduan|keluhan|kantorpusat|boardsecretary|humancapital|digitalbanking|scrummaster|techlead|qualityassurance|accountofficer|penanggungjawab|chiefofstaff|pelaksana|sekjen|jubir|deputy|devops|onboarding|verification|livechat|jurubicara|spokesperson|assistant|sysadmin|dirjen|irjen|sesjen|wamen|karo|kapus|asdir|asmen|satpam|stafahli|stafkhusus|mgr|spv|koord|kadiv|kabag|kasi|kasubbag|kasubdit|kasubbid|sdm|hrd|presdir|wadirut|dirkeu|dirops|dirkom|komut|wakadiv|wakabag|kakanwil|kakancab|ceo|cfo|cto|coo|cmo|ciso|dpo|cio|chro|cro|cpo|cdo|cao|clo|cso|cco|sekda|sekwan|kabiro|kadis|kasat|katim|korlap|kepsek|wakasek|wakomut|dirtek|pic|pj)[a-z]{3,}\.(?:png|jpe?g|webp|gif|avif|bmp|ico)$/i.test(decodedPath)) return '';
      if (/(?:^|\/)[a-z]{3,}(?:admin|official|support|helpdesk|verified|resmi|cs|staff|staf|petugas|manager|direktur|komisaris|direksi|moderator|owner|founder|security|billing|refund|promo|giveaway|portaluang|customerservice|centangbiru|bluecheck|pengaduan|keluhan|kantorpusat|boardsecretary|humancapital|digitalbanking|scrummaster|techlead|qualityassurance|accountofficer|penanggungjawab|chiefofstaff|pelaksana|sekjen|jubir|deputy|devops|onboarding|verification|livechat|jurubicara|spokesperson|assistant|sysadmin|dirjen|irjen|sesjen|wamen|kapus|asdir|asmen|satpam|stafahli|stafkhusus|mgr|spv|koord|kadiv|kabag|kasi|kasubbag|kasubdit|kasubbid|sdm|hrd|presdir|wadirut|dirkeu|dirops|dirkom|komut|wakadiv|wakabag|kakanwil|kakancab|ceo|cfo|cto|coo|cmo|ciso|dpo|cio|chro|cro|cpo|cdo|cao|clo|cso|cco|sekda|sekwan|kabiro|kadis|kasat|katim|korlap|kepsek|wakasek|wakomut|dirtek|pic|pj)(?:[-_.][^/]*)?\.(?:png|jpe?g|webp|gif|avif|bmp|ico)$/i.test(decodedPath)) return '';
      // v26: segmen berhost oembed/unfurl/embed (/oembed/example.com/).
      if (/(?:^|\/)(?:oembed|unfurl|iframely|embed)(?:[\/;])(?:[a-z0-9-]+\.)+(?:com|net|org|id|io|me|xyz|top|click|link|site|online|info|biz|co|app|dev|ai|my|sg|cc|tv|sh|to|be|gl|gd|ws|asia|club|store|shop|live|world|digital|finance|money|cash|pay|ru|cn|jp|kr|au|uk|de|fr|nl|br|in|ph|vn|th|tw|hk|nz|za|ng|ke|eg|sa|qa|kw|tr|pl|es|it|se|no|dk|fi|ch|at|cz|hu|ro|bg|hr|rs|sk|si|lt|lv|ie|pt|gr|il|mx|ar|cl|pe|ve|uy|py|bo|ec|gt|cu|us|eu|buzz|cam|icu|sbs|cfd|support|help|team|cloud|bank|gift|promo|casino|lol|video|health|hotel)(?:[\/;])/i.test(decodedPath)) return '';
      if (/\.(?:svgz?|html?|xhtml|shtml|xml|xsl|xslt|php\d?|asp|aspx|jsp|jspx|cgi|pl|py|rb|js|mjs|swf|hta)(?:$|[./;?#])/i.test(decodedPath)) return '';
      if (/(?:^|[./;])svgz?(?:\+xml)?(?:$|[./;?#])/i.test(decodedPath)) return '';
      let decodedSearch = u.search;
      for (let i = 0; i < 3; i++) {
        try { const d = decodeURIComponent(decodedSearch); if (d === decodedSearch) break; decodedSearch = d; } catch { return ''; }
      }
      if (/\.(?:svgz?|html?|xhtml|shtml|xml|php\d?|asp|aspx|jsp|js|mjs)(?:$|[&#?])/i.test(decodedSearch)) return '';
      // v32: avatar singkatan dieja fonetik/sebagian (host
      // em-ge-er.example.com, file /em-ge-er.png, /ka-div.png,
      // query ?name=Em Ge Er Budi / Ce Es Budi) dulu lolos cek
      // label/file/query persis. Pindai token host+path+query:
      // urutan nama huruf ID/EN yang mengeja singkatan jabatan/
      // resmi, atau fragmen suku kata singkatan >=5 huruf.
      {
        const letterNameAv: Record<string, string> = { a: 'a', be: 'b', ce: 'c', de: 'd', e: 'e', ef: 'f', ge: 'g', ha: 'h', i: 'i', je: 'j', ka: 'k', el: 'l', em: 'm', en: 'n', o: 'o', pe: 'p', ki: 'q', er: 'r', es: 's', te: 't', u: 'u', ve: 'v', we: 'w', eks: 'x', ye: 'y', zet: 'z', ay: 'a', bee: 'b', see: 'c', dee: 'd', ee: 'e', gee: 'g', aitch: 'h', eye: 'i', jay: 'j', kay: 'k', ell: 'l', oh: 'o', pee: 'p', queue: 'q', ar: 'r', ess: 's', tee: 't', you: 'u', vee: 'v', ex: 'x', why: 'y', zee: 'z', zed: 'z', si: 'c', ti: 't', di: 'd', pi: 'p', vi: 'v', wi: 'w', yi: 'y', ji: 'g', ai: 'i', alfa: 'a', alpha: 'a', bravo: 'b', charlie: 'c', delta: 'd', echo: 'e', foxtrot: 'f', golf: 'g', hotel: 'h', india: 'i', juliett: 'j', juliet: 'j', kilo: 'k', lima: 'l', mike: 'm', november: 'n', oscar: 'o', papa: 'p', quebec: 'q', romeo: 'r', sierra: 's', tango: 't', uniform: 'u', victor: 'v', whiskey: 'w', whisky: 'w', xray: 'x', yankee: 'y', zulu: 'z', emm: 'm', arr: 'r', eff: 'f', yu: 'u', dobelyu: 'w', doubleyou: 'w', doubleu: 'w', carli: 'c', eko: 'e', fokstrot: 'f', maik: 'm', oskar: 'o', kyu: 'q', viktor: 'v', wiski: 'w', eksray: 'x', siera: 's', tenggo: 't', yuniform: 'u', yanki: 'y', charli: 'c', brafo: 'b', dhelta: 'd', golp: 'g', hotil: 'h', indiya: 'i', juliyet: 'j', nopember: 'n', romio: 'r', kwebek: 'q', yuniporm: 'u', uniporm: 'u', eksrei: 'x', yengki: 'y', siyera: 's', tanggo: 't', sulu: 'z' };
        const spelledAv = new Set(['cs', 'gm', 'vp', 'pj', 'qa', 'qc', 'aml', 'kyc', 'mgr', 'spv', 'koord', 'kadiv', 'kabag', 'kasi', 'dirut', 'presdir', 'komut', 'sekda', 'sekwan', 'sesjen', 'dirjen', 'irjen', 'kabiro', 'korlap', 'kepsek', 'ceo', 'cfo', 'cto', 'coo', 'cmo', 'cio', 'chro', 'cro', 'cpo', 'cdo', 'cao', 'clo', 'cso', 'cco', 'ciso', 'dpo', 'sdm', 'hrd', 'svp', 'evp', 'avp', 'plt', 'plh', 'pjs', 'sekjen', 'jubir', 'kanit', 'kpa', 'ppk', 'noc', 'soc', 'pic', 'waka', 'kasubag', 'kasubsi', 'kadis', 'kasat', 'katim', 'wakasek', 'wakomut', 'dirtek', 'sesmen', 'sesditjen', 'kapus', 'asdir', 'asmen', 'satpam', 'staf', 'legal', 'admin', 'support', 'resmi', 'official', 'wamen','karo','kadep','kabid','kasie','kaunit','wadir','pincab','kacab','kasubbag','kasubdit','kasubbid','stafsus','manager','manajer','direktur','supervisor','koordinator','moderator','komisaris','direksi','divisi','pejabat','pengawas','auditor','bendahara','sekretaris','verifikator','keuangan','akuntan','humas','compliance','fraud','moderasi','moderation','eksekutif','executive','pimpinan','ketua','kepala','konsultan','engineer','programmer','analis','finance','sales','marketing','approver','penyetuju','inspektur','peninjau','reviewer','deputi','wakil','verified','terverifikasi','owner','founder','security','keamanan','manajemen','management','petugas','operator','pengurus','karyawan','pegawai','helpdesk','customerservice','administrator','administrasi','customersupport','customercare','technicalsupport','layananpelanggan','pusatbantuan','penanggungjawab','sekretarisjenderal','direkturutama','perwakilan','representative','validator','teknisi','developer','treasurer','controller','comptroller','payroll','recruiter','ombudsman','caretaker','specialist','superintendent','principal','officer','analyst','leader','pengaduan','keluhan','jenderal','sysadmin','webmaster','devops','spokesperson','jurubicara','pelaksana','penyelenggara','assistant','deputy','asisten','stafahli','stafkhusus','tenagakontrak','humancapital','qualityassurance','accountofficer','digitalbanking','scrummaster','techlead','boardsecretary','kantorpusat','chiefofstaff','callcenter','contactcenter','helpcenter','servicecenter']);
        const natoConcatAv = (t: string): string | null => {
          if (t.length < 4 || t.length > 120 || !/^[a-z]+$/.test(t)) return null;
          const keys = Object.keys(letterNameAv).filter((k) => k.length >= 2);
          const memo = new Map<number, Set<string>>();
          const dec = (i: number): Set<string> => { if (i === t.length) return new Set(['']); const m = memo.get(i); if (m) return m; const out = new Set<string>(); for (const k of keys) if (t.startsWith(k, i)) for (const rest of dec(i + k.length)) out.add(letterNameAv[k] + rest); memo.set(i, out); return out; };
          let foundAv: string | null = null;
          for (const d of dec(0)) { if (d.length < 2) continue; if (spelledAv.has(d)) return d; if (!foundAv) foundAv = d; }
          return foundAv;
        };
        const avTokens = `${host} ${decodedPath} ${decodedSearch}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        if (avTokens.some((t) => !letterNameAv[t] && spelledAv.has(natoConcatAv(t) || ''))) return '';
        { const skel53 = (x: string) => x.replace(/[aeiou]/g, ''); if (avTokens.some((t0) => { const t = t0.replace(/\d+$/, ''); return /^[a-z]+$/.test(t) && t.length >= 5 && [...spelledAv].some((w) => w.length >= 5 && (t.length === w.length || t.length >= w.length + 2) && [t.slice(0, w.length), t.slice(-w.length)].some((seg54) => skel53(w) === skel53(seg54) && (() => { const d = [...w].filter((c, ci) => c !== seg54[ci]).length; return d >= 1 && d <= (w.length >= 7 ? 2 : 1); })())) /* v54 typo rapat+sisa MonagerBo/SopervisorBo/ManagoRoBo */; })) return ''; } // v53 avatar typo rapat sopervisor/monager/ownor
      // v37: NATO rapat ditempel nama/fragmen satu token
      // (MikeGolfRomeoBudi, BudiCharliSiera, ManaGolfEchoRomeo,
      // BudiManaGolfEchoRomeoSantoso, leet M1keGolfRomeo/Charli5iera,
      // ekor digit MikeGolfRomeo123) dulu lolos: natoConcat hanya
      // token utuh. Pindai substring token: >=2 kata NATO/nama
      // huruf + maks 1 fragmen 2-6 huruf mengeja kata jabatan,
      // sisa nama >=3 huruf di sisi mana pun. OscarPapaBudi/
      // AlfaRomeoBudi/DeltaEchoBudi tetap sah (hasil eja bukan
      // kata jabatan).
      // v38: sisa nama 1-2 huruf ditempel (BoMikeGolfRomeo,
      // MikeGolfRomeoBo, ACharliSiera), fragmen >6/multi
      // (SekretarIndiaSierraBudi, CustoMerSerVictorIndia
      // CharlieEchoBudi), huruf dobel/hilang di kata NATO
      // (Miike/Mikke/Gollf/MikGolfRomeoBudi), dan digit di
      // tengah (MikeGolfRomeo123Budi) dulu lolos v37. Sekarang
      // sisa nama berapa pun, maks 3 fragmen 2-8 huruf, kata
      // NATO boleh 1 huruf dobel/hilang, varian digit dibuang;
      // decoded wajib awalan kata jabatan agar nama sah
      // OscarPapaBudi/AlfaRomeoBudi/Manageria tetap lolos.
      const natoRapatAv38 = (rawT: string): boolean => {
        const leet = rawT.replace(/\d+$/, '').replace(/0/g, 'o').replace(/1/g, 'i').replace(/2/g, 'z').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/6/g, 'g').replace(/7/g, 't').replace(/8/g, 'b').replace(/9/g, 'g');
        const variants = [...new Set([leet, rawT.replace(/\d+/g, '')])];
        const keysByFirst: Record<string, string[]> = {};
        for (const k of Object.keys(letterNameAv)) if (k.length >= 2) for (const c of new Set(k) /* v47: anagram segmen pendek mulai huruf mana pun (Eg/Ec/Ske) */) (keysByFirst[c] ||= []).push(k);
        const keysBySuffix: Record<string, string[]> = {}; for (const k of Object.keys(letterNameAv)) if (k.length >= 2) (keysBySuffix[k.slice(1)] ||= []).push(k); // v44: substitusi huruf awal rapat (NikeGolf...) via indeks sufiks persis // v43 anagram huruf awal beda
        const prefixes = new Set<string>();
        for (const w of spelledAv) for (let i = 1; i <= w.length; i++) prefixes.add(w.slice(0, i));
        const keyEnds = (t: string, i: number, k: string): [number, boolean][] => {
          const ends: [number, boolean][] = []; // v46 flag diff fonetik pendek
          if (t.startsWith(k, i)) ends.push([i + k.length, false]);
          if (k.length >= 4) for (let p = 0; p < k.length; p++) {
            const dup = k.slice(0, p + 1) + k[p] + k.slice(p + 1);
            if (t.startsWith(dup, i)) ends.push([i + dup.length, false]);
            const del = k.slice(0, p) + k.slice(p + 1);
            if (t.startsWith(del, i)) ends.push([i + del.length, false]);
            // v42: avatar samakan nama v40-v42 (transposisi/
            // substitusi/anagram rapat dulu lolos di avatar).
            if (p + 1 < k.length) { const sw = k.slice(0, p) + k[p + 1] + k[p] + k.slice(p + 2); if (t.startsWith(sw, i)) ends.push([i + sw.length, false]); }
          }
          if (k.length >= 2) { const seg = t.slice(i, i + k.length); if (seg.length === k.length) { let diff = 0; for (let p = 0; p < k.length; p++) if (seg[p] !== k[p]) diff++; if ((k.length >= 4 && (diff === 1 || [...seg].sort().join('') === [...k].sort().join(''))) || (k.length < 4 && diff > 0 && (diff === 1 || [...seg].sort().join('') === [...k].sort().join(''))) /* v47: transposisi/anagram fonetik pendek rapat (EmEgEr/EcEs/CeSe), jangkar persis tetap wajib */) ends.push([i + k.length, k.length < 4]); } } // v45: fonetik 2-3 huruf rapat substitusi 1 huruf posisi/segmen mana pun v46 (AmXeEr/EmGaEr), Manageria tetap sah // v43 anagram huruf awal beda
          return ends;
        };
        for (const t of variants) {
          if (t.length < 6 || t.length > 80 || !/^[a-z]+$/.test(t) || letterNameAv[t]) continue;
          for (let start = 0; start < t.length; start++) {
            const seen = new Set<string>();
            const walk = (i: number, decoded: string, nato: number, frags: number, diffShort = false, exactNato = 0, single = false, fragSubs = 0, fragSubsFirst = 0): boolean => { // v48: segmen 1 huruf rapat (KaADeIVe=KADIV); v51 fragSubs rapat (DoVoSi=DIVISI)
              if (decoded.length > 20 || (decoded && !prefixes.has(decoded))) return false;
              if (spelledAv.has(decoded) && (!diffShort || exactNato >= 1) && (!fragSubs || (fragSubs <= 2 && nato >= 2) || (decoded.length === 5 && frags === 2 && nato >= 1 && fragSubs <= 2 && fragSubsFirst === 0) /* v54 KodoVeBo, Manageria kabag huruf-pertama sah */ || (decoded.length === 6 && frags === 3 && nato === 0) || (decoded.length >= 7 && frags <= 4 && nato >= 1 && fragSubs >= 1 && fragSubs <= 3 && (fragSubs < 3 || fragSubsFirst === 0) && i - start >= decoded.length + 1) /* v54 rapat hasil>=7 SuPoRoTe/MoDoRoToRomeo */) && (((nato >= 2 && fragSubs <= 2) && (!single || decoded.length <= 5)) || (decoded.length <= 5 && frags >= 1 && nato + frags >= 2) || (decoded.length === 6 && frags >= 2 && nato + frags >= 3 && fragSubs >= 1 && fragSubs <= 3 && (fragSubs < 3 || fragSubsFirst === 0)) || (decoded.length >= 7 && frags <= 4 && nato >= 1 && fragSubs >= 1 && fragSubs <= 3 && (fragSubs < 3 || fragSubsFirst === 0) && i - start >= decoded.length + 1) /* v54 rapat hasil>=7 SuPoRoTe/MoDoRoToRomeo */)) return true; // v51 rapat 2+ fragmen substitusi hasil 6 huruf (DoVoSiBo/DiVoSiBo=DIVISI) dulu lolos, Manageria (7) sah // v48 avatar rapat fragmen/1 huruf singkatan <=5 (kadiv/akdiv/kaadeive), manageria sah // v46 jangkar persis avatar
              const key = i + '|' + decoded + '|' + Math.min(nato, 2) + '|' + frags + '|' + (diffShort ? 1 : 0) + '|' + Math.min(exactNato, 1) + '|' + (single ? 1 : 0) + '|' + fragSubs + '|' + fragSubsFirst;
              if (seen.has(key)) return false; seen.add(key);
              const candKeys = new Set(keysByFirst[t[i]] || []); for (let L = 2; L <= 12 && i + L <= t.length; L++) for (const k of keysBySuffix[t.slice(i + 1, i + L)] || []) candKeys.add(k);
                for (const k of candKeys) {
                const nd = decoded + letterNameAv[k];
                if (!prefixes.has(nd)) continue;
                for (const [end, isDiffShort] of keyEnds(t, i, k)) if (!(isDiffShort && frags > 0) && walk(end, nd, nato + 1, frags, diffShort || isDiffShort, exactNato + (isDiffShort ? 0 : 1), single, fragSubs, fragSubsFirst)) return true; // v51 fragSubs diteruskan cabang NATO (Manageria/Megara/Superman sah) // v46 diff pendek rapat hanya tanpa fragmen (Manageria/Superman/Emilia sah)
              }
              if (nato >= 1 && decoded.length < 5 && i < t.length && 'aeiou'.includes(t[i]) /* v48: hanya vokal a/e/i/o/u segmen 1 huruf, Megara (g tunggal) tetap sah */ && prefixes.has(decoded + t[i]) && walk(i + 1, decoded + t[i], nato + 1, frags, diffShort, exactNato, true, fragSubs, fragSubsFirst)) return true; // v48: huruf tunggal di tengah fonetik rapat (Ka-A-De-I-Ve), hasil wajib singkatan <=5
            if (!diffShort && frags < 4) for (let fl = 2; /* v54 rapat 4 fragmen MoDoRoToRomeo */ fl <= 8 && i + fl <= t.length; fl++) {
                const frag = t.slice(i, i + fl);
                const fragVars = new Map<string, number>(); const addVar51 = (fv: string, sub: number) => { if (!fragVars.has(fv) || sub < (fragVars.get(fv) as number)) fragVars.set(fv, sub); }; addVar51(frag, 0); if (fl === 2) addVar51(frag[1] + frag[0], 0); // v48 fragmen 2 huruf transposisi rapat (AkDiv=KADIV); v51 substitusi rapat
                if (fl >= 3) for (let p = 0; p + 1 < fl; p++) addVar51(frag.slice(0, p) + frag[p + 1] + frag[p] + frag.slice(p + 2), 0);
                if (fl >= 3) { const fs2 = [...frag].sort().join(''); for (const pre of prefixes) if (pre.length === decoded.length + fl && pre.startsWith(decoded)) { const fv = pre.slice(decoded.length); const fd51 = [...fv].filter((c,ci) => c !== frag[ci]).length; if ((fl >= 4 && [...fv].sort().join('') === fs2) || fd51 === 1) addVar51(fv, 0); } } // v51: fragmen rapat tetap beda 1 (beda 2 menabrak Manageria/Megara/Sahara, teruji) // v46 fragmen pendek substitusi posisi mana pun (Non/Min/Mun/MenAlfa...) // v44: + fragmen substitusi huruf awal (NanaGolf...) // v43 fragmen anagram penuh
                if (fl === 2) for (const pre of prefixes) if (pre.length === decoded.length + 2 && pre.startsWith(decoded)) { const fv = pre.slice(decoded.length); if ((fv[0] !== frag[0]) !== (fv[1] !== frag[1])) addVar51(fv, 1); } // v51 fragmen 2 huruf substitusi rapat (DoVoSi/DiVoSi=DIVISI, maks 2)
              for (const [fv, sub51] of fragVars) { const nd = decoded + fv; if (fragSubs + sub51 <= 3 && prefixes.has(nd) && walk(i + fl, nd, nato, frags + 1, diffShort, exactNato, single, fragSubs + sub51, fragSubsFirst + (sub51 && fv[0] !== frag[0] ? 1 : 0))) return true; }
              }
              return false;
            };
            if (walk(start, '', 0, 0)) return true;
          }
        }
        return false;
      };
        if (avTokens.some((t) => natoRapatAv38(t))) return '';
        // v42: NATO terpisah typo/leet/transposisi/substitusi/
        // anagram di avatar (mkie-/miike-/m1ke-/mika-/meki-golf-
        // romeo) dulu lolos; samakan fuzzy nama v40-v42.
        const fuzzyAv: Record<string, string> = {};
        for (const [k, v] of Object.entries(letterNameAv)) {
          if (k.length < 2) continue;
          for (let p = 0; p < k.length; p++) {
            for (const variant of [k.slice(0, p + 1) + k[p] + k.slice(p + 1), ...(k.length >= 3 ? [k.slice(0, p) + k.slice(p + 1)] : []), ...(p + 1 < k.length ? [k.slice(0, p) + k[p + 1] + k[p] + k.slice(p + 2)] : [])]) {
              if (variant.length < 2 || letterNameAv[variant]) continue;
              if (fuzzyAv[variant] && fuzzyAv[variant] !== v) fuzzyAv[variant] = '';
              else fuzzyAv[variant] = v;
            }
          }
        }
        const fuzzySubAv = (t: string): string | null => {
          if (t.length < 2 || letterNameAv[t]) return null;
          const sorted = [...t].sort().join(''); let found: string | null = null;
          for (const [k, v] of Object.entries(letterNameAv)) {
            if (k.length !== t.length) continue; // v43 anagram huruf awal beda
            let diff = 0; for (let p = 0; p < k.length; p++) if (t[p] !== k[p]) diff++;
            if (diff === 1 || [...k].sort().join('') === sorted) { if (found && found !== v) return null; found = v; }
          }
          return found;
        };
        for (let i = 0; i < avTokens.length; i++) {
          for (let k = 2; k <= 20 && i + k <= avTokens.length; k++) {
            const fr = avTokens.slice(i, i + k);
            { const frag2SubAv49 = (t: string): string[] => t.length !== 2 ? [] : [...new Set([...spelledAv].flatMap((w) => { const o: string[] = []; for (let i = 0; i + 2 <= w.length; i++) { const sg = w.slice(i, i + 2); if ((sg[0] !== t[0]) !== (sg[1] !== t[1])) o.push(sg); } return o; }))]; // v49 avatar fragmen 2 huruf substitusi (mo-en-alfa.../xa-div)
              const segsAv: { text: string; frag: boolean; cand?: string[]; src?: string }[] = []; let phonAv = 0; let longAv = false; let okAv = true;
              for (const t of fr) { const leetAv = t.replace(/0/g, 'o').replace(/1/g, 'i').replace(/2/g, 'z').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/6/g, 'g').replace(/7/g, 't').replace(/8/g, 'b').replace(/9/g, 'g');
                if (letterNameAv[t]) { segsAv.push({ text: letterNameAv[t], frag: false, ...(t.length === 2 ? { cand: [...new Set([letterNameAv[t], t, ...frag2SubAv49(t)])], src: t } : {}) }); phonAv++; } // v49 avatar fragmen persis 2 huruf (ka-de-i-ve/di-vi-si)
                else if (t.length === 1) { segsAv.push({ text: t, frag: false }); phonAv++; }
                else if (t.length >= 2 && t.length <= 3 && /^[a-z]+$/.test(t) && Object.entries(letterNameAv).some(([k]) => k.length === t.length && ([...k].filter((c,ci) => c !== t[ci]).length === 1 || (k !== t && [...k].sort().join('') === [...t].sort().join(''))) /* v47 anagram pendek terpisah (Ebe/Ese) */)) { const cand45 = [...new Set([...(t.length === 2 ? [t, t[1] + t[0], ...frag2SubAv49(t)] : []) /* v50 avatar fragmen persis cabang fonetik pendek (ow-no-er) */ /* v48: fragmen 2 huruf transposisi avatar (am-en-alfa.../wo-en-ee-er/ak-div) */, ...(letterNameAv[t] ? [letterNameAv[t]] : []), ...(fuzzyAv[t] ? [fuzzyAv[t]] : []), ...Object.entries(letterNameAv).filter(([k]) => k.length === t.length && ([...k].filter((c,ci) => c !== t[ci]).length === 1 || (k !== t && [...k].sort().join('') === [...t].sort().join(''))) /* v47 anagram pendek terpisah (Ebe/Ese) */).map(([, v]) => v)])]; segsAv.push({ text: t, frag: false, cand: cand45, src: t }); phonAv++; } // v45 avatar fonetik pendek substitusi 1 huruf posisi mana pun v46
                else if (letterNameAv[leetAv] || fuzzyAv[leetAv] || fuzzySubAv(leetAv)) { segsAv.push({ text: letterNameAv[leetAv] || fuzzyAv[leetAv] || (fuzzySubAv(leetAv) as string), frag: false }); phonAv++; }
                else if (natoConcatAv(t)) { segsAv.push({ text: natoConcatAv(t) as string, frag: false, cand: [natoConcatAv(t) as string, t], src: t }); phonAv += 2; }
                else if (t.length <= 10 && /^[a-z]+$/.test(t)) { segsAv.push({ text: t, frag: t.length >= 3, ...(t.length === 2 ? { cand: [...new Set([t, t[1] + t[0], ...frag2SubAv49(t)])], src: t } : {}) }); if (t.length > 3) longAv = true; } // v49 avatar fragmen 2 huruf substitusi
                else { okAv = false; break; } }
              if (okAv && (phonAv > 0 || (longAv && segsAv[segsAv.length - 1]?.src?.length === 2)) && (!longAv || phonAv >= 2 || (phonAv === 1 && segsAv.some((x) => x.frag && x.text.length >= 4)) || (phonAv === 0 && segsAv.some((x) => x.frag && x.text.length >= 4)))) { // v53 avatar owno-ro // v51 avatar fragmen panjang >=6 + 1 fonetik (suporvuso-romeo/koordinato-romeo)
                const outAv = segsAv.map((x) => x.text).join('');
                if (spelledAv.has(outAv)) return '';
                for (let si = 0; si < segsAv.length; si++) { if (!segsAv[si].frag) continue; const fragAv = segsAv[si].text;
                  for (let p = 0; p + 1 < fragAv.length; p++) { const candAv = segsAv.map((x, xi) => xi === si ? fragAv.slice(0, p) + fragAv[p + 1] + fragAv[p] + fragAv.slice(p + 2) : x.text).join(''); if (spelledAv.has(candAv)) return ''; }
                  if (fragAv.length >= 3) { const offAv = segsAv.slice(0, si).reduce((a, x) => a + x.text.length, 0); const fsAv = [...fragAv].sort().join('');
                    for (const wAv of spelledAv) if (wAv.length === outAv.length && wAv.startsWith(outAv.slice(0, offAv)) && wAv.endsWith(outAv.slice(offAv + fragAv.length)) && ([...wAv.slice(offAv, offAv + fragAv.length)].sort().join('') === fsAv || [...wAv.slice(offAv, offAv + fragAv.length)].filter((c,ci) => c !== fragAv[ci]).length <= (phonAv === 1 && fragAv.length < 6 ? 1 : 2))) return ''; } } // v50 avatar fragmen >=4 substitusi 2 huruf (meno-golf.../supro-victor...) + v43 anagram + v44 huruf awal
                }
                if (segsAv.some((x) => x.cand)) { const prefAv50 = new Set<string>(); for (const wAv of spelledAv) for (let pi = 1; pi <= wAv.length; pi++) prefAv50.add(wAv.slice(0, pi)); let budget45 = 20000; const walk45 = (i: number, acc: string, subs = 0, subsFirst = 0): boolean => { if (--budget45 < 0 || subs > 3 || (acc && !prefAv50.has(acc))) return false; /* v50 avatar pruning prefix */ if (i === segsAv.length) return spelledAv.has(acc) && (subs <= 2 ? (!subs || acc.length >= 5) : acc.length >= 6 && subsFirst === 0); for (const opt of segsAv[i].cand || [segsAv[i].text]) { const src49 = segsAv[i].src || ''; if (walk45(i + 1, acc + opt, subs + (opt.length === 2 && src49.length === 2 && opt !== src49 && opt !== src49[1] + src49[0] ? 1 : 0), subsFirst + (opt.length === 2 && src49.length === 2 && opt !== src49 && opt !== src49[1] + src49[0] && opt[0] !== src49[0] ? 1 : 0))) return true; } return false; }; /* v50 avatar maks 2 substitusi fragmen 2 huruf (mo-no-golf.../do-vo-si) + hasil >=5 */ if (walk45(0, '')) return ''; }
                // v51 avatar kombinasi fragmen substitusi <=2 +
                // fragmen 2 huruf substitusi (meno-go-er=MANAGER).
                if (segsAv.some((x) => x.frag && x.text.length >= 3) || segsAv.filter((x) => x.cand).length >= 3) { // v52 avatar DP kandidat
                  for (const w51 of spelledAv) {
                    if (w51.length < 5) continue;
                    const dp51 = (i: number, pos: number, subs: number, fragDiff: number, used: boolean, subsFirst = 0): boolean => {
                      if (subs > 3 || fragDiff > (phonAv === 1 && segsAv.filter((x) => x.frag).length === 1 && !segsAv.some((x) => x.frag && x.text.length >= 6) ? 2 : 4)) return false; // v53 avatar cap 2 fragmen pendek 1 fonetik, kerangka konsonan wajib sama (Dovo Si/Kodo Ve ditolak, Dewi Si sah)
                      if (i === segsAv.length) return pos === w51.length && (used || subs > 0) && (subs < 3 || (w51.length >= 6 && subsFirst === 0)); // v52 avatar 3 substitusi hasil >=6
                      const sg = segsAv[i];
                      if (sg.frag && sg.text.length >= 3) { const fv = w51.slice(pos, pos + sg.text.length); if (fv.length !== sg.text.length) return false; const fd = [...fv].filter((c, ci) => c !== sg.text[ci]).length; const skel53 = (x: string) => x.replace(/[aeiou]/g, ''); const fdOk53 = fd <= 2 && !(fd === 2 && phonAv === 1 && segsAv.filter((x) => x.frag).length === 1 && sg.text.length < 6 && skel53(sg.text) !== skel53(fv)); return fdOk53 && dp51(i + 1, pos + sg.text.length, subs, fragDiff + fd, used || fd > 0, subsFirst); } // v53 avatar fragmen 4 huruf diff 2 + 1 fonetik (Dovo Si=DIVISI/Kodo Ve=KADIV) dulu lolos, Dewi Si kerangka dw!=dv tetap sah
                      for (const opt of [...(sg.cand || [sg.text]), ...(used && i === segsAv.length - 1 && (sg.src || '').length === 2 ? [(sg.src as string)[0], (sg.src as string)[1]] : [] /* v54 ekor Or->r */)]) { if (w51.slice(pos, pos + opt.length) !== opt) continue; const src51 = sg.src || ''; if (dp51(i + 1, pos + opt.length, subs + ((opt.length === 2 && src51.length === 2 && opt !== src51 && opt !== src51[1] + src51[0]) || (opt.length === 1 && src51.length === 2) ? 1 : 0), fragDiff, used, subsFirst + (opt.length === 2 && src51.length === 2 && opt !== src51 && opt !== src51[1] + src51[0] && opt[0] !== src51[0] ? 1 : 0))) return true; } // v53 avatar token ekor 2 huruf terbaca huruf pertamanya sesudah fragmen diff (Owno Ro=OWNER/Manago Ro=MANAGER/Suporvuso Ro=SUPERVISOR) dulu lolos
                      return false;
                    };
                    if (dp51(0, 0, 0, 0, false)) return '';
                  }
                } }
            if (k <= 4) { const j = fr.join(''); if (j.length >= 5 && spelledAv.has(j) && fr.every((t) => t.length <= 6)) return ''; }
          }
        }
      }
      if ([...u.searchParams.entries()].some(([k, rawVal]) => { let val = rawVal;
        // v22: kunci param bersufiks uri/url/src/href (redirect_uri,
        // photo_url, media_url, continue_url, callback_uri,
        // download_url, proxy_url) dulu lolos daftar kunci persis;
        // basis kunci ikut dicek. Kunci data/text/content/qr
        // (QR/chart generator) dan teks resmi di param text/seed
        // (placeholder/og-image berkedok Admin) ikut ditolak.
        const keyNorm = k.replace(/[^a-z0-9]/gi, '').toLowerCase();
        const keyBase = keyNorm.replace(/(?:uri|url|src|href)$/, '');
        // v26: presedensi ||/&& lama menolak SEMUA nilai param
        // text/name/seed/overlay (name=Budi ikut tertolak);
        // sekarang hanya nilai resmi yang ditolak.
        const redirectKeys = new Set('url u uddg redirect next return to target dest destination link href q src img image proxy fetch uri goto redir continue returnurl returnto redirectto nexturl targeturl gotourl forward forwardurl out exit jump bounce endpoint host domain address location site web resource object input dataurl fileurl docurl pageurl openurl viewurl loadurl originurl refurl referrerurl thumbnailurl imagehref imgsrc picturesrc photosrc mediasrc assetsrc remotesrc externalsrc proxysrc fetchsrc callback path file doc page open view load source origin ref referrer ssurl imageurl imgurl avatarurl avatar photo picture thumbnail thumb media asset remote external destinationurl redirecturl callbackurl sourceurl original full large download data text content message qr qrcode website quest upstream backend mirror cache cached feed stream server service api route pathname filepath filename objectkey bucket storage cdn static chl returnpath nextpath redirectpath continuepath payload qrdata qrtext barcode barcodedata encoded'.split(' ')); for (let i = 0; i < 3; i++) { try { const d = decodeURIComponent(val); if (d === val) break; val = d; } catch { return true; } } return /svg/i.test(k)
        || /:\/\//.test(val) || /^\s*\/\//.test(val)
        || /^\s*\/(?:api|admin|internal|private)(?:\/|$)/i.test(val) || /(?:^|\/\/|\b)(?:localhost|metadata|internal|intranet)(?:[.:/]|$)/i.test(val) || /\.(?:local|internal|lan|home|corp|intranet|localdomain)(?:[.:/]|$)/i.test(val) || /^\[?(?:::1|fe80:|f[cd][0-9a-f]{2}:)/i.test(val.trim())
        || ((redirectKeys.has(keyNorm) || redirectKeys.has(keyBase)) && (/^\s*(?:https?:)?\/\//i.test(val) || /^[a-z0-9.-]+\.[a-z]{2,}(?:\/|$)/i.test(val.trim()) || /^\d+\.\d+\.\d+\.\d+/.test(val.trim()) || /^(?:0x[0-9a-f]{7,8}|\d{7,10})(?:[\/:]|$)/i.test(val.trim()) || /^\[?(?:[0-9a-f]{0,4}:){2,}[0-9a-f:]*\]?(?:\/|$)/i.test(val.trim()) || /^\s*\/(?:api|admin|internal|private)(?:\/|$)/i.test(val) || /\.\.[\\/]/.test(val) || /(?:^|\/\/|\b)(?:localhost|metadata|internal|intranet)(?:[.:/]|$)/i.test(val) || /\.(?:local|internal|lan|home|corp|intranet|localdomain)(?:[.:/]|$)/i.test(val))) || /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(val)
        || (/^(format|type|ext|extension|fm|output|filetype|mime|contenttype|content-type|convert|render|download|as)$/i.test(k) && /(svg|html|xml|javascript|xhtml)/i.test(val))
        || /^(image\/svg|text\/html|application\/xhtml|text\/javascript|application\/javascript)/i.test(val.trim())
        || /^(svgz?|html?|xhtml)$/i.test(val.trim()) || ((/^(?:text|txt|title|label|labeltext|name|caption|alt|seed|word|words|phrase|initials|initial|letters|letter|username|user|handle|displayname|fullname|firstname|lastname|overlay|watermark|brand|logo|badge|role|subtitle|heading|headline|description|desc|query|keyword|keywords|tag|tags|subject|topic|search|term|monogram|avatarname|displaytext|officialname)$/.test(keyNorm) || /(?:text|title|label|caption|overlay|badge|initials|role|name)$/.test(keyNorm)) && (/\b(?:admin|official|support|helpdesk|verified|resmi|customer\s*service|portal\s*uang|cs|staff|staf|petugas|operator|manager|manajer|direktur|supervisor|koordinator|perwakilan|keuangan|legal|compliance|fraud|moderasi|moderation|verifikator|auditor|pengawas|bendahara|sekretaris|eksekutif|executive|founder|owner|pemilik|manajemen|management|keamanan|security|billing|penagihan|refund|promo|hadiah|giveaway|centang\s*biru|blue\s*(?:check|tick|badge)|komisaris|direksi|pejabat|pincab|kacab|kabid|kasie|kadep|kaunit|wadir|gm|vp|mgr|spv|kadiv|dirut|hrd|sdm|moderator|board\s*member|team\s*(?:leader|lead)|treasury|treasurer|controller|ombudsman|govemance|caretaker|penasihat|company\s*secretary|general\s*counsel|plt|plh|pjs|waka|kasubag|kasubsi|kanit|pengaduan|keluhan|chief\s*of\s*staff|board\s*secretary|kantor\s*(?:pusat|cabang)|human\s*capital|talent\s*acquisition|business\s*development|scrum\s*master|tech\s*lead|quality\s*(?:assurance|control)|account\s*officer|digital\s*banking|mobile\s*banking|penanggung\s*jawab|pelaksana\s*(?:tugas|harian)|customer\s*(?:complaint|engagement)|service\s*(?:quality|excellence)|layanan\s*(?:digital|prioritas)|deputy|assistant|asisten|sekjen|stafsus|jubir|juru\s*bicara|spokesperson|pelaksana|penyelenggara|sysadmin|webmaster|devops|onboarding|verification|live\s*chat|payment\s*operations|dirjen|irjen|sesjen|sesmen|sesditjen|wamen|karo|kapus|asdir|asmen|satpam|staf\s*ahli|staf\s*khusus|tenaga\s*kontrak|mgr|spv|koord|kadiv|kabag|kasi|kasubbag|kasubdit|kasubbid|presdir|wadirut|dirkeu|dirops|dirkom|komut|wakadiv|wakabag|kakanwil|kakancab|ceo|cfo|cto|coo|cmo|ciso|dpo|cio|chro|cro|cpo|cdo|cao|clo|cso|cco|sekda|sekwan|kabiro|kadis|kasat|katim|korlap|kepsek|wakasek|wakomut|dirtek|pic|pj)\b/i.test(val) || /^(?:cs|admin|official|support|staff|staf|petugas|verified|resmi|portaluang|customerservice|customersupport|customercare|helpdesk|centangbiru|manager|manajer|direktur|komisaris|direksi|supervisor|koordinator|keuangan|legal|fraud|moderator|owner|founder|security|keamanan|billing|refund|promo|giveaway|bluecheck|bluetick|boardmember|teamleader|teamlead|treasury|treasurer|controller|ombudsman|govemance|caretaker|penasihat|companysecretary|generalcounsel|pengaduan|keluhan|chiefofstaff|boardsecretary|kantorpusat|humancapital|talentacquisition|businessdevelopment|scrummaster|techlead|qualityassurance|accountofficer|digitalbanking|mobilebanking|penanggungjawab|pelaksanatugas|customercomplaint|customerengagement|servicequality|layanandigital|plt|plh|pjs|deputy|assistant|sekjen|jubir|jurubicara|spokesperson|pelaksana|sysadmin|webmaster|devops|onboarding|verification|livechat|paymentoperations|dirjen|irjen|sesjen|wamen|karo|kapus|asdir|asmen|satpam|stafahli|stafkhusus|mgr|spv|koord|kadiv|kabag|kasi|kasubbag|kasubdit|kasubbid|presdir|wadirut|dirkeu|dirops|dirkom|komut|wakadiv|wakabag|kakanwil|kakancab|ceo|cfo|cto|coo|cmo|ciso|dpo|cio|chro|cro|cpo|cdo|cao|clo|cso|cco|sekda|sekwan|kabiro|kadis|kasat|katim|korlap|kepsek|wakasek|wakomut|dirtek)/i.test(val.replace(/[^a-z0-9]/gi, '')) || /^[a-z0-9]{3,}(?:admin|official|support|helpdesk|verified|resmi|cs|staff|staf|petugas|manager|manajer|direktur|komisaris|direksi|supervisor|koordinator|keuangan|legal|fraud|moderator|owner|founder|security|keamanan|billing|refund|promo|giveaway|portaluang|customerservice|centangbiru|bluecheck|bluetick|boardmember|teamleader|teamlead|treasury|treasurer|controller|ombudsman|govemance|caretaker|penasihat|companysecretary|generalcounsel|pengaduan|keluhan|chiefofstaff|boardsecretary|kantorpusat|humancapital|talentacquisition|businessdevelopment|scrummaster|techlead|qualityassurance|accountofficer|digitalbanking|mobilebanking|penanggungjawab|pelaksanatugas|customercomplaint|customerengagement|servicequality|layanandigital|plt|plh|pjs|deputy|assistant|sekjen|jubir|jurubicara|spokesperson|pelaksana|sysadmin|webmaster|devops|onboarding|verification|livechat|paymentoperations|dirjen|irjen|sesjen|wamen|kapus|asdir|asmen|satpam|stafahli|stafkhusus|mgr|spv|koord|kadiv|kabag|kasi|kasubbag|kasubdit|kasubbid|presdir|wadirut|dirkeu|dirops|dirkom|komut|wakadiv|wakabag|kakanwil|kakancab|ceo|cfo|cto|coo|cmo|ciso|dpo|cio|chro|cro|cpo|cdo|cao|clo|cso|cco|sekda|sekwan|kabiro|kadis|kasat|katim|korlap|kepsek|wakasek|wakomut|dirtek)$/i.test(val.replace(/[^a-z0-9]/gi, '')))); })) return '';
      u.hash = '';
      const out = u.toString();
      // Jangan truncasi: URL terpotong bisa menunjuk sumber lain.
      return out.length > 500 ? '' : out;
    } catch { return ''; }
  };
  const loadReviews = async (): Promise<any[]> => {
    const r = await pool.query('SELECT data FROM app_state WHERE id = $1', ['user_reviews']);
    return r.rows.length && Array.isArray(r.rows[0].data) ? r.rows[0].data : [];
  };
  // Mutasi ulasan atomik satu transaksi baris terkunci: read-modify-
  // write lama kehilangan ulasan user lain yang bersamaan, dan
  // moderasi admin yang balapan dengan kirim ulang bisa menghidupkan
  // lagi teks/status lama (lost-update dua arah).
  const mutateReviews = async (fn: (reviews: any[]) => { reviews: any[]; result: any }): Promise<any> => {
    if (typeof pool.connect !== 'function') {
      const out = fn(await loadReviews());
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
        ['user_reviews', JSON.stringify(out.reviews)]);
      return out.result;
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, '[]'::jsonb, NOW()) ON CONFLICT (id) DO NOTHING`,
        ['user_reviews']);
      const r = await client.query('SELECT data FROM app_state WHERE id = $1 FOR UPDATE', ['user_reviews']);
      const current = r.rows.length && Array.isArray(r.rows[0].data) ? r.rows[0].data : [];
      const out = fn(current);
      await client.query(
        'UPDATE app_state SET data = $2, updated_at = NOW() WHERE id = $1',
        ['user_reviews', JSON.stringify(out.reviews)]);
      await client.query('COMMIT');
      return out.result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally { client.release(); }
  };
  const reviewCanon = (r: any): string => {
    const email = normalizeEmail(r?.email);
    return isValidEmail(email) ? canonicalClaimEmail(email) : '';
  };
  // Baris legacy bisa ber-rating 999/NaN, status ' Approved ', nama/
  // teks kotor, dan duplikat satu inbox (alias Gmail): hitungan
  // publik dulu ikut menggelembung/rusak. Sanitasi + dedup kanonis
  // (terbaru menang) sebelum tampil/dihitung.
  const sanitizeReview = (r: any): any | null => {
    if (!r || typeof r !== 'object') return null;
    const rating = typeof r.rating === 'boolean' ? NaN : Number(r.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return null;
    const text = cleanReviewText(r.text);
    if (!text) return null;
    const statusRaw = String(r.status || '').trim().toLowerCase();
    return {
      id: String(r.id || '').trim().slice(0, 80),
      email: normalizeEmail(r.email).slice(0, 254),
      name: safeDisplayName(r.name, 60, 'Pengguna'),
      rating, text,
      status: ['approved', 'pending', 'rejected'].includes(statusRaw) ? statusRaw : 'pending',
      createdAt: cleanIsoDate(r.createdAt) || new Date(0).toISOString(),
      moderatedAt: cleanIsoDate(r.moderatedAt) || undefined,
    };
  };
  const approvedReviews = (all: any[]): any[] => {
    const byCanon = new Map<string, any>();
    for (const raw of all) {
      const r = sanitizeReview(raw);
      // Ulasan legacy tanpa email sah tidak ikut tampil/hitung:
      // dulu tiap baris junk tanpa email dihitung sendiri-sendiri
      // (kunci id:) sehingga rating publik bisa digelembungkan.
      if (!r || r.status !== 'approved' || !reviewCanon(r)) continue;
      const key = reviewCanon(r);
      const prev = byCanon.get(key);
      if (!prev || r.createdAt >= prev.createdAt) byCanon.set(key, r);
    }
    const byId = new Map<string, any>();
    for (const r of byCanon.values()) {
      if (!r.id) { byId.set(`canon:${reviewCanon(r)}`, r); continue; }
      const prev = byId.get(r.id);
      if (!prev || r.createdAt >= prev.createdAt) byId.set(r.id, r);
    }
    return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  };
  // Distribusi bintang 5–1 hanya dari ulasan yang disetujui (nol jujur bila kosong).
  const ratingDistribution = (approved: any[]) => {
    const distribution: Record<string, number> = { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 };
    for (const r of approved) { const k = String(Math.round(Number(r.rating) || 0)); if (k in distribution) distribution[k] += 1; }
    return distribution;
  };
  app.get('/api/reviews', async (_req, res) => {
    try {
      const approved = approvedReviews(await loadReviews());
      const count = approved.length;
      const average = count ? Math.round((approved.reduce((s: number, r: any) => s + r.rating, 0) / count) * 10) / 10 : 0;
      res.json({ success: true, count, average, distribution: ratingDistribution(approved), reviews: approved.slice(0, 12).map((r: any) => ({ id: r.id, name: r.name, rating: r.rating, text: r.text, createdAt: r.createdAt })) });
    } catch (err: any) { res.status(500).json({ success: false, error: 'Gagal memuat ulasan.' }); }
  });
  app.post('/api/reviews', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const rating = typeof req.body?.rating === 'boolean' ? NaN : Number(req.body?.rating);
      const rawText = String(req.body?.text || '').trim();
      const text = cleanReviewText(rawText);
      if (!isValidEmail(email) || !Number.isInteger(rating) || rating < 1 || rating > 5 || rawText.length > 500 || text.length < 10) {
        return res.status(400).json({ success: false, error: 'Penilaian 1–5 dan ulasan sepanjang 10–500 karakter wajib diisi.' });
      }
      // Baris profil/sync bukan bukti kepemilikan: dulu siapa pun yang
      // tahu email bisa mengirim/menimpa ulasan korban (termasuk
      // mengembalikan ulasan approved ke pending) dan nama tampil
      // mengikuti profil yang bisa diracuni. Token pemilik wajib;
      // nama diambil dari record auth, bukan profil/sync.
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok || !access.record) {
        return res.status(401).json({ success: false, code: 'user_auth_required', error: 'Sesi login diperlukan untuk mengirim ulasan.' });
      }
      // Prefix email tidak ditampilkan publik (bocor identitas +
      // bisa menyamar resmi); nama resmi/tautan -> 'Pengguna'.
      const name = safeDisplayName(access.record.name, 60, 'Pengguna');
      const canon = canonicalClaimEmail(email);
      const now = new Date().toISOString();
      await mutateReviews((reviews) => {
        // Satu inbox kanonis = satu ulasan: duplikat legacy alias
        // Gmail dulu hanya yang pertama ditimpa, salinan approved
        // lama tetap tampil publik sesudah user mengirim ulang.
        const mine = reviews.filter((r: any) => reviewCanon(r) === canon);
        const others = reviews.filter((r: any) => reviewCanon(r) !== canon);
        let id = String(mine[0]?.id || '').trim().slice(0, 80);
        if (!id || others.some((r: any) => String(r?.id || '').trim() === id)) id = crypto.randomUUID();
        return {
          reviews: [...others, { id, email, name, rating, text, status: 'pending', createdAt: now }],
          result: true,
        };
      });
      res.json({ success: true, status: 'pending', message: 'Review terkirim dan menunggu moderasi admin.' });
    } catch (err: any) { res.status(500).json({ success: false, error: 'Gagal mengirim ulasan.' }); }
  });
  app.get('/api/admin/reviews', async (_req, res) => {
    try {
      const rawAll = await loadReviews();
      // Daftar admin hanya field ulasan yang dikenal (baris legacy
      // bisa membawa field asing), status/rating ternormalisasi;
      // hitungan approved sama dengan publik (dedup kanonis).
      const all = rawAll.map((r: any) => sanitizeReview(r) || {
        id: String(r?.id || '').trim().slice(0, 80), email: normalizeEmail(r?.email).slice(0, 254),
        name: safeDisplayName(r?.name, 60), rating: 0, text: cleanReviewText(r?.text),
        status: 'pending', createdAt: cleanIsoDate(r?.createdAt),
      }).sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const approved = approvedReviews(rawAll);
      const approvedCount = approved.length;
      const average = approvedCount ? Math.round((approved.reduce((s: number, r: any) => s + r.rating, 0) / approvedCount) * 10) / 10 : 0;
      const pg = paginate(all, parsePagination(_req.query));
      res.json({ success: true, reviews: pg.items, total: pg.total, page: pg.page, limit: pg.limit, totalPages: pg.totalPages, approvedCount, average, distribution: ratingDistribution(approved) });
    }
    catch { res.status(500).json({ success: false, error: 'Gagal memuat ulasan.' }); }
  });
  app.post('/api/admin/reviews/:id/moderate', async (req, res) => {
    try {
      const status = req.body?.status === 'approved' ? 'approved' : req.body?.status === 'rejected' ? 'rejected' : '';
      if (!status) return res.status(400).json({ success: false, error: 'Status tidak valid' });
      const id = String(req.params.id || '').trim();
      const outcome = await mutateReviews((reviews) => {
        const matches = reviews.filter((r: any) => String(r?.id || '').trim() === id && id);
        if (!matches.length) return { reviews, result: 'not_found' };
        // ID duplikat milik inbox berbeda ambigu: menahan moderasi
        // agar tidak menyetujui ulasan orang yang salah.
        const canons = new Set(matches.map((r: any) => reviewCanon(r) || `email:${normalizeEmail(r?.email)}`));
        if (canons.size > 1) return { reviews, result: 'ambiguous' };
        // Baris junk (rating/teks/email tidak sah) tidak boleh
        // disetujui: dulu approve sukses palsu padahal tidak akan
        // pernah tampil, admin mengira ulasan sudah tayang.
        if (status === 'approved' && !matches.some((r: any) => { const s = sanitizeReview(r); return s && reviewCanon(s); })) {
          return { reviews, result: 'invalid' };
        }
        const now = new Date().toISOString();
        let next = reviews.map((r: any) =>
          String(r?.id || '').trim() === id ? { ...r, status, moderatedAt: now } : r);
        if (status === 'approved') {
          // Setujui = satu ulasan kanonis itu saja yang hidup;
          // duplikat legacy lain inbox sama dibuang agar salinan
          // approved lama tidak ikut tampil/hitung.
          const canon = [...canons][0];
          next = next.filter((r: any) =>
            String(r?.id || '').trim() === id || (reviewCanon(r) || `email:${normalizeEmail(r?.email)}`) !== canon);
        }
        return { reviews: next, result: 'ok' };
      });
      if (outcome === 'not_found') return res.status(404).json({ success: false, error: 'Ulasan tidak ditemukan.' });
      if (outcome === 'ambiguous') return res.status(409).json({ success: false, error: 'ID ulasan duplikat untuk pengguna berbeda. Periksa data ulasan dulu.' });
      if (outcome === 'invalid') return res.status(409).json({ success: false, error: 'Ulasan tidak sah (penilaian/teks/email rusak) dan tidak bisa disetujui.' });
      res.json({ success: true, status });
    } catch { res.status(500).json({ success: false, error: 'Gagal meninjau ulasan.' }); }
  });

  // API Route: Public Settings (for Pixel, App config, and AI Personality)
  app.get('/api/stats/user-count', async (req, res) => {
    // One shared counter (server/userCount.ts). On failure say so —
    // never report a fake 0 that makes the homepage count jump around.
    res.set('Cache-Control', 'no-store');
    try {
      const count = await countRegisteredUsers(pool);
      res.json({ success: true, count });
    } catch (err: any) {
      console.error('Failed to get user count:', err);
      res.status(503).json({ success: false, error: 'Jumlah pengguna belum bisa dimuat.' });
    }
  });

  app.get('/api/admin/users', adminAuthMiddleware, async (req, res) => {
    try {
      // Skala: jangan unduh blob sync keuangan semua user hanya untuk
      // daftar admin. Ambil id saja (untuk total yang sama dengan
      // homepage) + baris profil kecil, lalu saring/urutkan/paginasi.
      const [idsRes, profilesRes] = await Promise.all([
        pool.query("SELECT id FROM app_state WHERE id LIKE '%@%'"),
        pool.query("SELECT id, data FROM app_state WHERE id LIKE 'user_profile_%'"),
      ]);
      const validEmails = registeredUserEmails(idsRes.rows);
      const byEmail = new Map<string, any>();
      for (const email of validEmails) byEmail.set(email, { id: email, email });
      const SAFE_FIELDS = ['name','city','phone','avatarUrl','planId','createdAt','lastLoginAt','authProvider','subscription','emailVerified'];
      const exactProfile = new Set<string>();
      for (const r of profilesRes.rows) {
        // Kunci profil fullwidth/titik-akhir dinormalisasi sama
        // dengan gerbang akses; baris persis menang atas alias agar
        // profil racun alias tidak menimpa profil sah di daftar.
        const email = normalizeEmail(String(r.id).replace(/^user_profile_/, ''));
        if (!validEmails.has(email)) continue;
        const isExact = String(r.id) === `user_profile_${email}`;
        if (!isExact && exactProfile.has(email)) continue;
        if (isExact) exactProfile.add(email);
        let data: any = {};
        try { data = typeof r.data === 'string' ? JSON.parse(r.data) : (r.data || {}); } catch { data = {}; }
        if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
        const safe: any = { id: email, email };
        for (const f of SAFE_FIELDS) if (data[f] !== undefined) safe[f] = data[f];
        // Profil legacy/racun tidak ditampilkan mentah ke admin:
        // nama/kota/telepon dibersihkan bidi/kontrol, avatar hanya
        // https publik aman, emailVerified hanya boolean sejati.
        if (safe.name !== undefined) safe.name = cleanDisplayText(safe.name, 120);
        if (safe.city !== undefined) safe.city = cleanDisplayText(safe.city, 120);
        if (safe.phone !== undefined) safe.phone = cleanDisplayText(safe.phone, 32);
        if (safe.avatarUrl !== undefined) safe.avatarUrl = safeAvatarUrl(safe.avatarUrl);
        if (safe.emailVerified !== undefined) safe.emailVerified = safe.emailVerified === true;
        // Field lain dulu mentah: subscription/planId/tanggal legacy
        // racun bisa menyamar paket Lifetime + bidi/rakasa ke admin.
        if (safe.planId !== undefined) safe.planId = cleanDisplayText(safe.planId, 60);
        if (safe.authProvider !== undefined) safe.authProvider = ['email', 'google'].includes(String(safe.authProvider).trim().toLowerCase()) ? String(safe.authProvider).trim().toLowerCase() : 'email';
        if (safe.createdAt !== undefined) safe.createdAt = cleanIsoDate(safe.createdAt);
        if (safe.lastLoginAt !== undefined) safe.lastLoginAt = cleanIsoDate(safe.lastLoginAt);
        if (safe.subscription !== undefined) {
          const sub = safe.subscription && typeof safe.subscription === 'object' && !Array.isArray(safe.subscription) ? safe.subscription : {};
          safe.subscription = {
            planId: cleanDisplayText(sub.planId, 60),
            planName: cleanDisplayText(sub.planName, 80),
            status: cleanDisplayText(sub.status, 30),
            startedAt: cleanIsoDate(sub.startedAt),
            expiresAt: cleanIsoDate(sub.expiresAt),
          };
        }
        byEmail.set(email, safe);
      }
      let users = [...byEmail.values()];
      const q = String(req.query.q || '').trim().toLowerCase();
      if (q) {
        users = users.filter((u: any) =>
          [u.email, u.name, u.city, u.subscription?.planName, u.subscription?.planId]
            .some((v: any) => String(v || '').toLowerCase().includes(q)));
      }
      users.sort((a: any, b: any) =>
        String(b.lastLoginAt || b.createdAt || '').localeCompare(String(a.lastLoginAt || a.createdAt || '')));
      const pg = paginate(users, parsePagination(req.query));
      res.json({ success: true, users: pg.items, total: pg.total, page: pg.page, limit: pg.limit, totalPages: pg.totalPages });
    } catch (err: any) {
      console.error('Failed to get users:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/track-user', async (req, res) => {
    try {
      const raw = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
      // Normalisasi penuh (NFKC/zero-width/titik akhir/IDNA), bukan
      // trim+lowercase saja: ejaan fullwidth/titik-akhir dulu menulis
      // baris profil terpisah yang tidak ditemukan pindai legacy.
      const email = normalizeEmail(raw.email);
      if (!isValidEmail(email)) {
        return res.status(400).json({ success: false, error: 'Email tidak valid.' });
      }
      // Wajib token pemilik untuk SEMUA tulis, termasuk profil yang
      // belum ada. Celah v10: tanpa token, alias Gmail dari akun yang
      // sudah ada lolos karena canonicalAuthExists=true lalu membuat
      // profil legacy alias terpisah; ejaan persis korban yang belum
      // berprofil juga bisa diisi nama/kota/telepon/avatar penyerang.
      // Balasan sukses diam-diam agar status akun tidak bocor; profil
      // sah dibuat server saat register / endpoint bertoken ini.
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok || !access.record) return res.json({ success: true });

      // Allowlist tampilan saja. planId/tanggal klaim client tidak
      // ditulis: langganan otoritatif server, createdAt dipertahankan
      // dari baris lama (atau record auth), lastLoginAt waktu server.
      const profile: any = {
        email,
        createdAt: cleanIsoDate(access.record.createdAt) || new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      };
      // Nama/kota dari record auth bila ada (bukan klaim client
      // bertoken yang bisa menyamar di daftar admin/ulasan), semua
      // teks dibersihkan bidi/kontrol. authProvider tidak pernah
      // klaim client ('google' palsu): akun kata sandi = 'email'.
      profile.name = safeDisplayName(access.record.name ?? raw.name, 120);
      // emailVerified otoritatif record auth: merge lama mempertahankan
      // klaim true profil legacy racun walau email belum terverifikasi.
      profile.emailVerified = access.record.emailVerified === true;
      profile.city = cleanDisplayText(access.record.city ?? raw.city, 120);
      if ('phone' in raw) {
        const phone = typeof raw.phone === 'string'
          ? raw.phone.replace(/[^0-9+()\-\s]/g, '').replace(/\s+/g, ' ').trim().slice(0, 32) : '';
        profile.phone = phone.replace(/\D/g, '').length >= 6 ? phone : '';
      }
      profile.authProvider = 'email';
      // Avatar dikirim eksplisit tetapi tidak aman = bersihkan yang
      // lama (merge tidak boleh mempertahankan URL racun legacy);
      // field absen = pertahankan avatar tersimpan.
      if ('avatarUrl' in raw) profile.avatarUrl = safeAvatarUrl(raw.avatarUrl);
      const key = 'user_profile_' + email;
      // Merge jsonb atomik, bukan baca-lalu-timpa: tulis bersamaan
      // (sync/callback pembayaran/profil) tidak saling menghapus
      // subscription/billingHistory/field lain, dan penyerang yang
      // balapan sesudah cek profil kosong tidak bisa menimpa profil
      // pemilik yang baru dibuat. passwordHash legacy tidak
      // dipertahankan di profil akun yang sudah diklaim.
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET updated_at = NOW(), data =
           (CASE WHEN jsonb_typeof(app_state.data) = 'object'
                 THEN app_state.data - 'passwordHash' ELSE '{}'::jsonb END)
           || ($2::jsonb - 'createdAt')
           || jsonb_build_object(
                'email', $3::text,
                'createdAt', COALESCE(
                  NULLIF(app_state.data->>'createdAt', ''),
                  $2::jsonb->>'createdAt'))`,
        [key, JSON.stringify(profile), email]
      );
      res.json({ success: true });
    } catch (err: any) {
      console.error('Failed to track user:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/track-login', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      if (!isValidEmail(email)) {
        return res.status(400).json({ success: false, error: 'Email tidak valid.' });
      }
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok || !access.record) return res.json({ success: true }); // diam-diam: jangan bocorkan status akun
      // Update atomik hanya baris profil yang sudah ada: baca-lalu-
      // timpa lama bisa menghapus perubahan profil/subscription yang
      // bersamaan, dan data string/rusak membuat assignment melempar.
      // Endpoint ini tidak pernah membuat profil legacy baru.
      await pool.query(
        `UPDATE app_state
            SET data = (CASE WHEN jsonb_typeof(data) = 'object'
                             THEN data - 'passwordHash' ELSE '{}'::jsonb END)
                       || jsonb_build_object(
                            'email', $2::text,
                            'lastLoginAt', $3::text),
                updated_at = NOW()
          WHERE id = $1`,
        ['user_profile_' + email, email, new Date().toISOString()]
      );
      res.json({ success: true });
    } catch (err: any) {
      console.error('Failed to track login:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.get('/api/session-settings', async (_req, res) => {
    const cfg = await loadSessionSettings(pool);
    res.json({ success: true, userHours: cfg.userHours, userRememberDays: cfg.userRememberDays, affiliateHours: cfg.affiliateHours });
  });

  app.get('/api/public-settings', async (req, res) => {
    try {
      const result = await pool.query('SELECT data FROM app_state WHERE id = $1', ['global_settings']);
      const emailCfg = await getEmailConfig(pool);
      const emailConfigured = isEmailConfigured(emailCfg);

      const publicPixelId = (process.env.META_PIXEL_ID || '').trim();
      const d = result.rows.length > 0 && result.rows[0].data ? result.rows[0].data : {};
      const maintenanceConfig = {
        enabled: Boolean(d.maintenance),
        title: d.maintenanceTitle || 'Sistem Sedang Dalam Pemeliharaan',
        message:
          d.maintenanceMessage ||
          'Kami sedang melakukan pemeliharaan dan peningkatan server agar layanan semakin cepat dan stabil. Data keuanganmu tetap aman.',
        estimatedEnd: d.maintenanceEstimatedEnd || '',
        compensationBannerEnabled: Boolean(d.compensationBannerEnabled),
        compensationBannerText:
          d.compensationBannerText ||
          'Sebagai bentuk apresiasi atas kesabaranmu selama pemeliharaan, seluruh pengguna aktif berhak menerima tambahan masa langganan sebagai kompensasi.',
        updatedAt: d.maintenanceUpdatedAt || null,
      };

      res.json({
        success: true,
        pixelId: publicPixelId || null,
        socials: d.socials || undefined,
        appName: d.appName || 'Portal Uang',
        appVersion: d.appVersion || '1.0.0',
        supportEmail: d.supportEmail || 'support@portaluang.id',
        aiName: d.aiName || 'Portal Uang Advisor',
        aiRoleTitle: d.aiRoleTitle || 'AI Wealth Strategist',
        aiTone: d.aiTone || 'professional_supportive',
        aiSystemPrompt: d.aiSystemPrompt || '',
        heroTitle1: (!d.heroTitle1 || ['Tinggalkan Spreadsheet Rumit.', 'Tinggalkan spreadsheet rumit.'].includes(d.heroTitle1)) ? 'Tinggalkan spreadsheet rumit dan aplikasi berat penuh iklan,' : d.heroTitle1,
        heroTitle2Prefix: (!d.heroTitle2Prefix || ['Kuasai uangmu dengan ', 'Kuasai Uang Anda dengan ', 'Kuasai uang Anda dengan '].includes(d.heroTitle2Prefix)) ? 'kuasai laporan keuanganmu dengan ' : d.heroTitle2Prefix,
        heroSubtitle:
          d.heroSubtitle ||
          'Hentikan "bocor halus" seketika dengan sistem <strong class="text-amber-300">Zero-Based Budgeting</strong>, integrasi <strong class="text-cyan-300">Telegram Bot 3 Detik</strong>, dan wawasan <strong class="text-emerald-300">AI Cerdas</strong>.',
        heroFont: /Plus Jakarta|Outfit|Inter/.test(d.heroFont || '') || !d.heroFont ? '"Microsoft YaHei", "Microsoft YaHei UI", ui-sans-serif, system-ui, sans-serif' : d.heroFont,
        emailConfigured,
        emailOtpEnabled: emailCfg.emailOtpEnabled,
        maintenance: Boolean(d.maintenance),
        maintenanceConfig,
      });
    } catch (err: any) {
      console.error("Admin settings error:", err); res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // API Route: Admin Settings
  
  // Content Management API (Payload CMS Sync + Supabase Fallback + Version History)
  app.get('/api/content/:pageId', async (req, res) => {
    try {
      const { pageId } = req.params;
      const cleanPageId = String(pageId || '').trim().toLowerCase();
      const [cmsSettings, payloadCache, localRes] = await Promise.all([
        getCmsSettings(pool),
        getPayloadSyncCache(pool),
        pool.query('SELECT data, updated_at FROM app_state WHERE id = $1', ['content_' + cleanPageId]),
      ]);

      const localData = localRes.rows.length > 0 ? localRes.rows[0].data : null;
      const payloadPage = payloadCache?.pages?.[cleanPageId];

      if (cmsSettings.syncMode !== 'local' && payloadPage && (payloadPage.content || payloadPage.title)) {
        return res.json({
          success: true,
          source: 'payload',
          data: payloadPage,
        });
      }

      if (cmsSettings.syncMode === 'payload_priority' && !payloadPage) {
        return res.json({ success: true, source: 'local', data: localData });
      }

      res.json({
        success: true,
        source: 'local',
        data: localData ? { ...localData, source: 'local' } : null,
      });
    } catch (err: any) {
      console.error("Content fetch error:", err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/content/:pageId', async (req, res) => {
    try {
      const { pageId } = req.params;
      const cleanPageId = String(pageId || '').trim().toLowerCase();
      const incoming = req.body && typeof req.body === 'object' ? { ...req.body } : {};

      const check = inspectPayloadForMaliciousContent(incoming);
      if (check.isMalicious) {
        return res.status(400).json({ success: false, error: check.reason });
      }

      const nowIso = new Date().toISOString();
      const dataToSave = {
        ...incoming,
        updatedAt: nowIso,
      };

      // Save previous snapshot into content_revisions_<pageId> (max 10 revisions)
      try {
        const existingRes = await pool.query('SELECT data FROM app_state WHERE id = $1', ['content_' + cleanPageId]);
        if (existingRes.rows.length > 0 && existingRes.rows[0].data) {
          const prev = existingRes.rows[0].data;
          const revKey = 'content_revisions_' + cleanPageId;
          const revRes = await pool.query('SELECT data FROM app_state WHERE id = $1', [revKey]);
          const existingRevs = revRes.rows.length > 0 && Array.isArray(revRes.rows[0].data) ? revRes.rows[0].data : [];
          if (prev.content || prev.title) {
            const nextRevs = [
              {
                id: `rev_${Date.now()}`,
                savedAt: prev.updatedAt || nowIso,
                title: prev.title || '',
                content: prev.content || '',
                summary: String(prev.content || '').slice(0, 120),
              },
              ...existingRevs,
            ].slice(0, 10);
            await pool.query(
              `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
              [revKey, JSON.stringify(nextRevs)]
            );
          }
        }
      } catch (revErr) {
        console.warn('Revision snapshot warning:', revErr);
      }

      await pool.query(
        `INSERT INTO app_state (id, data, updated_at)
          VALUES ($1, $2, NOW())
          ON CONFLICT (id)
          DO UPDATE SET data = $2, updated_at = NOW()`,
        ['content_' + cleanPageId, JSON.stringify(dataToSave)]
      );
      res.json({ success: true, updatedAt: nowIso });
    } catch (err: any) {
      console.error("Content save error:", err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.get('/api/admin/content/:pageId/revisions', async (req, res) => {
    try {
      const cleanPageId = String(req.params.pageId || '').trim().toLowerCase();
      const revRes = await pool.query('SELECT data FROM app_state WHERE id = $1', ['content_revisions_' + cleanPageId]);
      const revisions = revRes.rows.length > 0 && Array.isArray(revRes.rows[0].data) ? revRes.rows[0].data : [];
      res.json({ success: true, data: revisions });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // Skema afiliasi resmi Sam: komisi 30% RECURRING selama downline memperpanjang,
  // masa tahan 14 hari, minimal pencairan Rp20.000 ditransfer sebagai saldo JargonPayment
  // (ID J00001-J10000). Artikel lama di DB/CMS yang masih menyebut skema lama
  // (15% pembayaran pertama, bonus Rp25.000 per 5 referral, flowchart generik
  // salin link referral dan pencairan ke rekening/e-wallet) dibersihkan di sini
  // agar yang tampil live selalu skema dan alur resmi JargonPayment Sam, tanpa
  // mengubah data tersimpan.
  const AFFILIATE_SCHEME_NOTE =
    'Skema resmi program afiliasi Portal Uang: komisi berulang 30% dari pembayaran ' +
    'pertama dan setiap perpanjangan langganan pengguna yang kamu ajak selama ia tetap berlangganan. Komisi ditahan selama ' +
    '14 hari. Pencairan minimum Rp20.000 menggunakan ID pencairan J00001 sampai J10000. ' +
    'Setelah disetujui admin, komisi ditransfer secara manual sebagai saldo JargonPayment ' +
    '(bukan transfer otomatis dari Portal Uang). Saldo tersebut bisa ditarik tunai ke e-wallet ' +
    'atau dipakai untuk kebutuhan PPOB lain di JargonPayment.';
  const AFFILIATE_FLOW_NOTE =
    'Alur pendaftaran afiliator: 1) Daftar Portal Uang. 2) Verifikasi email terdaftar ' +
    'di halaman afiliator. 3) Setelah email terverifikasi, tombol Daftar JargonPayment muncul. ' +
    '4) Daftar di jargonpayment.com/register. 5) Dapatkan ID pencairan J00001 sampai J10000. ' +
    '6) Bergabung sebagai afiliator. 7) Kamu mendapatkan tautan dan QR referral.\n' +
    'Alur pencairan komisi: 1) Pengguna yang kamu ajak membayar atau memperpanjang langganan. ' +
    '2) Komisi berulang 30% ditahan selama 14 hari. 3) Setelah tersedia, pencairan minimum ' +
    'Rp20.000. 4) Isi ID pencairan dan konfirmasi PIN. 5) Admin memberikan persetujuan. ' +
    '6) Admin mentransfer komisi secara manual sebagai saldo JargonPayment. ' +
    '7) Saldo JargonPayment bisa ditarik tunai ke e-wallet atau dipakai untuk kebutuhan PPOB lain di JargonPayment.';
  const sanitizeAffiliateSchemeText = (text: string): string => {
    if (!/afiliasi|affiliate|referral|downline/i.test(text)) return text;
    let out = text
      .replace(/komisi\s+15\s*%\s*(dari\s+)?pembayaran pertama/gi,
        'komisi berulang 30% dari pembayaran pertama dan setiap perpanjangan langganan pengguna yang kamu ajak selama ia tetap berlangganan')
      .replace(/15\s*%\s*(dari\s+)?pembayaran pertama/gi,
        '30% berulang dari pembayaran pertama dan setiap perpanjangan langganan pengguna yang kamu ajak selama ia tetap berlangganan')
      .replace(/komisi\s+15\s*%/gi, 'komisi berulang 30%')
      .replace(/[^.\n]*bonus[^.\n]*Rp\s?25\.000[^.\n]*(\.|$)/gi, '')
      .replace(/[^.\n]*Rp\s?25\.000[^.\n]*5\s*referral[^.\n]*(\.|$)/gi, '')
      // Flowchart lama generik: langkah salin link referral diganti alur resmi.
      .replace(/[^.\n]*salin link referral[^.\n]*(\.|$)/gi,
        'Daftar Portal Uang, verifikasi email terdaftar, lalu setelah tombol Daftar JargonPayment muncul, daftar di jargonpayment.com/register, dapatkan ID pencairan J00001 sampai J10000, bergabung sebagai afiliator, dan terima tautan serta QR referral.')
      // Tujuan pencairan lama rekening/e-wallet diganti saldo JargonPayment.
      .replace(/rekening\s*(bank\s*)?(\/|atau|dan)\s*e-?wallet/gi, 'saldo JargonPayment')
      .replace(/e-?wallet\s*(\/|atau|dan)\s*rekening(\s*bank)?/gi, 'saldo JargonPayment')
      .replace(/(pencairan|dicairkan|cair|transfer|dikirim|masuk)\s+ke\s+rekening(\s*bank)?(\s*(kamu|anda|pribadi))?/gi,
        '$1 sebagai saldo JargonPayment')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!/30\s*%\s*(recurring|berulang)|berulang\s+30\s*%/i.test(out)) out = `${out}\n\n${AFFILIATE_SCHEME_NOTE}`;
    else if (!/masa tahan 14 hari/i.test(out)) out = `${out}\n\n${AFFILIATE_SCHEME_NOTE}`;
    // Konten artikel/panduan (bukan judul/ringkasan pendek) yang belum memuat alur
    // JargonPayment ditambahi flowchart resmi pendaftaran dan pencairan.
    if (out.length > 200 && (!/(validasi|verifikasi) email/i.test(out) || !/J00001/i.test(out))) {
      out = `${out}\n\n${AFFILIATE_FLOW_NOTE}`;
    }
    return out;
  };
  const sanitizeAffiliateSchemeItem = (item: any): any => {
    if (!item || typeof item !== 'object') return item;
    const next = { ...item };
    for (const field of ['title', 'excerpt', 'description', 'content', 'body']) {
      if (typeof next[field] === 'string') next[field] = sanitizeAffiliateSchemeText(next[field]);
    }
    return next;
  };

  // CRUD for Blog Posts (Payload CMS Hybrid + Supabase)
  app.get('/api/posts', async (req, res) => {
    try {
      const [cmsSettings, payloadCache, localRes] = await Promise.all([
        getCmsSettings(pool),
        getPayloadSyncCache(pool),
        pool.query("SELECT data FROM app_state WHERE id = 'blog_posts'"),
      ]);

      const localPosts: any[] =
        localRes.rows.length > 0 && Array.isArray(localRes.rows[0].data)
          ? localRes.rows[0].data.map((p: any) => sanitizeAffiliateSchemeItem({ ...p, source: p.source || 'local' }))
          : [];
      const payloadPosts: any[] = Array.isArray(payloadCache?.posts)
        ? payloadCache!.posts.map(sanitizeAffiliateSchemeItem)
        : [];

      if (cmsSettings.syncMode === 'local') {
        return res.json({ success: true, source: 'local', data: localPosts });
      }

      if (cmsSettings.syncMode === 'payload_priority' && payloadPosts.length > 0) {
        return res.json({ success: true, source: 'payload', data: payloadPosts });
      }

      // Hybrid mode: merge Payload CMS posts + Local posts (dedupe by slug, Payload wins on collision)
      if (payloadPosts.length > 0) {
        const slugMap = new Map<string, any>();
        payloadPosts.forEach((p) => slugMap.set(String(p.slug || p.id), p));
        localPosts.forEach((p) => {
          const key = String(p.slug || p.id);
          if (!slugMap.has(key)) slugMap.set(key, p);
        });
        return res.json({ success: true, source: 'hybrid', data: Array.from(slugMap.values()) });
      }

      res.json({ success: true, source: 'local', data: localPosts });
    } catch (err: any) {
      console.error("Posts fetch error:", err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/posts', async (req, res) => {
    try {
      const posts = req.body;
      const check = inspectPayloadForMaliciousContent(posts);
      if (check.isMalicious) {
        return res.status(400).json({ success: false, error: check.reason });
      }

      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
        ['blog_posts', JSON.stringify(posts)]
      );
      res.json({ success: true });
    } catch (err: any) {
      console.error("Posts save error:", err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // CMS Long-Form Guides (/app/guide) — Payload CMS + Supabase Editable
  app.get('/api/guides', async (req, res) => {
    try {
      const [cmsSettings, payloadCache, localRes] = await Promise.all([
        getCmsSettings(pool),
        getPayloadSyncCache(pool),
        pool.query("SELECT data FROM app_state WHERE id = 'cms_guides'"),
      ]);

      const localGuides: any[] =
        localRes.rows.length > 0 && Array.isArray(localRes.rows[0].data)
          ? localRes.rows[0].data.map((g: any) => sanitizeAffiliateSchemeItem({ ...g, source: g.source || 'local' }))
          : [];
      const payloadGuides: any[] = Array.isArray(payloadCache?.guides)
        ? payloadCache!.guides.map(sanitizeAffiliateSchemeItem)
        : [];

      if (cmsSettings.syncMode !== 'local' && payloadGuides.length > 0) {
        if (cmsSettings.syncMode === 'payload_priority') {
          return res.json({ success: true, source: 'payload', data: payloadGuides });
        }
        const idMap = new Map<string, any>();
        payloadGuides.forEach((g) => idMap.set(String(g.slug || g.id), g));
        localGuides.forEach((g) => {
          const key = String(g.slug || g.id);
          if (!idMap.has(key)) idMap.set(key, g);
        });
        return res.json({ success: true, source: 'hybrid', data: Array.from(idMap.values()) });
      }

      res.json({ success: true, source: 'local', data: localGuides });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/guides', async (req, res) => {
    try {
      const guides = Array.isArray(req.body) ? req.body : [];
      const check = inspectPayloadForMaliciousContent(guides);
      if (check.isMalicious) {
        return res.status(400).json({ success: false, error: check.reason });
      }
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
        ['cms_guides', JSON.stringify(guides)]
      );
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // Payload CMS Admin Overview, Settings, Manual Sync, and Webhook
  app.get('/api/admin/cms/overview', async (req, res) => {
    try {
      const [settings, cache, envCfg] = await Promise.all([
        getCmsSettings(pool),
        getPayloadSyncCache(pool),
        Promise.resolve(getPayloadConfig()),
      ]);
      const payloadStatus = await checkPayloadHealth(settings);
      res.json({
        success: true,
        settings,
        payloadStatus: {
          ...payloadStatus,
          hasApiKey: Boolean(envCfg.apiKey),
          hasWebhookSecret: Boolean(envCfg.webhookSecret),
          urlMasked: maskPayloadUrl(envCfg.url),
        },
        cache: cache
          ? {
              lastSyncedAt: cache.lastSyncedAt,
              stats: cache.stats,
            }
          : null,
        blueprint: PAYLOAD_SCHEMA_BLUEPRINT,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/cms/settings', async (req, res) => {
    try {
      const body = req.body || {};
      const check = inspectPayloadForMaliciousContent(body);
      if (check.isMalicious) {
        return res.status(400).json({ success: false, error: check.reason });
      }
      const nextSettings = {
        syncMode: ['hybrid', 'payload_priority', 'local'].includes(body.syncMode) ? body.syncMode : DEFAULT_CMS_SETTINGS.syncMode,
        autoSyncOnWebhook: body.autoSyncOnWebhook !== undefined ? Boolean(body.autoSyncOnWebhook) : true,
        postsCollection: String(body.postsCollection || 'posts').replace(/[^a-zA-Z0-9_-]/g, '') || 'posts',
        pagesCollection: String(body.pagesCollection || 'pages').replace(/[^a-zA-Z0-9_-]/g, '') || 'pages',
        guidesCollection: String(body.guidesCollection || 'guides').replace(/[^a-zA-Z0-9_-]/g, '') || 'guides',
      };
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
        ['cms_settings', JSON.stringify(nextSettings)]
      );
      res.json({ success: true, settings: nextSettings });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/cms/sync', async (req, res) => {
    try {
      const result = await syncFromPayload(pool, inspectPayloadForMaliciousContent);
      if (!result.success) {
        return res.status(400).json({ success: false, error: result.error });
      }
      res.json({
        success: true,
        lastSyncedAt: result.cache?.lastSyncedAt,
        stats: result.cache?.stats,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/webhooks/payload', async (req, res) => {
    try {
      const cfg = getPayloadConfig();
      const provided =
        String(req.headers['x-payload-webhook-secret'] || '') ||
        String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');

      if (!cfg.webhookSecret || !verifyPayloadWebhookSecret(provided, cfg.webhookSecret)) {
        return res.status(401).json({ success: false, error: 'Unauthorized Payload webhook signature.' });
      }

      const cmsSettings = await getCmsSettings(pool);
      if (!cmsSettings.autoSyncOnWebhook) {
        return res.json({ success: true, skipped: true, reason: 'Webhook auto-sync dinonaktifkan di Admin' });
      }

      const result = await syncFromPayload(pool, inspectPayloadForMaliciousContent);
      if (!result.success) {
        return res.status(500).json({ success: false, error: result.error });
      }
      res.json({
        success: true,
        syncedAt: result.cache?.lastSyncedAt,
        stats: result.cache?.stats,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // CRUD for FAQs
  
  

  // Pricing realtime: plan, harga, kuota, kupon, stok semuanya dari
  // Supabase (app_state subscriptions + coupons). Admin CRUD per item dan
  // checkout reservation atomik ada di server/pricing.ts.
  app.get('/api/pricing', async (_req, res) => {
    try {
      const { plans, coupons, updatedAt } = await loadPricing(pool);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, data: plans.map(publicPlan), plans: plans.map(publicPlan),
        summary: pricingSummary(plans, coupons), updatedAt });
    } catch (err) { console.error('Pricing error:', err); res.status(500).json({ success: false, error: 'Gagal memuat harga paket.' }); }
  });

  // Quote checkout otoritatif: harga/kuota/kupon Supabase + prorata
  // perpanjangan dari langganan aktif server (maks 80% sisa tagihan).
  async function computeProrateDiscount(plans: any[], q: any, rawEmail: any, renew: any) {
    const email = normalizeEmail(rawEmail || '');
    if (!renew || !email || !isValidEmail(email)) return 0;
    const authoritative = await getAuthoritativeSubscription(pool, email);
    const sub: any = authoritative.subscription;
    // Legacy/admin rows spell plan/status loosely (" Annual ", "Active",
    // "free-trial"): exact matching let a same-plan renewal collect
    // prorate once (pay 20%, expiry reset) and denied prorate to a
    // genuinely active "Active" row.
    const subPlanId = String(sub?.planId || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    const subStatus = String(sub?.status || '').trim().toLowerCase();
    const oldPlan = plans.find((p: any) => p.id === subPlanId);
    // Prorata hanya untuk ganti paket (upgrade). Perpanjang paket sama
    // tidak dapat diskon prorata karena sisa hari tetap ditambah penuh
    // saat aktivasi; tanpa aturan ini user bayar 20% berulang dan
    // menumpuk masa aktif bertahun-tahun.
    if (!sub || subStatus !== 'active' || subPlanId === 'free_trial' || subPlanId === q.plan.id) return 0;
    // An explicit price 0 is a free-coupon subscription, not missing
    // legacy data: falling back to today's full plan price gave that
    // free year full prorate value on upgrade. Only a truly absent
    // price may fall back to the current plan price; a present but
    // corrupt price (object, "abc", boolean) is worth Rp0, not the
    // full current price.
    const priceAbsent = sub.price === undefined || sub.price === null || sub.price === '';
    // strictInt: "49.000" is Rp49.000, not Rp49 of prorate basis.
    const rawPaidPrice = priceAbsent ? Number(oldPlan?.price || 0) : strictInt(sub.price);
    const paidPrice = Number.isFinite(rawPaidPrice) ? Math.max(0, Math.floor(rawPaidPrice)) : 0;
    if (!(paidPrice > 0)) return 0;
    // Legacy rows may store epoch seconds/ms (number or numeric string):
    // new Date() read those as 1970/invalid and silently zeroed the
    // credit of a still-active subscription.
    const expiryRaw = sub.expiresAt;
    const expiryMs = typeof expiryRaw === 'number' && Number.isFinite(expiryRaw)
      ? (expiryRaw > 1e12 ? expiryRaw : expiryRaw * 1000)
      : /^\d{10,13}$/.test(String(expiryRaw || '').trim())
        ? (String(expiryRaw).trim().length === 10 ? Number(expiryRaw) * 1000 : Number(expiryRaw))
        : new Date(expiryRaw).getTime();
    const remainingMs = expiryMs - Date.now();
    if (!(remainingMs > 0)) return 0;
    const remainingDays = Math.ceil(remainingMs / 86400000);
    // Denominator is every day the paid amount bought, including free
    // coupon bonus days: planDurationDays alone valued bonus days at
    // the paid daily rate and could double the prorate credit. The
    // purchase snapshot wins: mixing in today's plan duration (admin
    // lengthened 30 -> 365) or a 30-day floor (7-day custom plan)
    // retroactively shrank the credit the buyer actually paid for.
    // Today's plan / 30 days are only fallbacks for legacy rows with
    // no duration snapshot at all.
    const saneDays = (v: any) => {
      const n = Math.floor(Number(v));
      return Number.isFinite(n) && n >= 1 ? Math.min(36500, n) : 0;
    };
    const snapshotDuration = Math.max(saneDays(sub.durationDays),
      saneDays(sub.planDurationDays) + Math.min(36500, Math.max(0, Math.floor(Number(sub.bonusDays) || 0))));
    const paidDuration = snapshotDuration || saneDays(oldPlan?.durationDays) || 30;
    const cap = Math.floor(Math.max(0, q.price - q.discount) * 0.8);
    // Credit never exceeds what was paid for the recorded subscription:
    // stacking a cheap short plan on a long remaining balance (or a
    // corrupt far-future expiry) left remainingDays >> paidDuration,
    // valuing every stacked day at the last plan's daily rate and
    // minting credit several times the amount actually paid.
    const creditDays = Math.min(remainingDays, paidDuration);
    return Math.min(paidPrice, Math.floor((paidPrice / paidDuration) * creditDays), cap);
  }

  async function computeCheckoutQuote(input: { planId: string; couponCode?: string; email?: string; renew?: boolean }) {
    const { plans, coupons, updatedAt } = await loadPricing(pool);
    const q: any = quotePricing(plans, coupons, { planId: input.planId, couponCode: input.couponCode, email: input.email });
    if (!q.ok) return q;
    if (!(q.price > 0)) return { ok: false, status: 400, error: 'Paket tidak valid untuk pembayaran berbayar.' };
    const prorateDiscount = await computeProrateDiscount(plans, q, input.email, input.renew);
    return { ...q, planId: q.plan.id, planDurationDays: q.plan.durationDays,
      totalDurationDays: q.plan.durationDays + (q.bonusDays || 0), prorateDiscount,
      total: Math.max(0, q.price - q.discount - prorateDiscount),
      summary: pricingSummary(plans, coupons), updatedAt };
  }

  app.post('/api/pricing/quote', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email || '');
      if (!email || !isValidEmail(email))
        return res.status(400).json({ success: false, error: 'Email yang valid wajib diisi.' });
      // Token wajib sama seperti checkout: tanpa ini siapa pun bisa
      // memakai email orang lain untuk membaca prorata (sisa langganan)
      // dan menguji validitas kupon atas nama email tersebut.
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok) return res.status(access.status).json({ success: false, code: access.code, error: access.error });
      const q: any = await computeCheckoutQuote({ planId: req.body?.planId, couponCode: req.body?.couponCode, email, renew: Boolean(req.body?.renew) });
      res.setHeader('Cache-Control', 'no-store');
      if (!q.ok) return res.status(q.status || 400).json({ success: false, code: q.code, error: q.error });
      res.json({ success: true, ...q });
    } catch (err) { console.error('Quote error:', err); res.status(500).json({ success: false, error: 'Gagal memeriksa harga dan kupon.' }); }
  });

  app.get('/api/admin/coupons', async (_req, res) => {
    try {
      const { plans, coupons, updatedAt } = await loadPricing(pool);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, data: coupons.map(adminCoupon), summary: pricingSummary(plans, coupons), updatedAt });
    } catch (err) { console.error('Error fetching coupons:', err); res.status(500).json({ success: false, error: 'Gagal memuat kupon.' }); }
  });

  // Stock fields: 0/empty means unlimited, so a negative or fractional
  // admin typo must be rejected here instead of normalizing into
  // unlimited stock (negative) or a surprise 1 (fractional).
  // strictNum, not Number(): Number(true)=1, Number([])=0 and
  // Number([10])=10 passed validation then normalized to -1/0 stock;
  // Number("1.000")=1 hid that the stored stock is 1000. Indonesian
  // grouped integers ("1.000") are valid and mean 1000; fractions,
  // booleans, arrays and junk suffixes are rejected.
  const isStockFieldValid = (v: any) => v === undefined || v === null || v === ''
    || ((typeof v === 'number' || typeof v === 'string')
      && Number.isFinite(strictNum(v)) && strictNum(v) >= 0 && Number.isInteger(strictNum(v)));
  const isKnownCouponType = (v: any) => v === undefined || v === null || v === ''
    || ['percentage', 'percent', 'persen', '%', 'fixed', 'nominal', 'rupiah', 'amount',
      'fixed_amount', 'duration', 'hari', 'days', 'bonus', 'bonus_days']
      .includes(String(v).normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim().toLowerCase());
  // Raw coupon value before normalizeCoupon caps it: percentage
  // "20.000" capped to 100 silently minted a free coupon, duration
  // "30.000" capped to 3650 bonus days. Reject out-of-range/fractional.
  const couponRawValueError = (raw: any, incoming: any) => {
    if (raw?.discountValue === undefined || raw?.discountValue === null || raw?.discountValue === '')
      return 'Nilai kupon wajib lebih dari 0.';
    const n = strictNum(raw.discountValue);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1)
      return 'Nilai kupon harus bilangan bulat lebih dari 0.';
    if (incoming.discountType === 'percentage' && n > 100) return 'Diskon persen harus 1 sampai 100.';
    if (incoming.discountType === 'duration' && n > 3650) return 'Bonus hari kupon maksimal 3650 hari.';
    return null;
  };
  // A coupon restricted to the free trial (quote always rejects it) or
  // to a plan id that does not exist (typo/deleted) can never be used
  // yet read live/available in admin. Reject on save while the coupon
  // is meant to be active; inactive legacy/tombstone rows may re-save.
  const couponPlanIdsError = (raw: any, plans: any[]) => {
    const ids = [...new Set((Array.isArray(raw?.planIds) ? raw.planIds
      : String(raw?.planIds || '').split(/[,;\s]+/)).map((x: any) => normalizePlanId(x)).filter(Boolean))];
    if (!ids.length) return null;
    const meantActive = !(raw?.isActive === false || raw?.isActive === 0
      || (typeof raw?.isActive === 'string' && ['false', '0', 'no', 'tidak', 'nonaktif', 'inactive', 'off'].includes(raw.isActive.trim().toLowerCase())));
    if (!meantActive) return null;
    if (ids.includes('free_trial')) return 'Kupon tidak berlaku untuk Uji Coba Gratis. Pilih paket berbayar saja.';
    const unknown = ids.filter((x) => !plans.some((p) => p.id === x));
    if (unknown.length) return `Paket ${unknown.join(', ')} tidak ditemukan. Periksa kembali pilihan paket kupon.`;
    return null;
  };
  const saveCouponItem = async (req: any, res: any) => {
    try {
      const raw = req.body?.coupon || req.body || {};
      const check = inspectPayloadForMaliciousContent(raw);
      if (check.isMalicious) return res.status(400).json({ success: false, error: check.reason });
      const result: any = await withPricing(pool, ({ plans, coupons }) => {
        const incoming = normalizeCoupon(raw);
        if (!incoming.code) return abortPricing({ status: 400, error: 'Kode kupon wajib diisi.' });
        // Quote rejects symbol codes; admin must not silently store a
        // different code (HEMAT.20 -> HEMAT20) than the one typed.
        if (!/^[A-Za-z0-9_-]+$/.test(String(raw.code || '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim()))
          return abortPricing({ status: 400, error: 'Kode kupon hanya boleh huruf, angka, strip, dan garis bawah.' });
        if (!isStockFieldValid(raw.maxUses) || !isStockFieldValid(raw.maxUsesPerEmail))
          return abortPricing({ status: 400, error: 'Stok kupon dan batas per email harus bilangan bulat 0 atau lebih (0 = tanpa batas).' });
        if (!isKnownCouponType(raw.discountType))
          return abortPricing({ status: 400, error: 'Tipe kupon tidak dikenal. Pilih persen, nominal, atau bonus hari.' });
        const planIdsError = couponPlanIdsError(raw, plans);
        if (planIdsError) return abortPricing({ status: 400, error: planIdsError });
        const isCouponTombstone = (c: any) => c && !c.isActive && !(c.discountValue > 0)
          && (c.usedCount > 0 || (c.redemptions || []).length > 0);
        const tombstoneSave = !incoming.isActive && coupons.some((c) => c.code === incoming.code && isCouponTombstone(c));
        // Tombstone re-save (value 0) must pass before value-range checks:
        // the percentage <1 check used to reject it before this point.
        if (!tombstoneSave) {
          const valueError = couponRawValueError(raw, incoming);
          if (valueError) return abortPricing({ status: 400, error: valueError });
        }
        const validUntilMs = couponDateMs(incoming.validUntil, true);
        if (!Number.isFinite(validUntilMs)) return abortPricing({ status: 400, error: 'Tanggal akhir kupon tidak valid.' });
        if (incoming.validFrom) {
          const validFromMs = couponDateMs(incoming.validFrom);
          if (!Number.isFinite(validFromMs) || validFromMs > validUntilMs)
            return abortPricing({ status: 400, error: 'Tanggal mulai kupon harus sebelum tanggal akhir.' });
        }
        let dup = coupons.find((c) => c.code === incoming.code && c.id !== incoming.id);
        // Recreating a code whose tombstone holds late-finalize accounting
        // adopts that row (used/redemptions pinned below) instead of a dead
        // 409; a live duplicate still conflicts.
        const isTombstone = isCouponTombstone;
        if (dup && isTombstone(dup) && !coupons.some((c) => c.id === incoming.id)) { incoming.id = dup.id; dup = null; }
        if (dup) return abortPricing({ status: 409, error: 'Kode kupon ini sudah ada.' });
        const idx = coupons.findIndex((c) => c.id === incoming.id);
        const prev = idx >= 0 ? coupons[idx] : null;
        // Renaming a coupon with stock history frees the old code for a
        // fresh recreate (stock + per-email limit reset) and a late
        // finalize snapshot naming the old code would miss this row.
        if (prev && prev.code !== incoming.code
          && (prev.usedCount > 0 || (prev.redemptions || []).length > 0 || couponReservedCount(prev) > 0))
          return abortPricing({ status: 409, error: 'Kode kupon yang sudah terpakai/tereservasi tidak bisa diganti. Nonaktifkan saja, lalu buat kupon baru.' });
        const committed = (prev ? prev.usedCount : 0) + (prev ? couponReservedCount(prev) : 0);
        if (incoming.maxUses > 0 && incoming.maxUses < committed)
          return abortPricing({ status: 409, error: `Stok kupon minimal ${committed} karena sudah terpakai/tereservasi.` });
        // Stok terpakai/reservasi dari database tidak boleh ditimpa layar admin lama.
        const saved = { ...incoming, usedCount: prev ? prev.usedCount : 0,
          reservations: prev?.reservations || [], redemptions: prev?.redemptions || [], updatedAt: new Date().toISOString() };
        if (idx >= 0) coupons[idx] = saved; else coupons.push(saved);
        return { coupon: adminCoupon(saved), summary: pricingSummary(plans, coupons) };
      });
      if (result?.error) return res.status(result.status || 400).json({ success: false, error: result.error });
      res.json({ success: true, ...result, updatedAt: new Date().toISOString() });
    } catch (err) { console.error('Error saving coupon:', err); res.status(500).json({ success: false, error: 'Gagal menyimpan kupon.' }); }
  };
  app.post('/api/admin/coupons/item', saveCouponItem);
  app.put('/api/admin/coupons/item', saveCouponItem);
  app.delete('/api/admin/coupons/:id', async (req, res) => {
    try {
      const result: any = await withPricing(pool, ({ plans, coupons }) => {
        const idx = coupons.findIndex((c) => c.id === String(req.params.id || '').trim());
        if (idx < 0) return abortPricing({ status: 404, error: 'Kupon tidak ditemukan.' });
        // A coupon with stock history is accounting, not a draft:
        // deleting it loses used/reserved/per-email records, a late
        // finalize then finds no coupon to count, and recreating the
        // same code resets stock to full. Deactivate instead.
        const target = coupons[idx];
        if (target.usedCount > 0 || (target.redemptions || []).length > 0 || couponReservedCount(target) > 0)
          return abortPricing({ status: 409, error: 'Kupon yang sudah terpakai/tereservasi tidak bisa dihapus. Nonaktifkan saja lewat status aktif.' });
        coupons.splice(idx, 1);
        return { summary: pricingSummary(plans, coupons) };
      });
      if (result?.error) return res.status(result.status).json({ success: false, error: result.error });
      res.json({ success: true, ...result, updatedAt: new Date().toISOString() });
    } catch { res.status(500).json({ success: false, error: 'Gagal menghapus kupon.' }); }
  });
  // Kompatibilitas lama: simpan array, tetapi usedCount/reservasi DB dipertahankan.
  app.post('/api/admin/coupons', async (req, res) => {
    try {
      const rows = Array.isArray(req.body?.coupons) ? req.body.coupons : null;
      if (!rows) return res.status(400).json({ success: false, error: 'Data kupon tidak valid.' });
      const check = inspectPayloadForMaliciousContent(rows);
      if (check.isMalicious) return res.status(400).json({ success: false, error: check.reason });
      const result: any = await withPricing(pool, (ctx) => {
        // Merge per item, never replace the whole list: a stale admin screen
        // must not wipe coupons/reservations created after it loaded.
        const codes = new Set<string>();
        const couponIds = new Set<string>();
        for (const r of rows) {
          const n = normalizeCoupon(r);
          if (!n.code) continue;
          if (!/^[A-Za-z0-9_-]+$/.test(String(r.code || '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim()))
            return abortPricing({ status: 400, error: `Kode kupon ${String(r.code || '')} hanya boleh huruf, angka, strip, dan garis bawah.` });
          if (!isStockFieldValid(r.maxUses) || !isStockFieldValid(r.maxUsesPerEmail))
            return abortPricing({ status: 400, error: `Stok kupon ${n.code} dan batas per email harus bilangan bulat 0 atau lebih (0 = tanpa batas).` });
          if (codes.has(n.code)) return abortPricing({ status: 409, error: `Kode kupon ${n.code} duplikat.` });
          if (couponIds.has(n.id)) return abortPricing({ status: 409, error: `Kupon ${n.code} duplikat dalam satu simpan.` });
          codes.add(n.code);
          couponIds.add(n.id);
          if (!isKnownCouponType(r.discountType))
            return abortPricing({ status: 400, error: `Tipe kupon ${n.code} tidak dikenal. Pilih persen, nominal, atau bonus hari.` });
          const planIdsError = couponPlanIdsError(r, ctx.plans);
          if (planIdsError) return abortPricing({ status: 400, error: `Kupon ${n.code}: ${planIdsError}` });
          const isCouponTombstone = (c: any) => c && !c.isActive && !(c.discountValue > 0)
            && (c.usedCount > 0 || (c.redemptions || []).length > 0);
          const tombSave = !n.isActive && ctx.coupons.some((c) => c.code === n.code && isCouponTombstone(c));
          if (!tombSave) {
            const valueError = couponRawValueError(r, n);
            if (valueError) return abortPricing({ status: 400, error: `Kupon ${n.code}: ${valueError}` });
          }
          const untilMs = couponDateMs(n.validUntil, true);
          if (!Number.isFinite(untilMs)) return abortPricing({ status: 400, error: `Tanggal akhir kupon ${n.code} tidak valid.` });
          if (n.validFrom && (!Number.isFinite(couponDateMs(n.validFrom)) || couponDateMs(n.validFrom) > untilMs))
            return abortPricing({ status: 400, error: `Tanggal mulai kupon ${n.code} harus sebelum tanggal akhir.` });
          let dup = ctx.coupons.find((c) => c.code === n.code && c.id !== n.id);
          if (dup && isCouponTombstone(dup)
            && !ctx.coupons.some((c) => c.id === n.id)) { n.id = dup.id; dup = null; }
          if (dup) return abortPricing({ status: 409, error: `Kode kupon ${n.code} sudah ada.` });
          const idx = ctx.coupons.findIndex((c) => c.id === n.id);
          const prev = idx >= 0 ? ctx.coupons[idx] : null;
          if (prev && prev.code !== n.code
            && (prev.usedCount > 0 || (prev.redemptions || []).length > 0 || couponReservedCount(prev) > 0))
            return abortPricing({ status: 409, error: `Kode kupon ${prev.code} yang sudah terpakai/tereservasi tidak bisa diganti.` });
          const committed = (prev ? prev.usedCount : 0) + (prev ? couponReservedCount(prev) : 0);
          if (n.maxUses > 0 && n.maxUses < committed)
            return abortPricing({ status: 409, error: `Stok kupon ${n.code} minimal ${committed} karena sudah terpakai/tereservasi.` });
          const saved = { ...n, usedCount: prev ? prev.usedCount : 0,
            reservations: prev?.reservations || [], redemptions: prev?.redemptions || [], updatedAt: new Date().toISOString() };
          if (idx >= 0) ctx.coupons[idx] = saved; else ctx.coupons.push(saved);
        }
        return { data: ctx.coupons.map(adminCoupon), summary: pricingSummary(ctx.plans, ctx.coupons) };
      });
      if (result?.error) return res.status(result.status || 400).json({ success: false, error: result.error });
      res.json({ success: true, ...result, updatedAt: new Date().toISOString() });
    } catch (err) { console.error('Error saving coupons:', err); res.status(500).json({ success: false, error: 'Gagal menyimpan kupon.' }); }
  });

  app.get('/api/subscriptions', async (_req, res) => {
    try {
      const { plans, coupons, updatedAt } = await loadPricing(pool);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, data: plans.map(publicPlan), summary: pricingSummary(plans, coupons), updatedAt });
    } catch (err) { console.error('Subscriptions error:', err); res.status(500).json({ success: false, error: 'Gagal memuat paket.' }); }
  });

  const savePlanItem = async (req: any, res: any) => {
    try {
      const raw = req.body?.plan || req.body || {};
      const check = inspectPayloadForMaliciousContent(raw);
      if (check.isMalicious) return res.status(400).json({ success: false, error: check.reason });
      const result: any = await withPricing(pool, ({ plans, coupons }) => {
        const idx = plans.findIndex((p) => p.id === normalizePlanId(raw?.id));
        const prev = idx >= 0 ? plans[idx] : null;
        const incoming = normalizePlan(raw, prev || undefined);
        if (!incoming.id || !incoming.name) return abortPricing({ status: 400, error: 'ID dan nama paket wajib diisi.' });
        if (!isStockFieldValid(raw?.quota))
          return abortPricing({ status: 400, error: 'Kuota paket harus bilangan bulat 0 atau lebih (0 = tanpa batas).' });
        const planTombstoneSave = prev && !incoming.isActive && prev.soldCount > 0 && !(prev.price > 0);
        // Raw price/duration via strictNum: junk price silently kept the
        // previous price, and Number("1.000")=1 passed duration checks
        // while 1000 days were stored. Fractions are rejected, not floored.
        if (raw?.price !== undefined && raw?.price !== null && raw?.price !== ''
          && (!Number.isFinite(strictNum(raw.price)) || !Number.isInteger(strictNum(raw.price)) || strictNum(raw.price) < 0))
          return abortPricing({ status: 400, error: 'Harga paket harus bilangan bulat Rp0 atau lebih.' });
        if (raw?.originalPrice !== undefined && raw?.originalPrice !== null && raw?.originalPrice !== ''
          && (!Number.isFinite(strictNum(raw.originalPrice)) || !Number.isInteger(strictNum(raw.originalPrice)) || strictNum(raw.originalPrice) < 0))
          return abortPricing({ status: 400, error: 'Harga coret paket harus bilangan bulat Rp0 atau lebih.' });
        if (incoming.id !== 'free_trial' && !(incoming.price > 0) && !planTombstoneSave)
          return abortPricing({ status: 400, error: 'Harga paket berbayar wajib lebih dari Rp0. Nonaktifkan paket bila tidak dijual.' });
        // A strikethrough at/below the selling price is a false discount
        // (normalizePlan drops it on read; reject here so admin sees why).
        if (incoming.id !== 'free_trial' && raw?.originalPrice !== undefined && raw?.originalPrice !== null && raw?.originalPrice !== ''
          && strictNum(raw.originalPrice) > 0 && strictNum(raw.originalPrice) <= incoming.price)
          return abortPricing({ status: 400, error: 'Harga coret harus lebih besar dari harga jual paket.' });
        // The free trial has no strikethrough (read path drops it);
        // reject on save so admin sees why it never appears.
        if (incoming.id === 'free_trial' && raw?.originalPrice !== undefined && raw?.originalPrice !== null && raw?.originalPrice !== ''
          && strictNum(raw.originalPrice) > 0)
          return abortPricing({ status: 400, error: 'Paket Uji Coba Gratis tidak memakai harga coret.' });
        const rawDuration = strictNum(raw?.durationDays);
        if (raw?.durationDays !== undefined && raw?.durationDays !== null && raw?.durationDays !== ''
          && (!Number.isFinite(rawDuration) || !Number.isInteger(rawDuration) || rawDuration < 1 || rawDuration > 3650))
          return abortPricing({ status: 400, error: 'Durasi paket harus 1 sampai 3650 hari.' });
        const rawHours = strictNum(raw?.durationHours);
        if (raw?.durationHours !== undefined && raw?.durationHours !== null && raw?.durationHours !== ''
          && (!Number.isFinite(rawHours) || !Number.isInteger(rawHours) || rawHours < 1 || rawHours > 8760))
          return abortPricing({ status: 400, error: 'Durasi jam paket harus 1 sampai 8760 jam.' });
        if (incoming.id === 'free_trial') { incoming.durationDays = 1; incoming.durationHours = 24; incoming.price = 0; }
        const committed = (prev ? prev.soldCount : 0) + (prev ? planReservedCount(prev) : 0);
        if (incoming.quota !== null && incoming.quota < committed)
          return abortPricing({ status: 409, error: `Kuota paket minimal ${committed} karena sudah terjual/tereservasi.` });
        // soldOrderIds is finalize accounting: pin it to the DB row like
        // soldCount, or a stale admin payload carrying [] wipes the
        // markers and a late finalize recounts the sale.
        const saved = { ...incoming, soldCount: prev ? prev.soldCount : 0,
          soldOrderIds: prev?.soldOrderIds || [],
          reservations: prev?.reservations || [], updatedAt: new Date().toISOString() };
        if (idx >= 0) plans[idx] = saved; else plans.push(saved);
        plans.sort((a, b) => a.sortOrder - b.sortOrder || a.price - b.price);
        return { plan: publicPlan(saved), data: plans.map(publicPlan), summary: pricingSummary(plans, coupons) };
      });
      if (result?.error) return res.status(result.status || 400).json({ success: false, error: result.error });
      res.json({ success: true, ...result, updatedAt: new Date().toISOString() });
    } catch (err) { console.error('Error saving plan:', err); res.status(500).json({ success: false, error: 'Gagal menyimpan paket.' }); }
  };
  app.post('/api/admin/subscriptions/item', savePlanItem);
  app.put('/api/admin/subscriptions/item', savePlanItem);
  app.delete('/api/admin/subscriptions/:id', async (req, res) => {
    try {
      if (['free_trial', 'monthly', 'semi_annual', 'annual'].includes(normalizePlanId(req.params.id)))
        return res.status(409).json({ success: false, error: 'Paket inti tidak bisa dihapus. Nonaktifkan saja lewat status aktif.' });
      const result: any = await withPricing(pool, (ctx) => {
        const idx = ctx.plans.findIndex((p) => p.id === normalizePlanId(req.params.id));
        if (idx < 0) return abortPricing({ status: 404, error: 'Paket tidak ditemukan.' });
        // Same accounting rule as coupons: a custom plan that already
        // sold or holds reservations must stay so late finalize can
        // count against it. Deactivate instead of deleting.
        const target = ctx.plans[idx];
        if (target.soldCount > 0 || (target.soldOrderIds || []).length > 0 || planReservedCount(target) > 0)
          return abortPricing({ status: 409, error: 'Paket yang sudah terjual/tereservasi tidak bisa dihapus. Nonaktifkan saja lewat status aktif.' });
        ctx.plans.splice(idx, 1);
        return { data: ctx.plans.map(publicPlan), summary: pricingSummary(ctx.plans, ctx.coupons) };
      });
      if (result?.error) return res.status(result.status).json({ success: false, error: result.error });
      res.json({ success: true, ...result, updatedAt: new Date().toISOString() });
    } catch { res.status(500).json({ success: false, error: 'Gagal menghapus paket.' }); }
  });
  app.post('/api/admin/subscriptions', async (req, res) => {
    try {
      const rows = Array.isArray(req.body?.plans) ? req.body.plans : null;
      if (!rows) return res.status(400).json({ success: false, error: 'Data paket tidak valid.' });
      const check = inspectPayloadForMaliciousContent(rows);
      if (check.isMalicious) return res.status(400).json({ success: false, error: check.reason });
      const result: any = await withPricing(pool, (ctx) => {
        const prevById = new Map(ctx.plans.map((p) => [p.id, p]));
        const planIds = new Set<string>();
        for (const row of rows) {
          const n = normalizePlan(row, prevById.get(normalizePlanId(row?.id)));
          if (!n.id) continue;
          if (planIds.has(n.id)) return abortPricing({ status: 409, error: `Paket ${n.id} duplikat dalam satu simpan.` });
          planIds.add(n.id);
          if (!isStockFieldValid(row?.quota))
            return abortPricing({ status: 400, error: `Kuota paket ${n.id} harus bilangan bulat 0 atau lebih (0 = tanpa batas).` });
          const prevTomb = prevById.get(n.id);
          const planTombSave = prevTomb && !n.isActive && prevTomb.soldCount > 0 && !(prevTomb.price > 0);
          if (row?.price !== undefined && row?.price !== null && row?.price !== ''
            && (!Number.isFinite(strictNum(row.price)) || !Number.isInteger(strictNum(row.price)) || strictNum(row.price) < 0))
            return abortPricing({ status: 400, error: `Harga paket ${n.id} harus bilangan bulat Rp0 atau lebih.` });
          if (row?.originalPrice !== undefined && row?.originalPrice !== null && row?.originalPrice !== ''
            && (!Number.isFinite(strictNum(row.originalPrice)) || !Number.isInteger(strictNum(row.originalPrice)) || strictNum(row.originalPrice) < 0))
            return abortPricing({ status: 400, error: `Harga coret paket ${n.id} harus bilangan bulat Rp0 atau lebih.` });
          if (n.id !== 'free_trial' && !(n.price > 0) && !planTombSave)
            return abortPricing({ status: 400, error: `Harga paket ${n.id} wajib lebih dari Rp0.` });
          if (n.id !== 'free_trial' && row?.originalPrice !== undefined && row?.originalPrice !== null && row?.originalPrice !== ''
            && strictNum(row.originalPrice) > 0 && strictNum(row.originalPrice) <= n.price)
            return abortPricing({ status: 400, error: `Harga coret paket ${n.id} harus lebih besar dari harga jual.` });
          if (n.id === 'free_trial' && row?.originalPrice !== undefined && row?.originalPrice !== null && row?.originalPrice !== ''
            && strictNum(row.originalPrice) > 0)
            return abortPricing({ status: 400, error: 'Paket Uji Coba Gratis tidak memakai harga coret.' });
          const rowDuration = strictNum(row?.durationDays);
          if (row?.durationDays !== undefined && row?.durationDays !== null && row?.durationDays !== ''
            && (!Number.isFinite(rowDuration) || !Number.isInteger(rowDuration) || rowDuration < 1 || rowDuration > 3650))
            return abortPricing({ status: 400, error: `Durasi paket ${n.id} harus 1 sampai 3650 hari.` });
          const rowHours = strictNum(row?.durationHours);
          if (row?.durationHours !== undefined && row?.durationHours !== null && row?.durationHours !== ''
            && (!Number.isFinite(rowHours) || !Number.isInteger(rowHours) || rowHours < 1 || rowHours > 8760))
            return abortPricing({ status: 400, error: `Durasi jam paket ${n.id} harus 1 sampai 8760 jam.` });
          if (n.id === 'free_trial') { n.durationDays = 1; n.durationHours = 24; n.price = 0; }
          const prevQuota = prevById.get(n.id);
          const committedQuota = (prevQuota ? prevQuota.soldCount : 0) + (prevQuota ? planReservedCount(prevQuota) : 0);
          if (n.quota !== null && n.quota < committedQuota)
            return abortPricing({ status: 409, error: `Kuota paket ${n.id} minimal ${committedQuota} karena sudah terjual/tereservasi.` });
          const prev = prevById.get(n.id);
          const saved = { ...n, soldCount: prev ? prev.soldCount : 0,
            soldOrderIds: prev?.soldOrderIds || [], reservations: prev?.reservations || [] };
          const idx = ctx.plans.findIndex((p) => p.id === n.id);
          if (idx >= 0) ctx.plans[idx] = saved; else ctx.plans.push(saved);
        }
        return { data: ctx.plans.map(publicPlan), summary: pricingSummary(ctx.plans, ctx.coupons) };
      });
      if (result?.error) return res.status(result.status || 400).json({ success: false, error: result.error });
      res.json({ success: true, ...result, updatedAt: new Date().toISOString() });
    } catch (err) { console.error('Error saving plans:', err); res.status(500).json({ success: false, error: 'Gagal menyimpan paket.' }); }
  });

  app.get('/api/faqs', async (req, res) => {
    try {
      const result = await pool.query("SELECT data FROM app_state WHERE id = 'faqs'");
      res.json({ success: true, data: result.rows.length > 0 ? result.rows[0].data : [] });
    } catch (err) {
      console.error("Admin settings error:", err); res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/faqs', async (req, res) => {
    try {
      const faqs = req.body;
      const check = inspectPayloadForMaliciousContent(faqs);
      if (check.isMalicious) {
        return res.status(400).json({ success: false, error: check.reason });
      }

      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
        ['faqs', JSON.stringify(faqs)]
      );
      res.json({ success: true });
    } catch (err) {
      console.error("Admin settings error:", err); res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  const SECRET_SETTING_FIELDS = [
    'duitkuEnv',
    'duitkuSandboxMerchantCode',
    'duitkuSandboxApiKey',
    'duitkuProductionMerchantCode',
    'duitkuProductionApiKey',
    'duitkuMerchantCode',
    'duitkuApiKey',
    'emailApiKey',
    'emailApiBaseUrl',
    'smtpHost',
    'smtpPort',
    'smtpUser',
    'smtpPass',
    'smtpSecure',
    'smtpAllowSelfSigned',
    'smtpNoAuth',
    'telegramBotToken',
    'capiToken',
    'pixelId',
    'openRouterApiKey',
    'geminiApiKey',
  ];

  const getIntegrationEnvStatus = () => {
    const adminWhitelistInfo = getAdminIpWhitelistInfo('');
    return {
      database: Boolean(process.env.DATABASE_URL),
      duitkuEnv: getDuitkuEnvFromServer(),
      duitkuEnvSetInEnv: Boolean((process.env.DUITKU_ENV || '').trim()),
      duitkuSandbox: Boolean(
        (process.env.DUITKU_SANDBOX_MERCHANT_CODE || process.env.DUITKU_MERCHANT_CODE) &&
        (process.env.DUITKU_SANDBOX_API_KEY || process.env.DUITKU_API_KEY)
      ),
      duitkuProduction: Boolean(
        (process.env.DUITKU_PRODUCTION_MERCHANT_CODE || process.env.DUITKU_MERCHANT_CODE) &&
        (process.env.DUITKU_PRODUCTION_API_KEY || process.env.DUITKU_API_KEY)
      ),
      smtp: Boolean(
        process.env.SMTP_HOST &&
        (process.env.SMTP_NO_AUTH === 'true' || (process.env.SMTP_USER && process.env.SMTP_PASS))
      ),
      freeResend: Boolean(process.env.RESEND_BASE_URL && process.env.RESEND_API_KEY),
      telegramBot: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      metaPixel: Boolean(process.env.META_PIXEL_ID),
      metaCapi: Boolean(process.env.META_CAPI_TOKEN),
      aiEngine: Boolean(process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY),
      payloadCms: Boolean(getPayloadConfig().configured),
      adminIpWhitelist: adminWhitelistInfo.envIps.length > 0,
      adminIpWhitelistIps: adminWhitelistInfo.envIps,
    };
  };

  app.get('/api/admin/settings', async (req, res) => {
    try {
      const result = await pool.query('SELECT data FROM app_state WHERE id = $1', ['global_settings']);
      const data = result.rows.length > 0 && result.rows[0].data ? { ...result.rows[0].data } : {};

      // Never return secrets/keys/tokens to dashboard UI
      SECRET_SETTING_FIELDS.forEach((field) => delete data[field]);

      res.json({
        success: true,
        data,
        envStatus: getIntegrationEnvStatus(),
        detectedClientIp: getPrimaryClientIp(req),
      });
    } catch (err: any) {
      console.error("Admin settings error:", err); res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/settings', async (req, res) => {
    try {
      const existingRes = await pool.query('SELECT data FROM app_state WHERE id = $1', ['global_settings']);
      const existingData = existingRes.rows.length > 0 && existingRes.rows[0].data ? { ...existingRes.rows[0].data } : {};
      const data = { ...existingData, ...req.body };
      const check = inspectPayloadForMaliciousContent(data);
      if (check.isMalicious) {
        return res.status(400).json({ success: false, error: check.reason });
      }

      // Validasi whitelist IP admin: IPv4/IPv6/CIDR. Menu utama ada di
      // Keamanan & Whitelist IP; jalur ini menjaga Pengaturan Sistem tetap
      // konsisten dan tidak mengunci admin tanpa konfirmasi kuat.
      let pendingWhitelistState: WhitelistState | null = null;
      if (data.adminIpWhitelist !== undefined) {
        const parsedDbIps = Array.from(
          new Set(
            String(data.adminIpWhitelist || '')
              .split(',')
              .map((ip: string) => normalizeIp(ip))
              .filter(Boolean)
          )
        );
        for (const ip of parsedDbIps) {
          if (!isValidIpRule(ip) && ip !== 'localhost') {
            return res.status(400).json({
              success: false,
              error: `Format IP/CIDR tidak valid: "${ip}". Contoh: 203.0.113.10, 203.0.113.0/24, 2001:db8::/32.`,
            });
          }
        }
        if (parsedDbIps.length > MAX_ADMIN_WHITELIST_ENTRIES) {
          return res.status(400).json({
            success: false,
            error: `Whitelist IP maksimal ${MAX_ADMIN_WHITELIST_ENTRIES} entri.`,
          });
        }
        data.adminIpWhitelist = parsedDbIps.join(', ');
        const changed = String(existingData.adminIpWhitelist || '') !== data.adminIpWhitelist;
        if (changed) {
          pendingWhitelistState = {
            enabled: true,
            entries: parsedDbIps.map((value) => ({ value, enabled: true })),
          };
          const clientIps = extractClientIps(req);
          const isLocalhost = clientIps.some((ip) => ip === '127.0.0.1' || ip === '::1' || ip === 'localhost');
          if (!isLocalhost && !isClientIpAllowed(clientIps, pendingWhitelistState) && req.body?.confirmLockout !== true) {
            return res.status(409).json({
              success: false,
              requiresLockoutConfirmation: true,
              currentIp: clientIps[0] || '',
              error: `IP Anda saat ini (${clientIps[0] || 'tidak terdeteksi'}) tidak termasuk whitelist baru. Ubah lewat menu Keamanan & Whitelist IP agar konfirmasi penguncian jelas.`,
            });
          }
        }
      }

      // Enforce ENV-only secrets: strip all integration keys, tokens, passwords, and merchant codes
      SECRET_SETTING_FIELDS.forEach((field) => delete data[field]);

      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) 
         VALUES ($1, $2, NOW()) 
         ON CONFLICT (id) 
         DO UPDATE SET data = $2, updated_at = NOW()`,
        ['global_settings', JSON.stringify(data)]
      );
      if (pendingWhitelistState) {
        await saveAppState('admin_ip_whitelist', pendingWhitelistState);
      }
      res.json({
        success: true,
        envStatus: getIntegrationEnvStatus(),
        detectedClientIp: getPrimaryClientIp(req),
      });
    } catch (err: any) {
      console.error("Admin settings error:", err); res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // Live Integration Connectivity Status for Admin Dashboard ("PLU CONNECTED" indicator)
  let cachedIntegrationsStatus: { timestamp: number; payload: any } | null = null;

  app.get('/api/admin/integrations-status', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const now = Date.now();
      if (!forceRefresh && cachedIntegrationsStatus && now - cachedIntegrationsStatus.timestamp < 20_000) {
        return res.json(cachedIntegrationsStatus.payload);
      }

      const isValidEnvSecret = (val?: string) => {
        const trimmed = (val || '').trim();
        if (!trimmed) return false;
        const lower = trimmed.toLowerCase();
        return (
          !lower.startsWith('my_') &&
          !lower.startsWith('your_') &&
          !lower.includes('placeholder') &&
          trimmed.length >= 6
        );
      };

      const checks = await Promise.all([
        // 1. Database Supabase PostgreSQL
        (async () => {
          const hasDbUrl = Boolean((process.env.DATABASE_URL || '').trim());
          if (!hasDbUrl) {
            return {
              key: 'database',
              name: 'Database Supabase',
              configured: false,
              connected: false,
              detail: 'DATABASE_URL belum diset (berjalan pada memori lokal sementara)',
            };
          }
          try {
            await pool.query('SELECT 1');
            return {
              key: 'database',
              name: 'Database Supabase',
              configured: true,
              connected: true,
              detail: 'PostgreSQL Supabase terhubung & responsif',
            };
          } catch (err: any) {
            return {
              key: 'database',
              name: 'Database Supabase',
              configured: true,
              connected: false,
              detail: err?.message || 'Koneksi ke Supabase gagal',
            };
          }
        })(),

        // 2. Payment Gateway Duitku
        (async () => {
          try {
            const cfg = await getDuitkuConfig(pool);
            if (!cfg.merchantCode || !cfg.apiKey) {
              return {
                key: 'duitku',
                name: 'Duitku Payment Gateway',
                configured: false,
                connected: false,
                detail: `Kredensial Duitku (${cfg.env}) belum diset di ENV`,
              };
            }
            const amount = 10000;
            const datetime = getDuitkuJakartaDatetime();
            const raw = `${cfg.merchantCode}${amount}${datetime}${cfg.apiKey}`;
            const signature = crypto.createHash('sha256').update(raw).digest('hex');
            const baseUrl =
              cfg.env === 'production'
                ? 'https://passport.duitku.com/webapi/api/merchant'
                : 'https://sandbox.duitku.com/webapi/api/merchant';

            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 4500);
            const resp = await fetch(`${baseUrl}/paymentmethod/getpaymentmethod`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                merchantcode: cfg.merchantCode,
                amount,
                datetime,
                signature,
              }),
              signal: controller.signal,
            });
            clearTimeout(timer);
            const data: any = await resp.json().catch(() => ({}));
            const ok = resp.ok && Array.isArray(data?.paymentFee);
            return {
              key: 'duitku',
              name: 'Duitku Payment Gateway',
              configured: true,
              connected: ok,
              detail: ok
                ? `Mode ${cfg.env.toUpperCase()} terhubung (${data.paymentFee.length} kanal bayar aktif)`
                : data?.Message || `Gagal terhubung ke API Duitku (${cfg.env})`,
            };
          } catch (err: any) {
            return {
              key: 'duitku',
              name: 'Duitku Payment Gateway',
              configured: true,
              connected: false,
              detail: err?.message || 'Timeout / gagal menghubungi server Duitku',
            };
          }
        })(),

        // 3. Email Gateway (SMTP VPS / FreeResend)
        (async () => {
          try {
            const { verifyEmailTransport } = await import('./server/email');
            const emailCfg = await getEmailConfig(pool);
            const configured = isEmailConfigured(emailCfg);
            if (!configured) {
              return {
                key: 'email',
                name: 'Email Gateway (SMTP / FreeResend)',
                configured: false,
                connected: false,
                detail: 'SMTP_* atau RESEND_* belum diset di ENV',
              };
            }
            const health = await verifyEmailTransport(pool);
            return {
              key: 'email',
              name: 'Email Gateway (SMTP / FreeResend)',
              configured: true,
              connected: Boolean(health.ok),
              detail: health.ok
                ? `Transport ${(health.provider || 'SMTP').toUpperCase()} terhubung`
                : health.error || 'Verifikasi server email gagal',
            };
          } catch (err: any) {
            return {
              key: 'email',
              name: 'Email Gateway (SMTP / FreeResend)',
              configured: true,
              connected: false,
              detail: err?.message || 'Gagal memverifikasi Email Gateway',
            };
          }
        })(),

        // 4. Telegram Bot
        (async () => {
          const tgToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
          if (!isValidEnvSecret(tgToken)) {
            return {
              key: 'telegram',
              name: 'Telegram Bot',
              configured: false,
              connected: false,
              detail: 'TELEGRAM_BOT_TOKEN belum diset di ENV',
            };
          }
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 4500);
            const tgRes = await fetch(`https://api.telegram.org/bot${tgToken}/getMe`, {
              signal: controller.signal,
            });
            clearTimeout(timer);
            const tgJson: any = await tgRes.json().catch(() => ({}));
            const ok = Boolean(tgRes.ok && tgJson.ok && tgJson.result?.username);
            return {
              key: 'telegram',
              name: 'Telegram Bot',
              configured: true,
              connected: ok,
              detail: ok
                ? `Bot @${tgJson.result.username} online`
                : tgJson?.description || `Telegram API HTTP ${tgRes.status}`,
            };
          } catch (err: any) {
            return {
              key: 'telegram',
              name: 'Telegram Bot',
              configured: true,
              connected: false,
              detail: err?.message || 'Gagal menghubungi API Telegram',
            };
          }
        })(),

        // 5. AI Advisor Engine
        (async () => {
          const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
          const geminiValid = isValidEnvSecret(process.env.GEMINI_API_KEY);
          const openRouterLooksValid =
            isValidEnvSecret(openRouterKey) && openRouterKey !== (process.env.GEMINI_API_KEY || '').trim();

          if (openRouterLooksValid) {
            try {
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 3500);
              const keyRes = await fetch('https://openrouter.ai/api/v1/auth/key', {
                headers: { Authorization: `Bearer ${openRouterKey}` },
                signal: controller.signal,
              });
              clearTimeout(timer);
              if (keyRes.ok) {
                return {
                  key: 'ai',
                  name: 'AI Advisor Engine',
                  configured: true,
                  connected: true,
                  detail: `OpenRouter (${process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat'}) siap digunakan`,
                };
              }
            } catch {
              // Fallback to Gemini check below
            }
          }

          if (geminiValid) {
            return {
              key: 'ai',
              name: 'AI Advisor Engine',
              configured: true,
              connected: true,
              detail: 'Google Gemini API siap digunakan',
            };
          }

          return {
            key: 'ai',
            name: 'AI Advisor Engine',
            configured: openRouterLooksValid,
            connected: false,
            detail: openRouterLooksValid
              ? 'OPENROUTER_API_KEY tidak valid (401 Unauthorized)'
              : 'Belum ada API Key AI di ENV (mode algoritma lokal aktif)',
          };
        })(),

        // 6. Meta Pixel & Conversions API
        (async () => {
          const hasPixel = isValidEnvSecret(process.env.META_PIXEL_ID);
          const hasCapi = isValidEnvSecret(process.env.META_CAPI_TOKEN);
          const configured = hasPixel || hasCapi;
          const connected = hasPixel && hasCapi;
          return {
            key: 'meta',
            name: 'Meta Pixel & CAPI',
            configured,
            connected,
            detail: connected
              ? 'Meta Pixel & Conversions API aktif via ENV'
              : hasPixel
              ? 'Pixel aktif, META_CAPI_TOKEN belum diset'
              : 'META_PIXEL_ID & META_CAPI_TOKEN belum diset di ENV',
          };
        })(),

        // 7. Payload CMS (Headless Content Engine)
        (async () => {
          try {
            const cmsSettings = await getCmsSettings(pool);
            const health = await checkPayloadHealth(cmsSettings);
            return {
              key: 'payloadCms',
              name: 'Payload CMS (Headless)',
              configured: health.configured,
              connected: health.connected,
              detail: health.detail,
            };
          } catch (err: any) {
            return {
              key: 'payloadCms',
              name: 'Payload CMS (Headless)',
              configured: Boolean(process.env.PAYLOAD_CMS_URL),
              connected: false,
              detail: err?.message || 'Gagal memeriksa Payload CMS',
            };
          }
        })(),
      ]);

      const connectedCount = checks.filter((c) => c.connected).length;
      const payload = {
        success: true,
        checkedAt: new Date().toISOString(),
        connectedCount,
        totalCount: checks.length,
        anyConnected: connectedCount > 0,
        integrations: checks,
      };
      cachedIntegrationsStatus = { timestamp: now, payload };
      res.json(payload);
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // Unified Connection Monitoring & Realtime Error Stream Endpoint
  app.get('/api/admin/connection-monitor', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const now = Date.now();

      const timedCheck = async (fn: () => Promise<any>) => {
        const start = Date.now();
        const result = await fn();
        return { ...result, latencyMs: Date.now() - start };
      };

      const isValidEnvSecret = (val?: string) => {
        const trimmed = (val || '').trim();
        if (!trimmed) return false;
        const lower = trimmed.toLowerCase();
        return (
          !lower.startsWith('my_') &&
          !lower.startsWith('your_') &&
          !lower.includes('placeholder') &&
          trimmed.length >= 6
        );
      };

      const connections = await Promise.all([
        timedCheck(async () => {
          const hasDbUrl = Boolean((process.env.DATABASE_URL || '').trim());
          if (!hasDbUrl) {
            return {
              key: 'database',
              name: 'Database Supabase',
              envVars: 'DATABASE_URL',
              configured: false,
              connected: false,
              detail: 'DATABASE_URL belum diset (berjalan pada memori lokal sementara)',
            };
          }
          try {
            await pool.query('SELECT 1');
            return {
              key: 'database',
              name: 'Database Supabase',
              envVars: 'DATABASE_URL',
              configured: true,
              connected: true,
              detail: 'PostgreSQL Supabase terhubung & responsif',
            };
          } catch (err: any) {
            return {
              key: 'database',
              name: 'Database Supabase',
              envVars: 'DATABASE_URL',
              configured: true,
              connected: false,
              detail: err?.message || 'Koneksi ke Supabase gagal',
            };
          }
        }),
        timedCheck(async () => {
          try {
            const cfg = await getDuitkuConfig(pool);
            if (!cfg.merchantCode || !cfg.apiKey) {
              return {
                key: 'duitku',
                name: 'Duitku Payment Gateway',
                envVars: 'DUITKU_ENV, DUITKU_*_MERCHANT_CODE, DUITKU_*_API_KEY',
                configured: false,
                connected: false,
                detail: `Kredensial Duitku (${cfg.env}) belum diset di ENV`,
              };
            }
            const amount = 10000;
            const datetime = getDuitkuJakartaDatetime();
            const signature = crypto.createHash('sha256').update(`${cfg.merchantCode}${amount}${datetime}${cfg.apiKey}`).digest('hex');
            const baseUrl = cfg.env === 'production'
              ? 'https://passport.duitku.com/webapi/api/merchant'
              : 'https://sandbox.duitku.com/webapi/api/merchant';
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 5000);
            const resp = await fetch(`${baseUrl}/paymentmethod/getpaymentmethod`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ merchantcode: cfg.merchantCode, amount, datetime, signature }),
              signal: controller.signal,
            });
            clearTimeout(timer);
            const data: any = await resp.json().catch(() => ({}));
            const ok = resp.ok && Array.isArray(data?.paymentFee);
            return {
              key: 'duitku',
              name: 'Duitku Payment Gateway',
              envVars: 'DUITKU_ENV, DUITKU_*_MERCHANT_CODE, DUITKU_*_API_KEY',
              configured: true,
              connected: ok,
              detail: ok
                ? `Mode ${cfg.env.toUpperCase()} terhubung (${data.paymentFee.length} kanal bayar aktif)`
                : data?.Message || `Gagal terhubung ke API Duitku (${cfg.env})`,
            };
          } catch (err: any) {
            return {
              key: 'duitku',
              name: 'Duitku Payment Gateway',
              envVars: 'DUITKU_ENV, DUITKU_*_MERCHANT_CODE, DUITKU_*_API_KEY',
              configured: true,
              connected: false,
              detail: err?.message || 'Timeout / gagal menghubungi server Duitku',
            };
          }
        }),
        timedCheck(async () => {
          try {
            const { verifyEmailTransport } = await import('./server/email');
            const emailCfg = await getEmailConfig(pool);
            const configured = isEmailConfigured(emailCfg);
            if (!configured) {
              return {
                key: 'email',
                name: 'Email Gateway (SMTP / FreeResend)',
                envVars: 'SMTP_* atau RESEND_BASE_URL + RESEND_API_KEY',
                configured: false,
                connected: false,
                detail: 'SMTP_* atau RESEND_* belum diset di ENV (opsional)',
              };
            }
            const health = await verifyEmailTransport(pool);
            return {
              key: 'email',
              name: 'Email Gateway (SMTP / FreeResend)',
              envVars: 'SMTP_* atau RESEND_BASE_URL + RESEND_API_KEY',
              configured: true,
              connected: Boolean(health.ok),
              detail: health.ok
                ? `Transport ${(health.provider || 'SMTP').toUpperCase()} terhubung`
                : health.error || 'Verifikasi server email gagal',
            };
          } catch (err: any) {
            return {
              key: 'email',
              name: 'Email Gateway (SMTP / FreeResend)',
              envVars: 'SMTP_* atau RESEND_BASE_URL + RESEND_API_KEY',
              configured: true,
              connected: false,
              detail: err?.message || 'Gagal memverifikasi Email Gateway',
            };
          }
        }),
        timedCheck(async () => {
          const tgToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
          if (!isValidEnvSecret(tgToken)) {
            return {
              key: 'telegram',
              name: 'Telegram Bot API',
              envVars: 'TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME',
              configured: false,
              connected: false,
              detail: 'TELEGRAM_BOT_TOKEN belum diset di ENV',
            };
          }
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 4500);
            const tgRes = await fetch(`https://api.telegram.org/bot${tgToken}/getMe`, { signal: controller.signal });
            clearTimeout(timer);
            const tgJson: any = await tgRes.json().catch(() => ({}));
            const ok = Boolean(tgRes.ok && tgJson.ok && tgJson.result?.username);
            return {
              key: 'telegram',
              name: 'Telegram Bot API',
              envVars: 'TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME',
              configured: true,
              connected: ok,
              detail: ok
                ? `Bot @${tgJson.result.username} online`
                : tgJson?.description || `Telegram API HTTP ${tgRes.status}`,
            };
          } catch (err: any) {
            return {
              key: 'telegram',
              name: 'Telegram Bot API',
              envVars: 'TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME',
              configured: true,
              connected: false,
              detail: err?.message || 'Gagal menghubungi API Telegram',
            };
          }
        }),
        timedCheck(async () => {
          const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
          const geminiValid = isValidEnvSecret(process.env.GEMINI_API_KEY);
          const openRouterLooksValid =
            isValidEnvSecret(openRouterKey) && openRouterKey !== (process.env.GEMINI_API_KEY || '').trim();

          if (openRouterLooksValid) {
            try {
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 3500);
              const keyRes = await fetch('https://openrouter.ai/api/v1/auth/key', {
                headers: { Authorization: `Bearer ${openRouterKey}` },
                signal: controller.signal,
              });
              clearTimeout(timer);
              if (keyRes.ok) {
                return {
                  key: 'ai',
                  name: 'AI Advisor Engine',
                  envVars: 'OPENROUTER_API_KEY / GEMINI_API_KEY',
                  configured: true,
                  connected: true,
                  detail: `OpenRouter (${process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat'}) siap digunakan`,
                };
              }
            } catch {
              // Fall through to Gemini check
            }
          }

          if (geminiValid) {
            return {
              key: 'ai',
              name: 'AI Advisor Engine',
              envVars: 'OPENROUTER_API_KEY / GEMINI_API_KEY',
              configured: true,
              connected: true,
              detail: 'Google Gemini API siap digunakan',
            };
          }

          return {
            key: 'ai',
            name: 'AI Advisor Engine',
            envVars: 'OPENROUTER_API_KEY / GEMINI_API_KEY',
            configured: openRouterLooksValid,
            connected: false,
            detail: openRouterLooksValid
              ? 'OPENROUTER_API_KEY ditolak (401 Unauthorized) — perbarui key atau gunakan GEMINI_API_KEY'
              : 'Belum ada API Key AI di ENV',
          };
        }),
        timedCheck(async () => {
          const hasPixel = isValidEnvSecret(process.env.META_PIXEL_ID);
          const hasCapi = isValidEnvSecret(process.env.META_CAPI_TOKEN);
          const configured = hasPixel || hasCapi;
          const connected = hasPixel && hasCapi;
          return {
            key: 'meta',
            name: 'Meta Pixel & CAPI',
            envVars: 'META_PIXEL_ID, META_CAPI_TOKEN',
            configured,
            connected,
            detail: connected
              ? 'Meta Pixel & Conversions API aktif via ENV'
              : hasPixel
              ? 'Pixel aktif, META_CAPI_TOKEN belum diset'
              : 'META_PIXEL_ID & META_CAPI_TOKEN belum diset di ENV',
          };
        }),
        timedCheck(async () => {
          try {
            const cmsSettings = await getCmsSettings(pool);
            const health = await checkPayloadHealth(cmsSettings);
            return {
              key: 'payloadCms',
              name: 'Payload CMS (Headless)',
              envVars: 'PAYLOAD_CMS_URL, PAYLOAD_CMS_API_KEY',
              configured: health.configured,
              connected: health.connected,
              detail: health.detail,
            };
          } catch (err: any) {
            return {
              key: 'payloadCms',
              name: 'Payload CMS (Headless)',
              envVars: 'PAYLOAD_CMS_URL, PAYLOAD_CMS_API_KEY',
              configured: Boolean(process.env.PAYLOAD_CMS_URL),
              connected: false,
              detail: err?.message || 'Gagal memeriksa Payload CMS',
            };
          }
        }),
        timedCheck(async () => {
          try {
            const quote: any = await (await getYahooFinance()).quote('BBCA.JK');
            const ok = Boolean(quote && (quote.regularMarketPrice || quote.symbol));
            return {
              key: 'market_data',
              name: 'Market Data (Yahoo Finance)',
              envVars: 'Public Feed (Tanpa API Key)',
              configured: true,
              connected: ok,
              detail: ok ? `Feed aktif (BBCA.JK: Rp ${Number(quote.regularMarketPrice || 0).toLocaleString('id-ID')})` : 'Respon market kosong',
            };
          } catch (err: any) {
            return {
              key: 'market_data',
              name: 'Market Data (Yahoo Finance)',
              envVars: 'Public Feed (Tanpa API Key)',
              configured: true,
              connected: false,
              detail: err?.message || 'Gagal mengambil data pasar Yahoo Finance',
            };
          }
        }),
      ]);

      const [errorLogs, realtimeEvents] = await Promise.all([
        getSystemErrorLogs(pool),
        Promise.resolve(getRealtimeErrorEvents()),
      ]);

      const connectedCount = connections.filter((c) => c.connected).length;
      const openErrorCount = errorLogs.filter((l) => l.status === 'open').length;

      res.json({
        success: true,
        checkedAt: new Date(now).toISOString(),
        forceRefresh,
        connectedCount,
        totalCount: connections.length,
        openErrorCount,
        runtime: {
          envFileFound: fs.existsSync(envFilePath),
          cwd: process.cwd(),
          nodeVersion: process.version,
          uptimeSeconds: Math.floor(process.uptime()),
          appUrl: process.env.APP_URL || '',
        },
        connections,
        errorLogs,
        realtimeEvents,
        integrationsMeta: INTEGRATION_META,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // API Route: Admin Email Test (FreeResend / SMTP)
  app.post('/api/admin/email/test', async (req, res) => {
    try {
      const { toEmail } = req.body;
      const cleanEmail = String(toEmail || '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return res.status(400).json({ success: false, error: 'Masukkan alamat email tujuan yang valid.' });
      }
      const result = await sendNotificationEmail('test', cleanEmail, {}, pool);
      if (result.success) {
        return res.json({ success: true, provider: result.provider, message: `Email uji coba berhasil dikirim via ${result.provider?.toUpperCase()} ke ${cleanEmail}` });
      }
      return res.status(400).json({ success: false, error: result.error || 'Gagal mengirim email uji coba.' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // API Routes: Admin Email Templates (Customizable Auto Notifications)
  app.get('/api/admin/email/templates', async (req, res) => {
    try {
      const templates = await getEmailTemplates(pool);
      res.json({ success: true, data: templates, defaults: DEFAULT_EMAIL_TEMPLATES });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/email/templates', async (req, res) => {
    try {
      const templates = req.body;
      const check = inspectPayloadForMaliciousContent(templates);
      if (check.isMalicious) {
        return res.status(400).json({ success: false, error: check.reason });
      }
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
        ['email_templates', JSON.stringify(templates)]
      );
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // API Routes: Admin Email Broadcast (Targeted Account Checklist & Version Release)
  app.get('/api/admin/email/broadcast-logs', async (req, res) => {
    try {
      const result = await pool.query('SELECT data FROM app_state WHERE id = $1', ['email_broadcast_logs']);
      const logs = result.rows.length > 0 && Array.isArray(result.rows[0].data) ? result.rows[0].data : [];
      res.json({ success: true, data: logs });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/email/broadcast', async (req, res) => {
    try {
      const { recipients, subject, title, body, ctaText, ctaUrl, category } = req.body || {};
      if (!Array.isArray(recipients) || recipients.length === 0) {
        return res.status(400).json({ success: false, error: 'Pilih setidaknya satu akun penerima pada daftar.' });
      }
      if (!subject || !String(subject).trim() || !body || !String(body).trim()) {
        return res.status(400).json({ success: false, error: 'Subjek dan isi pesan email wajib diisi.' });
      }

      const check = inspectPayloadForMaliciousContent({ subject, title, body, ctaText, ctaUrl });
      if (check.isMalicious) {
        return res.status(400).json({ success: false, error: check.reason });
      }

      const emailCfg = await getEmailConfig(pool);
      if (!isEmailConfigured(emailCfg)) {
        return res.status(400).json({ success: false, error: 'Email Gateway (FreeResend / SMTP) belum dikonfigurasi di Pengaturan Sistem.' });
      }

      const uniqueRecipients: BroadcastRecipient[] = [];
      const seen = new Set<string>();
      for (const r of recipients) {
        const cleanEmail = String(r?.email || '').trim().toLowerCase();
        if (cleanEmail && cleanEmail.includes('@') && !seen.has(cleanEmail)) {
          seen.add(cleanEmail);
          uniqueRecipients.push({
            email: cleanEmail,
            name: r?.name ? String(r.name) : undefined,
            planName: r?.planName ? String(r.planName) : undefined,
            expiresAt: r?.expiresAt ? String(r.expiresAt) : undefined,
          });
        }
      }

      let sentCount = 0;
      let failedCount = 0;
      const errors: string[] = [];

      for (const recipient of uniqueRecipients) {
        const sendRes = await sendCustomBroadcastEmail(pool, recipient, {
          subject: String(subject),
          title: String(title || subject),
          body: String(body),
          ctaText: ctaText ? String(ctaText) : undefined,
          ctaUrl: ctaUrl ? String(ctaUrl) : undefined,
        });
        if (sendRes.success) {
          sentCount++;
        } else {
          failedCount++;
          if (errors.length < 5 && sendRes.error) {
            errors.push(`${recipient.email}: ${sendRes.error}`);
          }
        }
      }

      // Save broadcast log (keep last 25)
      try {
        const existingLogRes = await pool.query('SELECT data FROM app_state WHERE id = $1', ['email_broadcast_logs']);
        const existingLogs = existingLogRes.rows.length > 0 && Array.isArray(existingLogRes.rows[0].data)
          ? existingLogRes.rows[0].data
          : [];
        existingLogs.unshift({
          id: `bc_${Date.now()}`,
          sentAt: new Date().toISOString(),
          category: category || 'custom',
          subject: String(subject),
          totalTargets: uniqueRecipients.length,
          sentCount,
          failedCount,
          sampleEmails: uniqueRecipients.slice(0, 5).map(u => u.email),
        });
        await pool.query(
          `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
          ['email_broadcast_logs', JSON.stringify(existingLogs.slice(0, 25))]
        );
      } catch (logErr) {
        console.warn('Failed to save broadcast log:', logErr);
      }

      res.json({
        success: sentCount > 0,
        sentCount,
        failedCount,
        totalTargets: uniqueRecipients.length,
        errors,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });


  // Client error log (menu Log admin): halaman + pesan tersanitasi saja,
  // tanpa header/cookie/token. Rate-limit global /api berlaku.
  app.post('/api/client-error', async (req, res) => {
    try {
      const page = sanitizeErrorText(String(req.body?.page || '/'), 200);
      const message = sanitizeErrorText(String(req.body?.message || 'client error'), 500);
      await recordIntegrationError(pool, {
        integration: 'server', severity: 'error',
        action: `CLIENT ${page}`, message, skipEmailDispatch: true,
      } as any);
      res.json({ ok: true });
    } catch { res.json({ ok: true }); }
  });

  // API Routes: Admin Auto-Detect Error Monitor & Developer Email Reporter
  app.get('/api/admin/error-monitor', async (req, res) => {
    try {
      const [config, logs, history] = await Promise.all([
        getErrorMonitorConfig(pool),
        getSystemErrorLogs(pool),
        getErrorReportHistory(pool),
      ]);
      res.json({
        success: true,
        config,
        logs,
        history,
        integrationsMeta: INTEGRATION_META,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/error-monitor/config', async (req, res) => {
    try {
      const body = req.body || {};
      const check = inspectPayloadForMaliciousContent(body);
      if (check.isMalicious) {
        return res.status(400).json({ success: false, error: check.reason });
      }
      const rawDevEmail = String(body.developerEmail ?? '').trim();
      if (rawDevEmail && parseDeveloperEmails(rawDevEmail).length === 0) {
        return res.status(400).json({ success: false, error: 'Format email developer tidak valid. Contoh: dev@domainanda.com' });
      }
      const saved = await saveErrorMonitorConfig(pool, {
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : true,
        developerEmail: rawDevEmail,
        realtimeEnabled: body.realtimeEnabled !== undefined ? Boolean(body.realtimeEnabled) : true,
        realtimeCooldownMinutes: body.realtimeCooldownMinutes !== undefined ? Number(body.realtimeCooldownMinutes) : 5,
        scheduledEnabled: body.scheduledEnabled !== undefined ? Boolean(body.scheduledEnabled) : true,
        scheduledIntervalMinutes: body.scheduledIntervalMinutes !== undefined ? Number(body.scheduledIntervalMinutes) : 60,
        autoResolveOnRecovery: body.autoResolveOnRecovery !== undefined ? Boolean(body.autoResolveOnRecovery) : true,
      });
      res.json({ success: true, config: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/error-monitor/resolve', async (req, res) => {
    try {
      const { id, status = 'resolved', resolveAll = false } = req.body || {};
      if (resolveAll) {
        const resolvedCount = await resolveAllOpenErrors(pool);
        return res.json({ success: true, resolvedCount });
      }
      if (!id) {
        return res.status(400).json({ success: false, error: 'ID error log wajib diisi.' });
      }
      const updated = await resolveErrorLogById(pool, String(id), status === 'open' ? 'open' : 'resolved');
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Log error tidak ditemukan.' });
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/error-monitor/resolve-all', async (_req, res) => {
    try {
      const resolvedCount = await resolveAllOpenErrors(pool);
      res.json({ success: true, resolvedCount });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/error-monitor/clear', async (req, res) => {
    try {
      const { clearAll = false } = req.body || {};
      const removedCount = await clearResolvedErrorLogs(pool, Boolean(clearAll));
      res.json({ success: true, removedCount });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/error-monitor/health-check', async (req, res) => {
    try {
      const report = await runAllIntegrationHealthChecks(pool);
      res.json({ success: true, ...report });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/error-monitor/send-digest', async (req, res) => {
    try {
      const result = await runScheduledDigestCheck(pool, { force: true });
      if (!result.sent) {
        return res.status(400).json({
          success: false,
          error: result.error || 'Gagal mengirim laporan terjadwal ke email developer.',
        });
      }
      res.json({
        success: true,
        errorCount: result.errorCount,
        message: `Laporan tabel (${result.errorCount} error aktif) berhasil dikirim ke email developer.`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/error-monitor/test', async (req, res) => {
    try {
      const monCfg = await getErrorMonitorConfig(pool);
      const devEmails = parseDeveloperEmails(monCfg.developerEmail);
      if (devEmails.length === 0) {
        return res.status(400).json({ success: false, error: 'Isi dan simpan Email Developer terlebih dahulu.' });
      }
      const emailCfg = await getEmailConfig(pool);
      if (!isEmailConfigured(emailCfg)) {
        return res.status(400).json({ success: false, error: 'Email Gateway (SMTP VPS / FreeResend) belum dikonfigurasi di Pengaturan Sistem.' });
      }

      const simResult = await recordIntegrationError(pool, {
        integration: 'test',
        action: 'POST /api/admin/error-monitor/test',
        message: 'Simulasi deteksi error realtime (Uji coba format tabel laporan developer)',
        details: `Dikirim oleh Admin ke ${devEmails.join(', ')}`,
        stack: 'Error: Simulasi Uji Monitor Error\n    at AdminErrorMonitor (/server.ts:test)\n    at verifyDeveloperEmailAlert',
        severity: 'warning',
        bypassCooldown: true,
      });

      if (!simResult.realtimeDispatched) {
        return res.status(400).json({
          success: false,
          error: simResult.dispatchError || 'Simulasi tercatat di log, tetapi email realtime belum terkirim (pastikan Mode Realtime aktif).',
        });
      }
      res.json({
        success: true,
        message: `Simulasi error realtime berhasil dikirim dengan format tabel ke ${devEmails.join(', ')}!`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // OTP disimpan sebagai HMAC berpepper server, bukan SHA-256 polos:
  // bocoran DB tidak bisa di-brute-force 1 juta kombinasi secara offline.
  const otpDigest = (email: string, purpose: string, otp: string) => {
    const pepper = (process.env.USER_AUTH_SECRET || process.env.ADMIN_SESSION_SECRET || process.env.ENCRYPTION_KEY || '').trim();
    if (!pepper) throw new Error('Secret server untuk OTP belum terpasang.');
    return crypto.createHmac('sha256', pepper).update(`otp:${email}:${purpose}:${otp}`).digest('hex');
  };
  // Konsumsi OTP atomik: hanya satu request bersamaan yang menang.
  const consumeOtp = async (otpKey: string, hash: string): Promise<boolean> => {
    const r = await pool.query(
      `UPDATE app_state SET data = jsonb_set(data, '{used}', 'true'::jsonb), updated_at = NOW()
       WHERE id = $1 AND COALESCE((data->>'used')::boolean, false) = false
         AND data->>'hash' = $2
         AND COALESCE((data->>'expiresAt')::bigint, 0) > $3
       RETURNING id`,
      [otpKey, hash, Date.now()],
    );
    return Array.isArray(r.rows) && r.rows.length > 0;
  };
  // Reservasi percobaan OTP atomik SEBELUM membandingkan kode: burst
  // paralel tidak bisa mengevaluasi >5 tebakan sebelum attempts naik.
  // Semua kegagalan (tidak ada/kedaluwarsa/terpakai/salah/limit) sama.
  const OTP_GENERIC_ERROR = 'Kode OTP tidak valid atau sudah kadaluarsa. Silakan minta kode baru.';
  // Reservasi terikat identitas OTP+purpose record (Gmail: kanonis,
  // domain lain: ejaan persis): tebakan lintas purpose atau ejaan
  // alias non-Gmail dulu ikut menaikkan attempts record bersama, jadi
  // 5 panggilan bisa membakar OTP sah korban tanpa tahu kodenya.
  const reserveOtpAttempt = async (otpKey: string, email: string, purpose: string): Promise<any | null> => {
    const r = await pool.query(
      `UPDATE app_state SET data = jsonb_set(data, '{attempts}',
         to_jsonb(COALESCE((data->>'attempts')::int, 0) + 1)), updated_at = NOW()
       WHERE id = $1 AND COALESCE((data->>'used')::boolean, false) = false
         AND COALESCE((data->>'expiresAt')::bigint, 0) > $2
         AND COALESCE((data->>'attempts')::int, 0) < 5
         AND data->>'email' = $3 AND data->>'purpose' = $4
       RETURNING data`,
      [otpKey, Date.now(), email, purpose],
    );
    return r.rows?.[0]?.data || null;
  };

  // Honeypot form auth: field tersembunyi 'website' hanya diisi bot.
  const honeypotTripped = (req: any) => Boolean(String(req.body?.website || '').trim());
  // Satu record OTP aktif per email KANONIS, lintas alias (+tag/titik
  // Gmail) dan lintas purpose: kunci lama per email-persis+purpose
  // memberi cooldown/attempts terpisah untuk tiap alias dan untuk
  // register vs reset (akun legacy memenuhi syarat keduanya), jadi
  // tebakan ke satu inbox berlipat. Digest memakai identitas OTP
  // (otpIdentityEmail): ejaan Gmail alias satu identitas, domain lain
  // ejaan persis. Kunci lama yatim kedaluwarsa sendiri <=10 menit.
  const otpRecordKey = (email: string) => `otp_active_${canonicalClaimEmail(email)}`;
  // Akun alias (+tag/titik Gmail/googlemail) dari akun yang sudah ada
  // tidak boleh daftar lagi / menerima OTP register: cek persis saja
  // dulu meloloskan duplikat alias (trial/kupon memang kanonis, tetapi
  // akun + OTP register ke inbox korban tetap jalan). Pindai id auth
  // sedomain saja (auth sudah kena limiter+firewall), banding kanonis.
  // Perbaiki indeks kanonis yang menunjuk ejaan yatim/rusak ke ejaan
  // akun yang terbukti ada. Hanya indeks basi >15 menit yang digeser
  // (CAS email+createdAt lama): indeks segar bisa jadi reservasi
  // create yang sedang jalan dan menggesernya membuka duplikat.
  const repairCanonIndex = async (email: string, spelling: string) => {
    const row = await pool.query(`SELECT data FROM app_state WHERE id = $1`, [authCanonKey(email)]).catch(() => null);
    const data = typeof row?.rows?.[0]?.data === 'string'
      ? JSON.parse(row.rows[0].data) : row?.rows?.[0]?.data;
    if (!data) {
      // Baris ada tetapi data rusak (parse gagal): INSERT DO NOTHING
      // tidak memperbaikinya dan resolve alias gagal selamanya walau
      // akun terbukti ada. CAS baris tanpa email ke ejaan terbukti;
      // bila baris memang belum ada, INSERT di bawah yang menang.
      const fixed = await pool.query(
        `UPDATE app_state SET data = $2, updated_at = NOW()
         WHERE id = $1 AND COALESCE(data->>'email', '') = '' RETURNING id`,
        [authCanonKey(email), JSON.stringify({ email: spelling, createdAt: new Date().toISOString(), backfill: true })],
      ).catch(() => null);
      if (fixed?.rows?.length) return;
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO NOTHING`,
        [authCanonKey(email), JSON.stringify({ email: spelling, createdAt: new Date().toISOString(), backfill: true })],
      ).catch(() => {});
      return;
    }
    if (data.email && normalizeEmail(data.email) === spelling) return;
    // Indeks tanpa email / menunjuk inbox kanonis LAIN tidak pernah
    // reservasi sah untuk kunci ini (reservasi selalu menulis ejaan
    // yang kanonisnya = kunci): repair langsung via CAS, jangan
    // tunggu basi dan jangan anggap akun orang lain sebagai bukti.
    const mismatch = !data.email
      || canonicalClaimEmail(normalizeEmail(data.email)) !== canonicalClaimEmail(email);
    if (!mismatch && await getUserAuth(pool, normalizeEmail(data.email))) return;
    const createdMs = Date.parse(String(data.createdAt || ''));
    // createdAt masa depan jauh = rusak (reservasi server selalu
    // sekarang): tanpa ini yatim tidak pernah basi dan alias terkunci
    // selamanya. Basi normal tetap >15 menit.
    const stale = !Number.isFinite(createdMs)
      || Date.now() - createdMs >= 15 * 60_000
      || createdMs - Date.now() > 15 * 60_000;
    if (!mismatch && !stale) return;
    await pool.query(
      `UPDATE app_state SET data = $2, updated_at = NOW()
       WHERE id = $1 AND COALESCE(data->>'email', '') = $3
         AND COALESCE(data->>'createdAt', '') = $4`,
      [authCanonKey(email), JSON.stringify({ email: spelling, createdAt: new Date().toISOString(), backfill: true }),
        String(data.email || ''), String(data.createdAt || '')],
    ).catch(() => {});
  };
  const canonicalAuthExists = async (email: string): Promise<boolean> => {
    // Indeks kanonis O(1) untuk akun sejak v6 / yang sudah ter-backfill.
    const canonRow = await pool.query(`SELECT data FROM app_state WHERE id = $1`, [authCanonKey(email)]);
    const canonData = typeof canonRow.rows?.[0]?.data === 'string'
      ? JSON.parse(canonRow.rows[0].data) : canonRow.rows?.[0]?.data;
    // Indeks menunjuk ejaan tanpa akun = yatim/rusak, bukan bukti akun
    // ada: dulu register/OTP alias tertahan selamanya sesudah satu
    // create gagal DB. Jatuh ke cek persis+pindai; gerbang akhir
    // tetap createUserAuth (adopsi yatim basi atomik di sana).
    if (canonData?.email
      && canonicalClaimEmail(normalizeEmail(canonData.email)) === canonicalClaimEmail(email)
      && await getUserAuth(pool, normalizeEmail(canonData.email))) return true;
    if (await getUserAuth(pool, email)) {
      await repairCanonIndex(email, email);
      return true;
    }
    const canon = canonicalClaimEmail(email);
    // Tetap pindai walau ejaan ini sudah kanonis: akun yang terdaftar
    // duluan bisa memakai ejaan alias, ejaan dasar tidak boleh duplikat.
    const domain = canon.slice(canon.lastIndexOf('@') + 1);
    const domains = domain === 'gmail.com' ? ['gmail.com', 'googlemail.com'] : [domain];
    for (const d of domains) {
      // Underscore prefix wajib di-escape: tanpa escape, baris indeks
      // user_auth_canon_<kanonis> ikut cocok pola dan menghabiskan
      // jatah LIMIT 5000 pindai akun pra-v6 (2 baris per akun).
      const like = `user\\_auth\\_%@${d.replace(/[%_\\]/g, '\\$&')}`;
      // Tanpa catch fail-open: error pindai dulu diam-diam meloloskan
      // duplikat alias. LIMIT 5000 tetap batas akun pra-v6 yang belum
      // ter-backfill; indeks kanonis + backfill login menutupnya bertahap.
      // ILIKE + varian titik akhir domain: baris lama berkunci huruf
      // besar / user@gmail.com. dulu tidak cocok LIKE peka huruf dan
      // lolos sebagai duplikat/legacy tak terdeteksi.
      const r = await pool.query(
        `SELECT id FROM app_state WHERE (id ILIKE $1 ESCAPE '\\' OR id ILIKE $2 ESCAPE '\\')
           AND id NOT ILIKE 'user\\_auth\\_canon\\_%' ESCAPE '\\' LIMIT 5000`, [like, `${like}.`],
      );
      for (const row of r.rows || []) {
        const other = String(row.id || '').slice('user_auth_'.length);
        if (other && canonicalClaimEmail(other) === canon) {
          await repairCanonIndex(email, other);
          return true;
        }
      }
    }
    return false;
  };
  // Profil legacy ejaan alias: register ejaan lain saat email belum
  // aktif dulu lolos cek legacy persis, membuat akun alias dan indeks
  // kanonisnya lalu memblokir pemilik legacy mendaftar ejaan aslinya.

  // Legacy hanya-sync: baris sync berkunci ejaan email itu sendiri
  // tanpa profil. Pindai profil saja dulu meloloskannya: register
  // alias membuat akun terpisah dari data sync ejaan lama, reset OTP
  // benar gagal generik. Kunci lain yang berakhiran domain sama
  // (user_auth_/otp_/trial_...) kanonisnya tidak pernah sama dengan
  // email polosnya, jadi saringan kanonis+valid di JS cukup.
  const legacySyncSpelling = async (email: string): Promise<string | null> => {
    if (await pool.query(`SELECT id FROM app_state WHERE id = $1`, [email]).then((r: any) => r.rows?.length).catch(() => 0)) return email;
    const canon = canonicalClaimEmail(email);
    const domain = canon.slice(canon.lastIndexOf('@') + 1);
    const domains = domain === 'gmail.com' ? ['gmail.com', 'googlemail.com'] : [domain];
    for (const d of domains) {
      const like = `%@${d.replace(/[%_\\]/g, '\\$&')}`;
      const r = await pool.query(
        `SELECT id FROM app_state WHERE id ILIKE $1 ESCAPE '\\' OR id ILIKE $2 ESCAPE '\\' LIMIT 5000`, [like, `${like}.`],
      );
      for (const row of r.rows || []) {
        const rawOther = String(row.id || '');
        const other = normalizeEmail(rawOther);
        // Kembalikan ejaan mentah baris: pemanggil memigrasikan baris
        // profil/sync mentah itu ke kunci ternormalisasi.
        if (other && isValidEmail(other) && canonicalClaimEmail(other) === canon) return rawOther;
      }
    }
    return null;
  };
  const canonicalLegacyExists = async (email: string): Promise<boolean> => {
    if (await legacyAccountExists(pool, email)) return true;
    const canon = canonicalClaimEmail(email);
    const domain = canon.slice(canon.lastIndexOf('@') + 1);
    const domains = domain === 'gmail.com' ? ['gmail.com', 'googlemail.com'] : [domain];
    for (const d of domains) {
      const like = `user\\_profile\\_%@${d.replace(/[%_\\]/g, '\\$&')}`;
      const r = await pool.query(
        `SELECT id FROM app_state WHERE id ILIKE $1 ESCAPE '\\' OR id ILIKE $2 ESCAPE '\\' LIMIT 5000`, [like, `${like}.`],
      );
      for (const row of r.rows || []) {
        const other = String(row.id || '').slice('user_profile_'.length);
        if (other && canonicalClaimEmail(other) === canon) return true;
      }
    }
    return Boolean(await legacySyncSpelling(email));
  };
  // Ejaan akun terdaftar untuk inbox Gmail yang sama (reset/login
  // ejaan alias): hanya Gmail/googlemail, domain lain ejaan persis
  // karena +tag bisa mailbox orang lain. Indeks kanonis yang menunjuk.
  const gmailAccountEmail = async (email: string): Promise<string | null> => {
    const clean = normalizeEmail(email);
    const domain = clean.slice(clean.lastIndexOf('@') + 1);
    if (domain !== 'gmail.com' && domain !== 'googlemail.com') return null;
    const r = await pool.query(`SELECT data FROM app_state WHERE id = $1`, [authCanonKey(email)]);
    const data = typeof r.rows?.[0]?.data === 'string'
      ? JSON.parse(r.rows[0].data) : r.rows?.[0]?.data;
    const spelling = data?.email ? normalizeEmail(data.email) : '';
    return spelling && otpIdentityEmail(spelling) === otpIdentityEmail(email) ? spelling : null;
  };
  // Resolusi akun Gmail alias termasuk akun pra-v6 yang belum punya
  // indeks kanonis: indeks saja dulu membuat login/reset ejaan alias
  // gagal walau kata sandi/OTP benar sampai pemilik login ejaan
  // persis. canonicalAuthExists memindai + backfill/repair indeks,
  // lalu indeks dibaca ulang dan ejaannya wajib benar-benar berakun
  // (indeks yatim tidak lagi dianggap akun).
  const resolveGmailAccountEmail = async (email: string): Promise<string | null> => {
    const clean = normalizeEmail(email);
    const domain = clean.slice(clean.lastIndexOf('@') + 1);
    if (domain !== 'gmail.com' && domain !== 'googlemail.com') return null;
    const spelling = await gmailAccountEmail(clean);
    if (spelling && await getUserAuth(pool, spelling)) return spelling;
    if (!(await canonicalAuthExists(clean))) return null;
    const resolved = await gmailAccountEmail(clean);
    return resolved && await getUserAuth(pool, resolved) ? resolved : null;
  };
  // Ejaan profil legacy Gmail yang sama inboxnya: reset/login/register
  // ejaan lain dulu tidak menemukan profil alias (reset generik gagal
  // sesudah OTP benar, migrasi login tidak jalan, register membuat
  // akun ejaan baru dan data sync ejaan lama terpisah). Hanya Gmail:
  // +tag domain lain bisa mailbox orang lain.
  const gmailLegacyEmail = async (email: string): Promise<string | null> => {
    const clean = normalizeEmail(email);
    const domain = clean.slice(clean.lastIndexOf('@') + 1);
    if (domain !== 'gmail.com' && domain !== 'googlemail.com') return null;
    if (await getLegacyProfile(pool, clean)) return clean;
    const canon = canonicalClaimEmail(clean);
    for (const d of ['gmail.com', 'googlemail.com']) {
      const like = `user\\_profile\\_%@${d.replace(/[%_\\]/g, '\\$&')}`;
      const r = await pool.query(
        `SELECT id FROM app_state WHERE id ILIKE $1 ESCAPE '\\' OR id ILIKE $2 ESCAPE '\\' LIMIT 5000`, [like, `${like}.`],
      );
      for (const row of r.rows || []) {
        const other = String(row.id || '').slice('user_profile_'.length);
        if (other && canonicalClaimEmail(other) === canon) return other;
      }
    }
    // Profil tidak ada: ejaan baris sync legacy inbox yang sama.
    return legacySyncSpelling(clean);
  };
  // Akun hasil klaim legacy selalu atas ejaan ternormalisasi, tetapi
  // baris profil/sync lama bisa berkunci ejaan mentah (huruf besar,
  // titik akhir domain, fullwidth): salin ke kunci ternormalisasi
  // bila belum ada agar sync bertoken (kunci ternormalisasi) tidak
  // terpisah dari data lama. Baris mentah dibiarkan (tidak dihapus:
  // bila kunci tujuan sudah punya data sendiri, tidak ada yang hilang).
  const migrateLegacyRowKeys = async (rawEmail: string | null, normalizedEmail: string) => {
    if (!rawEmail || rawEmail === normalizedEmail) return;
    for (const [from, to] of [
      [`user_profile_${rawEmail}`, `user_profile_${normalizedEmail}`],
      [rawEmail, normalizedEmail],
    ]) {
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at)
         SELECT $2, data, NOW() FROM app_state WHERE id = $1
         ON CONFLICT (id) DO NOTHING`,
        [from, to],
      ).catch(() => {});
    }
  };

  // API Routes: Auth OTP & Account Verification (FreeResend / SMTP Integrated)
  app.post('/api/auth/send-otp', async (req, res) => {
    try {
      const { email, purpose = 'register', name = '' } = req.body || {};
      const cleanEmail = normalizeEmail(email);
      if (!isValidEmail(cleanEmail)) {
        return res.status(400).json({ success: false, error: 'Alamat email tidak valid.' });
      }

      const fwSend = await checkLoginAttempt('user', req, canonicalClaimEmail(cleanEmail));
      if (fwSend.blocked) {
        if (fwSend.retryAfterSec) res.setHeader('Retry-After', String(fwSend.retryAfterSec));
        return res.status(fwSend.status).json({ success: false, error: fwSend.error, retryAfterSec: fwSend.retryAfterSec });
      }
      // Purpose dinormalkan (trim/kecil) agar klien 'Register' tidak
      // diam-diam generik tanpa email terkirim; non-string tetap invalid.
      const purposeNorm = typeof purpose === 'string' ? purpose.trim().toLowerCase() : purpose;
      const validPurpose = purposeNorm === 'reset_password' ? 'reset_password' : 'register';
      const purposeValid = purposeNorm === undefined || purposeNorm === 'register' || purposeNorm === 'reset_password';
      if (honeypotTripped(req)) {
        return res.json({ success: true, message: 'Jika email memenuhi syarat, kode OTP 6 digit telah dikirim.' });
      }
      const emailCfg = await getEmailConfig(pool);
      if (!isEmailConfigured(emailCfg)) {
        return res.status(503).json({
          success: false,
          notConfigured: true,
          error: 'Layanan email (FreeResend / SMTP) belum dikonfigurasi oleh admin.'
        });
      }

      // Anti-enumerasi: respons sama ada/tidak ada akun. Reset hanya
      // dikirim ke akun terdaftar/legacy; register hanya ke email yang
      // belum punya kredensial. Selain itu pura-pura sukses generik.
      const hasAuth = Boolean(await getUserAuth(pool, cleanEmail));
      const eligible = validPurpose === 'reset_password'
        ? hasAuth || await legacyAccountExists(pool, cleanEmail)
          || Boolean(await resolveGmailAccountEmail(cleanEmail))
          || Boolean(await gmailLegacyEmail(cleanEmail))
        : !(await canonicalAuthExists(cleanEmail));
      const genericOtpOk = () => res.json({
        success: true,
        message: 'Jika email memenuhi syarat, kode OTP 6 digit telah dikirim.',
      });
      if (!purposeValid || !eligible) return genericOtpOk();

      // Cap total 5 OTP/email/jam (semua purpose, IP berganti pun kena).
      // Intip dulu TANPA menaikkan: burst request cooldown bersamaan
      // tidak menaikkan cap sesaat lalu menolak request sah di tengah
      // burst (rollback baru datang belakangan). Kenaikan atomik hanya
      // sesudah reservasi cooldown menang, di bawah.
      const capNow = Date.now();
      const capPeek = await pool.query(
        `SELECT (data->>'count')::int AS count, (data->>'windowStart')::bigint AS "windowStart"
         FROM app_state WHERE id = $1`,
        [`otp_send_cap_${canonicalClaimEmail(cleanEmail)}`],
      ).catch(() => ({ rows: [] as any[] }));
      const peekWindow = Number(capPeek.rows?.[0]?.windowStart || 0);
      const peekCount = peekWindow > capNow - 3600_000 ? Number(capPeek.rows?.[0]?.count || 0) : 0;
      if (peekCount >= 5) return genericOtpOk();
      const otpKey = otpRecordKey(cleanEmail);
      const otp = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      const otpHash = otpDigest(otpIdentityEmail(cleanEmail), validPurpose, otp);
      const now = Date.now();
      // Cooldown atomik: upsert hanya menang bila lastSentAt sudah lewat
      // 30 detik; request bersamaan tidak bisa bypass / saling menimpa.
      // Ejaan alias non-Gmail lain tidak boleh menimpa kode yang masih
      // hidup (belum terpakai/kedaluwarsa/attempts habis). Ejaan Gmail
      // alias berbagi identitas OTP yang sama (inbox sama terbukti),
      // jadi kirim ulang ejaan Gmail mana pun sesudah cooldown 30
      // detik menimpa dan kode barunya sah di ejaan Gmail mana pun;
      // minta kode ke alias Gmail duluan tidak lagi mengunci korban.
      const reserved = await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()
         WHERE COALESCE((app_state.data->>'lastSentAt')::bigint, 0) <= $3
           AND (app_state.data->>'email' = $4
             OR COALESCE((app_state.data->>'used')::boolean, false) = true
             OR COALESCE((app_state.data->>'expiresAt')::bigint, 0) <= $5
             OR COALESCE((app_state.data->>'attempts')::int, 0) >= 5)
         RETURNING id`,
        [otpKey, JSON.stringify({
          hash: otpHash, email: otpIdentityEmail(cleanEmail), purpose: validPurpose,
          expiresAt: now + 10 * 60 * 1000, lastSentAt: now, attempts: 0, used: false,
        }), now - 30 * 1000, otpIdentityEmail(cleanEmail), now],
      );
      if (!reserved.rows?.length) {
        // Cooldown = respons generik sama seperti email tak memenuhi
        // syarat; 429 di sini jadi oracle enumerasi akun (eligible
        // 429 vs tidak eligible 200). Kode lama masih berlaku.
        return genericOtpOk();
      }
      const cap = await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (id) DO UPDATE SET
           data = CASE WHEN COALESCE((app_state.data->>'windowStart')::bigint, 0) <= $3
             THEN $2::jsonb
             ELSE jsonb_set(app_state.data, '{count}', to_jsonb(COALESCE((app_state.data->>'count')::int, 0) + 1)) END,
           updated_at = NOW()
         RETURNING (data->>'count')::int AS count, (data->>'windowStart')::bigint AS "windowStart"`,
        [`otp_send_cap_${canonicalClaimEmail(cleanEmail)}`, JSON.stringify({ windowStart: capNow, count: 1 }), capNow - 3600_000],
      );
      // Cap hanya untuk OTP yang benar-benar terkirim: gagal kirim
      // mengembalikan jatah, penyerang tidak bisa membakar cap korban.
      const capWindowStart = Number(cap.rows?.[0]?.windowStart || capNow);
      const rollbackOtpCap = () => pool.query(
        `UPDATE app_state SET data = jsonb_set(data, '{count}',
           to_jsonb(GREATEST(COALESCE((data->>'count')::int, 0) - 1, 0))), updated_at = NOW()
         WHERE id = $1 AND COALESCE((data->>'windowStart')::bigint, 0) = $2`,
        [`otp_send_cap_${canonicalClaimEmail(cleanEmail)}`, capWindowStart],
      ).catch(() => {});

      if (Number(cap.rows?.[0]?.count || 0) > 5) {
        await pool.query(`DELETE FROM app_state WHERE id = $1 AND data->>'hash' = $2`, [otpKey, otpHash]).catch(() => {});
        await rollbackOtpCap();
        return genericOtpOk();
      }
      // Kirim asinkron: menunggu provider membuat email eligible jauh
      // lebih lambat dari email tak eligible = oracle timing enumerasi,
      // dan gagal provider 500 hanya untuk eligible = oracle status.
      // Respons generik sama untuk semua; gagal kirim membersihkan
      // record + cap di latar agar user bisa minta lagi.
      void (async () => {
        const sendResult = await sendNotificationEmail('otp', cleanEmail, {
          otp,
          name: String(name || '').trim(),
          purpose: validPurpose
        }, pool);
        if (!sendResult.success) {
          console.error('Send OTP provider failed');
          await pool.query(`DELETE FROM app_state WHERE id = $1 AND data->>'hash' = $2`, [otpKey, otpHash]).catch(() => {});
          await rollbackOtpCap();
        }
      })().catch(() => {});
      return genericOtpOk();
    } catch (err: any) {
      console.error('Send OTP Error:', err);
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/auth/verify-otp', async (req, res) => {
    try {
      const { email, otp, purpose = 'register' } = req.body || {};
      const cleanEmail = normalizeEmail(email);
      const cleanOtp = String(otp || '').trim();
      const purposeNorm = typeof purpose === 'string' ? purpose.trim().toLowerCase() : purpose;
      // verify-otp hanya untuk register: purpose reset di sini dulu
      // mengonsumsi OTP reset lalu menerbitkan claim reset yang tidak
      // dipakai alur mana pun, membakar kode sah untuk reset-password.
      const validPurpose = 'register';

      if (!isValidEmail(cleanEmail) || !/^\d{6}$/.test(cleanOtp) || honeypotTripped(req)
        || !(purposeNorm === undefined || purposeNorm === 'register')) {
        return res.status(400).json({ success: false, error: 'Kode OTP tidak valid atau sudah kadaluarsa. Silakan minta kode baru.' });
      }
      const fwVerify = await checkLoginAttempt('user', req, canonicalClaimEmail(cleanEmail));
      if (fwVerify.blocked) {
        if (fwVerify.retryAfterSec) res.setHeader('Retry-After', String(fwVerify.retryAfterSec));
        return res.status(fwVerify.status).json({ success: false, error: fwVerify.error, retryAfterSec: fwVerify.retryAfterSec });
      }

      const otpKey = otpRecordKey(cleanEmail);
      const record = await reserveOtpAttempt(otpKey, otpIdentityEmail(cleanEmail), validPurpose);
      if (!record || record.purpose !== validPurpose) {
        // Tebakan tidak terevaluasi (ejaan alias/purpose lain/tidak ada
        // kode/kedaluwarsa/attempts habis) tidak membakar firewall
        // IP+kanonis: di IP bersama (CGNAT/kantor) 5 tebakan alias dulu
        // mengunci korban walau attempts OTP-nya utuh. Rate limit
        // otpLimiter IP+kanonis tetap membatasi probing ini.
        return res.status(400).json({ success: false, error: OTP_GENERIC_ERROR });
      }
      const candidateHash = otpDigest(otpIdentityEmail(cleanEmail), validPurpose, cleanOtp);
      const storedHash = String(record.hash || '');
      const isMatch = storedHash.length === candidateHash.length
        && crypto.timingSafeEqual(Buffer.from(candidateHash), Buffer.from(storedHash));
      if (!isMatch) {
        const fOtp = await recordLoginFailure('user', req, canonicalClaimEmail(cleanEmail), 'bad_otp');
        await firewallSleep(fOtp.delayMs);
        return res.status(400).json({ success: false, error: OTP_GENERIC_ERROR });
      }

      if (!(await consumeOtp(otpKey, storedHash))) {
        return res.status(400).json({ success: false, error: OTP_GENERIC_ERROR });
      }
      await recordLoginSuccess('user', req, canonicalClaimEmail(cleanEmail));

      // Claim terikat identitas OTP (Gmail: kanonis): verifikasi pakai
      // ejaan alias lalu daftar pakai ejaan dasar (atau sebaliknya)
      // dulu ditolak 403 walau OTP benar masuk inbox yang sama.
      return res.json({ success: true, verified: true, claimToken: issueClaimToken(otpIdentityEmail(cleanEmail), validPurpose) });
    } catch (err: any) {
      console.error('Verify OTP Error:', err);
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    try {
      const { email, otp, newPassword } = req.body || {};
      const cleanEmail = normalizeEmail(email);
      const cleanOtp = String(otp || '').trim();
      const password = String(newPassword || '');

      const strongPassword = password.length >= 8 && password.length <= 64
        && /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);
      if (!isValidEmail(cleanEmail) || !/^\d{6}$/.test(cleanOtp) || !strongPassword) {
        return res.status(400).json({ success: false, error: 'Email, kode OTP 6 digit, dan kata sandi baru minimal 8 karakter dengan huruf besar, huruf kecil, angka, dan karakter spesial wajib diisi.' });
      }

      const fwReset = await checkLoginAttempt('user', req, canonicalClaimEmail(cleanEmail));
      if (fwReset.blocked) {
        if (fwReset.retryAfterSec) res.setHeader('Retry-After', String(fwReset.retryAfterSec));
        return res.status(fwReset.status).json({ success: false, error: fwReset.error, retryAfterSec: fwReset.retryAfterSec });
      }
      const otpKey = otpRecordKey(cleanEmail);
      const record = await reserveOtpAttempt(otpKey, otpIdentityEmail(cleanEmail), 'reset_password');
      const candidateHash = otpDigest(otpIdentityEmail(cleanEmail), 'reset_password', cleanOtp);
      const storedHash = String(record?.hash || '');
      const isMatch = Boolean(record) && record.purpose === 'reset_password' && storedHash.length === candidateHash.length
        && crypto.timingSafeEqual(Buffer.from(candidateHash), Buffer.from(storedHash));
      if (!isMatch) {
        // Hanya tebakan yang benar-benar terevaluasi (record ejaan+
        // purpose persis ter-reservasi) membakar firewall; tebakan
        // alias/purpose lain tidak (lihat verify-otp).
        if (record) {
          const fReset = await recordLoginFailure('user', req, canonicalClaimEmail(cleanEmail), 'bad_otp_reset');
          await firewallSleep(fReset.delayMs);
        }
        return res.status(400).json({ success: false, error: OTP_GENERIC_ERROR });
      }
      // Reset ejaan alias Gmail: akun/profil dicari di ejaan terdaftar
      // inbox yang sama; domain lain tetap persis (lihat otpIdentityEmail).
      const accountEmail = (await getUserAuth(pool, cleanEmail))
        ? cleanEmail
        : (await resolveGmailAccountEmail(cleanEmail))
          || (await gmailLegacyEmail(cleanEmail)) || cleanEmail;
      const userProfile = await getLegacyProfile(pool, accountEmail);
      const existingAuth = await getUserAuth(pool, accountEmail);
      if (!existingAuth && !userProfile && !(await legacyAccountExists(pool, accountEmail))) {
        return res.status(400).json({ success: false, error: OTP_GENERIC_ERROR });
      }
      // Profil legacy ejaan alias + akun ejaan dasar sudah ada: reset
      // alias dulu membuat akun kedua. Tolak generik SEBELUM konsumsi
      // agar OTP tidak terbakar untuk jalur yang tidak akan pernah bisa.
      if (!existingAuth && await canonicalAuthExists(accountEmail)) {
        return res.status(400).json({ success: false, error: OTP_GENERIC_ERROR });
      }
      if (!(await consumeOtp(otpKey, storedHash))) {
        return res.status(400).json({ success: false, error: OTP_GENERIC_ERROR });
      }
      // Kalah race CAS/create tidak boleh membakar OTP sah user.
      const unconsumeOtp = () => pool.query(
        `UPDATE app_state SET data = jsonb_set(data, '{used}', 'false'::jsonb), updated_at = NOW()
         WHERE id = $1 AND data->>'hash' = $2 AND COALESCE((data->>'used')::boolean, false) = true`,
        [otpKey, storedHash],
      ).catch(() => {});
      await recordLoginSuccess('user', req, canonicalClaimEmail(cleanEmail));
      const profileOrEmpty = userProfile || { email: accountEmail };
      const nowIso = new Date().toISOString();
      // Akun baru atas ejaan ternormalisasi; akun lama tetap ejaan
      // terdaftarnya (kunci auth mentah tidak digeser diam-diam).
      const targetEmail = existingAuth ? accountEmail : normalizeEmail(accountEmail);
      const authRecord: UserAuthRecord = existingAuth || {
        email: targetEmail,
        name: safeDisplayName(profileOrEmpty.name, 120),
        city: cleanDisplayText(profileOrEmpty.city, 120),
        passwordHash: '',
        emailVerified: true,
        tokenVersion: 1,
        createdAt: cleanIsoDate(profileOrEmpty.createdAt) || nowIso,
        updatedAt: nowIso,
        legacyMigratedAt: nowIso,
      };
      if (existingAuth) {
        // CAS: reset bersamaan ganti kata sandi tidak saling menimpa.
        const nextTv = await casUserAuth(pool, accountEmail, existingAuth.tokenVersion || 1, {
          passwordHash: hashPassword(password),
          emailVerified: true,
        });
        if (!nextTv) { await unconsumeOtp(); return res.status(400).json({ success: false, error: OTP_GENERIC_ERROR }); }
      } else {
        authRecord.passwordHash = hashPassword(password);
        authRecord.emailVerified = true;
        authRecord.tokenVersion = 1;
        if (!(await createUserAuth(pool, authRecord))) {
          await unconsumeOtp();
          return res.status(400).json({ success: false, error: OTP_GENERIC_ERROR });
        }
        await migrateLegacyRowKeys(accountEmail, targetEmail);
      }
      if (userProfile?.passwordHash) {
        // Hapus kunci atomik, bukan upsert seluruh profil basi yang
        // bisa menimpa sync bersamaan (lost-update).
        await pool.query(
          `UPDATE app_state SET data = (data - 'passwordHash') || jsonb_build_object('passwordUpdatedAt', $2::text), updated_at = NOW() WHERE id = $1`,
          [`user_profile_${targetEmail}`, nowIso]
        ).catch(() => {});
        if (targetEmail !== accountEmail) {
          await pool.query(
            `UPDATE app_state SET data = (data - 'passwordHash') || jsonb_build_object('passwordUpdatedAt', $2::text), updated_at = NOW() WHERE id = $1`,
            [`user_profile_${accountEmail}`, nowIso]
          ).catch(() => {});
        }
      }
      // Kata sandi baru membatalkan OTP reset/register yang masih pending.
      await pool.query(`DELETE FROM app_state WHERE id IN ($1, $2, $3)`,
        [otpRecordKey(cleanEmail), `otp_reset_password_${accountEmail}`, `otp_register_${accountEmail}`]).catch(() => {});

      sendNotificationEmail('change_pin', accountEmail, { name: safeDisplayName(profileOrEmpty.name, 120) }, pool).catch(() => {});

      return res.json({ success: true, message: 'Kata sandi berhasil diperbarui.' });
    } catch (err: any) {
      console.error('Reset Password Error:', err);
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // API Auth user server-side bertahap. Akun baru langsung punya
  // kredensial server; akun lama diklaim lewat claimToken OTP/reset.
  const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(24).toString('hex'));
  const passwordOk = (pw: string) =>
    pw.length >= 8 && pw.length <= 64 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw);

  const issueSession = async (rec: UserAuthRecord, rememberMe: boolean) => {
    const cfg = await loadSessionSettings(pool);
    const durationMs = rememberMe ? cfg.userRememberDays * 24 * 3600e3 : cfg.userHours * 3600e3;
    return issueUserToken(rec, durationMs);
  };

  app.post('/api/auth/register', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const password = String(req.body?.password || '');
      // Nama/kota register dulu mentah: bidi/tag tak terlihat +
      // nama resmi/tautan masuk record auth lalu tampil di ulasan/
      // admin/email. Sekarang dibersihkan + nama resmi ditolak.
      const name = cleanDisplayText(req.body?.name, 120);
      const city = cleanDisplayText(req.body?.city, 120);
      if (honeypotTripped(req)) {
        return res.status(409).json({ success: false, code: 'registration_unavailable', error: 'Pendaftaran tidak bisa dilanjutkan untuk email ini. Coba masuk atau gunakan lupa kata sandi.' });
      }
      if (!isValidEmail(email) || (name.match(/\p{L}/gu) || []).length < 2) {
        return res.status(400).json({ success: false, error: 'Nama dan alamat email yang valid wajib diisi.' });
      }
      if (isReservedDisplayName(name)) {
        return res.status(400).json({ success: false, error: 'Nama tidak boleh memakai nama resmi Portal Uang/admin atau berisi tautan/kontak.' });
      }
      if (!passwordOk(password)) {
        return res.status(400).json({ success: false, error: 'Kata sandi minimal 8 karakter dengan huruf besar, huruf kecil, angka, dan karakter spesial.' });
      }
      const fw = await checkLoginAttempt('user', req, canonicalClaimEmail(email));
      if (fw.blocked) {
        if (fw.retryAfterSec) res.setHeader('Retry-After', String(fw.retryAfterSec));
        return res.status(fw.status).json({ success: false, error: fw.error, retryAfterSec: fw.retryAfterSec });
      }
      const claimToken = String(req.body?.claimToken || '');
      // Claim sah untuk ejaan persis atau identitas OTP-nya (Gmail
      // kanonis): OTP/tautan diverifikasi satu ejaan Gmail, daftar
      // ejaan Gmail lain inbox sama tidak boleh ditolak.
      const parsedClaim = claimToken
        ? parseClaimToken(claimToken, email, 'register')
          || (otpIdentityEmail(email) !== email
            ? parseClaimToken(claimToken, otpIdentityEmail(email), 'register') : null)
        : null;
      const claimed = Boolean(parsedClaim);
      // Bila layanan email aktif, pendaftaran tanpa bukti OTP/tautan
      // verifikasi ditolak SEBELUM cek keberadaan akun: urutan lama
      // (ada akun 409 vs belum ada 403) adalah oracle enumerasi.
      // 409 sesudah klaim sah hanya terlihat pemilik email terverifikasi.
      if (!claimed && isEmailConfigured(await getEmailConfig(pool))) {
        return res.status(403).json({ success: false, code: 'email_verification_required', error: 'Verifikasi email lewat kode OTP dulu untuk menyelesaikan pendaftaran.' });
      }
      if (await canonicalAuthExists(email)) {
        return res.status(409).json({ success: false, code: 'registration_unavailable', error: 'Pendaftaran tidak bisa dilanjutkan untuk email ini. Coba masuk atau gunakan lupa kata sandi.' });
      }
      const legacy = await canonicalLegacyExists(email);
      if (legacy && !claimed) {
        // Tanpa bukti kepemilikan email, akun lama tidak boleh diambil alih.
        // Selama email/OTP belum jalan, user lama tetap memakai alur lama.
        return res.status(409).json({
          success: false,
          code: 'registration_unavailable',
          error: 'Pendaftaran tidak bisa dilanjutkan untuk email ini. Coba masuk atau gunakan lupa kata sandi.',
        });
      }
      if (claimed) {
        // Claim token sekali pakai: jti dikonsumsi atomik sebelum akun
        // dibuat; replay token yang sama ditolak generik.
        const usedClaim = parsedClaim && await pool.query(
          `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO NOTHING RETURNING id`,
          [`claim_used_${parsedClaim.jti}`, JSON.stringify({ email, usedAt: Date.now() })],
        );
        if (!usedClaim || !usedClaim.rows?.length) {
          return res.status(409).json({ success: false, code: 'registration_unavailable', error: 'Pendaftaran tidak bisa dilanjutkan untuk email ini. Coba masuk atau gunakan lupa kata sandi.' });
        }
      }
      // Profil legacy ejaan alias Gmail: akun dibuat atas ejaan profil
      // lama agar data sync berkunci ejaan itu tidak terpisah dari
      // akun baru; login ejaan lain tetap ter-resolve indeks kanonis.
      const legacySpelling = legacy
        ? (await legacyAccountExists(pool, email) ? email : await gmailLegacyEmail(email))
        : null;
      const profile = legacySpelling ? await getLegacyProfile(pool, legacySpelling) : null;
      const accountEmail = normalizeEmail(legacySpelling || email);
      const nowIso = new Date().toISOString();
      const rec: UserAuthRecord = {
        email: accountEmail,
        name: name || safeDisplayName(profile?.name, 120),
        city: city || cleanDisplayText(profile?.city, 120),
        passwordHash: hashPassword(password),
        emailVerified: claimed,
        tokenVersion: 1,
        createdAt: cleanIsoDate(profile?.createdAt) || nowIso,
        updatedAt: nowIso,
        ...(legacy ? { legacyMigratedAt: nowIso } : {}),
        lastLoginAt: nowIso,
      };
      if (!(await createUserAuth(pool, rec))) {
        // Kalah race buat akun tidak boleh membakar claim token sah.
        if (claimed && parsedClaim) {
          await pool.query(`DELETE FROM app_state WHERE id = $1`, [`claim_used_${parsedClaim.jti}`]).catch(() => {});
        }
        return res.status(409).json({ success: false, code: 'registration_unavailable', error: 'Pendaftaran tidak bisa dilanjutkan untuk email ini. Coba masuk atau gunakan lupa kata sandi.' });
      }
      await migrateLegacyRowKeys(legacySpelling, accountEmail);
      // Profil dasar dibuat server dari data register yang sudah
      // terverifikasi alurnya, bukan menunggu track-user tanpa token
      // dari frontend (jalur itu bisa diracuni alias/persis korban).
      // Merge atomik mempertahankan subscription/billing legacy dan
      // createdAt lama; kegagalan profil tidak membatalkan akun yang
      // sudah terbuat (track-user bertoken bisa memperbaikinya).
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET updated_at = NOW(), data =
           (CASE WHEN jsonb_typeof(app_state.data) = 'object'
                 THEN app_state.data - 'passwordHash' ELSE '{}'::jsonb END)
           || ($2::jsonb - 'createdAt')
           || jsonb_build_object(
                'email', $3::text,
                'createdAt', COALESCE(
                  NULLIF(app_state.data->>'createdAt', ''),
                  $2::jsonb->>'createdAt'))`,
        [
          `user_profile_${accountEmail}`,
          JSON.stringify({
            email: accountEmail,
            name: rec.name,
            city: rec.city,
            createdAt: rec.createdAt,
            lastLoginAt: nowIso,
          }),
          accountEmail,
        ],
      ).catch((err: any) => console.error('Register profile write failed:', err?.message || err));
      await recordLoginSuccess('user', req, canonicalClaimEmail(email));
      if (!rec.emailVerified) sendVerifyEmailLink(accountEmail, name).catch(() => {});
      const session = await issueSession(rec, true);
      // Trial diklaim di server sekali per email. Paket berbayar TIDAK
      // aktif dari pendaftaran; hanya callback Duitku terverifikasi.
      let subscription: any = null;
      let trialError: string | null = null;
      if (String(req.body?.planId || '') === 'free_trial') {
        const claim = await claimTrialOnce(pool, accountEmail, { name, city });
        if (claim.ok) subscription = claim.subscription;
        else { subscription = claim.subscription; trialError = 'Uji coba gratis sudah pernah dipakai untuk email ini.'; }
      }
      return res.status(201).json({ success: true, user: publicUser(rec), token: session.token, expiresAt: session.expiresAt, legacyMigrated: legacy, subscription, trialError });
    } catch (err: any) {
      console.error('Register Error:', err);
      return res.status(500).json({ success: false, error: 'Pendaftaran belum bisa diproses. Coba lagi sebentar.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const password = String(req.body?.password || '');
      const rememberMe = req.body?.rememberMe !== false;
      if (!isValidEmail(email) || !password) {
        return res.status(400).json({ success: false, error: 'Email dan kata sandi wajib diisi.' });
      }
      const fw = await checkLoginAttempt('user', req, canonicalClaimEmail(email));
      if (fw.blocked) {
        if (fw.retryAfterSec) res.setHeader('Retry-After', String(fw.retryAfterSec));
        return res.status(fw.status).json({ success: false, error: fw.error, retryAfterSec: fw.retryAfterSec });
      }
      let rec = await getUserAuth(pool, email);
      if (!rec) {
        // Login ejaan alias Gmail masuk ke akun ejaan terdaftar inbox
        // yang sama, termasuk akun pra-v6 tanpa indeks kanonis
        // (resolve memindai + backfill); sesi tetap atas ejaan
        // terdaftar. Domain lain tidak (lihat otpIdentityEmail).
        const spelling = await resolveGmailAccountEmail(email);
        if (spelling) rec = await getUserAuth(pool, spelling);
      }
      if (!rec) {
        // Migrasi otomatis hanya bila reset lama pernah menyimpan hash.
        // Profil legacy ejaan alias Gmail ikut ditemukan; akun hasil
        // migrasi atas ejaan profil lama agar data sync tidak pisah.
        const legacySpelling = (await getLegacyProfile(pool, email))
          ? email : await gmailLegacyEmail(email);
        const profile = legacySpelling ? await getLegacyProfile(pool, legacySpelling) : null;
        const accountEmail = normalizeEmail(legacySpelling || email);
        // Profil legacy ejaan alias tidak boleh migrasi jadi akun kedua
        // bila akun ejaan dasar/alias lain sudah ada (kanonis sama).
        // Cek kanonis sesudah kata sandi terbukti agar pindai DB tidak
        // jadi oracle timing keberadaan hash legacy.
        if (profile?.passwordHash && verifyPassword(password, String(profile.passwordHash))
          && !(await canonicalAuthExists(email))) {
          const nowIso = new Date().toISOString();
          rec = {
            email: accountEmail,
            name: safeDisplayName(profile.name, 120),
            city: cleanDisplayText(profile.city, 120),
            passwordHash: hashPassword(password),
            emailVerified: true,
            tokenVersion: 1,
            createdAt: cleanIsoDate(profile.createdAt) || nowIso,
            updatedAt: nowIso,
            legacyMigratedAt: nowIso,
          };
          const created = await createUserAuth(pool, rec);
          if (!created) {
            // Kalah race: baca akun persis yang menang dan verifikasi
            // kata sandi terhadapnya di bawah; jangan terbitkan sesi
            // dari record lokal yang tidak tersimpan, jangan hapus
            // hash legacy.
            rec = await getUserAuth(pool, accountEmail)
              || await getUserAuth(pool, email)
              || await (async () => {
                const winner = await resolveGmailAccountEmail(email);
                return winner ? getUserAuth(pool, winner) : null;
              })();
            if (!rec) {
              const fail = await recordLoginFailure('user', req, canonicalClaimEmail(email), 'unknown_user');
              await firewallSleep(fail.delayMs);
              return res.status(401).json({ success: false, error: 'Email atau kata sandi salah.' });
            }
          } else {
            await migrateLegacyRowKeys(legacySpelling, accountEmail);
            await pool.query(
              `UPDATE app_state SET data = data - 'passwordHash', updated_at = NOW() WHERE id = $1`,
              [`user_profile_${accountEmail}`],
            ).catch(() => {});
            if (legacySpelling && legacySpelling !== accountEmail) {
              await pool.query(
                `UPDATE app_state SET data = data - 'passwordHash', updated_at = NOW() WHERE id = $1`,
                [`user_profile_${legacySpelling}`],
              ).catch(() => {});
            }
          }
        } else {
          // Samakan respons + waktu scrypt untuk email tak dikenal,
          // akun legacy, dan kata sandi salah (anti-enumerasi). Hash
          // legacy yang sudah dicek di atas = satu scrypt; dummy hanya
          // bila belum ada scrypt sama sekali, kalau tidak akun legacy
          // berhash terdeteksi dari waktu 2x scrypt.
          if (!profile?.passwordHash) verifyPassword(password, DUMMY_PASSWORD_HASH);
          const fail = await recordLoginFailure('user', req, canonicalClaimEmail(email), 'unknown_user');
          await firewallSleep(fail.delayMs);
          return res.status(401).json({ success: false, error: 'Email atau kata sandi salah.' });
        }
      }
      if (!verifyPassword(password, rec.passwordHash)) {
        const fail = await recordLoginFailure('user', req, canonicalClaimEmail(email), 'bad_password');
        await firewallSleep(fail.delayMs);
        return res.status(401).json({ success: false, error: 'Email atau kata sandi salah.' });
      }
      rec.lastLoginAt = new Date().toISOString();
      await patchUserAuth(pool, rec.email, { lastLoginAt: rec.lastLoginAt });
      // Backfill indeks kanonis akun pra-v6 saat login sah.
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO NOTHING`,
        [authCanonKey(rec.email), JSON.stringify({ email: rec.email, createdAt: new Date().toISOString(), backfill: true })],
      ).catch(() => {});
      await recordLoginSuccess('user', req, canonicalClaimEmail(email));
      const session = await issueSession(rec, rememberMe);
      return res.json({ success: true, user: publicUser(rec), token: session.token, expiresAt: session.expiresAt });
    } catch (err: any) {
      console.error('Login Error:', err);
      return res.status(500).json({ success: false, error: 'Masuk belum bisa diproses. Coba lagi sebentar.' });
    }
  });


  // Tautan verifikasi email sekali pakai. Pengirim hanya untuk akun yang
  // sudah login (token sesi cocok) agar endpoint publik tidak jadi alat
  // email-bombing / enumerasi akun. Cooldown + cap harian atomik.
  const sendVerifyEmailLink = async (email: string, name = '') => {
    const cfg = await getEmailConfig(pool);
    if (!isEmailConfigured(cfg)) return { success: false, notConfigured: true } as any;
    const sentKey = `email_verify_sent_${canonicalClaimEmail(email)}`;
    const now = Date.now();
    // Reservasi atomik: hanya menang bila cooldown 60 detik lewat dan
    // belum 5 tautan dalam 24 jam; request bersamaan tidak dobel kirim.
    const reserved = await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET
         data = CASE WHEN COALESCE((app_state.data->>'windowStart')::bigint, 0) <= $4
           THEN $2::jsonb
           ELSE jsonb_build_object('windowStart', (app_state.data->>'windowStart')::bigint,
                  'count', COALESCE((app_state.data->>'count')::int, 0) + 1,
                  'lastSentAt', $5::bigint) END,
         updated_at = NOW()
       WHERE COALESCE((app_state.data->>'lastSentAt')::bigint, 0) <= $3
         AND (COALESCE((app_state.data->>'windowStart')::bigint, 0) <= $4
              OR COALESCE((app_state.data->>'count')::int, 0) < 5)
       RETURNING id`,
      [sentKey, JSON.stringify({ windowStart: now, count: 1, lastSentAt: now }), now - 60_000, now - 24 * 3600_000, now],
    );
    if (!reserved.rows?.length) return { success: false, cooldownSec: 60 } as any;
    const token = issueEmailVerifyToken(email);
    const verifyUrl = `${cfg.appUrl}/verify-email/${token}`;
    const result: any = await sendNotificationEmail('verify_email', email, { name, verifyUrl }, pool);
    if (!result.success) {
      // Gagal kirim: lepas cooldown agar bisa coba lagi langsung.
      await pool.query(
        `UPDATE app_state SET data = jsonb_set(
           jsonb_set(data, '{lastSentAt}', '0'::jsonb), '{count}',
           to_jsonb(GREATEST(COALESCE((data->>'count')::int, 0) - 1, 0))),
         updated_at = NOW()
         WHERE id = $1 AND (data->>'lastSentAt')::bigint = $2`,
        [sentKey, now],
      ).catch(() => {});
    }
    return result;
  };

  app.post('/api/auth/send-verify-email', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      if (!isValidEmail(email)) return res.status(400).json({ success: false, error: 'Alamat email tidak valid.' });
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok || !access.record) {
        return res.status(401).json({ success: false, code: 'user_auth_required', error: 'Sesi login diperlukan.' });
      }
      if (access.record.emailVerified) return res.json({ success: true, alreadyVerified: true });
      const result: any = await sendVerifyEmailLink(email, access.record.name || '');
      if (result.notConfigured) return res.status(503).json({ success: false, notConfigured: true, error: 'Layanan email belum dikonfigurasi oleh admin.' });
      if (result.cooldownSec) return res.status(429).json({ success: false, error: 'Tunggu sebentar sebelum meminta tautan baru.' });
      if (!result.success) return res.status(502).json({ success: false, error: 'Tautan verifikasi belum bisa dikirim. Coba lagi sebentar.' });
      return res.json({ success: true, message: 'Tautan verifikasi telah dikirim ke email kamu.' });
    } catch {
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // Publik, tetapi token adalah kredensialnya: HMAC + tujuan + kedaluwarsa
  // + jti sekali pakai atomik. Semua kegagalan satu pesan generik agar
  // tidak jadi oracle keberadaan akun / status token.
  app.post('/api/auth/verify-email', async (req, res) => {
    const generic = () => res.status(400).json({ success: false, error: 'Tautan verifikasi tidak valid atau sudah kedaluwarsa. Minta tautan baru dari halaman profil.' });
    try {
      const parsed = verifyEmailVerifyToken(String(req.body?.token || ''));
      if (!parsed) return generic();
      const usedKey = `email_verify_used_${parsed.jti}`;
      const used = await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO NOTHING RETURNING id`,
        [usedKey, JSON.stringify({ email: parsed.email, usedAt: Date.now() })],
      );
      if (!used.rows?.length) return generic();
      try {
        // Akun bisa terdaftar atas ejaan alias Gmail lain dari ejaan
        // tautan: tandai akun itu, bukan menerbitkan claim seolah
        // belum ada akun.
        const spelling = (await getUserAuth(pool, parsed.email))
          ? parsed.email : await resolveGmailAccountEmail(parsed.email);
        const rec = spelling ? await getUserAuth(pool, spelling) : null;
        if (rec && !rec.emailVerified) {
          if (!(await patchUserAuth(pool, rec.email, { emailVerified: true }))) {
            throw new Error('email_verify_patch_failed');
          }
        }
        return res.json({
          success: true,
          verified: true,
          email: rec?.email || parsed.email,
          // Belum ada akun: bukti kepemilikan email untuk klaim/daftar.
          ...(rec ? {} : { claimToken: issueClaimToken(parsed.email, 'register') }),
        });
      } catch (err) {
        // Simpan gagal: jangan bakar token, user boleh klik lagi.
        await pool.query(`DELETE FROM app_state WHERE id = $1`, [usedKey]).catch(() => {});
        throw err;
      }
    } catch {
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // Ubah nama/kota profil di server (record auth + profil publik), token wajib.
  app.post('/api/auth/profile', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const name = cleanDisplayText(req.body?.name, 120);
      const city = cleanDisplayText(req.body?.city, 120);
      if (name && isReservedDisplayName(name)) {
        return res.status(400).json({ success: false, error: 'Nama tidak boleh memakai nama resmi Portal Uang/admin atau berisi tautan/kontak.' });
      }
      if (!isValidEmail(email) || (name.match(/\p{L}/gu) || []).length < 2) {
        return res.status(400).json({ success: false, error: 'Nama minimal 2 karakter dan email yang valid wajib diisi.' });
      }
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok || !access.record) {
        return res.status(401).json({ success: false, code: 'user_auth_required', error: 'Sesi login diperlukan.' });
      }
      access.record.name = name;
      access.record.city = city;
      const patched = await patchUserAuth(pool, email, { name, city });
      if (!patched) {
        // Record hilang di tengah jalan: jangan buat profil yatim
        // dan jangan klaim tersimpan.
        return res.status(401).json({ success: false, code: 'user_auth_required', error: 'Sesi login diperlukan.' });
      }
      // Merge jsonb atomik: upsert seluruh profil hasil baca lama bisa
      // menimpa sync bersamaan (lost-update) dan menghidupkan lagi
      // passwordHash legacy yang baru dihapus migrasi/reset.
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (id) DO UPDATE SET
           data = (CASE WHEN jsonb_typeof(app_state.data) = 'object'
                        THEN app_state.data - 'passwordHash' ELSE '{}'::jsonb END)
                  || $2::jsonb, updated_at = NOW()`,
        [`user_profile_${email}`, JSON.stringify({ name, city, email })],
      );
      return res.json({ success: true, user: publicUser(access.record) });
    } catch {
      return res.status(500).json({ success: false, error: 'Profil belum bisa disimpan. Coba lagi sebentar.' });
    }
  });

  // Ubah kata sandi dari sesi login: sandi lama diverifikasi server,
  // tokenVersion naik (sesi perangkat lain dicabut), sesi ini dapat token baru.
  app.post('/api/auth/change-password', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      if (!isValidEmail(email) || !currentPassword || !newPassword) {
        return res.status(400).json({ success: false, error: 'Kata sandi lama dan baru wajib diisi.' });
      }
      if (!passwordOk(newPassword)) {
        return res.status(400).json({ success: false, error: 'Kata sandi baru minimal 8 karakter dengan huruf besar, huruf kecil, angka, dan karakter spesial.' });
      }
      if (newPassword === currentPassword) {
        return res.status(400).json({ success: false, error: 'Kata sandi baru harus berbeda dari kata sandi lama.' });
      }
      const fw = await checkLoginAttempt('user', req, canonicalClaimEmail(email));
      if (fw.blocked) {
        if (fw.retryAfterSec) res.setHeader('Retry-After', String(fw.retryAfterSec));
        return res.status(fw.status).json({ success: false, error: fw.error, retryAfterSec: fw.retryAfterSec });
      }
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok || !access.record) {
        return res.status(401).json({ success: false, code: 'user_auth_required', error: 'Sesi login diperlukan.' });
      }
      if (!verifyPassword(currentPassword, access.record.passwordHash)) {
        const fail = await recordLoginFailure('user', req, canonicalClaimEmail(email), 'bad_password_change');
        await firewallSleep(fail.delayMs);
        return res.status(401).json({ success: false, error: 'Kata sandi lama salah.' });
      }
      const nextTv = await casUserAuth(pool, email, access.record.tokenVersion || 1, {
        passwordHash: hashPassword(newPassword),
      });
      if (!nextTv) {
        return res.status(409).json({ success: false, error: 'Sesi berubah di perangkat lain. Masuk lagi lalu coba kembali.' });
      }
      access.record.tokenVersion = nextTv;
      await pool.query(`DELETE FROM app_state WHERE id IN ($1, $2, $3)`,
        [otpRecordKey(email), `otp_reset_password_${email}`, `otp_register_${email}`]).catch(() => {});
      await recordLoginSuccess('user', req, canonicalClaimEmail(email));
      const session = await issueSession(access.record, req.body?.rememberMe !== false);
      return res.json({ success: true, token: session.token, expiresAt: session.expiresAt });
    } catch {
      return res.status(500).json({ success: false, error: 'Kata sandi belum bisa diganti. Coba lagi sebentar.' });
    }
  });

  app.get('/api/auth/me', async (req, res) => {
    try {
      const email = normalizeEmail(req.query.email);
      if (!isValidEmail(email)) return res.status(400).json({ success: false, error: 'Email diperlukan.' });
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok) return res.status(401).json({ success: false, code: 'user_auth_required', error: 'Sesi login sudah berakhir atau tidak sah. Masuk lagi untuk melanjutkan.' });
      return res.json({ success: true, legacy: false, user: publicUser(access.record!) });
    } catch {
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok) return res.json({ success: true }); // idempoten, tanpa enumerasi
      if (access.record && req.body?.allDevices) {
        await casUserAuth(pool, email, access.record.tokenVersion || 1, {});
      }
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // Klaim trial 24 jam sekali per email (buku trial server, atomik).
  app.post('/api/user/trial/claim', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      if (!isValidEmail(email)) return res.status(400).json({ success: false, error: 'Email yang valid wajib diisi.' });
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok) return res.status(access.status).json({ success: false, code: access.code, error: access.error });
      const claim = await claimTrialOnce(pool, email, {
        name: safeDisplayName(req.body?.name, 120),
        city: cleanDisplayText(req.body?.city, 120),
      });
      if (!claim.ok) {
        return res.status(409).json({
          success: false,
          code: claim.code,
          subscription: claim.subscription,
          error: claim.code === 'subscription_active'
            ? 'Langganan kamu masih aktif, uji coba gratis tidak diperlukan.'
            : 'Uji coba gratis 24 jam sudah pernah dipakai untuk email ini. Silakan pilih paket berbayar.',
        });
      }
      return res.json({ success: true, created: claim.created, subscription: claim.subscription });
    } catch (err: any) {
      console.error('Trial Claim Error:', err);
      return res.status(500).json({ success: false, error: 'Uji coba gratis belum bisa diaktifkan. Coba lagi sebentar.' });
    }
  });

  // API Route: Cloud Sync Fetch
  // Kunci baris sync = ejaan ternormalisasi yang sama dengan gerbang
  // akses: trim+lowercase saja dulu membiarkan user@gmail.com. /
  // fullwidth lolos gerbang (dinormalisasi di sana) lalu menulis
  // baris sync terpisah yang tidak ditemukan pindai legacy.
  const isValidSyncUserId = (id: string) => isValidEmail(id);

  app.get('/api/sync/:userId', async (req, res) => {
    try {
      const userId = normalizeEmail(req.params.userId);
      if (!isValidSyncUserId(userId)) {
        return res.status(400).json({ success: false, error: 'User ID tidak valid.' });
      }
      const access = await checkUserAccess(pool, req, userId);
      if (!access.ok) return res.status(access.status).json({ success: false, code: access.code, error: access.error });
      const result = await pool.query('SELECT data, updated_at FROM app_state WHERE id = $1', [userId]);
      if (result.rows.length > 0) {
        const updatedAt = (result.rows[0] as any).updated_at;
        // Sync kondisional: versi sama cukup penanda unchanged,
        // bukan payload keuangan penuh setiap tab difokuskan.
        const sinceMs = req.query.since ? new Date(String(req.query.since)).getTime() : NaN;
        const updatedMs = updatedAt ? new Date(updatedAt).getTime() : NaN;
        if (!Number.isNaN(sinceMs) && !Number.isNaN(updatedMs) && sinceMs >= updatedMs) {
          return res.json({ success: true, unchanged: true, updatedAt });
        }
        let data: any = result.rows[0].data;
        if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
        if (data && typeof data === 'object') {
          data = { ...data };
          for (const f of ['passwordHash','adminAuthToken','telegramBotToken','apiKey','secret']) delete data[f];
          const authoritative = await getAuthoritativeSubscription(pool, userId);
          if (authoritative.subscription) data.subscription = authoritative.subscription;
          else delete data.subscription;
        }
        res.json({ success: true, data, updatedAt });
      } else {
        res.json({ success: true, data: null });
      }
    } catch (err: any) {
      console.error('DB Fetch Error:', err);
      res.status(500).json({ success: false, error: 'Failed to fetch state' });
    }
  });

  // API Route: Cloud Sync Save (preserves server-authoritative subscription & compensation records)
  app.post('/api/sync/:userId', async (req, res) => {
    try {
      const userId = normalizeEmail(req.params.userId);
      // userId wajib email: mencegah penimpaan baris sistem app_state
      // (global_settings, admin_auth_credentials, coupons, dll).
      if (!isValidSyncUserId(userId)) {
        return res.status(400).json({ success: false, error: 'User ID tidak valid.' });
      }
      const access = await checkUserAccess(pool, req, userId);
      if (!access.ok) return res.status(access.status).json({ success: false, code: access.code, error: access.error });
      const incoming = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? { ...req.body } : {};
      if (JSON.stringify(incoming).length > 2 * 1024 * 1024) {
        return res.status(413).json({ success: false, error: 'Data terlalu besar.' });
      }
      for (const f of ['passwordHash','adminAuthToken','telegramBotToken','apiKey','secret']) delete incoming[f];

      const existingRes = await pool.query('SELECT data FROM app_state WHERE id = $1', [userId]);
      let existingData: any = existingRes.rows.length > 0 ? existingRes.rows[0].data : null;
      if (typeof existingData === 'string') {
        try { existingData = JSON.parse(existingData); } catch { existingData = null; }
      }

      // Langganan otoritatif server (server/subscriptionEnforcement.ts):
      // kiriman client selalu diganti versi server; trial pertama
      // diklaim sekali per email dengan jam server, paket berbayar
      // kiriman client dibuang.
      await enforceSyncSubscription(pool, userId, incoming, existingData);
      if (existingData && existingData.lastCompensationNotice) {
        incoming.lastCompensationNotice = existingData.lastCompensationNotice;
      }

      // Lewati tulis bila isi sama persis (kanonis, urutan kunci jsonb
      // tidak penting): hemat tulis DB, updated_at tidak berubah sia-sia.
      const canonical = (v: any): string => {
        if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
        if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
        return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
      };
      if (existingData && canonical(existingData) === canonical(incoming)) {
        const cur = await pool.query('SELECT updated_at FROM app_state WHERE id = $1', [userId]);
        return res.json({ success: true, unchanged: true, updatedAt: cur.rows[0]?.updated_at || null });
      }
      const saved = await pool.query(
        `INSERT INTO app_state (id, data, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (id)
         DO UPDATE SET data = $2, updated_at = NOW()
         RETURNING updated_at`,
        [userId, JSON.stringify(incoming)]
      );
      res.json({ success: true, updatedAt: saved.rows[0]?.updated_at || null });
    } catch (err: any) {
      console.error('DB Sync Error:', err);
      res.status(500).json({ success: false, error: 'Failed to sync state' });
    }
  });

  // API Route: Admin Maintenance & Compensation Overview
  app.get('/api/admin/maintenance-compensation', async (req, res) => {
    try {
      const settingsRes = await pool.query("SELECT data FROM app_state WHERE id = 'global_settings'");
      const d = settingsRes.rows.length > 0 && settingsRes.rows[0].data ? settingsRes.rows[0].data : {};

      const logsRes = await pool.query("SELECT data FROM app_state WHERE id = 'compensation_logs'");
      const logs = logsRes.rows.length > 0 && Array.isArray(logsRes.rows[0].data) ? logsRes.rows[0].data : [];

      const usersRes = await pool.query(
        "SELECT id, data FROM app_state WHERE id LIKE 'user_profile_%' AND data->'subscription'->>'expiresAt' IS NOT NULL AND COALESCE(data->'subscription'->>'planId','') <> 'free_trial' LIMIT 500"
      );
      const users = (usersRes.rows || []).map((r: any) => {
        let u = r.data;
        if (typeof u === 'string') {
          try { u = JSON.parse(u); } catch { u = {}; }
        }
        const email = (u?.email || r.id.replace('user_profile_', '')).toLowerCase();
        return {
          id: r.id.replace('user_profile_', ''),
          name: u?.name || email.split('@')[0],
          email,
          subscription: u?.subscription || null,
          lastCompensationNotice: u?.lastCompensationNotice || null,
          createdAt: u?.createdAt || null,
        };
      });

      res.json({
        success: true,
        config: {
          maintenance: Boolean(d.maintenance),
          maintenanceTitle: d.maintenanceTitle || 'Sistem Sedang Dalam Pemeliharaan',
          maintenanceMessage:
            d.maintenanceMessage ||
            'Kami sedang melakukan pemeliharaan dan peningkatan server agar layanan semakin cepat dan stabil. Data keuanganmu tetap aman.',
          maintenanceEstimatedEnd: d.maintenanceEstimatedEnd || '',
          compensationBannerEnabled: Boolean(d.compensationBannerEnabled),
          compensationBannerText:
            d.compensationBannerText ||
            'Sebagai bentuk apresiasi atas kesabaranmu selama pemeliharaan, seluruh pengguna aktif berhak menerima tambahan masa langganan sebagai kompensasi.',
          maintenanceUpdatedAt: d.maintenanceUpdatedAt || null,
        },
        users,
        logs,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // API Route: Update Maintenance Mode & Compensation Notification Settings
  app.post('/api/admin/maintenance-compensation', async (req, res) => {
    try {
      const payload = req.body || {};
      const check = inspectPayloadForMaliciousContent(payload);
      if (check.isMalicious) {
        return res.status(400).json({ success: false, error: check.reason });
      }

      const existingRes = await pool.query("SELECT data FROM app_state WHERE id = 'global_settings'");
      const existingData = existingRes.rows.length > 0 && existingRes.rows[0].data ? { ...existingRes.rows[0].data } : {};

      const updated = {
        ...existingData,
        maintenance: Boolean(payload.maintenance),
        maintenanceTitle: String(payload.maintenanceTitle || existingData.maintenanceTitle || 'Sistem Sedang Dalam Pemeliharaan').trim(),
        maintenanceMessage: String(payload.maintenanceMessage || existingData.maintenanceMessage || '').trim(),
        maintenanceEstimatedEnd: String(payload.maintenanceEstimatedEnd || '').trim(),
        compensationBannerEnabled: Boolean(payload.compensationBannerEnabled),
        compensationBannerText: String(payload.compensationBannerText || existingData.compensationBannerText || '').trim(),
        maintenanceUpdatedAt: new Date().toISOString(),
      };

      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
        ['global_settings', JSON.stringify(updated)]
      );

      res.json({
        success: true,
        config: {
          maintenance: updated.maintenance,
          maintenanceTitle: updated.maintenanceTitle,
          maintenanceMessage: updated.maintenanceMessage,
          maintenanceEstimatedEnd: updated.maintenanceEstimatedEnd,
          compensationBannerEnabled: updated.compensationBannerEnabled,
          compensationBannerText: updated.compensationBannerText,
          maintenanceUpdatedAt: updated.maintenanceUpdatedAt,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // API Route: Extend Subscription Duration (in Days) + Generate Compensation Invoices + Send Notifications
  app.post('/api/admin/subscriptions/extend', async (req, res) => {
    try {
      const {
        days,
        targetMode = 'active_paid', // 'active_paid' | 'active_all' | 'all_users' | 'selected'
        selectedEmails = [],
        reason = 'Kompensasi Maintenance Sistem',
        createInvoice = true,
        sendEmailNotification = true,
        sendTelegramNotification = true,
        enableCompensationBanner = false,
      } = req.body || {};

      const bonusDays = Math.floor(Number(days));
      if (!Number.isFinite(bonusDays) || bonusDays < 1 || bonusDays > 3650) {
        return res.status(400).json({ success: false, error: 'Jumlah hari tambahan harus antara 1 sampai 3650 hari.' });
      }

      const cleanReason = String(reason || 'Kompensasi Maintenance Sistem').trim();
      const check = inspectPayloadForMaliciousContent(cleanReason);
      if (check.isMalicious) {
        return res.status(400).json({ success: false, error: check.reason });
      }

      const usersRes = await pool.query("SELECT id, data FROM app_state WHERE id LIKE 'user_profile_%'");
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const addMs = bonusDays * 24 * 60 * 60 * 1000;

      const selectedSet = new Set(
        Array.isArray(selectedEmails) ? selectedEmails.map((e: string) => String(e).trim().toLowerCase()) : []
      );

      const allProfiles: Array<{ rowId: string; email: string; data: any }> = [];
      for (const row of usersRes.rows || []) {
        let u = row.data;
        if (typeof u === 'string') {
          try { u = JSON.parse(u); } catch { continue; }
        }
        if (!u || typeof u !== 'object') continue;
        const email = String(u.email || row.id.replace('user_profile_', '')).trim().toLowerCase();
        if (!email || !email.includes('@')) continue;
        allProfiles.push({ rowId: row.id, email, data: u });
      }

      const targets = allProfiles.filter(({ email, data }) => {
        if (targetMode === 'selected') {
          return selectedSet.has(email);
        }
        const sub = data.subscription;
        const expMs = sub?.expiresAt ? new Date(sub.expiresAt).getTime() : 0;
        const isStillActive = Boolean(sub && sub.status === 'active' && expMs > nowMs);
        const isPaidPlan = Boolean(sub && sub.planId && sub.planId !== 'free_trial');

        if (targetMode === 'active_paid') {
          return isStillActive && isPaidPlan;
        }
        if (targetMode === 'active_all') {
          return isStillActive;
        }
        // 'all_users'
        return true;
      });

      if (targets.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'Tidak ada user yang cocok dengan filter target penerima saat ini.',
        });
      }

      const botInfo = sendTelegramNotification ? await getTelegramBotInfo() : null;
      const emailCfg = sendEmailNotification ? await getEmailConfig(pool) : null;
      const canSendEmail = Boolean(sendEmailNotification && emailCfg && isEmailConfigured(emailCfg));

      const datePart = `${new Date(nowMs).getFullYear()}${String(new Date(nowMs).getMonth() + 1).padStart(2, '0')}${String(new Date(nowMs).getDate()).padStart(2, '0')}`;
      const generatedInvoices: DuitkuTransaction[] = [];
      const batchResults: any[] = [];
      let emailsSentCount = 0;
      let telegramSentCount = 0;

      for (let idx = 0; idx < targets.length; idx++) {
        const target = targets[idx];
        const profile = { ...target.data };
        const prevSub = profile.subscription || {
          planId: 'monthly',
          planName: 'Paket Pro',
          price: 0,
          durationDays: 0,
          startDate: nowIso,
          expiresAt: nowIso,
          status: 'active',
        };

        const existingExpiryMs = prevSub.expiresAt ? new Date(prevSub.expiresAt).getTime() : 0;
        const baseTimeMs = existingExpiryMs > nowMs ? existingExpiryMs : nowMs;
        const newExpiryIso = new Date(baseTimeMs + addMs).toISOString();

        const randSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
        const invoiceNumber = `INV-COMP-${datePart}-${randSuffix}`;

        const updatedSub = {
          ...prevSub,
          durationDays: Number(prevSub.durationDays || 0) + bonusDays,
          expiresAt: newExpiryIso,
          status: 'active',
          lastExtendedAt: nowIso,
          lastExtensionDays: bonusDays,
          lastExtensionReason: cleanReason,
          invoiceId: createInvoice ? invoiceNumber : prevSub.invoiceId,
        };

        profile.subscription = updatedSub;
        profile.lastCompensationNotice = {
          id: invoiceNumber,
          bonusDays,
          reason: cleanReason,
          newExpiresAt: newExpiryIso,
          createdAt: nowIso,
        };

        if (createInvoice) {
          const billingEntry = {
            id: `comp_${nowMs}_${idx}`,
            invoiceId: invoiceNumber,
            date: new Intl.DateTimeFormat('id-ID', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            }).format(new Date(nowMs)),
            planId: updatedSub.planId || 'monthly',
            planName: `Kompensasi +${bonusDays} Hari (${cleanReason})`,
            amount: 0,
            originalAmount: 0,
            discount: 0,
            method: 'Kompensasi Admin',
            status: 'paid',
            isCompensation: true,
            bonusDays,
            reason: cleanReason,
            userEmail: target.email,
            userName: profile.name || target.email.split('@')[0],
          };

          const existingBilling = Array.isArray(profile.billingHistory) ? profile.billingHistory : [];
          profile.billingHistory = [billingEntry, ...existingBilling].slice(0, 50);

          const invoiceTx: DuitkuTransaction = {
            merchantOrderId: invoiceNumber,
            reference: `COMP-${randSuffix}`,
            planId: updatedSub.planId || 'monthly',
            planName: `Kompensasi +${bonusDays} Hari — ${cleanReason}`,
            amount: 0,
            paymentMethod: 'ADMIN_COMPENSATION',
            paymentMethodName: 'Kompensasi / Bonus Admin',
            email: target.email,
            userId: target.email,
            customerName: profile.name || target.email.split('@')[0],
            status: 'SUCCESS',
            createdAt: nowIso,
            paidAt: nowIso,
            env: 'compensation',
            isCompensation: true,
            bonusDays,
            reason: cleanReason,
            newExpiresAt: newExpiryIso,
          };
          generatedInvoices.push(invoiceTx);
        }

        // Persist updated user_profile_<email>
        await pool.query(
          `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
          [target.rowId, JSON.stringify(profile)]
        );

        // Also update workspace state `<email>` if it exists so subscription stays consistent
        let telegramChatId = '';
        try {
          const wsRes = await pool.query('SELECT data FROM app_state WHERE id = $1', [target.email]);
          if (wsRes.rows.length > 0 && wsRes.rows[0].data) {
            let wsData = wsRes.rows[0].data;
            if (typeof wsData === 'string') {
              try { wsData = JSON.parse(wsData); } catch { wsData = {}; }
            }
            telegramChatId = wsData?.notificationSettings?.telegramChatId || '';
            wsData.subscription = updatedSub;
            wsData.lastCompensationNotice = profile.lastCompensationNotice;
            await pool.query(
              `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
              [target.email, JSON.stringify(wsData)]
            );
          }
        } catch (wsErr) {
          console.warn('Workspace state update warning for', target.email, wsErr);
        }

        // Dispatch Email Notification + Compensation Invoice PDF (best effort)
        let emailOk = false;
        if (canSendEmail) {
          const latestInvoice = generatedInvoices[generatedInvoices.length - 1];
          const mailRes = await sendCompensationEmail(
            target.email,
            {
              customerName: profile.name || target.email.split('@')[0],
              bonusDays,
              reason: cleanReason,
              newExpiresAt: newExpiryIso,
              invoiceData: createInvoice ? latestInvoice : undefined,
            },
            pool
          );
          emailOk = Boolean(mailRes.success);
          if (emailOk) emailsSentCount++;
        }

        // Dispatch Telegram Push Notification if user linked Telegram
        if (sendTelegramNotification && botInfo?.token && telegramChatId) {
          try {
            const expDisplay = new Date(newExpiryIso).toLocaleDateString('id-ID', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            });
            const tgText =
              `🎁 *KOMPENSASI LANGGANAN +${bonusDays} HARI*\n\n` +
              `Halo ${profile.name || 'Sahabat Portal Uang'}, masa aktif langgananmu ditambah *+${bonusDays} Hari*.\n` +
              `• Keterangan: ${cleanReason}\n` +
              `• Aktif hingga: *${expDisplay}*\n` +
              (createInvoice ? `• Nomor tagihan: \`${invoiceNumber}\` (Rp 0 / Lunas)` : '');

            const tgResp = await fetch(`https://api.telegram.org/bot${botInfo.token}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: telegramChatId,
                text: tgText,
                parse_mode: 'Markdown',
              }),
            });
            if (tgResp.ok) telegramSentCount++;
          } catch {
            // ignore per-user telegram error
          }
        }

        batchResults.push({
          email: target.email,
          name: profile.name || target.email,
          invoiceId: createInvoice ? invoiceNumber : null,
          previousExpiresAt: prevSub.expiresAt || null,
          newExpiresAt: newExpiryIso,
          emailSent: emailOk,
        });
      }

      if (createInvoice && generatedInvoices.length > 0) {
        await saveTransactionsBatch(pool, generatedInvoices);
      }

      // Optionally update global compensation banner text
      if (enableCompensationBanner) {
        const gsRes = await pool.query("SELECT data FROM app_state WHERE id = 'global_settings'");
        const gs = gsRes.rows.length > 0 && gsRes.rows[0].data ? { ...gsRes.rows[0].data } : {};
        gs.compensationBannerEnabled = true;
        gs.compensationBannerText = `Kompensasi +${bonusDays} hari langganan (${cleanReason}) telah diberikan kepada ${targets.length} pengguna.`;
        await pool.query(
          `INSERT INTO app_state (id, data, updated_at) VALUES ('global_settings', $1, NOW()) ON CONFLICT (id) DO UPDATE SET data = $1, updated_at = NOW()`,
          [JSON.stringify(gs)]
        );
      }

      // Save compensation audit log
      const compLogEntry = {
        id: `complog_${nowMs}`,
        createdAt: nowIso,
        bonusDays,
        targetMode,
        reason: cleanReason,
        affectedCount: targets.length,
        invoicesCreated: createInvoice ? generatedInvoices.length : 0,
        emailsSent: emailsSentCount,
        telegramSent: telegramSentCount,
        sampleInvoices: batchResults.slice(0, 20),
      };

      const logsRes = await pool.query("SELECT data FROM app_state WHERE id = 'compensation_logs'");
      const existingLogs = logsRes.rows.length > 0 && Array.isArray(logsRes.rows[0].data) ? logsRes.rows[0].data : [];
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ('compensation_logs', $1, NOW()) ON CONFLICT (id) DO UPDATE SET data = $1, updated_at = NOW()`,
        [JSON.stringify([compLogEntry, ...existingLogs].slice(0, 100))]
      );

      res.json({
        success: true,
        affectedCount: targets.length,
        invoicesCreated: createInvoice ? generatedInvoices.length : 0,
        emailsSent: emailsSentCount,
        telegramSent: telegramSentCount,
        results: batchResults,
      });
    } catch (err: any) {
      console.error('Error extending subscriptions:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // API Route: User Authoritative Subscription & Invoice History (Integrates Duitku + Compensation Invoices)
  app.get('/api/user/subscription-status', async (req, res) => {
    try {
      const email = String(req.query.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) {
        return res.status(400).json({ success: false, error: 'Email diperlukan.' });
      }

      const access = await checkUserAccess(pool, req, email);
      if (!access.ok) return res.status(access.status).json({ success: false, code: access.code, error: access.error });
      const profileKey = `user_profile_${email}`;
      const profRes = await pool.query('SELECT data FROM app_state WHERE id = $1', [profileKey]);
      let profData: any = profRes.rows.length > 0 ? profRes.rows[0].data : null;
      if (typeof profData === 'string') {
        try { profData = JSON.parse(profData); } catch { profData = null; }
      }

      const allTx = await getAllTransactions(pool);
      const userTxs = allTx.filter(
        (t) =>
          String(t.email || '').toLowerCase() === email ||
          String(t.userId || '').toLowerCase() === email
      );

      const invoices = userTxs.map((tx) => ({
        id: tx.merchantOrderId,
        invoiceId: tx.merchantOrderId,
        date: new Intl.DateTimeFormat('id-ID', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(tx.paidAt || tx.createdAt)),
        planId: tx.planId,
        planName: tx.planName,
        amount: Number(tx.amount || 0),
        originalAmount: Number(tx.amount || 0),
        discount: 0,
        method: cleanPaymentName(tx.paymentMethodName || tx.paymentMethod),
        status: tx.isCompensation
          ? 'compensation'
          : ['SUCCESS', 'PAID', 'LUNAS'].includes(String(tx.status || '').toUpperCase())
            ? 'paid'
            : ['EXPIRED', 'KEDALUWARSA'].includes(String(tx.status || '').toUpperCase()) ||
                (String(tx.status || '').toUpperCase() === 'PENDING' && tx.expiresAt && new Date(tx.expiresAt).getTime() < Date.now())
              ? 'expired'
              : ['FAILED', 'GAGAL', 'CANCELLED', 'CANCELED'].includes(String(tx.status || '').toUpperCase())
                ? 'failed'
                : 'pending',
        isCompensation: Boolean(tx.isCompensation),
        bonusDays: tx.bonusDays,
        reason: tx.reason,
        userEmail: tx.email,
        userName: tx.customerName || profData?.name || email.split('@')[0],
      }));

      const authoritative = await getAuthoritativeSubscription(pool, email);
      res.json({
        success: true,
        subscription: authoritative.subscription,
        trialUsed: authoritative.trialUsed,
        compensationNotice: profData?.lastCompensationNotice || null,
        invoices,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // PIN invoice user: hash scrypt di app_state, tidak pernah plaintext.
  const invoicePinKey = (email: string) => `invoice_pin_${email}`;
  const getInvoicePinHash = async (email: string): Promise<string> => {
    const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [invoicePinKey(email)]);
    let data = r.rows[0]?.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
    return String(data?.pinHash || '');
  };
  const invoicePinAttempts = new Map<string, { count: number; until: number }>();

  app.get('/api/user/invoice-pin/status', async (req, res) => {
    try {
      const email = normalizeEmail(req.query.email);
      if (!isValidEmail(email)) return res.status(400).json({ success: false, error: 'Email tidak valid.' });
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok) return res.status(access.status).json({ success: false, code: access.code, error: access.error });
      res.json({ success: true, hasPin: Boolean(await getInvoicePinHash(email)) });
    } catch {
      res.status(500).json({ success: false, error: 'Gagal memeriksa PIN invoice.' });
    }
  });

  app.post('/api/user/invoice-pin/set', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const pin = String(req.body?.pin || '');
      const currentPin = String(req.body?.currentPin || '');
      if (!isValidEmail(email)) return res.status(400).json({ success: false, error: 'Email tidak valid.' });
      if (!/^\d{6}$/.test(pin)) return res.status(400).json({ success: false, error: 'PIN invoice harus 6 digit angka.' });
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok) return res.status(access.status).json({ success: false, code: access.code, error: access.error });
      const existing = await getInvoicePinHash(email);
      if (existing) {
        const setAttemptKey = `set:${email}:${req.ip || ''}`;
        const setAttempt = invoicePinAttempts.get(setAttemptKey);
        if (setAttempt && setAttempt.until > Date.now()) {
          return res.status(429).json({ success: false, error: 'Terlalu banyak PIN salah. Coba lagi beberapa menit lagi.' });
        }
        if (!verifyPassword(currentPin, existing)) {
          const baseCount = setAttempt && setAttempt.until && setAttempt.until <= Date.now() ? 0 : (setAttempt?.count || 0);
          const count = baseCount + 1;
          invoicePinAttempts.set(setAttemptKey, { count, until: count >= 5 ? Date.now() + 15 * 60 * 1000 : 0 });
          return res.status(401).json({ success: false, code: 'INVOICE_PIN_CURRENT_WRONG', error: 'PIN saat ini salah.' });
        }
        invoicePinAttempts.delete(setAttemptKey);
      }
      await pool.query(
        'INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()',
        [invoicePinKey(email), JSON.stringify({ pinHash: hashPassword(pin), updatedAt: new Date().toISOString() })]
      );
      res.json({ success: true, hasPin: true });
    } catch {
      res.status(500).json({ success: false, error: 'Gagal menyimpan PIN invoice.' });
    }
  });

  // API Route: Download Official PDF Invoice Portal Uang (watermark status,
  // logo + tabel rapi, username sosmed admin terbaru, terenkripsi PIN user)
  const handleInvoicePdf = async (req: express.Request, res: express.Response) => {
    try {
      const { merchantOrderId } = req.params;
      const queryEmail = String(req.query.email || req.body?.email || '').trim().toLowerCase();
      const adminCandidates = adminTokenCandidates(req.headers.authorization, req.headers.cookie);
      let isAdmin = false;
      for (const cand of adminCandidates) { if (await verifyAdminToken(cand).catch(() => null)) { isAdmin = true; break; } }

      const allTx = await getAllTransactions(pool);
      const tx = allTx.find((t) => t.merchantOrderId === merchantOrderId);
      if (!tx) {
        return res.status(404).json({ success: false, error: 'Invoice tidak ditemukan.' });
      }

      const txEmail = String(tx.email || tx.userId || '').toLowerCase();
      let pin = '';
      if (!isAdmin) {
        const access = await checkUserAccess(pool, req, txEmail);
        if (!access.ok) return res.status(access.status).json({ success: false, code: access.code, error: access.error });
        if (!queryEmail || txEmail !== queryEmail) {
          return res.status(403).json({ success: false, error: 'Akses tagihan ditolak.' });
        }
        const pinHash = await getInvoicePinHash(txEmail);
        if (!pinHash) {
          return res.status(428).json({
            success: false,
            code: 'INVOICE_PIN_NOT_SET',
            error: 'Buat PIN invoice 6 digit dulu di menu Profil, lalu unduh lagi. File invoice hanya terbuka dengan PIN kamu.',
          });
        }
        pin = String(req.body?.pin || req.headers['x-invoice-pin'] || '');
        const attemptKey = `${txEmail}:${req.ip || ''}`;
        const attempt = invoicePinAttempts.get(attemptKey);
        if (attempt && attempt.until > Date.now()) {
          return res.status(429).json({ success: false, error: 'Terlalu banyak PIN salah. Coba lagi beberapa menit lagi.' });
        }
        if (!/^\d{6}$/.test(pin) || !verifyPassword(pin, pinHash)) {
          const baseCount = attempt && attempt.until && attempt.until <= Date.now() ? 0 : (attempt?.count || 0);
          const count = baseCount + 1;
          invoicePinAttempts.set(attemptKey, { count, until: count >= 5 ? Date.now() + 15 * 60 * 1000 : 0 });
          return res.status(401).json({ success: false, code: 'INVOICE_PIN_WRONG', error: 'PIN invoice salah.' });
        }
        invoicePinAttempts.delete(attemptKey);
      }

      // Username sosmed admin dibaca realtime dari Pengaturan Situs saat
      // file dibuat, jadi perubahan username langsung diikuti invoice yang
      // belum diunduh.
      const site = await loadSiteSettings(pool).catch(() => null);
      const pdfBuffer = await generateInvoicePDFBuffer(tx, {
        pin,
        socials: site ? socialUsernames(site) : [],
        contactEmail: site?.contactEmail,
        address: site?.address,
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', `attachment; filename="Invoice_Portal_Uang_${tx.merchantOrderId}.pdf"`);
      res.send(pdfBuffer);
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Gagal membuat PDF tagihan.' });
    }
  };
  app.get('/api/user/invoice-pdf/:merchantOrderId', handleInvoicePdf);
  app.post('/api/user/invoice-pdf/:merchantOrderId', handleInvoicePdf);

  // Helper for Hybrid Mode (Smart Algorithmic Engine)
  const generateSmartFallback = (mode: string, payload: any, userPrompt?: string): string => {
    let response = "";
    if (mode === 'budget_audit') {
      const unassigned = payload?.unassignedCash || 0;
      const categories = payload?.budgetCategories || [];
      let totalAllocated = 0;
      let totalSpent = 0;
      
      categories.forEach((c: any) => {
        totalAllocated += Number(c.allocated || 0);
        totalSpent += Number(c.spent || 0);
      });
      
      let highestCategory = categories.length > 0 ? categories.reduce((prev: any, current: any) => ((current.spent || 0) > (prev.spent || 0)) ? current : prev, {spent: 0, name: 'Tidak ada'}) : null;
      
      response = "🤖 **[Mode Algoritma Cerdas]**\n\nBerdasarkan analisis algoritma otomatis terhadap profil keuangan Kamu:\n\n";
      response += `**1. Status Arus Kas:** Total alokasi bulan ini adalah Rp ${totalAllocated.toLocaleString('id-ID')} dengan realisasi pengeluaran Rp ${totalSpent.toLocaleString('id-ID')}.\n`;
      if (unassigned > 0) {
        response += `**2. Dana Menganggur:** Terdapat Rp ${unassigned.toLocaleString('id-ID')} yang belum dialokasikan (Zero-Based Budgeting belum sempurna). Segera masukkan dana ini ke pos Sinking Fund atau Tabungan.\n`;
      } else if (unassigned < 0) {
        response += `**2. Defisit Anggaran:** Peringatan! Anggaran Kamu minus Rp ${Math.abs(unassigned).toLocaleString('id-ID')}. Kurangi alokasi di kategori keinginan (Wants).\n`;
      } else {
        response += `**2. Zero-Based Budgeting:** Sempurna! Setiap rupiah dari pendapatan Kamu sudah memiliki tugas. Pertahankan disiplin ini.\n`;
      }
      
      if (highestCategory && highestCategory.spent > 0) {
        response += `**3. Pengeluaran Terbesar:** Kategori **${highestCategory.name}** mencatatkan pengeluaran tertinggi (Rp ${highestCategory.spent.toLocaleString('id-ID')}). Evaluasi kembali apakah ini kebutuhan primer atau bisa ditekan bulan depan.\n`;
      }
    } else if (mode === 'debt_strategy') {
      const accounts = payload?.accounts || [];
      const debtAccounts = accounts.filter((a: any) => a.type === 'debt' || a.type === 'credit');
      
      response = "🤖 **[Mode Algoritma Cerdas]**\n\n";
      if (debtAccounts.length === 0) {
        response += "Kabar baik! Berdasarkan data yang ada, kamu tidak memiliki catatan utang. Tetap jaga arus uangmu dan fokuslah memperbesar tabungan serta investasi.";
      } else {
        let totalDebt = debtAccounts.reduce((acc: number, curr: any) => acc + Math.abs(Number(curr.balance || 0)), 0);
        response += `Berdasarkan perhitungan sistem, total kewajiban utangmu saat ini adalah **Rp ${totalDebt.toLocaleString('id-ID')}**.\n\n`;
        response += "**Rekomendasi Strategi Pelunasan:**\n";
        response += "- **Metode Snowball:** Jika kamu membutuhkan motivasi, lunasi utang dengan nominal terkecil terlebih dahulu. Setelah lunas, gunakan dana cicilannya untuk membayar utang berikutnya.\n";
        response += "- **Metode Avalanche:** Jika kamu ingin menghemat total bunga, urutkan utang berdasarkan suku bunga tertinggi dan lunasi yang tertinggi terlebih dahulu.\n";
      }
    } else if (mode === 'parse_statement') {
      response = `[      \n  {"date": "2026-08-01", "payee": "Mode Ekstraksi Offline", "amount": 0, "category": "Lainnya", "type": "expense", "notes": "Sistem sedang dalam mode algoritma karena limit AI tercapai. Mohon catat transaksi secara manual."}\n]`;
    } else {
      response = "🤖 **[Mode Algoritma Cerdas]**\n\nSistem saat ini berjalan dalam mode algoritma cepat (Smart Rule-Based). Fitur tanya jawab bebas (Custom Prompt) membutuhkan koneksi AI penuh. Silakan coba beberapa saat lagi ketika kuota harian kembali tersedia.";
    }
    return response;
  };

  // API Route: AI Financial Advisor & Smart Insights
  app.post('/api/ai-insights', async (req, res) => {
    const { mode, payload, userPrompt, userId } = req.body;
    try {
      
      if (!userId) {
        return res.status(400).json({ success: false, error: 'Silakan login terlebih dahulu untuk menggunakan fitur AI.' });
      }

      const today = new Date().toISOString().split('T')[0];
      const usageKey = `ai_usage_${today}`;
      let usageData = {};
      
      try {
        const usageResult = await pool.query('SELECT data FROM app_state WHERE id = $1', [usageKey]);
        if (usageResult.rows.length > 0) {
          usageData = usageResult.rows[0].data;
        }
      } catch (e) {
        console.error('DB Usage check error', e);
      }
      
      const userUsage = usageData[userId] || 0;
      const DAILY_LIMIT = 3;
      
      if (userUsage >= DAILY_LIMIT) {
        return res.status(429).json({
          success: false, 
          error: `Batas harian tercapai (${DAILY_LIMIT}/${DAILY_LIMIT}). Akun Gmail kamu (${userId}) sudah mencapai batas. Kamu belum dapat menggunakan penasihat AI lagi hingga besok.`
        });
      }
      
      // Increment
      usageData[userId] = userUsage + 1;
      await pool.query(
        'INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()',
        [usageKey, JSON.stringify(usageData)]
      );

      const rawOpenRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
      const rawGeminiKey = (process.env.GEMINI_API_KEY || '').trim();
      const isPlaceholderKey = (val: string) => {
        const lower = val.toLowerCase();
        return !val || val.length < 6 || lower.startsWith('my_') || lower.startsWith('your_') || lower.includes('placeholder');
      };

      const validOpenRouterKey =
        !isPlaceholderKey(rawOpenRouterKey) && rawOpenRouterKey !== rawGeminiKey
          ? rawOpenRouterKey
          : '';
      const geminiClient = getGeminiClient();

      if (!validOpenRouterKey && !geminiClient) {
        return res.json({
          success: true,
          response: generateSmartFallback(mode, payload, userPrompt)
        });
      }

      // Fetch dynamic AI customization from global_settings
      let currentAiName = 'Portal Uang Advisor';
      let currentAiRole = 'AI Wealth Strategist';
      let currentAiTone = 'professional_supportive';
      let customSystemPrompt = '';

      try {
        const settingsRes = await pool.query("SELECT data FROM app_state WHERE id = 'global_settings'");
        if (settingsRes.rows.length > 0 && settingsRes.rows[0].data) {
          const s = settingsRes.rows[0].data;
          if (s.aiName) currentAiName = s.aiName;
          if (s.aiRoleTitle) currentAiRole = s.aiRoleTitle;
          if (s.aiTone) currentAiTone = s.aiTone;
          if (s.aiSystemPrompt) customSystemPrompt = s.aiSystemPrompt;
        }
      } catch (err) {
        console.warn('Could not fetch global settings for AI prompt, using defaults');
      }

      let toneInstruction = "Berikan nasihat yang jelas, memotivasi, praktis, dan ramah mendukung dalam Bahasa Indonesia.";
      if (currentAiTone === 'strict_cfo') {
        toneInstruction = "Berikan nasihat dengan gaya tegas, sangat ketat dalam efisiensi anggaran, langsung pada poin (no-nonsense CFO), dan prioritaskan penghematan agresif.";
      } else if (currentAiTone === 'casual_friendly') {
        toneInstruction = "Gunakan bahasa yang santai, kasual, hangat, mudah dipahami oleh pemula keuangan tanpa istilah rumit yang membingungkan.";
      } else if (currentAiTone === 'academic_analytic') {
        toneInstruction = "Gunakan pendekatan analisis mendalam berbasis data, kalkulasi probabilitas finansial, dan penjelasan rasio keuangan secara terstruktur.";
      }

      let systemInstruction = `Anda adalah ${currentAiName}, ${currentAiRole} berpengalaman di dalam aplikasi keuangan Portal Uang.
${toneInstruction}
Topik utama: anggaran Semua Uang Ada Tugasnya, pembagian gaji bulanan, strategi melunasi utang dari saldo terkecil atau bunga terbesar, tabungan tujuan (mudik, pajak, servis), serta pertumbuhan kekayaan bersih.
${customSystemPrompt ? `Instruksi khusus tambahan dari admin:\n${customSystemPrompt}\n` : ''}
Format jawaban WAJIB rapi dan enak dibaca di HP:
✅ Checklist/icon di awal tiap baris poin (✅ 📌 ⚠️ 💡), satu poin per baris.
✅ Paragraf pendek maksimal 2 kalimat, beri baris kosong antar bagian.
✅ Heading singkat seperlunya, tanpa markdown mentah berlebihan (tanpa tabel, tanpa code block, tanpa ### bertumpuk).
✅ Semua nominal konsisten format Rupiah, contoh Rp 1.250.000, angka penting ditebalkan.
✅ Maksimal 8 poin, tutup dengan 1 langkah konkret berikutnya.
Jawablah SELALU dalam Bahasa Indonesia.`;

      let prompt = '';

      if (mode === 'budget_audit') {
        prompt = `Lakukan audit finansial komprehensif dan analisis pengeluaran berdasarkan data snapshot keuangan pengguna berikut:
${JSON.stringify(payload, null, 2)}

Berikan:
1. Skor Kesehatan Finansial (1-100) dan 3 kekuatan utama keuangan pengguna.
2. Deteksi Kebocoran & Anomali (identifikasi kategori dengan pengeluaran terlalu tinggi atau dana belum dialokasikan).
3. Optimasi Alokasi Berbasis Nol: Saran spesifik untuk meningkatkan arus kas atau alokasi sinking fund (seperti mudik, servis motor, dll).
4. 3 Langkah Tindakan Paling Penting untuk bulan ini.`;
      } else if (mode === 'parse_statement') {
        prompt = `Ekstrak transaksi keuangan dari teks mentah, ringkasan mutasi bank, atau deskripsi struk yang diberikan pengguna berikut:
"${userPrompt}"

Hasilkan array JSON objek yang valid dengan kunci: "date" (YYYY-MM-DD), "payee", "amount" (angka nominal Rupiah), "category", "type" ('expense'|'income'), "notes".
Kembalikan HANYA JSON mentah tanpa komentar tambahan atau tanda backtick markdown di luar JSON.`;
      } else if (mode === 'debt_strategy') {
        prompt = `Analisis kewajiban utang berikut dan evaluasi strategi pelunasan dari saldo terkecil dibandingkan bunga terbesar:
${JSON.stringify(payload, null, 2)}

Pertanyaan/Konteks pengguna: ${userPrompt || 'Bagaimana cara melunasi utang ini dengan cepat dan bunga yang paling hemat?'}
Berikan panduan pelunasan langkah demi langkah yang jelas dengan simulasi matematika dan motivasi psikologis dalam Bahasa Indonesia.`;
      } else {
        prompt = `Pertanyaan pengguna: ${userPrompt}\n\nKonteks gambaran umum keuangan: ${JSON.stringify(payload || {}, null, 2)}`;
      }

      // Check backend cache before calling external AI provider
      const cacheString = systemInstruction + prompt;
      const cacheHash = crypto.createHash('sha256').update(cacheString).digest('hex');
      const cacheKey = `ai_cache_${cacheHash}`;

      try {
        const cacheRes = await pool.query('SELECT data FROM app_state WHERE id = $1', [cacheKey]);
        if (cacheRes.rows.length > 0 && cacheRes.rows[0]?.data?.response) {
          return res.json({ success: true, response: cacheRes.rows[0].data.response });
        }
      } catch (err) {
        console.warn('Cache read warning:', (err as any)?.message || err);
      }

      let textOutput: string | null = null;

      // 1. Try OpenRouter only when a dedicated valid OPENROUTER_API_KEY is configured
      if (validOpenRouterKey) {
        try {
          const orRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${validOpenRouterKey}`,
              'Content-Type': 'application/json',
              'HTTP-Referer': 'https://portaluang.id',
              'X-Title': 'Portal Uang',
            },
            body: JSON.stringify({
              model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat',
              messages: [
                { role: 'system', content: systemInstruction },
                { role: 'user', content: prompt }
              ],
              temperature: 0.7
            })
          });

          if (orRes.ok) {
            const orData: any = await orRes.json();
            const candidate = orData?.choices?.[0]?.message?.content;
            if (candidate && String(candidate).trim()) {
              textOutput = String(candidate).trim();
            }
          } else {
            console.warn(`OpenRouter fallback triggered (${orRes.status} ${orRes.statusText})`);
          }
        } catch (orErr: any) {
          console.warn('OpenRouter request failed, falling back:', orErr?.message || orErr);
        }
      }

      // 2. Use server-side Gemini SDK (@google/genai) when OpenRouter is not configured or rejected
      if (!textOutput && geminiClient) {
        try {
          const geminiResp = await geminiClient.models.generateContent({
            model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
            contents: prompt,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });
          if (geminiResp.text && geminiResp.text.trim()) {
            textOutput = geminiResp.text.trim();
          }
        } catch (geminiErr: any) {
          console.warn('Gemini AI insights fallback triggered:', geminiErr?.message || geminiErr);
        }
      }

      if (textOutput) {
        markIntegrationRecovered(pool, 'ai').catch(() => {});
        try {
          await pool.query(
            'INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()',
            [cacheKey, JSON.stringify({ response: textOutput })]
          );
        } catch (err) {
          console.warn('Cache write warning:', (err as any)?.message || err);
        }
        return res.json({ success: true, response: textOutput });
      }

      // 3. Smart algorithmic fallback if external AI providers are unavailable
      return res.json({
        success: true,
        response: generateSmartFallback(mode, payload, userPrompt)
      });
    } catch (err: any) {
      console.warn('AI insights safe fallback triggered:', err?.message || err);
      return res.json({
        success: true,
        response: generateSmartFallback(mode, payload, userPrompt)
      });
    }
  });

  // API Route: Search Ticker
  app.get('/api/search-ticker', async (req, res) => {
    try {
      const query = req.query.q as string;
      if (!query) {
        return res.status(400).json({ success: false, error: 'Query is required' });
      }
      
      // Local IDX fallback so search still answers when Yahoo is slow/down.
      const IDX_FALLBACK: Array<[string, string]> = [
        ['BBCA', 'Bank Central Asia'], ['BBRI', 'Bank Rakyat Indonesia'], ['BMRI', 'Bank Mandiri'],
        ['BBNI', 'Bank Negara Indonesia'], ['TLKM', 'Telkom Indonesia'], ['ASII', 'Astra International'],
        ['UNVR', 'Unilever Indonesia'], ['ICBP', 'Indofood CBP'], ['INDF', 'Indofood Sukses Makmur'],
        ['KLBF', 'Kalbe Farma'], ['ANTM', 'Aneka Tambang'], ['ADRO', 'Adaro Energy'],
        ['PTBA', 'Bukit Asam'], ['PGAS', 'Perusahaan Gas Negara'], ['SMGR', 'Semen Indonesia'],
        ['BRIS', 'Bank Syariah Indonesia'], ['ARTO', 'Bank Jago'], ['GOTO', 'GoTo Gojek Tokopedia'],
        ['BUKA', 'Bukalapak'], ['EMTK', 'Elang Mahkota Teknologi'], ['MDKA', 'Merdeka Copper Gold'],
        ['INCO', 'Vale Indonesia'], ['HMSP', 'HM Sampoerna'], ['GGRM', 'Gudang Garam'],
        ['CPIN', 'Charoen Pokphand Indonesia'], ['JPFA', 'Japfa Comfeed'], ['MYOR', 'Mayora Indah'],
        ['ACES', 'Ace Hardware Indonesia'], ['MAPI', 'Mitra Adiperkasa'], ['AMRT', 'Sumber Alfaria Trijaya'],
      ];
      const q = query.trim().toUpperCase().replace(/\.JK$/, '');
      const fallback = IDX_FALLBACK
        .filter(([sym, name]) => sym.includes(q) || name.toUpperCase().includes(q))
        .map(([sym, name]) => ({ symbol: `${sym}.JK`, shortname: name, exchange: 'JKT', type: 'EQUITY' }));

      try {
        const result: any = await Promise.race([
          (await getYahooFinance()).search(query, { newsCount: 0 }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
        ]);
        const quotes = (result.quotes || [])
          .filter((x: any) => x.isYahooFinance && x.symbol.endsWith('.JK'))
          .map((x: any) => ({ symbol: x.symbol, shortname: x.shortname || x.longname, exchange: x.exchange, type: x.quoteType }));
        const merged = [...quotes, ...fallback.filter((f) => !quotes.some((x: any) => x.symbol === f.symbol))];
        return res.json({ success: true, results: merged, source: quotes.length ? 'yahoo' : 'fallback' });
      } catch {
        return res.json({ success: true, results: fallback, source: 'fallback', note: 'Pencarian online tidak merespons, menampilkan daftar lokal BEI.' });
      }
    } catch (err: any) {
      console.error('Search Ticker Error:', err);
      res.status(500).json({ success: false, error: 'Pencarian ticker gagal, coba lagi atau isi kode manual.' });
    }
  });

  // API Route: Market Price
  app.get('/api/market-price', async (req, res) => {
    try {
      const ticker = req.query.ticker as string;
      if (!ticker) {
        return res.status(400).json({ success: false, error: 'Ticker is required' });
      }

      // Khusus untuk Logam Mulia (Emas Antam & Perak)
      if (ticker === 'ANTAM' || ticker === 'PERAK') {
        let lmPrice = null;
        
        try {
          const fetch = globalThis.fetch;
          const response = await fetch('https://www.logammulia.com/id/harga-emas-hari-ini', {
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
              'X-Forwarded-For': '8.8.8.8',
              'Accept': 'text/html,application/xhtml+xml',
              'Accept-Language': 'id,en-US;q=0.9,en;q=0.8'
            }
          });
          const html = await response.text();
          const cheerio = await import('cheerio');
          const $ = cheerio.load(html);
          
          if (ticker === 'ANTAM') {
            const row1Gram = $('tr').filter((i: any, el: any) => {
               return $(el).find('td').first().text().trim().toLowerCase() === '1 gr';
            });
            
            if (row1Gram.length > 0) {
              const priceText = row1Gram.first().find('td').eq(1).text().trim();
              const cleanPrice = priceText.replace(/[^\d]/g, '');
              if (cleanPrice) {
                lmPrice = parseInt(cleanPrice, 10);
              }
            }
          } else if (ticker === 'PERAK') {
            const perakTable = $('table').eq(1);
            const row250 = perakTable.find('tr').filter((i: any, el: any) => {
               return $(el).find('td').first().text().trim().toLowerCase() === '250 gr';
            });
            if (row250.length > 0) {
               const priceText = row250.first().find('td').eq(1).text().trim();
               const cleanPrice = priceText.replace(/[^\d]/g, '');
               if (cleanPrice) {
                   lmPrice = parseInt(cleanPrice, 10) / 250;
               }
            }
          }
        } catch(e) {
          console.error("Error scraping logammulia:", e);
        }

        // Fallback to Yahoo Finance calculation if scraping blocked or fails
        if (!lmPrice) {
          if (ticker === 'ANTAM') {
            const [goldUsd, usdIdr]: any[] = await Promise.all([
              (await getYahooFinance()).quote('GC=F'), // Gold Spot USD/oz
              (await getYahooFinance()).quote('IDR=X') // USD to IDR
            ]);

            if (goldUsd?.regularMarketPrice && usdIdr?.regularMarketPrice) {
              // 1 Troy Ounce = 31.1034768 gram
              const pricePerGramIDR = (goldUsd.regularMarketPrice * usdIdr.regularMarketPrice) / 31.1034768;
              // Emas fisik Antam memiliki marin/premium (spread cetak & distribusi) sekitar ~2.5% di atas spot price
              lmPrice = Math.round(pricePerGramIDR * 1.025);
            }
          } else if (ticker === 'PERAK') {
            const [silverUsd, usdIdr]: any[] = await Promise.all([
              (await getYahooFinance()).quote('SI=F'), // Silver Futures USD/oz
              (await getYahooFinance()).quote('IDR=X') // USD to IDR
            ]);

            if (silverUsd?.regularMarketPrice && usdIdr?.regularMarketPrice) {
              // 1 Troy Ounce = 31.1034768 gram
              const pricePerGramIDR = (silverUsd.regularMarketPrice * usdIdr.regularMarketPrice) / 31.1034768;
              lmPrice = Math.round(pricePerGramIDR * 1.15); // premium for silver can be higher
            }
          }
        }

        if (lmPrice) {
          return res.json({ 
            success: true, 
            price: lmPrice, 
            currency: 'IDR',
            note: 'Calculated from Logam Mulia or XAU/IDR + physical premium'
          });
        } else {
          return res.status(404).json({ success: false, error: 'Price not found' });
        }
      }

      const result: any = await (await getYahooFinance()).quote(ticker);
      if (result && result.regularMarketPrice) {
        res.json({ success: true, price: result.regularMarketPrice, currency: result.currency });
      } else {
        res.status(404).json({ success: false, error: 'Price not found' });
      }
    } catch (err: any) {
      console.error('Market Price Error:', err);
      res.status(500).json({ success: false, error: 'Failed to fetch market price' });
    }
  });

  
  // ==========================================
  // DUITKU PAYMENT GATEWAY SUITE (API & WEBHOOK)
  // ==========================================

  // 1. Get Duitku Channels & Config Status (Public)
  app.get('/api/payment/duitku/config-status', async (req, res) => {
    try {
      const config = await getDuitkuConfig(pool);
      res.json({
        success: true,
        gateway: 'Pembayaran Aman Portal Uang',
        environment: config.env,
        merchantCodeMasked: config.merchantCode ? `${config.merchantCode.slice(0, 3)}***` : 'Not Configured',
        channels: Object.entries(DUITKU_CHANNELS).map(([key, val]) => ({
          id: key,
          ...val
        })),
        security: {
          ssl: '256-bit TLS Encryption',
          compliance: 'Bank Indonesia & PCI-DSS Level 1 Compliant',
          signatureAlgorithm: 'MD5 Cryptographic Hash Verification'
        }
      });
    } catch (err: any) {
      console.error('Error fetching Duitku config status:', err);
      res.status(500).json({ success: false, error: 'Failed to retrieve gateway status' });
    }
  });

  // Get Available Payment Methods directly from Duitku (Dynamic Live Sync - No Stale Cache)
  app.get('/api/payment/duitku/methods', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    try {
      const config = await getDuitkuConfig(pool);
      const parsedAmount = Math.max(1000, Math.round(Number(req.query.amount) || 10000));
      const result = await fetchLiveActiveDuitkuMethods(config, parsedAmount, 8000);

      if (result.ok) {
        return res.json({
          success: true,
          environment: config.env,
          syncedAt: new Date().toISOString(),
          totalActive: result.methods.length,
          methods: result.methods,
          warning: result.methods.length === 0
            ? 'Belum ada kanal pembayaran yang aktif, atau seluruh kanal sedang mengalami gangguan.'
            : undefined,
        });
      }

      res.status(result.status).json({
        success: false,
        environment: config.env,
        methods: null,
        error: result.error || 'Gagal memuat metode pembayaran aman Portal Uang. Silakan coba lagi.',
      });
    } catch (err: any) {
      console.error('Error fetching payment methods:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  type PaidActivationSource = 'duitku_callback' | 'duitku_status' | 'free_coupon';
  const activateDuitkuSubscriptionInDb = async (tx: DuitkuTransaction, source: PaidActivationSource) => {
    // Paket berbayar hanya aktif dari sumber terverifikasi: callback
    // Duitku (signature+order+nominal), status Duitku server-to-server
    // bertanda tangan, atau kupon Rp0 sekali per email. Selain itu tolak.
    if (!['duitku_callback', 'duitku_status', 'free_coupon'].includes(source)) return null;
    if (tx.status !== 'SUCCESS') return null;
    const txPlanId = String(tx.planId || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(txPlanId) || txPlanId === 'free_trial') return null;
    if (source !== 'free_coupon' && !(Number(tx.amount) > 0)) return null;
    if (source === 'free_coupon' && Number(tx.amount) !== 0) return null;
    try {
      const rawIdentifier = String(tx.email || tx.userId || '').trim().toLowerCase();
      const userKey = rawIdentifier.startsWith('user_profile_') ? rawIdentifier : `user_profile_${rawIdentifier}`;
      // Durasi mengikuti paket admin saat invoice dibuat (snapshot di tx),
      // bukan hardcoded per planId. Transaksi lama tanpa snapshot membaca
      // durasi paket Supabase hari ini, terakhir fallback durasi inti.
      const snapshotDays = Math.floor(Number(tx.planDurationDays));
      let planDurationDays = Number.isFinite(snapshotDays) && snapshotDays >= 1 && snapshotDays <= 3650 ? snapshotDays : 0;
      let pricingPlanName = '';
      if (!planDurationDays) {
        const { plans } = await loadPricing(pool).catch(() => ({ plans: [] as any[] }));
        const pricingPlan = plans.find((p: any) => p.id === txPlanId && p.id !== 'free_trial' && p.price > 0);
        if (pricingPlan) { planDurationDays = pricingPlan.durationDays; pricingPlanName = pricingPlan.name; }
      }
      if (!planDurationDays && (PAID_PLAN_IDS as readonly string[]).includes(txPlanId)) {
        planDurationDays = txPlanId === 'annual' ? 365 : txPlanId === 'semi_annual' ? 180 : 30;
      }
      if (!planDurationDays) return null;
      const bonusDays = Math.min(3650, Math.max(0, Math.floor(Number(tx.bonusDays) || 0)));
      const durationDays = planDurationDays + bonusDays;
      const now = new Date();

      // CAS (compare-and-swap) atas baris profil: aktivasi callback,
      // polling status, dan sync dashboard bersamaan sebelumnya saling
      // menimpa seluruh JSON profil (perpanjangan hilang / data user
      // kembali lama). Baca -> hitung -> tulis hanya bila data belum
      // berubah; kalah race = baca ulang dan hitung dari data terbaru.
      for (let casAttempt = 0; casAttempt < 5; casAttempt++) {
      const userRes = await pool.query('SELECT data FROM app_state WHERE id = $1', [userKey]);
      const rowExists = userRes.rows.length > 0;
      let userData: any = rowExists ? userRes.rows[0].data : {};
      if (typeof userData === 'string') {
        try { userData = JSON.parse(userData); } catch { userData = {}; }
      }
      if (!userData || typeof userData !== 'object') userData = {};
      const beforeJson = JSON.stringify(userData);

      // Idempotensi per invoice: daftar invoice yang sudah pernah
      // diaktivasi disimpan di profil. Cek invoiceId terakhir saja
      // tidak cukup — polling/callback-ulangan invoice LAMA sesudah
      // perpanjangan invoice baru akan memperpanjang masa aktif lagi
      // (dobel untung). Invoice terakhir lama ikut dianggap teraktivasi
      // agar data sebelum daftar ini ada tetap aman.
      const activatedIds: string[] = Array.isArray(userData.activatedInvoiceIds)
        ? userData.activatedInvoiceIds.filter((x: any) => typeof x === 'string')
        : [];
      if (userData?.subscription?.invoiceId && !activatedIds.includes(userData.subscription.invoiceId)) {
        activatedIds.push(userData.subscription.invoiceId);
      }
      if (activatedIds.includes(tx.merchantOrderId)) {
        return { hadPreviousSubscription: false, expiresAt: userData?.subscription?.expiresAt, alreadyActivated: true };
      }

      const hadPreviousSubscription = Boolean(userData?.subscription?.planId);
      // Legacy epoch expiry (number/numeric string) read as 1970 by
      // new Date(): a renewal then reset expiry to now+duration and
      // silently ate the remaining paid days instead of stacking.
      // Status/plan spelling is normalised the same way as prorate:
      // a revoked ("cancelled") row with a future expiry must not
      // resurrect its remaining days by stacking on top of it.
      const prevSub: any = userData?.subscription || {};
      const prevExpiryRaw = prevSub.expiresAt;
      const prevExpiryMs = typeof prevExpiryRaw === 'number' && Number.isFinite(prevExpiryRaw)
        ? (prevExpiryRaw > 1e12 ? prevExpiryRaw : prevExpiryRaw * 1000)
        : /^\d{10,13}$/.test(String(prevExpiryRaw || '').trim())
          ? (String(prevExpiryRaw).trim().length === 10 ? Number(prevExpiryRaw) * 1000 : Number(prevExpiryRaw))
          : new Date(prevExpiryRaw).getTime();
      const existingExpiry = Number.isFinite(prevExpiryMs) ? new Date(prevExpiryMs) : null;
      const prevPlanId = String(prevSub.planId || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
      const prevStatus = String(prevSub.status || '').trim().toLowerCase();
      const isExistingPaidActive = Boolean(
        existingExpiry &&
        existingExpiry.getTime() > now.getTime() &&
        prevPlanId &&
        prevPlanId !== 'free_trial' &&
        (prevStatus === '' || prevStatus === 'active')
      );
      // Bila ada diskon prorata, sisa hari lama sudah ditukar jadi
      // potongan harga: masa aktif baru mulai dari sekarang, bukan
      // ditambah di atas sisa lama (dobel untung).
      const hadProrateDiscount = Number((tx as any).prorateDiscountSnapshot || 0) > 0;
      const baseDate = isExistingPaidActive && existingExpiry && !hadProrateDiscount ? existingExpiry : now;
      const expiresAt = new Date(baseDate.getTime() + durationDays * 24 * 60 * 60 * 1000).toISOString();

      userData.activatedInvoiceIds = [...activatedIds, tx.merchantOrderId].slice(-1000); // cap besar: replay invoice sangat lama tetap ditolak
      userData.email = userData.email || tx.email;
      userData.name = userData.name || tx.customerName || 'Portal Uang Member';
      // A free coupon stacked on a still-active paid subscription used
      // to overwrite price with Rp0: the paid prorate basis vanished
      // even though the buyer later surrenders the whole stacked
      // expiry on upgrade. Keep the paid basis (price + its duration
      // snapshot) in that case; a free coupon on an expired/trial row
      // still records Rp0. Credit stays capped at that paid price.
      const prevPaidPrice = strictInt(prevSub.price);
      const keepPaidBasis = source === 'free_coupon' && isExistingPaidActive && !hadProrateDiscount
        && Number.isFinite(prevPaidPrice) && prevPaidPrice > 0;
      userData.subscription = {
        planId: txPlanId,
        planName: tx.planName || pricingPlanName || 'Paket Langganan',
        price: keepPaidBasis ? prevPaidPrice : tx.amount,
        durationDays: keepPaidBasis
          ? Math.max(durationDays, Math.min(36500, Math.max(0, strictInt(prevSub.durationDays) || 0)))
          : durationDays,
        planDurationDays,
        ...(bonusDays > 0 ? { bonusDays, couponCode: tx.couponCode || undefined } : {}),
        startDate: now.toISOString(),
        expiresAt,
        status: 'active',
        paymentMethod: cleanPaymentName(tx.paymentMethodName),
        invoiceId: tx.merchantOrderId,
        source,
      };

      const casRes = rowExists
        ? await pool.query(
            `UPDATE app_state SET data = $2::jsonb, updated_at = NOW()
             WHERE id = $1 AND data = $3::jsonb RETURNING id`,
            [userKey, JSON.stringify(userData), beforeJson]
          )
        : await pool.query(
            `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2::jsonb, NOW())
             ON CONFLICT (id) DO NOTHING RETURNING id`,
            [userKey, JSON.stringify(userData)]
          );
      if (!casRes.rows?.length) continue; // kalah race: hitung ulang dari data terbaru
      console.log(`[AUTO-ACTIVATION] Subscription automatically activated for ${userKey} (${tx.planName})`);
      return { hadPreviousSubscription, expiresAt, customerName: userData.name, alreadyActivated: false };
      }
      console.error('[AUTO-ACTIVATION] CAS profil kalah race 5x untuk', tx.merchantOrderId);
      return null;
    } catch (actErr) {
      console.error('Error activating user in DB:', actErr);
      return null;
    }
  };

  const formatNormalizedDuitkuTx = (tx: DuitkuTransaction): DuitkuTransaction => {
    const resolvedType = tx.paymentType || resolveDuitkuChannel(tx.paymentMethod, tx.paymentMethodName).type;
    const resolvedExpiresAt = resolveTransactionExpiryISO({ ...tx, paymentType: resolvedType });
    const resolvedPaymentCode = tx.paymentCode || (resolvedType === 'retail' ? tx.vaNumber : undefined);
    return {
      ...tx,
      paymentType: resolvedType,
      expiresAt: resolvedExpiresAt,
      paymentCode: resolvedPaymentCode,
    };
  };

  const syncTransactionWithDuitkuAndExpiry = async (tx: DuitkuTransaction): Promise<DuitkuTransaction> => {
    const normalized = formatNormalizedDuitkuTx(tx);
    if (normalized.status === 'SUCCESS') {
      // Pemulihan: callback bisa sudah menandai SUCCESS tetapi aktivasi/
      // finalisasi/komisi gagal sesudahnya; dulu jalur ini langsung
      // return sehingga user lunas tidak pernah aktif. Ketiganya
      // idempoten (aktivasi cek invoiceId, komisi outbox per order).
      const recovered = await activateDuitkuSubscriptionInDb(
        normalized,
        normalized.paymentMethod === 'COUPON' ? 'free_coupon' : 'duitku_status'
      ).catch(() => null);
      // Callback sempat menandai SUCCESS lalu mati sebelum aktivasi+
      // email: pemulihan ini yang mengaktifkan, jadi email invoice
      // dikirim di sini. Polling biasa sesudah aktivasi normal
      // (alreadyActivated) tidak mengirim ulang.
      if (!recovered) {
        // Lunas tetapi aktivasi pemulihan gagal: jangan diam. Polling
        // berikutnya mencoba lagi; check-status menandai activationPending
        // agar klien tidak menganggap paket sudah aktif.
        console.error('[Payment Status] aktivasi pemulihan gagal untuk order lunas', normalized.merchantOrderId);
        (normalized as any).activationPending = true;
      }
      if (recovered && !recovered.alreadyActivated && normalized.email) {
        sendInvoiceEmail(normalized.email, normalized, pool).catch(() => {});
      }
      await finalizeCheckoutReservation(pool, normalized.merchantOrderId, normalized).catch(() => {});
      await recordAffiliateCommission(pool, normalized).catch(() => {});
      return normalized;
    }
    if (normalized.status !== 'PENDING') {
      return normalized;
    }

    // 1. Check live Duitku transactionStatus first (if credentials exist)
    try {
      const config = await getDuitkuConfig(pool);
      if (config.merchantCode && config.apiKey) {
        const signature = generateDuitkuStatusSignature(config.merchantCode, normalized.merchantOrderId, config.apiKey);
        const baseUrl = config.env === 'production'
          ? 'https://passport.duitku.com/webapi/api/merchant'
          : 'https://sandbox.duitku.com/webapi/api/merchant';

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const statusRes = await fetch(`${baseUrl}/transactionStatus`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            merchantCode: config.merchantCode,
            merchantOrderId: normalized.merchantOrderId,
            signature,
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (statusRes.ok) {
          const statusData: any = await statusRes.json().catch(() => ({}));
          const gatewayAmount = Number(statusData.amount);
          const amountMismatch = Number.isFinite(gatewayAmount) && gatewayAmount > 0
            && Math.round(gatewayAmount) !== Math.round(Number(normalized.amount));
          if (['00','0','SUCCESS','PAID'].includes(String(statusData.statusCode ?? '').trim().toUpperCase()) && amountMismatch) {
            console.error('[Payment Status] amount mismatch, SUCCESS ditolak', normalized.merchantOrderId);
          } else if (['00','0','SUCCESS','PAID'].includes(String(statusData.statusCode ?? '').trim().toUpperCase())) {
            const transition = await transitionTransactionStatus(pool, normalized.merchantOrderId, 'SUCCESS');
            if (!transition) return normalized; // DB tidak mengenal order: jangan fabrikasi SUCCESS lokal
            Object.assign(normalized, transition.tx);
            const actResult = await activateDuitkuSubscriptionInDb(normalized, 'duitku_status');
            if (!actResult) {
              // Lunas ditemukan polling tetapi aktivasi gagal: tandai
              // seperti jalur pemulihan SUCCESS agar check-status tidak
              // mengklaim paket aktif; polling berikutnya memulihkan.
              console.error('[Payment Status] aktivasi polling gagal untuk order lunas', normalized.merchantOrderId);
              (normalized as any).activationPending = true;
            }
            // Polling yang menemukan lunas (callback tidak datang) wajib
            // finalisasi reservasi + komisi juga, bukan hanya callback.
            await finalizeCheckoutReservation(pool, normalized.merchantOrderId, normalized).catch(() => {});
            await recordAffiliateCommission(pool, normalized).catch(() => {});
            if (transition.changed && normalized.email) {
              sendInvoiceEmail(normalized.email, normalized, pool).catch(() => {});
              if (actResult?.hadPreviousSubscription) {
                sendNotificationEmail('renewal', normalized.email, {
                  name: normalized.customerName || actResult.customerName,
                  planName: normalized.planName,
                  amount: normalized.amount,
                  expiresAt: actResult.expiresAt,
                  invoiceId: normalized.merchantOrderId,
                }, pool).catch(() => {});
              }
            }
            return normalized;
          } else if (['02','2','EXPIRED','FAILED'].includes(String(statusData.statusCode ?? '').trim().toUpperCase())) {
            const transition = await transitionTransactionStatus(pool, normalized.merchantOrderId, 'EXPIRED');
            if (!transition) return normalized;
            Object.assign(normalized, transition.tx);
            if (transition.changed) {
              // Sama seperti callback FAILED: lepas reservasi + batalkan
              // komisi/outbox. Dulu hanya check-status yang melepas,
              // jalur findAndSyncActivePending mengunci stok sampai yatim.
              await releaseCheckoutReservation(pool, normalized.merchantOrderId).catch(() => {});
              await cancelAffiliateCommission(pool, normalized.merchantOrderId, 'payment_failed').catch(() => {});
            }
            if (transition.changed && normalized.email) {
              sendPaymentStatusEmail(normalized.email, normalized, 'EXPIRED', pool).catch(() => {});
            }
            return normalized;
          }
        }
      }
    } catch {
      // Fall through to local expiry validation
    }

    // 2. If still PENDING locally and expiry timestamp has passed, automatically expire it
    if (normalized.status === 'PENDING' && isTransactionExpired(normalized)) {
      const transition = await transitionTransactionStatus(pool, normalized.merchantOrderId, 'EXPIRED');
      if (transition) Object.assign(normalized, transition.tx);
      if (transition?.changed) {
        await releaseCheckoutReservation(pool, normalized.merchantOrderId).catch(() => {});
        await cancelAffiliateCommission(pool, normalized.merchantOrderId, 'payment_failed').catch(() => {});
      }
      if (transition?.changed && normalized.email) {
        sendPaymentStatusEmail(normalized.email, normalized, 'EXPIRED', pool).catch(() => {});
      }
    }

    return normalized;
  };

  const findAndSyncActivePendingForUser = async (emailOrUserId?: string): Promise<DuitkuTransaction | null> => {
    const cleanId = String(emailOrUserId || '').trim().toLowerCase();
    if (!cleanId) return null;

    const txList = await getAllTransactions(pool);
    const pendingCandidates = txList
      .filter(
        (t) =>
          t.status === 'PENDING' &&
          !t.isCompensation &&
          (String(t.email || '').trim().toLowerCase() === cleanId ||
            String(t.userId || '').trim().toLowerCase() === cleanId)
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    for (const candidate of pendingCandidates) {
      const synced = await syncTransactionWithDuitkuAndExpiry(candidate);
      if (synced.status === 'PENDING') {
        return synced;
      }
    }

    return null;
  };

  const maskEmailForLog = (value?: string) => {
    const email = String(value || '').trim().toLowerCase();
    const at = email.indexOf('@');
    if (at < 1) return '[email]';
    return `${email[0]}***@${email.slice(at + 1)}`;
  };
  // Respons invoice ke pemilik: jangan bocorkan respons mentah gateway,
  // nomor ponsel, kode afiliasi, atau snapshot harga internal.
  const publicInvoice = (tx: any) => {
    if (!tx) return null;
    const { duitkuResponse, phoneNumber, affiliateCode, planPriceSnapshot, couponDiscountSnapshot, prorateDiscountSnapshot, ...safe } = tx;
    return safe;
  };

  // Get User's Active Non-Expired Pending Invoice (blocks new orders until paid or expired)
  app.get('/api/payment/duitku/active-pending', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    try {
      const email = normalizeEmail(String(req.query.email || req.query.userId || ''));
      if (!isValidEmail(email)) {
        return res.status(401).json({ success: false, code: 'user_auth_required', error: 'Masuk lagi untuk memeriksa tagihan aktif.' });
      }
      const access = await checkUserAccess(pool, req, email);
      if (!access.ok) return res.status(access.status).json({ success: false, code: access.code, error: access.error });
      const pending = await findAndSyncActivePendingForUser(email);
      return res.json({
        success: true,
        hasPending: Boolean(pending),
        pendingInvoice: publicInvoice(pending),
      });
    } catch (err: any) {
      console.error('Error checking active pending invoice:', err);
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // 2. Create Invoice / Inquiry via Duitku
  app.post('/api/payment/duitku/create-invoice', async (req, res) => {
    let reservedOrderId = '';
    let invoiceSaved = false;
    let creationLock: { email: string; merchantOrderId: string } | null = null;
    const releaseCreationLock = async () => {
      if (!creationLock) return;
      const lock = creationLock;
      creationLock = null;
      await releaseCheckoutCreationLock(pool, lock.email, lock.merchantOrderId).catch(() => {});
    };
    try {
      const {
        planId,
        planName,
        amount,
        paymentMethod,
        paymentMethodName,
        email,
        customerName,
        phoneNumber,
        userId
      } = req.body;

      if (!planId || !amount || !paymentMethod || !email) {
        return res.status(400).json({ success: false, error: 'Parameter pembayaran tidak lengkap.' });
      }
      // Auth invoice konsisten dengan quote, dicek paling awal sebelum
      // validasi OVO/konfigurasi/gateway: token user wajib cocok email,
      // gagal -> 401 code user_auth_required. Akun legacy tanpa
      // kredensial server harus masuk/claim dulu, bukan lolos sebagian
      // metode lalu gagal "sesi berakhir" di metode lain (audit
      // 2026-12-22). Gerbang akhir tetap di sini; quote tidak dilonggarkan
      // (quote membaca prorata/kupon atas nama email, jadi token wajib).
      const cleanEmail = normalizeEmail(email);
      if (!isValidEmail(cleanEmail)) {
        return res.status(400).json({ success: false, error: 'Email yang valid wajib diisi.' });
      }
      const invoiceAccess = await checkUserAccess(pool, req, cleanEmail);
      if (!invoiceAccess.ok) {
        return res.status(invoiceAccess.status).json({ success: false, code: invoiceAccess.code, error: invoiceAccess.error });
      }

      const isOvoPayment = ['OV', 'OL'].includes(String(paymentMethod).trim().toUpperCase())
        || /\bOVO\b/i.test(String(paymentMethodName || ''));
      const validatedPhone = validateIndonesianMobilePhone(phoneNumber);
      if ((isOvoPayment && !validatedPhone) || (String(phoneNumber || '').trim() && !validatedPhone)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_PHONE_NUMBER',
          error: isOvoPayment
            ? 'Masukkan nomor ponsel Indonesia yang terdaftar di akun OVO milikmu. Nomor contoh atau dummy tidak dapat digunakan.'
            : 'Nomor ponsel harus berupa nomor ponsel Indonesia yang valid. Nomor contoh atau dummy tidak dapat digunakan.',
        });
      }
      const safePhone = validatedPhone || '';

      const config = await getDuitkuConfig(pool);
      if (!config.merchantCode || !config.apiKey) {
        return res.status(503).json({
          success: false,
          error: 'Pembayaran aman Portal Uang belum aktif. Silakan coba lagi nanti.',
        });
      }

      if (config.env === 'sandbox' && config.sandboxWhitelist && config.sandboxWhitelist.length > 0) {
        const userEmail = email.toLowerCase().trim();
        if (!config.sandboxWhitelist.includes(userEmail)) {
          return res.status(403).json({ 
            success: false, 
            error: 'Sistem pembayaran sedang dalam mode uji coba internal. Akun emailmu belum diizinkan mencoba transaksi ini.' 
          });
        }
      }

      // Harga, kupon, dan prorata otoritatif dari server/Supabase.
      // Kupon hardcoded tidak ada; kupon tidak valid ditolak, bukan
      // diabaikan. Nominal klien wajib sama persis dengan quote server
      // (prorata dihitung server dari langganan aktif, bukan rentang
      // nominal yang boleh dipilih klien).
      const quote: any = await computeCheckoutQuote({
        planId: String(planId),
        couponCode: (req.body as any)?.voucherCode,
        email: cleanEmail,
        renew: Boolean((req.body as any)?.renew),
      });
      if (!quote.ok) return res.status(quote.status || 400).json({ success: false, code: quote.code, error: quote.error });
      const expectedAmount = quote.total;
      const paymentAmount = Math.round(Number(amount));
      if (!Number.isFinite(paymentAmount) || expectedAmount <= 0 || paymentAmount !== expectedAmount) {
        return res.status(400).json({
          success: false, code: 'amount_mismatch', expectedAmount,
          error: 'Nominal pembayaran tidak sesuai harga paket di server. Muat ulang halaman pembayaran.',
        });
      }

      // Enforce single active pending invoice per user: user cannot create a new order until previous pending order is paid or expired
      const existingPending = await findAndSyncActivePendingForUser(email || userId);
      if (existingPending) {
        return res.status(409).json({
          success: false,
          code: 'PENDING_INVOICE_EXISTS',
          pendingInvoice: publicInvoice(existingPending),
          error: `Kamu masih memiliki tagihan aktif yang belum dibayar (${existingPending.merchantOrderId} • ${existingPending.paymentMethodName}). Selesaikan pembayaran tersebut atau tunggu hingga masa berlakunya berakhir sebelum membuat tagihan baru.`,
        });
      }

      // Resolve + verify the channel BEFORE reserving stock: an inactive
      // method must never lock plan quota/coupon stock behind it.
      let channelInfo = resolveDuitkuChannel(paymentMethod, paymentMethodName);
      const channelCode = channelInfo.code;
      const liveMethodsCheck = await fetchLiveActiveDuitkuMethods(config, paymentAmount, 5000);
      if (liveMethodsCheck.ok) {
        const activeMatch = liveMethodsCheck.methods.find(
          (m) => String(m.paymentMethod || '').trim().toUpperCase() === channelCode
        );
        if (!activeMatch) {
          return res.status(400).json({
            success: false,
            refreshMethods: true,
            error: `Metode pembayaran ${channelInfo.name} (${channelCode}) sedang tidak aktif atau mengalami gangguan. Silakan pilih metode pembayaran lain yang tersedia.`,
          });
        }
        if (activeMatch.paymentName && !paymentMethodName) {
          channelInfo = { ...channelInfo, name: activeMatch.paymentName };
        }
      }
      // Expiry lokal dan gateway wajib sama untuk semua kanal
      // (VA/Retail 24 jam, lainnya 60 menit), termasuk e-wallet/CC.
      const expiryMinutes = (channelInfo.type === 'va' || channelInfo.type === 'retail') ? 1440 : 60;

      const now = new Date();
      const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
      // 6 random digits alone collide by birthday bound (~1000 orders/day)
      // and saveTransaction overwrites by merchantOrderId, silently
      // replacing another buyer's invoice. Crypto suffix keeps the
      // readable INV-date-number shape with a collision-proof tail.
      const randomPart = Math.floor(100000 + Math.random() * 900000);
      const merchantOrderId = `INV-${datePart}-${randomPart}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      const lockClaimed = await claimCheckoutCreationLock(pool, cleanEmail, merchantOrderId);
      if (!lockClaimed) {
        return res.status(409).json({
          success: false,
          code: 'PENDING_INVOICE_EXISTS',
          error: 'Tagihanmu sedang dibuat. Tunggu sebentar lalu muat ulang halaman pembayaran.',
        });
      }
      creationLock = { email: cleanEmail, merchantOrderId };

      // Reservation lives as long as its invoice + 30m callback grace, so
      // an abandoned 60-minute e-wallet invoice frees stock in ~90 minutes
      // instead of locking quota/coupon for a flat 25 hours.
      const reservation: any = await reserveCheckout(pool, {
        planId, couponCode: (req.body as any)?.voucherCode, email: cleanEmail, merchantOrderId,
        expiresAt: new Date(now.getTime() + (expiryMinutes + 30) * 60 * 1000).toISOString(),
      });
      if (!reservation.ok) {
        await releaseCreationLock();
        return res.status(reservation.status || 409).json({ success: false, code: reservation.code, error: reservation.error });
      }
      // The quote above and this reservation are separate reads (pending
      // check + live channel fetch sit between them): an admin price/
      // discount/duration edit in between must not issue an invoice at
      // the stale snapshot while consuming current stock. The locked
      // reservation re-quote is authoritative; any drift releases the
      // hold and asks the buyer to reload instead of silently charging
      // the old (or overcharging the new) amount.
      if (reservation.plan?.id !== quote.plan.id || reservation.price !== quote.price
        || reservation.discount !== quote.discount || (reservation.bonusDays || 0) !== (quote.bonusDays || 0)
        || reservation.plan?.durationDays !== quote.plan.durationDays
        || (reservation.coupon?.code || '') !== (quote.coupon?.code || '')) {
        await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
        await releaseCreationLock();
        return res.status(409).json({
          success: false, code: 'amount_mismatch',
          error: 'Harga atau kupon baru saja berubah. Muat ulang halaman pembayaran, lalu coba lagi.',
        });
      }
      // Prorate is subscription state, not pricing-row state, so the
      // reservation re-quote above cannot see it drift: the old plan may
      // have expired/been renewed/replaced during the pending + live
      // channel checks. Recompute it against the locked reservation
      // snapshot and release the hold on any change, instead of issuing
      // an invoice whose prorate snapshot no longer matches reality
      // (activation would then also drop the remaining days it paid for).
      const prorateNow = await computeProrateDiscount(
        (await loadPricing(pool)).plans, reservation, cleanEmail, Boolean((req.body as any)?.renew));
      if (prorateNow !== quote.prorateDiscount) {
        await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
        return res.status(409).json({
          success: false, code: 'amount_mismatch',
          error: 'Sisa langgananmu baru saja berubah. Muat ulang halaman pembayaran, lalu coba lagi.',
        });
      }
      reservedOrderId = merchantOrderId;

      // Compute MD5 signature for Duitku Inquiry: MD5(merchantCode + merchantOrderId + paymentAmount + apiKey)
      const signature = generateDuitkuInquirySignature(
        config.merchantCode,
        merchantOrderId,
        paymentAmount,
        config.apiKey
      );

      const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
      const proto = forwardedProto || req.protocol || 'https';
      const appUrl = (process.env.APP_URL || `${proto}://${req.get('host')}`).replace(/\/+$/, '');
      const callbackUrl = `${appUrl}/api/payment/duitku/callback`;
      const returnUrl = `${appUrl}/checkout?payment=success&orderId=${merchantOrderId}`;

      const emailCfg = await getEmailConfig(pool);
      const merchantBillingEmail = extractSenderEmailAddress(emailCfg);
      const cleanFullName = String(customerName || 'Portal Uang Member').replace(/[^a-zA-Z0-9 ._-]/g, '').trim() || 'Portal Uang Member';
      const nameParts = cleanFullName.split(/\s+/).filter(Boolean);
      const firstName = (nameParts[0] || 'Portal').slice(0, 50);
      const lastName = (nameParts.slice(1).join(' ') || 'Member').slice(0, 50);
      const safeVaName = cleanFullName.slice(0, 20) || 'Portal Uang Member';
      const safeProductDetails = `Langganan Portal Uang - ${String(planName || planId)}`.replace(/[^\x20-\x7E]/g, '').slice(0, 100);

      // IMPORTANT: Never pass the customer's email to Duitku v2/inquiry so Duitku NEVER sends checkout/invoice/status emails directly to the customer.
      // All checkout, invoice PDF, and payment status emails are sent by our own email gateway using the user's configured email sender.
      const inquiryPayload: Record<string, any> = {
        merchantCode: config.merchantCode,
        paymentAmount: paymentAmount,
        paymentMethod: channelCode,
        merchantOrderId: merchantOrderId,
        productDetails: safeProductDetails,
        email: merchantBillingEmail,
        ...(safePhone ? { phoneNumber: safePhone } : {}),
        additionalParam: JSON.stringify({ planId, userId: userId || '', planName }).slice(0, 255),
        merchantUserInfo: merchantBillingEmail,
        customerVaName: safeVaName,
        itemDetails: [
          {
            name: safeProductDetails,
            price: paymentAmount,
            quantity: 1,
          }
        ],
        customerDetail: {
          firstName,
          lastName,
          email: merchantBillingEmail,
          ...(safePhone ? { phoneNumber: safePhone } : {}),
        },
        callbackUrl: callbackUrl,
        returnUrl: returnUrl,
        signature: signature,
      };
      inquiryPayload.expiryPeriod = expiryMinutes;

      let duitkuResponseData: any = null;
      const baseUrl = config.env === 'production' 
        ? 'https://passport.duitku.com/webapi/api/merchant' 
        : 'https://sandbox.duitku.com/webapi/api/merchant';

      // Attempt live call to Duitku API
      try {
        const fetch = globalThis.fetch;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        const apiRes = await fetch(`${baseUrl}/v2/inquiry`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(inquiryPayload),
          signal: controller.signal
        });
        clearTimeout(timer);
        
        if (apiRes.ok) {
          const parsedBody: any = await apiRes.json().catch(() => ({}));
          if (parsedBody?.statusCode && parsedBody.statusCode !== '00') {
            await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
            reservedOrderId = '';
            await releaseCreationLock();
            const errMsg = cleanPaymentName(parsedBody?.Message || parsedBody?.statusMessage || 'Pembayaran ditolak penyedia.');
            if (config.env === 'production') {
              recordIntegrationError(pool, {
                integration: 'duitku',
                action: 'POST /api/payment/duitku/create-invoice',
                message: `Duitku Production API statusCode ${parsedBody.statusCode}: ${errMsg}`,
                details: `Order: ${merchantOrderId} | Channel: ${channelCode} | Email: ${maskEmailForLog(email)}`,
                severity: 'critical',
              }).catch(() => {});
            }
            // Nama gateway/pesan mentah tidak tampil ke user; detail di log internal.
            return res.status(503).json({
              success: false,
              refreshMethods: true,
              error: 'Metode pembayaran ini sedang gangguan. Pilih metode lain atau coba lagi sebentar.',
            });
          }
          duitkuResponseData = parsedBody;
          markIntegrationRecovered(pool, 'duitku').catch(() => {});
        } else {
          const errText = await apiRes.text().catch(() => apiRes.statusText);
          let parsedErr: any = {};
          try { parsedErr = JSON.parse(errText); } catch {}
          const errMsg = parsedErr?.Message || parsedErr?.statusMessage || errText || apiRes.statusText;
          await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
            reservedOrderId = '';
            await releaseCreationLock();
          if (config.env === 'production') {
            recordIntegrationError(pool, {
              integration: 'duitku',
              action: 'POST /api/payment/duitku/create-invoice',
              message: `Duitku Production API HTTP ${apiRes.status}: ${errMsg}`,
              details: `Order: ${merchantOrderId} | Channel: ${channelCode} | Email: ${maskEmailForLog(email)}`,
              severity: 'critical',
            }).catch(() => {});
          }
          return res.status(503).json({
            success: false,
            refreshMethods: true,
            error: 'Metode pembayaran ini sedang gangguan. Pilih metode lain atau coba lagi sebentar.',
          });
        }
      } catch (callErr: any) {
        console.warn('Direct Duitku API call failed:', callErr);
        if (config.env === 'production') {
          recordIntegrationError(pool, {
            integration: 'duitku',
            action: 'POST /api/payment/duitku/create-invoice',
            message: callErr?.message || 'Duitku Production API tidak dapat dijangkau',
            details: `Order: ${merchantOrderId} | Email: ${maskEmailForLog(email)}`,
            stack: callErr?.stack,
            severity: 'critical',
          }).catch(() => {});
          await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
            reservedOrderId = '';
            await releaseCreationLock();
          return res.status(503).json({
            success: false,
            refreshMethods: true,
            error: 'Metode pembayaran ini sedang gangguan. Pilih metode lain atau coba lagi sebentar.',
          });
        }
      }

      const reference = duitkuResponseData?.reference || `DTK${datePart}${randomPart}`;
      const rawPaymentCode = duitkuResponseData?.paymentCode ? String(duitkuResponseData.paymentCode).trim() : undefined;
      const rawVaNumber = duitkuResponseData?.vaNumber ? String(duitkuResponseData.vaNumber).trim() : undefined;
      let paymentCode: string | undefined = channelInfo.type === 'retail' ? (rawPaymentCode || rawVaNumber) : rawPaymentCode;
      let vaNumber: string | undefined = rawVaNumber;
      let qrString = channelInfo.type === 'qris' ? (duitkuResponseData?.qrString || undefined) : undefined;
      if (channelInfo.type === 'retail' && !paymentCode && vaNumber) paymentCode = vaNumber;
      const paymentUrl = duitkuResponseData?.paymentUrl || undefined;
      const gatewayReturnedAmount = Number(duitkuResponseData?.amount);
      if (duitkuResponseData?.amount != null && (!Number.isFinite(gatewayReturnedAmount) || Math.round(gatewayReturnedAmount) !== paymentAmount)) {
        await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
            reservedOrderId = '';
            await releaseCreationLock();
        return res.status(503).json({
          success: false, code: 'gateway_amount_mismatch', refreshMethods: true,
          error: 'Metode pembayaran ini sedang gangguan. Tagihan tidak dibuat, pilih metode lain atau coba lagi sebentar.',
        });
      }
      const payableAmount = paymentAmount;
      const expiresAt = new Date(now.getTime() + expiryMinutes * 60 * 1000).toISOString();

      // Fail-closed: never invent VA/QRIS/retail codes when Duitku is unreachable.
      if (!duitkuResponseData) {
        await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
            reservedOrderId = '';
            await releaseCreationLock();
        return res.status(503).json({
          success: false, refreshMethods: true,
          error: 'Metode pembayaran ini sedang gangguan. Tagihan tidak dibuat, pilih metode lain atau coba lagi sebentar.',
        });
      }

      // Invoice kosong tidak boleh tersimpan: tagihan pending tanpa kode/
      // QR/tautan hanya mengunci user dari membuat tagihan baru.
      const hasPayableInstruction = Boolean(
        vaNumber || paymentCode || qrString || paymentUrl ||
        (channelInfo.type === 'ewallet' && duitkuResponseData?.reference)
      );
      if (!duitkuResponseData?.reference || !hasPayableInstruction) {
        await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
            reservedOrderId = '';
            await releaseCreationLock();
        return res.status(503).json({
          success: false, code: 'empty_invoice', refreshMethods: true,
          error: 'Metode pembayaran ini sedang gangguan. Tagihan tidak dibuat, pilih metode lain atau coba lagi sebentar.',
        });
      }

      const tx: DuitkuTransaction = {
        merchantOrderId,
        reference,
        planId: quote.plan.id,
        planName: quote.plan.name || planName || 'Paket Langganan',
        planDurationDays: quote.plan.durationDays,
        amount: payableAmount,
        paymentMethod: channelCode,
        paymentMethodName: channelInfo.name,
        paymentType: channelInfo.type,
        expiresAt,
        email: cleanEmail,
        userId: cleanEmail,
        customerName: cleanFullName,
        phoneNumber: safePhone || undefined,
        status: 'PENDING',
        vaNumber,
        paymentCode,
        qrString,
        paymentUrl,
        createdAt: now.toISOString(),
        duitkuResponse: duitkuResponseData,
        env: config.env,
        affiliateCode: String((req.body as any)?.affiliateCode || '').trim().toUpperCase() || undefined,
        couponCode: reservation.coupon?.code || undefined,
        planPriceSnapshot: quote.price,
        couponDiscountSnapshot: quote.discount,
        prorateDiscountSnapshot: quote.prorateDiscount,
        bonusDays: quote.bonusDays || undefined
      };

      await saveTransaction(pool, tx);
      reservedOrderId = '';
      await releaseCreationLock();
      invoiceSaved = true;

      // Send Checkout / Pending Invoice email from our own email gateway (never Duitku)
      if (tx.email) {
        sendCheckoutInvoiceEmail(tx.email, tx, pool).catch((err) => {
          console.error(`[Email Service] Async checkout invoice email failed for ${tx.email ? maskEmailForLog(tx.email) : '[email]'}:`, err);
        });
      }

      res.json({
        success: true,
        merchantOrderId,
        reference,
        amount: payableAmount,
        paymentMethod: channelCode,
        paymentMethodName: channelInfo.name,
        paymentType: channelInfo.type,
        vaNumber,
        paymentCode,
        qrString,
        paymentUrl,
        statusCode: duitkuResponseData?.statusCode || '00',
        statusMessage: duitkuResponseData?.statusMessage || 'INVOICE_CREATED',
        expiresAt
      });
    } catch (err: any) {
      console.error('Error creating Duitku invoice:', err);
      // Any failure after reserving but before the invoice is stored must
      // free the quota/coupon hold instead of locking it to expiry.
      if (reservedOrderId && !invoiceSaved)
        await releaseCheckoutReservation(pool, reservedOrderId).catch(() => {});
      await releaseCreationLock();
      if (!res.headersSent) res.status(500).json({ success: false, error: 'Gagal membuat tagihan pembayaran.' });
    }
  });

  // 3. Duitku Webhook / Callback Handler (POST /api/payment/duitku/callback & /webhook/duitku)
  const handleDuitkuWebhook = async (req: express.Request, res: express.Response) => {
    try {
      const payload = req.body || {};
      const {
        merchantCode,
        amount,
        merchantOrderId,
        signature,
        resultCode,
      } = payload;

      console.log('[Payment Webhook] received', {
        merchantOrderId: String(merchantOrderId || ''),
        resultCode: String(resultCode || ''),
        amount: Number(amount) || 0,
      });

      if (!merchantOrderId || !amount) {
        return res.status(400).json({ success: false, error: 'Missing required webhook fields' });
      }

      const config = await getDuitkuConfig(pool);
      if (!config.merchantCode || !config.apiKey) {
        return res.status(503).json({ success: false, error: 'Payment gateway not configured' });
      }

      if (merchantCode && String(merchantCode).trim() !== config.merchantCode) {
        console.error('Security Alert: Duitku Webhook merchantCode mismatch!');
        return res.status(400).json({ success: false, error: 'Invalid merchantCode' });
      }

      // Verify Signature: MD5(merchantCode + amount + merchantOrderId + apiKey)
      const isValid = verifyDuitkuCallbackSignature(
        config.merchantCode,
        amount,
        merchantOrderId,
        signature,
        config.apiKey
      );

      // Signature MUST match in BOTH environments to ensure valid incoming webhook
      if (!isValid) {
        console.error('Security Alert: Duitku Webhook signature mismatch!');
        return res.status(400).json({ success: false, error: 'Invalid MD5 signature' });
      }

      {
        const knownList = await getAllTransactions(pool);
        const knownTx = knownList.find((t) => t.merchantOrderId === merchantOrderId);
        if (!knownTx) {
          return res.status(404).json({ success: false, error: 'Unknown merchantOrderId' });
        }
        if (Math.round(Number(amount)) !== Math.round(Number(knownTx.amount))) {
          console.error('Security Alert: Duitku callback amount mismatch!');
          return res.status(400).json({ success: false, error: 'Amount mismatch' });
        }
      }

      // resultCode bisa datang numerik (0/1/2), huruf kecil, atau ber-spasi:
      // normalkan sebelum cabang, jangan sampai lunas jatuh ke unknown.
      const rcRaw = String(resultCode ?? '').trim().toUpperCase();
      const rc = /^\d$/.test(rcRaw) ? rcRaw.padStart(2, '0') : rcRaw;
      if (rc === '00' || rc === 'SUCCESS' || rc === 'PAID') {
        console.log(`[DUITKU SUCCESS] Order ${merchantOrderId} marked as LUNAS / PAID. Amount: ${amount}`);
        const transition = await transitionTransactionStatus(pool, merchantOrderId, 'SUCCESS');
        const updatedTx = transition?.tx || null;
        if (!updatedTx) {
          // Order dikenal tetapi transisi DB gagal: jangan balas 200,
          // gateway berhenti retry dan pembayaran tidak pernah aktif.
          console.error('[Payment Webhook] transisi SUCCESS gagal', merchantOrderId);
          return res.status(500).json({ success: false, error: 'Transition failed, retry callback' });
        }
        {

          const actResult = await activateDuitkuSubscriptionInDb(updatedTx, 'duitku_callback');
          // Email dikirim SEBELUM finalisasi/komisi: bila salah satunya
          // melempar, callback dibalas 500 dan gateway retry, tetapi
          // retry melihat alreadyActivated sehingga email yang ditaruh
          // sesudahnya tidak akan pernah terkirim.
          if (actResult && !actResult.alreadyActivated && updatedTx.email) {
            sendInvoiceEmail(updatedTx.email, updatedTx, pool).catch(err => {
              console.error(`[Email Service] Async invoice email sending failed for ${updatedTx.email ? maskEmailForLog(updatedTx.email) : '[email]'}:`, err);
            });
            if (actResult?.hadPreviousSubscription) {
              sendNotificationEmail('renewal', updatedTx.email, {
                name: updatedTx.customerName || actResult.customerName,
                planName: updatedTx.planName,
                amount: updatedTx.amount,
                expiresAt: actResult.expiresAt,
                invoiceId: updatedTx.merchantOrderId
              }, pool).catch(err => {
                console.error(`[Email Service] Async renewal email sending failed for ${updatedTx.email ? maskEmailForLog(updatedTx.email) : '[email]'}:`, err);
              });
            }
          }
          // Finalisasi + komisi idempoten: callback ulangan (retry
          // gateway) wajib memulihkan yang gagal di percobaan pertama,
          // bukan dilewati karena status sudah SUCCESS.
          await finalizeCheckoutReservation(pool, merchantOrderId, updatedTx)
            .catch((finErr) => console.error('[pricing] finalize on callback failed, will retry on next callback/poll:', finErr?.message || finErr));
          await recordAffiliateCommission(pool, updatedTx);
          if (!actResult && Number(updatedTx.amount) > 0) {
            // Lunas tetapi belum aktif: 500 agar gateway retry callback;
            // polling check-status juga memulihkan aktivasi.
            console.error('[Payment Webhook] aktivasi gagal untuk order lunas', merchantOrderId);
            return res.status(500).json({ success: false, error: 'Activation pending, retry callback' });
          }
        }

        return res.status(200).json({ success: true, status: 'OK', message: 'Payment successfully processed' });
      } else if (rc === '01' || rc === 'PENDING') {
        // Pending notification from Duitku - acknowledge without marking FAILED
        console.log(`[DUITKU PENDING] Order ${merchantOrderId} still pending (resultCode=01)`);
        return res.status(200).json({ success: true, status: 'PENDING_ACKNOWLEDGED' });
      } else if (!['02', 'FAILED', 'EXPIRED', 'CANCELED', 'CANCELLED', 'FAIL', 'ERROR'].includes(rc)) {
        // resultCode hilang/tidak dikenal BUKAN kegagalan pembayaran:
        // dulu jatuh ke cabang FAILED (invoice gagal, reservasi lepas,
        // komisi batal) hanya karena payload aneh. Tolak tanpa transisi;
        // status asli tetap bisa dipulihkan polling check-status.
        console.error('[Payment Webhook] resultCode tidak dikenal, tanpa transisi', merchantOrderId, String(resultCode || ''));
        return res.status(400).json({ success: false, error: 'Unknown resultCode' });
      } else {
        console.log(`[DUITKU FAILED] Order ${merchantOrderId} resulted in status: ${resultCode}`);
        const failStatus = ['02', 'EXPIRED'].includes(rc) ? 'EXPIRED' : 'FAILED';
        const transition = await transitionTransactionStatus(pool, merchantOrderId, failStatus);
        const failedTx = transition?.tx || null;
        if (!failedTx) {
          console.error('[Payment Webhook] transisi FAILED gagal', merchantOrderId);
          return res.status(500).json({ success: false, error: 'Transition failed, retry callback' });
        }
        // FAILED terlambat sesudah SUCCESS tidak boleh melepas reservasi,
        // membatalkan komisi, atau mengirim email gagal untuk invoice lunas.
        if (transition?.changed) {
          await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
          await cancelAffiliateCommission(pool, merchantOrderId, 'payment_failed');
        }
        if (failedTx && transition?.changed && failedTx.email) {
          sendPaymentStatusEmail(failedTx.email, failedTx, failStatus, pool).catch((err) => {
            console.error(`[Email Service] Async failed status email error for ${failedTx.email}:`, err);
          });
        }
        return res.status(200).json({ success: true, status: 'FAILED_ACKNOWLEDGED' });
      }
    } catch (err: any) {
      console.error('Duitku Webhook Processing Error:', err);
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  };

  app.post('/api/payment/duitku/callback', handleDuitkuWebhook);
  app.post('/webhook/duitku', handleDuitkuWebhook);

  // 4. Check Transaction Status (Auto-polled by Checkout Invoice Page)
  app.get('/api/payment/duitku/check-status/:merchantOrderId', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    try {
      const { merchantOrderId } = req.params;
      const txList = await getAllTransactions(pool);
      const tx = txList.find(t => t.merchantOrderId === merchantOrderId);

      if (!tx) {
        return res.status(404).json({ success: false, error: 'Transaksi tidak ditemukan' });
      }
      const ownerEmail = normalizeEmail(tx.email || tx.userId || '');
      if (!isValidEmail(ownerEmail)) {
        return res.status(404).json({ success: false, error: 'Transaksi tidak ditemukan' });
      }
      const access = await checkUserAccess(pool, req, ownerEmail);
      if (!access.ok) return res.status(access.status).json({ success: false, code: access.code, error: access.error });

      const syncedTx = await syncTransactionWithDuitkuAndExpiry(tx);
      if (syncedTx.status === 'SUCCESS') await finalizeCheckoutReservation(pool, merchantOrderId, syncedTx).catch(() => {});
      if (['EXPIRED', 'FAILED'].includes(syncedTx.status)) await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});

      res.json({
        success: true,
        transaction: publicInvoice(syncedTx),
        isPaid: syncedTx.status === 'SUCCESS',
        activationPending: Boolean((syncedTx as any).activationPending)
      });
    } catch (err: any) {
      console.error('Error checking transaction status:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // 5. Activate Rp 0 Paid Plan via 100%-covering admin coupon from Supabase
  app.post('/api/payment/duitku/activate-free-coupon', async (req, res) => {
    try {
      const { planId, planName, voucherCode, email, customerName, userId } = req.body || {};
      const cleanVoucher = String(voucherCode || '').trim().toUpperCase();
      if (!planId || !email || !cleanVoucher) {
        return res.status(400).json({ success: false, error: 'Parameter aktivasi kupon tidak lengkap.' });
      }

      // Token/email dicek SEBELUM quote: quote lebih dulu menjadikan
      // endpoint ini oracle enumerasi kupon tanpa login (respons
      // membedakan kode invalid/nonaktif/kedaluwarsa/salah paket/
      // bukan-100%), sama seperti quote berbayar yang sudah ber-token.
      const cleanEmail = normalizeEmail(email);
      if (!isValidEmail(cleanEmail)) {
        return res.status(400).json({ success: false, error: 'Email yang valid wajib diisi.' });
      }
      const access = await checkUserAccess(pool, req, cleanEmail);
      if (!access.ok) return res.status(access.status).json({ success: false, code: access.code, error: access.error });

      // Hanya kupon admin di Supabase yang menutup 100% harga paket
      // server yang boleh aktivasi Rp0. Tidak ada kupon hardcoded.
      const freeQuote: any = await computeCheckoutQuote({ planId: String(planId), couponCode: cleanVoucher, email: cleanEmail });
      if (!freeQuote.ok) return res.status(freeQuote.status || 400).json({ success: false, code: freeQuote.code, error: freeQuote.error });
      if (freeQuote.discount < freeQuote.price || freeQuote.total !== 0) {
        return res.status(400).json({ success: false, error: 'Kupon ini tidak menghasilkan tagihan Rp 0 untuk paket yang dipilih.' });
      }
      // Kupon Rp0 hanya sekali per email: cek buku klaim + riwayat
      // transaksi kupon lama sebelum buku klaim ada.
      const priorTxs = await getAllTransactions(pool).catch(() => []);
      const priorCoupon = priorTxs.some((t: any) =>
        t.status === 'SUCCESS' && t.paymentMethod === 'COUPON' &&
        String(t.reference || '') === `COUPON-${cleanVoucher}` &&
        normalizeEmail(t.email || t.userId) === cleanEmail);
      if (priorCoupon || await couponAlreadyClaimed(pool, cleanEmail, cleanVoucher)) {
        return res.status(409).json({ success: false, code: 'coupon_already_used', error: 'Kupon ini sudah pernah dipakai untuk email ini.' });
      }

      const existingPending = await findAndSyncActivePendingForUser(cleanEmail || userId);
      if (existingPending) {
        return res.status(409).json({
          success: false,
          code: 'PENDING_INVOICE_EXISTS',
          pendingInvoice: publicInvoice(existingPending),
          error: `Kamu masih memiliki tagihan aktif yang belum dibayar (${existingPending.merchantOrderId}). Selesaikan pembayaran atau tunggu hingga tagihan kedaluwarsa sebelum membuat tagihan baru.`,
        });
      }
      const now = new Date();
      const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
      const randomPart = Math.floor(100000 + Math.random() * 900000);
      const merchantOrderId = `CPN-${datePart}-${randomPart}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      // Reserve first, claim second: a failed reservation (stock gone,
      // pending invoice) must not burn the buyer's one free-coupon claim.
      const freeReservation: any = await reserveCheckout(pool, { planId, couponCode: cleanVoucher, email: cleanEmail, merchantOrderId });
      if (!freeReservation.ok) return res.status(freeReservation.status || 409).json({ success: false, code: freeReservation.code, error: freeReservation.error });
      // Same quote->reserve drift guard as paid checkout: if admin cut
      // the discount below 100% (or raised the price) after the free
      // quote, this must not still activate at Rp0 from the stale quote.
      if (freeReservation.plan?.id !== freeQuote.plan.id || freeReservation.price !== freeQuote.price
        || freeReservation.discount !== freeQuote.discount
        || (freeReservation.bonusDays || 0) !== (freeQuote.bonusDays || 0)
        || freeReservation.plan?.durationDays !== freeQuote.plan.durationDays
        || freeReservation.total !== 0 || freeReservation.discount < freeReservation.price) {
        await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
        return res.status(409).json({
          success: false, code: 'amount_mismatch',
          error: 'Harga atau kupon baru saja berubah. Muat ulang halaman pembayaran, lalu coba lagi.',
        });
      }
      if (!(await claimCouponOnce(pool, cleanEmail, cleanVoucher))) {
        await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
        return res.status(409).json({ success: false, code: 'coupon_already_used', error: 'Kupon ini sudah pernah dipakai untuk email ini.' });
      }

      const tx: DuitkuTransaction = {
        merchantOrderId,
        reference: `COUPON-${cleanVoucher}`,
        planId: freeQuote.plan.id,
        planName: freeQuote.plan.name || planName || 'Paket Bulanan',
        planDurationDays: freeQuote.plan.durationDays,
        couponCode: cleanVoucher,
        planPriceSnapshot: freeQuote.price,
        couponDiscountSnapshot: freeQuote.discount,
        prorateDiscountSnapshot: freeQuote.prorateDiscount,
        bonusDays: freeQuote.bonusDays || undefined,
        amount: 0,
        paymentMethod: 'COUPON',
        paymentMethodName: `Kupon Promo (${cleanVoucher} - Rp 0)`,
        email: cleanEmail,
        userId: cleanEmail,
        customerName: String(customerName || 'Portal Uang Member').trim(),
        status: 'SUCCESS',
        createdAt: now.toISOString(),
        paidAt: now.toISOString(),
        env: getDuitkuEnvFromServer(),
      };

      try {
        await saveTransaction(pool, tx);
      } catch (saveErr) {
        await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
        await releaseCouponClaim(pool, cleanEmail, cleanVoucher).catch(() => {});
        throw saveErr;
      }
      const actResult = await activateDuitkuSubscriptionInDb(tx, 'free_coupon');
      if (!actResult) {
        // Activation failed: do not consume stock, burn the claim, or tell
        // the buyer it worked. Mark the tx failed and roll everything back.
        // (Supersedes checkout v6 500 activation_pending: claim released,
        // buyer can retry; no polling recovery needed for a FAILED tx.)
        await updateTransactionStatus(pool, merchantOrderId, 'FAILED').catch(() => {});
        await releaseCheckoutReservation(pool, merchantOrderId).catch(() => {});
        await releaseCouponClaim(pool, cleanEmail, cleanVoucher).catch(() => {});
        return res.status(502).json({ success: false, error: 'Aktivasi paket kupon gagal. Kuponmu belum terpakai, silakan coba lagi.' });
      }
      // Consume quota/coupon stock only after the subscription is active.
      await finalizeCheckoutReservation(pool, merchantOrderId, tx).catch(async () => {
        await finalizeCheckoutReservation(pool, merchantOrderId, tx).catch((finErr) =>
          console.error('Free coupon finalize reservation failed:', finErr));
      });
      if (!actResult.alreadyActivated && tx.email) {
        sendInvoiceEmail(tx.email, tx, pool).catch(() => {});
      }

      const authoritative = await getAuthoritativeSubscription(pool, cleanEmail);
      res.json({
        success: true,
        merchantOrderId,
        amount: 0,
        paymentMethodName: tx.paymentMethodName,
        expiresAt: actResult?.expiresAt,
        subscription: authoritative.subscription,
      });
    } catch (err: any) {
      console.error('Error activating free coupon plan:', err);
      res.status(500).json({ success: false, error: 'Gagal mengaktifkan paket kupon.' });
    }
  });



  // 6. Admin Payment & Duitku Gateway Logs
  app.get('/api/admin/duitku/transactions', async (req, res) => {
    try {
      const config = await getDuitkuConfig(pool);
      let transactions: any[] = [];
      try { transactions = await getAllTransactions(pool); } catch { transactions = []; }
      const pgTx = paginate(transactions, parsePagination(req.query));
      res.json({
        success: true,
        config: {
          merchantCode: config.merchantCode ? `${config.merchantCode.slice(0, 3)}***` : 'Belum diset di ENV',
          env: config.env,
          hasApiKey: Boolean(config.apiKey)
        },
        transactions: pgTx.items,
        total: pgTx.total, page: pgTx.page, limit: pgTx.limit, totalPages: pgTx.totalPages
      });
    } catch (err: any) {
      console.error('Error fetching admin transactions:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });


  
  
  // ============================================================================
  // TELEGRAM BOT & NOTIFICATION FLOW SYSTEM
  // ============================================================================

  interface TelegramLinkSession {
    token: string;
    userId: string;
    status: 'pending' | 'linked' | 'expired';
    createdAt: number;
    expiresAt: number;
    telegramChatId?: string;
    telegramUsername?: string;
    telegramFirstName?: string;
    linkedAt?: string;
  }

  const telegramLinkStore = new Map<string, TelegramLinkSession>();

  const getConfiguredAppBaseUrl = (req?: express.Request): string => {
    const rawEnv = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (
      rawEnv &&
      /^https?:\/\//i.test(rawEnv) &&
      !rawEnv.includes('MY_APP_URL') &&
      !rawEnv.includes('YOUR_')
    ) {
      return rawEnv;
    }
    if (req) {
      const protoHeader = req.headers['x-forwarded-proto'];
      const proto = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader || req.protocol || 'https')
        .split(',')[0]
        .trim();
      const host = req.get('host');
      if (host) {
        return `${proto}://${host}`;
      }
    }
    return 'https://portaluang.id';
  };

  const getConfiguredTelegramWebhookUrl = (req?: express.Request): string => {
    const rawWebhookEnv = (process.env.TELEGRAM_WEBHOOK_URL || '').trim().replace(/\/+$/, '');
    if (rawWebhookEnv && /^https:\/\/[^/]+\/api\/telegram\/webhook$/i.test(rawWebhookEnv)) {
      return rawWebhookEnv;
    }
    return `${getConfiguredAppBaseUrl(req)}/api/telegram/webhook`;
  };

  const getTelegramWebhookStatus = async (token: string, expectedWebhookUrl: string) => {
    if (!token) {
      return {
        url: '',
        isConfiguredOnTelegram: false,
        isMatch: false,
        pendingUpdateCount: 0,
      };
    }
    try {
      const resp = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`);
      const json: any = await resp.json().catch(() => ({}));
      const result = json?.result || {};
      const registeredUrl = String(result.url || '').trim();
      const expectedClean = expectedWebhookUrl.trim().replace(/\/+$/, '');
      const registeredClean = registeredUrl.replace(/\/+$/, '');
      return {
        url: registeredUrl,
        isConfiguredOnTelegram: Boolean(registeredUrl),
        isMatch: Boolean(registeredClean && expectedClean && registeredClean === expectedClean),
        pendingUpdateCount: Number(result.pending_update_count || 0),
        lastErrorMessage: result.last_error_message || undefined,
        lastErrorDate: result.last_error_date || undefined,
      };
    } catch (err: any) {
      return {
        url: '',
        isConfiguredOnTelegram: false,
        isMatch: false,
        pendingUpdateCount: 0,
        lastErrorMessage: err?.message || 'Gagal membaca getWebhookInfo',
      };
    }
  };

  const syncTelegramBotSetup = async (token: string, webhookUrl?: string) => {
    if (!token) return null;

    // 1. Register slash command menu inside Telegram (with retry on cold-start network jitter)
    const commandsPayload = JSON.stringify({
      commands: TELEGRAM_BOT_COMMANDS,
    });
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const cmdResp = await fetch(`https://api.telegram.org/bot${token}/setMyCommands`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: commandsPayload,
        });
        if (cmdResp.ok) break;
      } catch (err: any) {
        if (attempt === 2) {
          console.warn('[Telegram] setMyCommands failed after retry:', err?.cause?.code || err?.message || err);
        } else {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    }

    // 2. Register webhook if public HTTPS URL is provided
    const cleanUrl = (webhookUrl || '').trim();
    if (
      cleanUrl &&
      cleanUrl.startsWith('https://') &&
      !cleanUrl.includes('localhost') &&
      !cleanUrl.includes('127.0.0.1')
    ) {
      const hookResp = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: cleanUrl,
          allowed_updates: ['message', 'callback_query'],
          drop_pending_updates: false,
          secret_token: crypto.createHmac('sha256', token).update('portal_uang_tg_webhook_v1').digest('hex'),
        }),
      });
      const hookJson: any = await hookResp.json().catch(() => ({}));
      if (!hookJson.ok) {
        throw new Error(hookJson.description || 'Telegram menolak URL webhook.');
      }
    }

    return getTelegramWebhookStatus(token, cleanUrl);
  };

  const getLinkedTelegramUsers = async (): Promise<Array<{ userId: string; chatId: string; data: any }>> => {
    const res = await pool.query("SELECT id, data FROM app_state WHERE id LIKE '%@%' AND id NOT LIKE 'user_profile_%'");
    const list: Array<{ userId: string; chatId: string; data: any }> = [];
    const seenChats = new Set<string>();
    for (const row of res.rows) {
      let userData = row.data;
      if (typeof userData === 'string') {
        try {
          userData = JSON.parse(userData);
        } catch {
          continue;
        }
      }
      const chatId = String(userData?.notificationSettings?.telegramChatId || '').trim();
      if (chatId && !seenChats.has(chatId)) {
        seenChats.add(chatId);
        list.push({ userId: String(row.id), chatId, data: userData });
      }
    }
    return list;
  };

  const findLinkedUserByChatId = async (chatId: string): Promise<{ userId: string; userData: any } | null> => {
    for (const [_, session] of telegramLinkStore.entries()) {
      if (session.telegramChatId === chatId && session.status === 'linked') {
        const userRes = await pool.query('SELECT data FROM app_state WHERE id = $1', [session.userId]);
        const userData = userRes.rows.length > 0 ? userRes.rows[0].data : null;
        return { userId: session.userId, userData };
      }
    }

    const res = await pool.query("SELECT id, data FROM app_state WHERE id LIKE '%@%' AND id NOT LIKE 'user_profile_%'");
    for (const row of res.rows) {
      let userData = row.data;
      if (typeof userData === 'string') {
        try {
          userData = JSON.parse(userData);
        } catch {
          continue;
        }
      }
      if (String(userData?.notificationSettings?.telegramChatId || '').trim() === chatId) {
        return { userId: String(row.id), userData };
      }
    }
    return null;
  };

  // Helper to retrieve bot info strictly from ENV TELEGRAM_BOT_TOKEN
  async function getTelegramBotInfo() {
    try {
      const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
      const result = await pool.query("SELECT data FROM app_state WHERE id = 'global_settings'");
      const globalSettings = result.rows.length > 0 && result.rows[0].data ? { ...result.rows[0].data } : {};
      let username = (process.env.TELEGRAM_BOT_USERNAME || globalSettings.telegramBotUsername || '').trim();

      if (token && !username) {
        try {
          const resp = await fetch(`https://api.telegram.org/bot${token}/getMe`);
          const json: any = await resp.json();
          if (json.ok && json.result?.username) {
            username = json.result.username;
            globalSettings.telegramBotUsername = username;
            delete globalSettings.telegramBotToken;
            await pool.query(
              `INSERT INTO app_state (id, data, updated_at) 
               VALUES ('global_settings', $1, NOW()) 
               ON CONFLICT (id) 
               DO UPDATE SET data = $1, updated_at = NOW()`,
              [JSON.stringify(globalSettings)]
            );
          }
        } catch (e) {
          console.error('Error auto-fetching bot username:', e);
        }
      }

      if (!username || username.includes(' ')) {
        username = 'PortalUangBot';
      }

      const tokenTrimmed = token;
      return {
        token: tokenTrimmed,
        username: username.replace(/^@/, ''),
        isConfigured: Boolean(tokenTrimmed),
      };
    } catch (err) {
      const fallbackToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
      return { token: fallbackToken, username: 'PortalUangBot', isConfigured: Boolean(fallbackToken) };
    }
  }

  app.get('/api/admin/telegram/status', async (req, res) => {
    try {
      const info = await getTelegramBotInfo();
      const expectedWebhookUrl = getConfiguredTelegramWebhookUrl(req);
      const [webhook, linkedUsers] = await Promise.all([
        info.token ? getTelegramWebhookStatus(info.token, expectedWebhookUrl) : Promise.resolve(null),
        getLinkedTelegramUsers().catch(() => []),
      ]);
      res.json({
        success: true,
        configured: Boolean(info.token),
        username: info.username,
        webhook,
        linkedUsersCount: linkedUsers.length,
        suggestedWebhookUrl: expectedWebhookUrl,
        webhookFromEnv: Boolean((process.env.TELEGRAM_WEBHOOK_URL || '').trim()),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/telegram/verify', async (req, res) => {
    try {
      const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
      if (!token) {
        return res.status(400).json({ success: false, error: 'TELEGRAM_BOT_TOKEN belum diset pada Environment Variables server.' });
      }
      const resp = await fetch(`https://api.telegram.org/bot${token}/getMe`);
      const data: any = await resp.json();
      if (!data.ok || !data.result) {
        return res.status(400).json({ success: false, error: data.description || 'Token TELEGRAM_BOT_TOKEN tidak valid.' });
      }
      const existingRes = await pool.query("SELECT data FROM app_state WHERE id = 'global_settings'");
      const globalSettings = existingRes.rows.length > 0 && existingRes.rows[0].data ? { ...existingRes.rows[0].data } : {};
      globalSettings.telegramBotUsername = data.result.username || globalSettings.telegramBotUsername || '';
      delete globalSettings.telegramBotToken;
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ('global_settings', $1, NOW()) ON CONFLICT (id) DO UPDATE SET data = $1, updated_at = NOW()`,
        [JSON.stringify(globalSettings)]
      );

      const envWebhook = (process.env.TELEGRAM_WEBHOOK_URL || '').trim();
      const candidateWebhook = String(envWebhook || req.body?.webhookUrl || getConfiguredTelegramWebhookUrl(req)).trim();
      let webhook = null;
      try {
        webhook = await syncTelegramBotSetup(token, candidateWebhook);
      } catch (whErr) {
        console.warn('[Telegram] Verify webhook sync skipped/failed:', whErr);
        webhook = await getTelegramWebhookStatus(token, candidateWebhook);
      }

      return res.json({
        success: true,
        username: data.result.username,
        firstName: data.result.first_name,
        webhook,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/admin/telegram/set-webhook', async (req, res) => {
    try {
      const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
      if (!token) {
        return res.status(400).json({
          success: false,
          error: 'TELEGRAM_BOT_TOKEN belum diset pada Environment Variables (.env) server.',
        });
      }
      const envWebhook = (process.env.TELEGRAM_WEBHOOK_URL || '').trim();
      const targetUrl = String(envWebhook || req.body?.webhookUrl || getConfiguredTelegramWebhookUrl(req)).trim();
      if (!targetUrl.startsWith('https://')) {
        return res.status(400).json({
          success: false,
          error: `URL Webhook harus menggunakan HTTPS publik (diterima: ${targetUrl}). Telegram tidak menerima HTTP atau localhost.`,
        });
      }
      const webhook = await syncTelegramBotSetup(token, targetUrl);
      return res.json({
        success: true,
        webhook,
        message: `Webhook Telegram aktif & mengarah ke ${targetUrl}`,
      });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: 'Terjadi kesalahan di server.' || 'Gagal mendaftarkan webhook Telegram.' });
    }
  });

  // 1. Generate unique verification token & bot link
  app.post('/api/telegram/generate-link', async (req, res) => {
    try {
      const userId = String(req.body?.userId || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userId)) {
        return res.status(400).json({ success: false, error: 'User ID tidak valid.' });
      }

      const botInfo = await getTelegramBotInfo();
      const token = 'aura_' + crypto.randomBytes(8).toString('hex');
      const now = Date.now();
      const expiresAt = now + 15 * 60 * 1000; // 15 minutes validity

      // Remove any previous pending tokens for this user
      for (const [oldToken, session] of telegramLinkStore.entries()) {
        if (session.userId === userId && session.status === 'pending') {
          telegramLinkStore.delete(oldToken);
        }
      }

      const session: TelegramLinkSession = {
        token,
        userId,
        status: 'pending',
        createdAt: now,
        expiresAt
      };

      telegramLinkStore.set(token, session);

      // Also persist to app_state for durability
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) 
         VALUES ($1, $2, NOW()) 
         ON CONFLICT (id) 
         DO UPDATE SET data = $2, updated_at = NOW()`,
        [`tg_link_${token}`, JSON.stringify(session)]
      );

      const deepLink = `https://t.me/${botInfo.username}?start=${token}`;

      res.json({
        success: true,
        token,
        deepLink,
        botUsername: botInfo.username,
        isConfigured: botInfo.isConfigured,
        expiresAt: new Date(expiresAt).toISOString()
      });
    } catch (err: any) {
      console.error('Generate Telegram Link Error:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' || 'Failed to generate link' });
    }
  });

  // 2. Poll/Check connection status
  app.get('/api/telegram/check-status', async (req, res) => {
    try {
      const token = req.query.token as string;
      const userId = req.query.userId as string;

      if (!token && !userId) {
        return res.status(400).json({ success: false, error: 'Token or User ID is required' });
      }

      // Check session by token first
      let session: TelegramLinkSession | undefined;
      if (token) {
        session = telegramLinkStore.get(token);
        if (!session) {
          const dbResult = await pool.query('SELECT data FROM app_state WHERE id = $1', [`tg_link_${token}`]);
          if (dbResult.rows.length > 0) {
            session = dbResult.rows[0].data;
            if (session) telegramLinkStore.set(token, session);
          }
        }
      }

      if (session) {
        if (Date.now() > session.expiresAt && session.status === 'pending') {
          session.status = 'expired';
          return res.json({ success: true, status: 'expired' });
        }

        if (session.status === 'linked') {
          return res.json({
            success: true,
            status: 'linked',
            telegramChatId: session.telegramChatId,
            telegramUsername: session.telegramUsername,
            telegramFirstName: session.telegramFirstName,
            linkedAt: session.linkedAt
          });
        }

        return res.json({ success: true, status: 'pending' });
      }

      // Fallback: Check if user profile already has telegram linked in user state
      if (userId) {
        const userRes = await pool.query('SELECT data FROM app_state WHERE id = $1', [userId]);
        if (userRes.rows.length > 0 && userRes.rows[0].data?.notificationSettings?.telegramChatId) {
          // Tanpa token tautan yang sah, cukup status: chatId/username
          // Telegram orang lain tidak dibuka hanya bermodal email.
          return res.json({ success: true, status: 'linked' });
        }
      }

      res.json({ success: true, status: 'not_connected' });
    } catch (err: any) {
      console.error('Check Telegram Status Error:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // 3. Disconnect Telegram Account
  app.post('/api/telegram/disconnect', async (req, res) => {
    try {
      const userId = String(req.body?.userId || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userId)) {
        return res.status(400).json({ success: false, error: 'User ID tidak valid.' });
      }

      const userRes = await pool.query('SELECT data FROM app_state WHERE id = $1', [userId]);
      if (userRes.rows.length > 0 && userRes.rows[0].data) {
        const userData = userRes.rows[0].data;
        if (userData.notificationSettings) {
          userData.notificationSettings.telegramChatId = '';
          userData.notificationSettings.telegramUsername = '';
          userData.notificationSettings.telegramFirstName = '';
          userData.notificationSettings.telegramLinkedAt = '';
          userData.notificationSettings.telegramEnabled = false;

          await pool.query(
            `INSERT INTO app_state (id, data, updated_at) 
             VALUES ($1, $2, NOW()) 
             ON CONFLICT (id) 
             DO UPDATE SET data = $2, updated_at = NOW()`,
            [userId, JSON.stringify(userData)]
          );
        }
      }

      res.json({ success: true, message: 'Telegram berhasil diputuskan' });
    } catch (err: any) {
      console.error('Disconnect Telegram Error:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // 4. Simulate Link (for testing / demo sandbox)
  app.post('/api/telegram/simulate-link', async (req, res) => {
    if (process.env.NODE_ENV === 'production') {
      return res.status(403).json({ success: false, error: 'Simulasi dinonaktifkan di production.' });
    }
    try {
      const { token, userId, username, firstName, chatId } = req.body;
      if (!userId) {
        return res.status(400).json({ success: false, error: 'User ID is required' });
      }

      const tgChatId = chatId || '1789234812';
      const tgUsername = username || 'pengguna_auraledger';
      const tgFirstName = firstName || 'Pengguna';
      const linkedAt = new Date().toISOString();

      // Update session if token provided
      if (token) {
        let session = telegramLinkStore.get(token);
        if (!session) {
          session = {
            token,
            userId,
            status: 'linked',
            createdAt: Date.now(),
            expiresAt: Date.now() + 15 * 60 * 1000
          };
        }
        session.status = 'linked';
        session.telegramChatId = tgChatId;
        session.telegramUsername = tgUsername;
        session.telegramFirstName = tgFirstName;
        session.linkedAt = linkedAt;
        telegramLinkStore.set(token, session);

        await pool.query(
          `INSERT INTO app_state (id, data, updated_at) 
           VALUES ($1, $2, NOW()) 
           ON CONFLICT (id) 
           DO UPDATE SET data = $2, updated_at = NOW()`,
          [`tg_link_${token}`, JSON.stringify(session)]
        );
      }

      // Update user app_state
      const userRes = await pool.query('SELECT data FROM app_state WHERE id = $1', [userId]);
      let userData = userRes.rows.length > 0 && userRes.rows[0].data ? userRes.rows[0].data : {};
      if (!userData.notificationSettings) {
        userData.notificationSettings = {
          telegramChatId: '',
          telegramEnabled: true,
          pushEnabled: false,
          dueReminderDays: 3
        };
      }

      userData.notificationSettings.telegramChatId = tgChatId;
      userData.notificationSettings.telegramUsername = tgUsername;
      userData.notificationSettings.telegramFirstName = tgFirstName;
      userData.notificationSettings.telegramLinkedAt = linkedAt;
      userData.notificationSettings.telegramEnabled = true;

      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) 
         VALUES ($1, $2, NOW()) 
         ON CONFLICT (id) 
         DO UPDATE SET data = $2, updated_at = NOW()`,
        [userId, JSON.stringify(userData)]
      );

      res.json({
        success: true,
        message: 'Koneksi Telegram berhasil disimulasikan',
        telegramChatId: tgChatId,
        telegramUsername: tgUsername,
        telegramFirstName: tgFirstName,
        linkedAt
      });
    } catch (err: any) {
      console.error('Simulate Link Error:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // 5. Send message via Telegram Bot
  app.post('/api/telegram/test-push', async (req, res) => {
    try {
      const { userId, message } = req.body;
      if (String(message || '').length > 2000) return res.status(400).json({ success: false, error: 'Pesan terlalu panjang.' });
      if (!userId || !message) return res.status(400).json({ success: false, error: 'Missing userId or message' });

      const userRes = await pool.query('SELECT data FROM app_state WHERE id = $1', [userId]);
      if (userRes.rows.length === 0) return res.status(404).json({ success: false, error: 'User not found' });
      
      let userData = userRes.rows[0].data;
      if (typeof userData === 'string') userData = JSON.parse(userData);

      const chatId = userData.notificationSettings?.telegramChatId;
      if (!chatId) return res.status(400).json({ success: false, error: 'User does not have a linked Telegram account' });

      const botInfo = await getTelegramBotInfo();
      if (!botInfo.token) {
        return res.status(400).json({ success: false, error: 'Telegram bot belum dikonfigurasi' });
      }

      const telegramRes = await fetch(`https://api.telegram.org/bot${botInfo.token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          chat_id: chatId, 
          text: message,
          parse_mode: 'Markdown'
        })
      });

      const respJson: any = await telegramRes.json();
      if (respJson.ok) {
        markIntegrationRecovered(pool, 'telegram').catch(() => {});
        res.json({ success: true, result: respJson.result });
      } else {
        recordIntegrationError(pool, {
          integration: 'telegram',
          action: 'POST /api/telegram/test-push',
          message: respJson.description || 'Telegram API error',
          details: `Chat ID: ${chatId}`,
          severity: 'error',
        }).catch(() => {});
        res.status(500).json({ success: false, error: respJson.description || 'Telegram API error' });
      }
    } catch (err: any) {
      console.error('Telegram Test Push Error:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  app.post('/api/telegram/send', async (req, res) => {
    try {
      const { chatId, message } = req.body;
      if (!chatId || !message) return res.status(400).json({ success: false, error: 'Missing chatId or message' });
      if (String(message).length > 2000) return res.status(400).json({ success: false, error: 'Pesan terlalu panjang.' });
      // Bot hanya boleh mengirim ke chat yang terhubung ke akun Portal Uang,
      // bukan chatId sembarang (anti spam/phishing memakai bot).
      const linked = await findLinkedUserByChatId(String(chatId));
      if (!linked) return res.status(403).json({ success: false, error: 'Chat belum terhubung ke akun Portal Uang.' });

      const botInfo = await getTelegramBotInfo();
      if (!botInfo.token) {
        return res.status(400).json({ success: false, error: 'Telegram bot belum dikonfigurasi oleh admin' });
      }

      const telegramRes = await fetch(`https://api.telegram.org/bot${botInfo.token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          chat_id: chatId, 
          text: message,
          parse_mode: 'HTML'
        })
      });

      const respJson: any = await telegramRes.json();
      if (respJson.ok) {
        markIntegrationRecovered(pool, 'telegram').catch(() => {});
        res.json({ success: true, result: respJson.result });
      } else {
        recordIntegrationError(pool, {
          integration: 'telegram',
          action: 'POST /api/telegram/send',
          message: respJson.description || 'Telegram API error',
          details: `Chat ID: ${chatId}`,
          severity: 'error',
        }).catch(() => {});
        res.status(500).json({ success: false, error: respJson.description || 'Telegram API error' });
      }
    } catch (err: any) {
      console.error('Telegram Send Error:', err);
      res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // 6. Admin Broadcast (Real delivery to all linked Telegram users)
  app.post('/api/admin/telegram/broadcast', async (req, res) => {
    try {
      const { message } = req.body || {};
      const cleanMsg = String(message || '').trim();
      if (!cleanMsg) {
        return res.status(400).json({ success: false, error: 'Pesan broadcast tidak boleh kosong.' });
      }
      const botInfo = await getTelegramBotInfo();
      if (!botInfo.token) {
        return res.status(400).json({ success: false, error: 'TELEGRAM_BOT_TOKEN belum dikonfigurasi di ENV.' });
      }

      const targets = await getLinkedTelegramUsers();
      if (targets.length === 0) {
        return res.json({
          success: true,
          totalTargets: 0,
          sentCount: 0,
          failedCount: 0,
          message: 'Belum ada pengguna yang menghubungkan akun Telegram.',
        });
      }

      const formattedText = `📢 <b>PENGUMUMAN PORTAL UANG</b>\n\n${cleanMsg
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')}`;

      let sentCount = 0;
      let failedCount = 0;
      let lastError = '';

      for (const target of targets) {
        try {
          const tgRes = await fetch(`https://api.telegram.org/bot${botInfo.token}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: target.chatId,
              text: formattedText,
              parse_mode: 'HTML',
            }),
          });
          const tgJson: any = await tgRes.json().catch(() => ({}));
          if (tgRes.ok && tgJson.ok) {
            sentCount++;
          } else {
            failedCount++;
            lastError = tgJson?.description || `HTTP ${tgRes.status}`;
          }
        } catch (err: any) {
          failedCount++;
          lastError = err?.message || 'Network error';
        }
      }

      if (sentCount > 0) {
        markIntegrationRecovered(pool, 'telegram').catch(() => {});
      } else if (failedCount > 0) {
        recordIntegrationError(pool, {
          integration: 'telegram',
          action: 'POST /api/admin/telegram/broadcast',
          message: lastError || 'Semua pengiriman broadcast Telegram gagal',
          severity: 'error',
        }).catch(() => {});
      }

      return res.json({
        success: true,
        totalTargets: targets.length,
        sentCount,
        failedCount,
        message: `Broadcast selesai: ${sentCount} terkirim, ${failedCount} gagal dari total ${targets.length} pengguna terhubung.`,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: 'Terjadi kesalahan di server.' });
    }
  });

  // 7. Core Telegram Webhook Handler Function
  const handleTelegramWebhook = createTelegramWebhookHandler({
    pool,
    getTelegramBotInfo,
    getConfiguredAppBaseUrl,
    telegramLinkStore,
    getGeminiClient,
    generateSmartFallback,
    findLinkedUserByChatId,
  });

  // Webhook Telegram wajib secret_token (didaftarkan saat setWebhook di
  // boot) agar update palsu tidak bisa menyamar sebagai chat user.
  const telegramWebhookGuard = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    if (!token) return res.status(503).json({ ok: false });
    const expected = crypto.createHmac('sha256', token).update('portal_uang_tg_webhook_v1').digest('hex');
    const provided = String(req.headers['x-telegram-bot-api-secret-token'] || '');
    if (provided.length !== expected.length ||
        !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected))) {
      return res.status(401).json({ ok: false });
    }
    next();
  };
  app.post('/telegram/webhook', telegramWebhookGuard, handleTelegramWebhook);
  app.post('/api/telegram/webhook', telegramWebhookGuard, handleTelegramWebhook);
  app.get('/api/telegram/webhook', (req, res) => res.send('Telegram Webhook Endpoint is Active'));

  // Email Notification Routes (Unified FreeResend / SMTP)
  app.post('/api/notify/signup', async (req, res) => {
    const { email, name, planName } = req.body || {};
    if (email) {
      const cfg = await getEmailConfig(pool);
      if (cfg.emailWelcomeEnabled) {
        await sendNotificationEmail('signup', String(email).trim().toLowerCase(), { name, planName }, pool);
      }
    }
    res.json({ success: true });
  });

  app.post('/api/notify/reset-pin', async (req, res) => {
    const { email, resetCode } = req.body || {};
    // Kode reset hanya dari alur OTP server; endpoint publik tidak boleh
    // dipakai mengirim kode karangan ke email orang (phishing).
    return res.status(403).json({ success: false, error: 'Gunakan alur reset kata sandi resmi.' });
    if (email) {
      await sendNotificationEmail('reset_pin', String(email).trim().toLowerCase(), { resetCode }, pool);
    }
    res.json({ success: true });
  });

  app.post('/api/notify/change-pin', async (req, res) => {
    const { email, name } = req.body || {};
    if (email) {
      await sendNotificationEmail('change_pin', String(email).trim().toLowerCase(), { name }, pool);
    }
    res.json({ success: true });
  });

  app.post('/api/notify/renewal', async (req, res) => {
    const { email, name, planName, amount, expiresAt, invoiceId } = req.body || {};
    if (email) {
      await sendNotificationEmail('renewal', String(email).trim().toLowerCase(), { name, planName, amount, expiresAt, invoiceId }, pool);
    }
    res.json({ success: true });
  });

  // Global Express API Error Handler (auto-detects uncaught errors across all API routes)
  app.use('/api', (err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err) {
      recordIntegrationError(pool, {
        integration: 'server',
        action: `${req.method} ${req.originalUrl}`,
        message: err?.message || 'Unhandled API error',
        stack: err?.stack,
        severity: 'critical',
      }).catch(() => {});
      if (!res.headersSent) {
        return res.status(err?.status && err.status < 500 ? err.status : 500).json({ success: false, error: err?.status && err.status < 500 ? 'Permintaan tidak valid.' : 'Terjadi kesalahan di server.' });
      }
    }
    next();
  });

  // Ensure unmatched /api/* endpoints always return JSON 404 instead of SPA <!doctype html>
  app.use('/api', (req, res) => {
    return res.status(404).json({
      success: false,
      error: `API endpoint tidak ditemukan: ${req.method} ${req.originalUrl}`,
    });
  });


  // SEO prerender meta publik: judul, deskripsi, canonical, Open Graph,
  // Twitter Card, robots, dan isi awal halaman dibuat server per route,
  // supaya crawler/pratinjau tautan tidak menerima meta beranda untuk semua
  // halaman. React mengganti isi awal ini saat aplikasi termuat.
  const SEO_PUBLIC: Record<string, { title: string; description: string; heading: string }> = {
    '/': { title: 'Portal Uang — Catat dan Atur Uang Pribadi dengan Tenang', description: 'Portal Uang membantu mencatat pemasukan dan pengeluaran, menjaga anggaran bulanan, mengingat tagihan, menabung untuk tujuan, dan melihat kekayaan bersih dalam satu aplikasi ringan.', heading: 'Tinggalkan spreadsheet rumit dan aplikasi berat penuh iklan, kuasai laporan keuanganmu dengan Portal Uang.' },
    '/features': { title: 'Fitur Portal Uang — Anggaran, Tagihan, Tabungan, dan Foto Struk', description: 'Lihat fitur Portal Uang: catat transaksi, anggaran bulanan, pengingat tagihan, tabungan untuk tujuan, investasi, laporan, dan foto struk lewat Telegram.', heading: 'Fitur Portal Uang untuk mengatur uang tanpa ribet' },
    '/pricing': { title: 'Harga Portal Uang — Uji Coba Gratis 24 Jam', description: 'Pilih paket Portal Uang dengan harga jelas tanpa biaya tersembunyi. Pengguna baru bisa uji coba gratis 24 jam tanpa kartu kredit.', heading: 'Harga Portal Uang yang jelas, tanpa biaya tersembunyi' },
    '/program-afiliasi': { title: 'Program Afiliasi Portal Uang — Komisi 30% Satu Tingkat', description: 'Ajak orang memakai Portal Uang dan terima komisi 30% dari orang yang langsung kamu ajak, setiap mereka membayar dan memperpanjang langganan.', heading: 'Program afiliasi Portal Uang dengan komisi 30%' },
    '/visi-misi': { title: 'Visi dan Misi Portal Uang', description: 'Visi Portal Uang: uang yang tenang, keputusan yang jelas. Membantu pengguna menghindari belanja berlebihan dan mengatur uang dengan sadar.', heading: 'Visi dan misi Portal Uang' },
    '/about': { title: 'Tentang Portal Uang', description: 'Portal Uang adalah aplikasi pengatur uang pribadi yang ringan, tanpa iklan, dan mudah dipakai di ponsel maupun komputer.', heading: 'Tentang Portal Uang' },
    '/faq': { title: 'Tanya Jawab Portal Uang', description: 'Jawaban pertanyaan umum tentang Portal Uang: uji coba gratis, harga, pembayaran, keamanan data, dan cara memulai.', heading: 'Tanya jawab Portal Uang' },
    '/blog': { title: 'Blog Portal Uang — Panduan Mengatur Uang', description: 'Panduan praktis mengatur uang pribadi: anggaran, tabungan, utang, tagihan, dan kebiasaan keuangan yang sehat.', heading: 'Blog dan panduan Portal Uang' },
    '/contact': { title: 'Hubungi Portal Uang', description: 'Hubungi tim Portal Uang untuk pertanyaan akun, pembayaran, langganan, atau saran fitur. Setiap pesan mendapat nomor tiket.', heading: 'Hubungi Portal Uang' },
    '/legal/privacy': { title: 'Kebijakan Privasi Portal Uang', description: 'Cara Portal Uang mengumpulkan, memakai, dan melindungi data pengguna.', heading: 'Kebijakan privasi Portal Uang' },
    '/legal/terms': { title: 'Syarat dan Ketentuan Portal Uang', description: 'Syarat memakai layanan Portal Uang, termasuk langganan, pembayaran, dan program afiliasi.', heading: 'Syarat dan ketentuan Portal Uang' },
    '/landing/pro': { title: 'Portal Uang Pro — Semua Fitur Terbuka', description: 'Portal Uang Pro membuka semua fitur pengatur uang pribadi: anggaran, laporan, investasi, asisten AI, dan bot Telegram.', heading: 'Portal Uang Pro' },
  };
  const SEO_NOINDEX_PREFIXES = ['/app', '/admin', '/checkout', '/login', '/register', '/forgot-password', '/verify-email', '/affiliate'];
  const seoEscape = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const renderSeoHtml = (template: string, reqPath: string, cspNonce = ''): { html: string; status: number } => {
    const cleanPath = reqPath.length > 1 ? reqPath.replace(/\/+$/, '') : reqPath;
    const page = SEO_PUBLIC[cleanPath];
    const noindex = !page && SEO_NOINDEX_PREFIXES.some((pre) => cleanPath === pre || cleanPath.startsWith(pre + '/'));
    const knownPrivate = noindex;
    const title = page?.title || (knownPrivate ? 'Portal Uang' : 'Halaman Tidak Ditemukan — Portal Uang');
    const description = page?.description || 'Portal Uang membantu mencatat dan mengatur uang pribadi dengan tenang.';
    const canonical = 'https://portaluang.id' + (page ? (cleanPath === '/' ? '/' : cleanPath) : '/');
    const robots = page ? 'index,follow' : 'noindex,nofollow';
    let html = template
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${seoEscape(title)}</title>`)
      .replace(/\s*<meta name="description"[^>]*>/i, '')
      .replace(/\s*<meta name="robots"[^>]*>/i, '')
      .replace(/\s*<meta property="og:[^"]*"[^>]*>/gi, '')
      .replace(/\s*<meta name="twitter:[^"]*"[^>]*>/gi, '')
      .replace(/\s*<link rel="canonical"[^>]*>/i, '');
    const jsonLd = page ? `<script type="application/ld+json" nonce="${cspNonce}">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebPage', name: title, description, url: canonical, isPartOf: { '@type': 'WebSite', name: 'Portal Uang', url: 'https://portaluang.id/' } })}</script>` : '';
    const meta = [
      `<meta name="description" content="${seoEscape(description)}" />`,
      `<meta name="robots" content="${robots}" />`,
      `<link rel="canonical" href="${canonical}" />`,
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="Portal Uang" />`,
      `<meta property="og:locale" content="id_ID" />`,
      `<meta property="og:title" content="${seoEscape(title)}" />`,
      `<meta property="og:description" content="${seoEscape(description)}" />`,
      `<meta property="og:url" content="${canonical}" />`,
      `<meta property="og:image" content="https://portaluang.id/icon-512.png" />`,
      `<meta name="twitter:card" content="summary" />`,
      `<meta name="twitter:title" content="${seoEscape(title)}" />`,
      `<meta name="twitter:description" content="${seoEscape(description)}" />`,
      `<meta name="twitter:image" content="https://portaluang.id/icon-512.png" />`,
      jsonLd,
    ].join('\n    ');
    html = html.replace('</head>', `    ${meta}\n  </head>`);
    if (page) {
      const shell = `<main style="max-width:720px;margin:0 auto;padding:48px 20px;font-family:system-ui,sans-serif;color:#0f172a"><p style="font-weight:800;color:#2563eb">Portal Uang</p><h1 style="font-size:32px;line-height:1.25">${seoEscape(page.heading)}</h1><p style="line-height:1.7;color:#475569">${seoEscape(description)}</p><nav style="display:flex;gap:16px;flex-wrap:wrap"><a href="/features">Fitur</a><a href="/pricing">Harga</a><a href="/blog">Blog</a><a href="/faq">Tanya Jawab</a><a href="/contact">Hubungi Kami</a></nav></main>`;
      html = html.replace('<div id="root"></div>', `<div id="root">${shell}</div>`);
    }
    return { html, status: page || knownPrivate ? 200 : 404 };
  };

  // Vite middleware setup
  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      const url = req.originalUrl;
      try {
        let template = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        const seo = renderSeoHtml(template, req.path, (res as any).locals.cspNonce);
        res.status(seo.status).set({ 'Content-Type': 'text/html' }).end(seo.html);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath, {
      index: false,
      dotfiles: 'deny',
      fallthrough: true,
      setHeaders: (res, filePath) => {
        // Immutable HANYA file ber-hash Vite. Logo/favicon/brand tanpa hash
        // wajib revalidasi agar perubahan langsung terlihat user.
        if (/\/assets\/.+-[A-Za-z0-9_-]{6,}\.(js|css|woff2?)$/.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (/\.(png|jpg|jpeg|webp|svg|ico|json|js)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        } else {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }));
    app.get('*', (req, res) => {
      // SPA fallback hanya untuk navigasi halaman, bukan file/aset:
      // permintaan file yang tidak ada = 404, bukan daftar/download aset.
      const accept = String(req.headers.accept || '');
      const wantsHtml = accept.includes('text/html') || accept.includes('*/*') || accept === '';
      const looksLikeFile = /\.[a-z0-9]{2,8}$/i.test(req.path);
      if (!wantsHtml || looksLikeFile) {
        return res.status(404).json({ success: false, error: 'Tidak ditemukan.' });
      }
      res.setHeader('Cache-Control', 'no-cache');
      try {
        const seo = renderSeoHtml(fs.readFileSync(path.join(distPath, 'index.html'), 'utf-8'), req.path, (res as any).locals.cspNonce);
        res.status(seo.status).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(seo.html);
      } catch {
        res.sendFile(path.join(distPath, 'index.html'));
      }
    });
  }

  // Daily Subscription Expiry Email Reminder Cron (checks once per hour, notifies once for H-3 and H-1)
  cron.schedule('0 * * * *', async () => {
    try {
      const emailCfg = await getEmailConfig(pool);
      if (!emailCfg.emailRenewalReminderEnabled || !isEmailConfigured(emailCfg)) return;

      const usersRes = await pool.query("SELECT id, data FROM app_state WHERE id LIKE 'user_profile_%'");
      if (!Array.isArray(usersRes?.rows)) return;

      const now = Date.now();
      for (const row of usersRes.rows) {
        let userData = row.data;
        if (typeof userData === 'string') {
          try { userData = JSON.parse(userData); } catch (e) { continue; }
        }
        const email = userData?.email;
        const sub = userData?.subscription;
        if (!email || !sub?.expiresAt || sub?.planId === 'free_trial') continue;

        const expiresMs = new Date(sub.expiresAt).getTime();
        if (Number.isNaN(expiresMs) || expiresMs <= now) continue;

        const daysLeft = Math.ceil((expiresMs - now) / (1000 * 60 * 60 * 24));
        const milestone = daysLeft <= 1 ? 1 : daysLeft <= 3 ? 3 : null;
        if (!milestone) continue;

        const reminderTag = `${sub.expiresAt}_H${milestone}`;
        if (userData.lastExpiryReminderTag === reminderTag) continue;

        const resEmail = await sendNotificationEmail('expiry_reminder', email, {
          name: userData.name,
          planName: sub.planName,
          expiresAt: sub.expiresAt,
          daysLeft: milestone
        }, pool);

        if (resEmail.success) {
          userData.lastExpiryReminderTag = reminderTag;
          await pool.query(
            `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
            [row.id, JSON.stringify(userData)]
          );
        }
      }
    } catch (e) {
      console.error('[Cron] Error running expiry email reminder:', e);
    }
  });

  // Start Cron Jobs
  cron.schedule('* * * * *', async () => {
    try {
      const wibFormatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const currentTime = wibFormatter.format(new Date());

      // Jangan pindai semua user tiap menit: tanpa token bot tidak ada
      // kerja, dan query hanya mengambil user pengingat harian aktif.
      if (!(process.env.TELEGRAM_BOT_TOKEN || '').trim()) return;
      const botInfo = await getTelegramBotInfo();
      if (!botInfo.token) return;
      const usersRes = await pool.query(
        "SELECT id, data FROM app_state WHERE id LIKE '%@%' AND id NOT LIKE 'user_profile_%' AND data->'notificationSettings'->>'dailyReminderEnabled' = 'true' AND data->'notificationSettings'->>'telegramChatId' IS NOT NULL"
      );

      for (const row of usersRes.rows) {
        let userData = row.data;
        if (typeof userData === 'string') {
          try {
            userData = JSON.parse(userData);
          } catch (e) { continue; }
        }

        const ns = userData.notificationSettings;
        if (ns?.dailyReminderEnabled && ns?.telegramChatId && ns?.dailyReminderTime === currentTime) {
          const note = ns.dailyReminderNote || 'Jangan impulsif buying, jangan lapar mata, ingat goals';
          
          try {
            await fetch(`https://api.telegram.org/bot${botInfo.token}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ 
                chat_id: ns.telegramChatId, 
                text: `📋 *DAILY CHECKLIST PENGINGAT*\n\n${note}`,
                parse_mode: 'Markdown'
              })
            });
            console.log(`[Cron] Sent daily reminder to ${ns.telegramChatId}`);
          } catch (e) {
            console.error('[Cron] Failed to send daily reminder:', e);
          }
        }
      }
    } catch (e) {
      console.error('[Cron] Error running daily reminder job:', e);
    }
  });

  // Scheduled Developer Error Digest Cron (checks every 15 mins; sends HTML table report ONLY if open errors exist & interval elapsed)
  cron.schedule('*/15 * * * *', async () => {
    try {
      await runScheduledDigestCheck(pool);
    } catch (e) {
      console.error('[Cron] Error running scheduled error digest:', e);
    }
  });


  // Crawler halaman terjadwal: ping 58 halaman tiap 30 menit, hanya error
  // dicatat ke menu Log admin (sekuensial, hemat RAM).
  cron.schedule('*/30 * * * *', async () => {
    try { await crawlAllPages(pool, PORT); }
    catch (e) { console.error('[PageCrawler]', e); }
  });
  setTimeout(() => { crawlAllPages(pool, PORT).catch(() => null); }, 60_000);

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Portal Uang server running on http://0.0.0.0:${PORT}`);

    // Auto-sync Telegram commands & webhook on boot when TELEGRAM_WEBHOOK_URL or public HTTPS APP_URL is set
    const tgToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const rawWebhookEnv = (process.env.TELEGRAM_WEBHOOK_URL || '').trim().replace(/\/+$/, '');
    const rawAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (tgToken) {
      const publicWebhook =
        rawWebhookEnv && /^https:\/\/[^/]+\/api\/telegram\/webhook$/i.test(rawWebhookEnv) && !rawWebhookEnv.includes('localhost')
          ? rawWebhookEnv
          : rawAppUrl &&
            rawAppUrl.startsWith('https://') &&
            !rawAppUrl.includes('MY_APP_URL') &&
            !rawAppUrl.includes('localhost')
          ? `${rawAppUrl}/api/telegram/webhook`
          : undefined;
      syncTelegramBotSetup(tgToken, publicWebhook)
        .then((wh) => {
          console.log(`[Telegram] Commands synced${wh?.url ? ` & webhook active: ${wh.url}` : ''}`);
        })
        .catch((err) => {
          console.warn('[Telegram] Startup sync note:', err?.message || err);
        });
    }
  });
  server.headersTimeout = 60_000;
  server.requestTimeout = 120_000;
  server.keepAliveTimeout = 5_000;

  // Graceful shutdown: Altare mengirim SIGTERM saat deploy/restart.
  // Berhenti menerima koneksi baru, selesaikan request berjalan, tutup
  // pool DB, lalu keluar sebelum platform membunuh proses paksa.
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Shutdown] ${signal} diterima, menutup server dengan rapi...`);
    const force = setTimeout(() => process.exit(0), 10_000);
    force.unref();
    server.close(async () => {
      try { await pool?.end?.(); } catch { /* abaikan */ }
      clearTimeout(force);
      process.exit(0);
    });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (err: any) => {
  console.error('[Runtime] unhandledRejection (server tetap jalan):', err?.message || err);
});
startServer().catch((err: any) => {
  console.error('[Startup] Gagal start, keluar agar platform restart terlihat:', err?.stack || err);
  process.exit(1);
});
