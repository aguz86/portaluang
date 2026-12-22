import crypto from 'crypto';
import type express from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { countRegisteredUsers } from './userCount';
import { loadSessionSettings } from './sessionSettings';
import { checkLoginAttempt, recordLoginFailure, recordLoginSuccess, sleep as firewallSleep } from './loginFirewall';

// Program afiliasi Portal Uang.
// Komisi 30% RECURRING, HANYA LEVEL 1 (langsung): berlaku di pembayaran pertama
// DAN setiap perpanjangan pengguna yang langsung diajak afiliator itu, selama ia
// masih berlangganan, ke afiliator first-touch yang sama. Tidak ada level 2 dst:
// pengguna yang diajak oleh downline TIDAK memberi komisi ke afiliator di atasnya.
// Kode referral afiliator = user ID JargonPayment miliknya (J00001-J10000),
// autolock: sekali terikat tidak bisa diubah user maupun admin.
// Komisi HANYA dari pembayaran langganan yang terverifikasi callback
// Duitku (signature + nominal + order dikenal), bukan trial/kompensasi.
// Saldo komisi afiliator disimpan terpisah total dari saldo/dompet member
// (tidak pernah membaca atau menulis data dompet member).
export const AFFILIATE_COMMISSION_RATE = 0.3;
export const AFFILIATE_HOLD_DAYS = 14;
export const AFFILIATE_MIN_PAYOUT = 20000;
const STORE_KEY = 'affiliate_system';
const PAID_PLANS = new Set(['monthly', 'semi_annual', 'annual']);

type Store = {
  affiliates: Record<string, any>; // email -> affiliate
  attributions: Record<string, any>; // buyerEmail -> attribution (first-touch, immutable)
  commissions: any[];
  payouts: any[];
  audit: any[];
};

const emptyStore = (): Store => ({ affiliates: {}, attributions: {}, commissions: [], payouts: [], audit: [] });

async function loadStore(pool: any): Promise<Store> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [STORE_KEY]);
  let d = r.rows[0]?.data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
  if (!d || typeof d !== 'object') return emptyStore();
  return { ...emptyStore(), ...d };
}
async function saveStore(pool: any, store: Store) {
  store.audit = store.audit.slice(-500);
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [STORE_KEY, JSON.stringify(store)],
  );
}
const audit = (store: Store, action: string, actor: string, detail: string) =>
  store.audit.push({ at: new Date().toISOString(), action, actor: maskEmail(actor), detail });

export const maskEmail = (email: string) => {
  const [u, d] = String(email || '').split('@');
  if (!d) return '***';
  return `${u.slice(0, 2)}***@${d}`;
};
const hashSignal = (v: string) =>
  v ? crypto.createHash('sha256').update(`aff:${v}`).digest('hex').slice(0, 24) : '';
const pinHash = (pin: string, salt: string) =>
  crypto.scryptSync(pin, salt, 32).toString('hex');
const sessionSecret = () =>
  process.env.ADMIN_SESSION_SECRET || process.env.ENCRYPTION_KEY || 'portaluang-affiliate-dev-secret';
function signSession(email: string, hours = 12) {
  const payload = Buffer.from(JSON.stringify({ email, exp: Date.now() + hours * 3600 * 1000, scope: 'affiliate' })).toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function verifySession(token: string): string | null {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (d.scope !== 'affiliate' || d.exp < Date.now()) return null;
    return String(d.email || '').toLowerCase() || null;
  } catch { return null; }
}
// Kode referral = user ID JargonPayment (J + 5 digit, J00001-J10000), autolock.
export const normalizeJargonPaymentId = (v: any) => String(v || '').trim().toUpperCase();
export const isValidJargonPaymentId = (v: string) =>
  /^J\d{5}$/.test(v) && Number(v.slice(1)) >= 1 && Number(v.slice(1)) <= 10000;
const codeTaken = (store: Store, code: string, exceptEmail = '') =>
  Object.values(store.affiliates).some((a: any) =>
    a.email !== exceptEmail && (a.code === code || a.jargonPaymentId === code));
const commissionState = (c: any) =>
  c.status === 'pending' && new Date(c.availableAt).getTime() <= Date.now() ? 'available' : c.status;

export function affiliateBalances(store: Store, email: string) {
  let pending = 0, available = 0, paid = 0;
  for (const c of store.commissions.filter((x) => x.affiliateEmail === email)) {
    const s = commissionState(c);
    if (s === 'pending') pending += c.commission;
    else if (s === 'available') available += c.commission;
  }
  for (const p of store.payouts.filter((x) => x.affiliateEmail === email)) {
    if (p.status === 'pending' || p.status === 'approved') available -= p.amount;
    if (p.status === 'approved') paid += p.amount;
  }
  return { pending, available: Math.max(0, available), paid };
}

// Simulasi AMAN afiliasi level 1 + pencairan ID terkunci.
// Murni hitungan: tidak menulis DB, tidak membuat payout, tidak butuh PIN,
// tidak ada uang bergerak. Komisi hanya dari downline LANGSUNG (level 1);
// downline dari downline (level 2 dst) selalu 0 untuk afiliator ini.
export const AFFILIATE_PLAN_PRICES: Record<string, number> = {
  monthly: 49000, semi_annual: 199000, annual: 349000,
};
export function simulateAffiliateLevel1(input: {
  downlineLevel1?: any; planId?: any; periods?: any;
  payoutAmount?: any; availableBalance?: any;
}) {
  const clampInt = (v: any, min: number, max: number, dflt: number) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
  };
  const downlineLevel1 = clampInt(input.downlineLevel1, 0, 100000, 0);
  const periods = clampInt(input.periods, 1, 120, 1);
  const planId = AFFILIATE_PLAN_PRICES[String(input.planId)] ? String(input.planId) : 'annual';
  const planPrice = AFFILIATE_PLAN_PRICES[planId];
  const commissionPerPayment = Math.floor(planPrice * AFFILIATE_COMMISSION_RATE);
  const commissionPerPeriod = commissionPerPayment * downlineLevel1;
  const totalCommission = commissionPerPeriod * periods;
  const availableBalance = Math.max(0, Math.floor(Number(input.availableBalance) || 0));
  const simulatedAvailable = availableBalance + totalCommission;
  const payoutAmount = Math.max(0, Math.floor(Number(input.payoutAmount) || 0));
  const payoutChecks = {
    meetsMinimum: payoutAmount >= AFFILIATE_MIN_PAYOUT,
    withinSimulatedAvailable: payoutAmount <= simulatedAvailable,
  };
  return {
    simulation: true, level: 1, rate: AFFILIATE_COMMISSION_RATE,
    downlineLevel1, downlineLevel2Commission: 0,
    planId, planPrice, periods,
    commissionPerPayment, commissionPerPeriod, totalCommission,
    holdDays: AFFILIATE_HOLD_DAYS, minPayout: AFFILIATE_MIN_PAYOUT,
    availableBalance, simulatedAvailable, payoutAmount,
    payoutEligible: payoutChecks.meetsMinimum && payoutChecks.withinSimulatedAvailable,
    payoutChecks,
    remainingAfterPayout: Math.max(0, simulatedAvailable - payoutAmount),
  };
}

// Dipanggil HANYA dari callback Duitku sukses terverifikasi.
export async function recordAffiliateCommission(pool: any, tx: any) {
  try {
    if (!tx || tx.env === 'compensation' || tx.isCompensation) return;
    if (!PAID_PLANS.has(String(tx.planId)) || !(Number(tx.amount) > 0)) return;
    const buyer = String(tx.email || tx.userId || '').toLowerCase().trim();
    if (!buyer) return;
    const store = await loadStore(pool);
    if (store.commissions.some((c) => c.merchantOrderId === tx.merchantOrderId)) return; // idempotent
    const attr = store.attributions[buyer];
    const code = String(attr?.code || tx.affiliateCode || '').toUpperCase(); // first-touch menang, perpanjangan tidak bisa dibajak kode lain
    const affiliate: any = Object.values(store.affiliates).find((a: any) => a.code === code);
    if (!affiliate || affiliate.status !== 'active') return;
    if (affiliate.email === buyer) { audit(store, 'commission_rejected_self', buyer, tx.merchantOrderId); await saveStore(pool, store); return; }
    // Anti-fraud sinyal sama: IP/device pembeli sama dengan afiliator -> tahan untuk review admin.
    const flagged = Boolean(
      (attr?.ipHash && affiliate.ipHash && attr.ipHash === affiliate.ipHash) ||
      (attr?.deviceHash && affiliate.deviceHash && attr.deviceHash === affiliate.deviceHash),
    );
    const now = new Date();
    const priorCount = store.commissions.filter((c) => c.buyerEmail === buyer && c.affiliateEmail === affiliate.email && c.status !== 'cancelled').length;
    // Level 1 saja: komisi hanya ke afiliator yang langsung mengajak pembeli
    // (atribusi first-touch pembeli). Rantai ke atas (upline) tidak pernah ditelusuri.
    store.commissions.push({
      level: 1,
      recurringCount: priorCount + 1,
      isRenewal: priorCount > 0,
      id: 'COM-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
      merchantOrderId: tx.merchantOrderId,
      affiliateEmail: affiliate.email,
      buyerEmail: buyer,
      planId: tx.planId,
      amount: Math.round(Number(tx.amount)),
      rate: AFFILIATE_COMMISSION_RATE,
      commission: Math.floor(Number(tx.amount) * AFFILIATE_COMMISSION_RATE),
      status: flagged ? 'flagged' : 'pending',
      createdAt: now.toISOString(),
      availableAt: new Date(now.getTime() + AFFILIATE_HOLD_DAYS * 86400000).toISOString(),
    });
    audit(store, flagged ? 'commission_flagged' : 'commission_pending', affiliate.email, `${tx.merchantOrderId}:recurring-${priorCount + 1}`);
    await saveStore(pool, store);
  } catch (e) { console.error('[affiliate] record commission failed', e); }
}

// Refund/chargeback/gagal setelah sukses: komisi belum cair dibatalkan.
export async function cancelAffiliateCommission(pool: any, merchantOrderId: string, reason: string) {
  try {
    const store = await loadStore(pool);
    let changed = false;
    for (const c of store.commissions) {
      if (c.merchantOrderId === merchantOrderId && ['pending', 'flagged'].includes(c.status)) {
        c.status = 'cancelled'; c.cancelReason = reason; changed = true;
      }
    }
    if (changed) { audit(store, 'commission_cancelled', 'system', `${merchantOrderId}:${reason}`); await saveStore(pool, store); }
  } catch (e) { console.error('[affiliate] cancel commission failed', e); }
}

export function registerAffiliateRoutes(app: express.Express, pool: any) {
  const strict = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => ipKeyGenerator(req.ip || ''), message: { success: false, error: 'Terlalu banyak percobaan. Coba lagi nanti.' } });
  const payoutLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => ipKeyGenerator(req.ip || ''), message: { success: false, error: 'Terlalu banyak permintaan pencairan.' } });

  const auth = (req: any, res: any, next: any) => {
    const email = verifySession(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
    if (!email) return res.status(401).json({ success: false, error: 'Sesi afiliator tidak valid atau kedaluwarsa. Login lagi.' });
    req.affiliateEmail = email; next();
  };
  const memberExists = async (email: string) => {
    const r = await pool.query('SELECT id FROM app_state WHERE id = $1 OR id = $2', ['user_profile_' + email, email]);
    return r.rows.length > 0;
  };

  // Validasi kode referral untuk kolom opsional di form pendaftaran.
  app.get('/api/affiliate/validate', strict, async (req, res) => {
    try {
      const code = String(req.query?.code || '').trim().toUpperCase();
      const email = String(req.query?.email || '').toLowerCase().trim();
      if (!isValidJargonPaymentId(code))
        return res.json({ success: true, valid: false, error: 'Kode referral adalah ID JargonPayment afiliator, format J diikuti 5 digit, contoh J00002.' });
      const store = await loadStore(pool);
      const affiliate: any = Object.values(store.affiliates).find((a: any) => a.code === code && a.status === 'active');
      if (!affiliate) return res.json({ success: true, valid: false, error: 'Kode referral tidak ditemukan.' });
      if (email && affiliate.email === email)
        return res.json({ success: true, valid: false, error: 'Tidak bisa memakai kode referral sendiri.' });
      res.json({ success: true, valid: true, code });
    } catch { res.status(500).json({ success: false, error: 'Gagal memeriksa kode referral.' }); }
  });

  // Atribusi referral first-touch: satu akun pembeli hanya satu afiliator, tidak bisa diganti.
  app.post('/api/affiliate/attribute', strict, async (req, res) => {
    try {
      const code = String(req.body?.code || '').trim().toUpperCase();
      const buyer = String(req.body?.email || '').toLowerCase().trim();
      if (!code || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(buyer))
        return res.status(400).json({ success: false, error: 'Kode referral atau email tidak valid.' });
      const store = await loadStore(pool);
      const affiliate: any = Object.values(store.affiliates).find((a: any) => a.code === code && a.status === 'active');
      if (!affiliate) return res.status(404).json({ success: false, error: 'Kode referral tidak ditemukan.' });
      if (affiliate.email === buyer) return res.status(400).json({ success: false, error: 'Tidak bisa memakai kode referral sendiri.' });
      if (store.attributions[buyer])
        return res.json({ success: true, alreadyAttributed: true, code: store.attributions[buyer].code });
      store.attributions[buyer] = {
        code, affiliateEmail: affiliate.email, firstAt: new Date().toISOString(),
        ipHash: hashSignal(String(req.ip || '')), deviceHash: hashSignal(String(req.body?.deviceId || '')),
      };
      audit(store, 'attribution', buyer, code);
      await saveStore(pool, store);
      res.json({ success: true, code });
    } catch { res.status(500).json({ success: false, error: 'Gagal mencatat referral.' }); }
  });

  // Gerbang validasi email sebelum gabung afiliasi: hanya email yang terdaftar
  // di database Portal Uang yang boleh lanjut. Rate limit ketat anti enumerasi,
  // jawaban hanya ya/tidak untuk email yang ditanyakan, tanpa daftar email.
  const validateEmailLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => ipKeyGenerator(req.ip || ''), message: { success: false, error: 'Terlalu banyak percobaan validasi. Coba lagi nanti.' } });
  app.post('/api/affiliate/validate-email', validateEmailLimiter, async (req, res) => {
    try {
      const email = String(req.body?.email || '').toLowerCase().trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
        return res.status(400).json({ success: false, registered: false, error: 'Format email tidak valid.' });
      const registered = await memberExists(email);
      res.json({ success: true, registered,
        message: registered
          ? 'Email terdaftar di Portal Uang. Kamu bisa gabung afiliasi, lanjutkan dengan PIN afiliator.'
          : 'Email belum terdaftar di Portal Uang. Daftar Portal Uang dulu, baru bisa gabung afiliasi.' });
    } catch { res.status(500).json({ success: false, registered: false, error: 'Gagal memeriksa email. Coba lagi.' }); }
  });

  // Login sama (email member) + proteksi tambahan PIN afiliator & sesi terpisah 12 jam.
  // Server tetap memeriksa email terdaftar di sini, gerbang validasi di UI bukan satu-satunya penjaga.
  app.post('/api/affiliate/session', strict, async (req, res) => {
    try {
      const email = String(req.body?.email || '').toLowerCase().trim();
      const pin = String(req.body?.pin || '');
      const jargonPaymentId = normalizeJargonPaymentId(req.body?.jargonPaymentId || req.body?.payoutId);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !/^\d{6}$/.test(pin))
        return res.status(400).json({ success: false, error: 'Email member dan PIN afiliator 6 digit wajib diisi.' });
      const fw = await checkLoginAttempt('affiliate_pin', req, email);
      if (fw.blocked) {
        if (fw.retryAfterSec) res.setHeader('Retry-After', String(fw.retryAfterSec));
        return res.status(fw.status).json({ success: false, error: fw.error, retryAfterSec: fw.retryAfterSec });
      }
      if (!(await memberExists(email)))
        return res.status(403).json({ success: false, error: 'Email belum terdaftar sebagai member Portal Uang. Daftar/login member dulu.' });
      const store = await loadStore(pool);
      let affiliate = store.affiliates[email];
      if (!affiliate) {
        // Gabung baru: wajib user ID JargonPayment, langsung jadi kode referral dan terkunci.
        if (!isValidJargonPaymentId(jargonPaymentId))
          return res.status(400).json({ success: false, needJargonPaymentId: true,
            error: 'Isi user ID JargonPayment milikmu (J00001 sampai J10000). ID ini menjadi kode referralmu dan terkunci, tidak bisa diubah.' });
        if (codeTaken(store, jargonPaymentId))
          return res.status(409).json({ success: false, error: 'ID JargonPayment ini sudah terikat ke afiliator lain.' });
        const salt = crypto.randomBytes(8).toString('hex');
        affiliate = store.affiliates[email] = {
          email, code: jargonPaymentId, jargonPaymentId, codeLocked: true,
          codeLockedAt: new Date().toISOString(),
          status: 'active', createdAt: new Date().toISOString(),
          pinSalt: salt, pinHash: pinHash(pin, salt),
          ipHash: hashSignal(String(req.ip || '')), deviceHash: hashSignal(String(req.body?.deviceId || '')),
        };
        audit(store, 'affiliate_joined_code_locked', email, affiliate.code);
        await saveStore(pool, store);
      } else {
        const expected = pinHash(pin, affiliate.pinSalt);
        if (expected.length !== affiliate.pinHash.length ||
            !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(affiliate.pinHash))) {
          const f = await recordLoginFailure('affiliate_pin', req, email, 'bad_pin');
          await firewallSleep(f.delayMs);
          return res.status(401).json({ success: false, error: 'PIN afiliator salah.' });
        }
        if (affiliate.status !== 'active')
          return res.status(403).json({ success: false, error: 'Akun afiliator sedang ditangguhkan. Hubungi admin.' });
        if (affiliate.codeLocked && isValidJargonPaymentId(affiliate.code)) {
          // Autolock: kode yang sudah terkunci tidak bisa diganti, oleh siapa pun.
          if (jargonPaymentId && jargonPaymentId !== affiliate.code)
            return res.status(409).json({ success: false, codeLocked: true, code: affiliate.code,
              error: `Kode referralmu sudah terkunci sama dengan user ID JargonPayment ${affiliate.code} dan tidak bisa diubah.` });
          affiliate.jargonPaymentId = affiliate.code;
        } else {
          // Afiliator lama (kode acak lama): ikat sekali ke user ID JargonPayment, lalu terkunci.
          if (!isValidJargonPaymentId(jargonPaymentId))
            return res.status(400).json({ success: false, needJargonPaymentId: true,
              error: 'Isi user ID JargonPayment milikmu (J00001 sampai J10000) sekali ini. ID ini menjadi kode referralmu dan langsung terkunci, tidak bisa diubah lagi.' });
          if (codeTaken(store, jargonPaymentId, email))
            return res.status(409).json({ success: false, error: 'ID JargonPayment ini sudah terikat ke afiliator lain.' });
          const legacyCode = affiliate.code;
          affiliate.legacyCode = legacyCode;
          affiliate.code = jargonPaymentId;
          affiliate.jargonPaymentId = jargonPaymentId;
          affiliate.codeLocked = true;
          affiliate.codeLockedAt = new Date().toISOString();
          // Atribusi lama ikut pindah agar referral yang sudah ada tetap menghasilkan komisi level 1.
          for (const attr of Object.values(store.attributions) as any[])
            if (attr.affiliateEmail === email) attr.code = jargonPaymentId;
          audit(store, 'affiliate_code_locked', email, `${legacyCode}->${jargonPaymentId}`);
          await saveStore(pool, store);
        }
      }
      await recordLoginSuccess('affiliate_pin', req, email);
      const sessCfg = await loadSessionSettings(pool);
      res.json({ success: true, token: signSession(email, sessCfg.affiliateHours), code: affiliate.code,
        jargonPaymentId: affiliate.jargonPaymentId || affiliate.code, codeLocked: true });
    } catch { res.status(500).json({ success: false, error: 'Gagal masuk dashboard afiliator.' }); }
  });

  app.get('/api/affiliate/me', auth, async (req: any, res) => {
    const store = await loadStore(pool);
    const a = store.affiliates[req.affiliateEmail];
    if (!a) return res.status(404).json({ success: false, error: 'Afiliator tidak ditemukan.' });
    const referrals = Object.entries(store.attributions)
      .filter(([, v]: any) => v.affiliateEmail === req.affiliateEmail)
      .map(([buyer, v]: any) => ({ buyer: maskEmail(buyer), firstAt: v.firstAt }));
    res.json({
      success: true, code: a.code, jargonPaymentId: a.jargonPaymentId || a.code,
      codeLocked: Boolean(a.codeLocked), level: 1, status: a.status, rate: AFFILIATE_COMMISSION_RATE,
      holdDays: AFFILIATE_HOLD_DAYS, minPayout: AFFILIATE_MIN_PAYOUT,
      // Saldo KOMISI afiliator saja, terpisah dari saldo/dompet member.
      balance: affiliateBalances(store, req.affiliateEmail),
      referrals,
      commissions: store.commissions.filter((c) => c.affiliateEmail === req.affiliateEmail)
        .map((c) => ({ ...c, buyerEmail: maskEmail(c.buyerEmail), status: commissionState(c) })).reverse(),
      payouts: store.payouts.filter((p) => p.affiliateEmail === req.affiliateEmail).reverse(),
    });
  });

  // Simulasi level 1 + pencairan ID terkunci. AMAN: hanya membaca saldo
  // komisi sendiri, tidak menulis DB, tidak membuat payout, tanpa PIN.
  // ID pencairan hasil simulasi selalu ID terkunci afiliator; ID lain yang
  // dikirim klien ditolak sama seperti pencairan asli.
  app.post('/api/affiliate/simulate', strict, auth, async (req: any, res) => {
    try {
      const store = await loadStore(pool);
      const a = store.affiliates[req.affiliateEmail];
      if (!a) return res.status(404).json({ success: false, error: 'Afiliator tidak ditemukan.' });
      const payoutId = normalizeJargonPaymentId(a.jargonPaymentId || a.code);
      if (!a.codeLocked || !isValidJargonPaymentId(payoutId))
        return res.status(400).json({ success: false, needJargonPaymentId: true,
          error: 'Kode referralmu belum terkunci ke user ID JargonPayment. Keluar lalu masuk lagi dan isi ID JargonPayment milikmu sekali untuk menguncinya.' });
      const requestedId = normalizeJargonPaymentId(req.body?.payoutId || req.body?.jargonPaymentId);
      if (requestedId && requestedId !== payoutId)
        return res.status(409).json({ success: false, codeLocked: true, code: payoutId,
          error: `ID pencairan terkunci sama dengan kode referral/user ID JargonPayment ${payoutId} dan tidak bisa diganti.` });
      const { available } = affiliateBalances(store, req.affiliateEmail);
      const result = simulateAffiliateLevel1({
        downlineLevel1: req.body?.downlineLevel1, planId: req.body?.planId,
        periods: req.body?.periods, payoutAmount: req.body?.payoutAmount,
        availableBalance: available,
      });
      res.json({ success: true, ...result, payoutId, code: payoutId, codeLocked: true,
        note: 'Simulasi saja: tidak ada pencairan diajukan, tidak ada saldo berubah, dan tidak ada uang bergerak. Komisi hanya level 1 (langsung), tidak ada level 2 dan seterusnya.' });
    } catch { res.status(500).json({ success: false, error: 'Gagal menjalankan simulasi afiliasi.' }); }
  });

  // Pencairan: ID selalu sama dengan kode referral/user ID JargonPayment yang
  // terkunci (J00001-J10000), tidak diisi bebas dan tidak bisa diganti.
  // Konfirmasi ulang PIN + persetujuan.
  app.post('/api/affiliate/payout', payoutLimiter, auth, async (req: any, res) => {
    try {
      const requestedId = normalizeJargonPaymentId(req.body?.payoutId || req.body?.jargonPaymentId);
      const amount = Math.round(Number(req.body?.amount));
      const pin = String(req.body?.pin || '');
      if (req.body?.confirm !== true)
        return res.status(400).json({ success: false, error: 'Konfirmasi pencairan wajib dicentang.' });
      const fwPay = await checkLoginAttempt('affiliate_pin', req, req.affiliateEmail);
      if (fwPay.blocked) {
        if (fwPay.retryAfterSec) res.setHeader('Retry-After', String(fwPay.retryAfterSec));
        return res.status(fwPay.status).json({ success: false, error: fwPay.error, retryAfterSec: fwPay.retryAfterSec });
      }
      const store = await loadStore(pool);
      const a = store.affiliates[req.affiliateEmail];
      if (!a || pinHash(pin, a.pinSalt) !== a.pinHash) {
        const f = await recordLoginFailure('affiliate_pin', req, req.affiliateEmail, 'bad_payout_pin');
        await firewallSleep(f.delayMs);
        return res.status(401).json({ success: false, error: 'Konfirmasi PIN salah.' });
      }
      await recordLoginSuccess('affiliate_pin', req, req.affiliateEmail);
      const payoutId = normalizeJargonPaymentId(a.jargonPaymentId || a.code);
      if (!a.codeLocked || !isValidJargonPaymentId(payoutId))
        return res.status(400).json({ success: false, needJargonPaymentId: true,
          error: 'Kode referralmu belum terkunci ke user ID JargonPayment. Keluar lalu masuk lagi dan isi ID JargonPayment milikmu sekali untuk menguncinya.' });
      if (requestedId && requestedId !== payoutId)
        return res.status(409).json({ success: false, codeLocked: true, code: payoutId,
          error: `ID pencairan terkunci sama dengan kode referral/user ID JargonPayment ${payoutId} dan tidak bisa diganti.` });
      if (!Number.isFinite(amount) || amount < AFFILIATE_MIN_PAYOUT)
        return res.status(400).json({ success: false, error: `Minimal pencairan Rp${AFFILIATE_MIN_PAYOUT.toLocaleString('id-ID')}.` });
      const { available } = affiliateBalances(store, req.affiliateEmail);
      if (amount > available)
        return res.status(400).json({ success: false, error: 'Saldo komisi tersedia tidak cukup (komisi masa tahan belum bisa dicairkan).' });
      const payout = { id: 'PAY-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
        payoutId, affiliateEmail: req.affiliateEmail, amount, status: 'pending',
        createdAt: new Date().toISOString() };
      store.payouts.push(payout);
      audit(store, 'payout_requested', req.affiliateEmail, `${payoutId}:${amount}`);
      await saveStore(pool, store);
      res.json({ success: true, payout });
    } catch { res.status(500).json({ success: false, error: 'Gagal mengajukan pencairan.' }); }
  });

  // ---- Admin (di belakang adminAuthMiddleware global /api/admin) ----
  // Privasi: hanya statistik agregat + saldo komisi afiliator untuk pencairan.
  // Tidak pernah membaca/menampilkan saldo dompet member per user.
  app.get('/api/admin/affiliate', async (_req, res) => {
    const store = await loadStore(pool);
    const totalUsers = await countRegisteredUsers(pool);
    const affiliates = Object.values(store.affiliates).map((a: any) => ({
      email: maskEmail(a.email), code: a.code, jargonPaymentId: a.jargonPaymentId || a.code,
      codeLocked: Boolean(a.codeLocked), status: a.status, createdAt: a.createdAt,
      referrals: Object.values(store.attributions).filter((v: any) => v.affiliateEmail === a.email).length,
      balance: affiliateBalances(store, a.email),
    }));
    res.json({
      success: true,
      stats: {
        totalUsers, totalAffiliates: affiliates.length,
        totalReferrals: Object.keys(store.attributions).length,
        totalCommission: store.commissions.filter((c) => c.status !== 'cancelled').reduce((s, c) => s + c.commission, 0),
        pendingPayouts: store.payouts.filter((p) => p.status === 'pending').length,
        pendingPayoutAmount: store.payouts.filter((p) => p.status === 'pending').reduce((s, p) => s + p.amount, 0),
      },
      affiliates,
      commissions: store.commissions.map((c) => ({ ...c, affiliateEmail: maskEmail(c.affiliateEmail), buyerEmail: maskEmail(c.buyerEmail), status: commissionState(c) })).reverse(),
      payouts: store.payouts.map((p) => ({ ...p, affiliateEmail: maskEmail(p.affiliateEmail) })).reverse(),
      audit: store.audit.slice(-100).reverse(),
    });
  });

  app.post('/api/admin/affiliate/payout/:id/decision', async (req, res) => {
    const decision = String(req.body?.decision || '');
    if (!['approved', 'rejected'].includes(decision))
      return res.status(400).json({ success: false, error: 'Keputusan tidak valid.' });
    const store = await loadStore(pool);
    const payout = store.payouts.find((p) => p.id === req.params.id);
    if (!payout || payout.status !== 'pending')
      return res.status(404).json({ success: false, error: 'Pencairan pending tidak ditemukan.' });
    payout.status = decision;
    payout.decidedAt = new Date().toISOString();
    payout.note = String(req.body?.note || '').slice(0, 200);
    audit(store, 'payout_' + decision, 'admin', `${payout.payoutId}:${payout.amount}`);
    await saveStore(pool, store);
    res.json({ success: true, payout: { ...payout, affiliateEmail: maskEmail(payout.affiliateEmail) } });
  });

  app.post('/api/admin/affiliate/commission/:id/decision', async (req, res) => {
    const decision = String(req.body?.decision || '');
    if (!['release', 'cancel'].includes(decision))
      return res.status(400).json({ success: false, error: 'Keputusan tidak valid.' });
    const store = await loadStore(pool);
    const c = store.commissions.find((x) => x.id === req.params.id);
    if (!c || !['flagged', 'pending'].includes(c.status))
      return res.status(404).json({ success: false, error: 'Komisi tidak ditemukan.' });
    c.status = decision === 'release' ? 'pending' : 'cancelled';
    audit(store, 'commission_' + decision, 'admin', c.id);
    await saveStore(pool, store);
    res.json({ success: true });
  });

  app.post('/api/admin/affiliate/:code/status', async (req, res) => {
    const status = String(req.body?.status || '');
    if (!['active', 'suspended'].includes(status))
      return res.status(400).json({ success: false, error: 'Status tidak valid.' });
    const store = await loadStore(pool);
    const a: any = Object.values(store.affiliates).find((x: any) => x.code === String(req.params.code).toUpperCase());
    if (!a) return res.status(404).json({ success: false, error: 'Afiliator tidak ditemukan.' });
    a.status = status;
    audit(store, 'affiliate_' + status, 'admin', a.code);
    await saveStore(pool, store);
    res.json({ success: true });
  });
}
