import crypto from 'crypto';
import type express from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { countRegisteredUsers } from './userCount';
import { loadSessionSettings } from './sessionSettings';
import { checkLoginAttempt, recordLoginFailure, recordLoginSuccess, sleep as firewallSleep } from './loginFirewall';
import { checkUserAccess } from './userAuth';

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
  commissionOutbox?: any[]; // antrean komisi callback yang belum berhasil diproses (retry)
  cancelledCommissionOrders?: any[]; // tombstone {merchantOrderId, reason, at}; format lama string = payment_failed
  payouts: any[];
  audit: any[];
  version?: number; // naik tiap mutasi tersimpan, untuk polling realtime klien
  updatedAt?: string;
};

const emptyStore = (): Store => ({ affiliates: {}, attributions: {}, commissions: [], commissionOutbox: [], cancelledCommissionOrders: [], payouts: [], audit: [], version: 0 });

function parseStore(data: any): Store {
  let d = data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
  if (!d || typeof d !== 'object') return emptyStore();
  // Deep clone wajib: mutasi store tidak boleh ikut mengubah salinan data
  // lama yang dipakai sebagai pembanding compare-and-swap.
  return { ...emptyStore(), ...JSON.parse(JSON.stringify(d)) };
}
async function loadStore(pool: any): Promise<Store> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [STORE_KEY]);
  return parseStore(r.rows[0]?.data);
}

// Error HTTP yang dilempar dari dalam mutasi atomik; mutasi dibatalkan
// (tidak ada yang disimpan) dan respons memakai status/body ini.
export class AffiliateHttpError extends Error {
  status: number; body: any;
  constructor(status: number, body: any) { super(body?.error || 'affiliate error'); this.status = status; this.body = body; }
}
const httpError = (status: number, body: any) => new AffiliateHttpError(status, body);

// Mutasi ATOMIK store afiliasi di Supabase (app_state, satu baris JSONB).
// Semua tulis (gabung/kunci kode, atribusi first-touch, komisi callback,
// pencairan, keputusan admin, status transfer) lewat sini dengan
// compare-and-swap: UPDATE hanya berhasil bila data masih persis seperti
// yang dibaca; bila worker/request lain menulis duluan, baca ulang dan
// ulangi mutasi dari data terbaru. Ini menutup race dobel pencairan
// (saldo dicek ulang di dalam CAS), atribusi dibajak request bersamaan,
// kode JargonPayment terikat dua afiliator, dan komisi dobel dari
// callback yang datang bersamaan. Pool aplikasi hanya mengekspos query()
// (tanpa client transaksi), jadi CAS adalah jalur atomik yang aman di sini.
async function mutateStore<T>(
  pool: any,
  fn: (store: Store) => { save: boolean; value: T },
): Promise<T> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [STORE_KEY]);
    const exists = r.rows.length > 0;
    const raw = exists ? r.rows[0].data : null;
    // Snapshot data lama SEBELUM mutasi, untuk pembanding CAS di bawah.
    const oldJson = exists ? (typeof raw === 'string' ? raw : JSON.stringify(raw)) : null;
    const store = parseStore(oldJson ? JSON.parse(oldJson) : null);
    const { save, value } = fn(store); // boleh melempar AffiliateHttpError -> batal, tanpa simpan
    if (!save) return value;
    store.audit = store.audit.slice(-500);
    store.version = (Number(store.version) || 0) + 1;
    store.updatedAt = new Date().toISOString();
    const next = JSON.stringify(store);
    let written: any;
    if (!exists) {
      written = await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO NOTHING RETURNING id`,
        [STORE_KEY, next],
      );
    } else {
      written = await pool.query(
        `UPDATE app_state SET data = $2::jsonb, updated_at = NOW()
         WHERE id = $1 AND data IS NOT DISTINCT FROM $3::jsonb RETURNING id`,
        [STORE_KEY, next, oldJson],
      );
    }
    if (written.rows.length > 0) return value;
    // Kalah race: request lain menulis lebih dulu. Jeda kecil lalu ulangi
    // dari data terbaru; fn wajib idempoten terhadap store segar.
    await new Promise((resolve) => setTimeout(resolve, 30 + attempt * 40));
  }
  throw httpError(409, { success: false, error: 'Data afiliasi sedang berubah bersamaan. Coba lagi sebentar lagi.' });
}
const audit = (store: Store, action: string, actor: string, detail: string) =>
  store.audit.push({ at: new Date().toISOString(), action, actor: maskEmail(actor), detail });

// Tombstone pembatalan WAJIB membawa alasan. Format lama hanya string ID
// (satu-satunya pemanggil saat itu payment_failed), jadi string lama dibaca
// sebagai payment_failed agar SUCCESS telat yang sah tetap bisa revival.
// Alasan lain (refund/chargeback/admin_cancelled/dll) TIDAK PERNAH revival:
// dulu tombstone refund tanpa baris komisi ikut terhapus oleh SUCCESS telat
// lalu komisi tercipta lagi, padahal uangnya sudah dikembalikan.
// Objek tombstone tanpa alasan BUKAN format lama: fail-closed sebagai
// unknown_cancelled, jangan ditebak payment_failed. Duplikat tombstone
// untuk order yang sama (data lama/merge) wajib dibaca semuanya: satu
// refund di antara payment_failed tetap mengunci, urutan array tidak
// boleh menentukan komisi hidup lagi.
const normalizeCancelReason = (reason: any): string => {
  const r = String(reason || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (['payment_failed', 'failed', 'failure', 'expired', 'payment_expired'].includes(r)) return 'payment_failed';
  if (['charge_back', 'chargeback'].includes(r)) return 'chargeback';
  if (['refund', 'refunded'].includes(r)) return 'refund';
  if (['admin', 'admin_cancel', 'admin_canceled', 'admin_cancelled'].includes(r)) return 'admin_cancelled';
  return r || 'unknown_cancelled';
};
const sameOrderId = (a: any, b: any) => String(a || '').trim() === String(b || '').trim() && Boolean(String(a || '').trim());
const tombstoneOrderId = (entry: any) =>
  (typeof entry === 'string' ? entry : String(entry?.merchantOrderId || '')).trim();
const tombstoneReason = (entry: any) =>
  typeof entry === 'string' ? 'payment_failed' : normalizeCancelReason(entry?.reason);
const findTombstone = (store: Store, merchantOrderId: string) =>
  (store.cancelledCommissionOrders || []).find((e: any) => sameOrderId(tombstoneOrderId(e), merchantOrderId));
const hasTombstone = (store: Store, merchantOrderId: string) => Boolean(findTombstone(store, merchantOrderId));
const hasNonRevivableTombstone = (store: Store, merchantOrderId: string) =>
  (store.cancelledCommissionOrders || []).some((e: any) =>
    sameOrderId(tombstoneOrderId(e), merchantOrderId) && tombstoneReason(e) !== 'payment_failed');
// Satukan duplikat per order dengan alasan terkuat: non-revivable menang
// atas payment_failed, alasan non-revivable tidak pernah diturunkan.
const dedupeTombstones = (store: Store): boolean => {
  const byId = new Map<string, any>();
  let changed = false;
  for (const entry of store.cancelledCommissionOrders || []) {
    const id = tombstoneOrderId(entry);
    if (!id) { changed = true; continue; }
    const normalized = { merchantOrderId: id, reason: tombstoneReason(entry), at: entry?.at || new Date().toISOString() };
    const existing = byId.get(id);
    if (!existing) { byId.set(id, normalized); if (entry !== normalized && (typeof entry === 'string' || entry.merchantOrderId !== id || entry.reason !== normalized.reason)) changed = true; continue; }
    changed = true;
    if (existing.reason === 'payment_failed' && normalized.reason !== 'payment_failed') byId.set(id, normalized);
  }
  const deduped = [...byId.values()];
  if (deduped.length !== (store.cancelledCommissionOrders || []).length) changed = true;
  store.cancelledCommissionOrders = deduped;
  return changed;
};
const pruneTombstones = (store: Store) => {
  dedupeTombstones(store);
  // Cap 1000 hanya membuang tombstone payment_failed tertua. Tombstone
  // refund/chargeback/admin tidak boleh kedaluwarsa oleh cap: order-nya
  // masih SUCCESS di transaksi, polling berikutnya memanggil record lagi
  // dan komisi tanpa baris akan tercipta ulang bila tombstone hilang.
  while (store.cancelledCommissionOrders.length > 1000) {
    const idx = store.cancelledCommissionOrders.findIndex((e: any) => tombstoneReason(e) === 'payment_failed');
    if (idx < 0) break;
    store.cancelledCommissionOrders.splice(idx, 1);
  }
};
const upsertTombstone = (store: Store, merchantOrderId: string, reason: string): boolean => {
  const id = String(merchantOrderId || '').trim();
  if (!id) return false;
  const normalizedReason = normalizeCancelReason(reason);
  store.cancelledCommissionOrders = store.cancelledCommissionOrders || [];
  let changed = dedupeTombstones(store);
  const idx = store.cancelledCommissionOrders.findIndex((e: any) => sameOrderId(tombstoneOrderId(e), id));
  if (idx < 0) {
    store.cancelledCommissionOrders.push({ merchantOrderId: id, reason: normalizedReason, at: new Date().toISOString() });
    pruneTombstones(store);
    return true;
  }
  const existingReason = tombstoneReason(store.cancelledCommissionOrders[idx]);
  // Upgrade alasan: FAILED dulu lalu refund/chargeback/admin sebelum
  // SUCCESS telat tiba harus mengunci revival. Sebaliknya alasan
  // non-revivable tidak pernah diturunkan jadi payment_failed.
  if (existingReason === 'payment_failed' && normalizedReason !== 'payment_failed') {
    store.cancelledCommissionOrders[idx] = { merchantOrderId: id, reason: normalizedReason, at: new Date().toISOString() };
    return true;
  }
  return changed;
};
// Revival SUCCESS telat: hanya bila SEMUA tombstone order ini
// payment_failed dan tidak ada baris cancelled beralasan lain/tanpa
// alasan (batal admin format lama). Mengembalikan true bila tombstone
// dicabut (pemanggil wajib save:true agar tidak dibuang mutateStore).
const reviveLateSuccessCommission = (store: Store, tx: any): boolean => {
  if (String(tx?.status || '').trim().toUpperCase() !== 'SUCCESS') return false;
  const id = String(tx?.merchantOrderId || '').trim();
  if (!id) return false;
  const tombstones = (store.cancelledCommissionOrders || [])
    .filter((e: any) => sameOrderId(tombstoneOrderId(e), id));
  if (!tombstones.length || tombstones.some((e: any) => tombstoneReason(e) !== 'payment_failed')) return false;
  if (store.commissions.some((c) => sameOrderId(c.merchantOrderId, id)
      && c.status === 'cancelled' && normalizeCancelReason(c.cancelReason) !== 'payment_failed')) return false;
  store.cancelledCommissionOrders = (store.cancelledCommissionOrders || [])
    .filter((e: any) => !sameOrderId(tombstoneOrderId(e), id));
  for (const c of store.commissions) {
    if (sameOrderId(c.merchantOrderId, id) && c.status === 'cancelled' && normalizeCancelReason(c.cancelReason) === 'payment_failed') {
      c.status = c.cancelledFrom === 'flagged' ? 'flagged' : 'pending';
      delete c.cancelReason; delete c.cancelledFrom;
    }
  }
  audit(store, 'commission_revived_late_success', 'system', id);
  return true;
};

export const maskEmail = (email: string) => {
  const [u, d] = String(email || '').split('@');
  if (!d) return '***';
  return `${u.slice(0, 2)}***@${d}`;
};
const hashSignal = (v: string) =>
  v ? crypto.createHash('sha256').update(`aff:${v}`).digest('hex').slice(0, 24) : '';
const pinHash = (pin: string, salt: string) =>
  crypto.scryptSync(pin, salt, 32).toString('hex');
// Perbandingan PIN selalu timing-safe (login, pencairan, ganti PIN).
const pinMatches = (pin: string, affiliate: any) => {
  if (!affiliate?.pinSalt || !affiliate?.pinHash || !/^\d{6}$/.test(pin)) return false;
  const expected = pinHash(pin, affiliate.pinSalt);
  return expected.length === affiliate.pinHash.length &&
    crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(affiliate.pinHash));
};
const sessionSecret = () => {
  const secret = process.env.ADMIN_SESSION_SECRET || process.env.ENCRYPTION_KEY;
  if (secret) return secret;
  // Fail-closed: di production token sesi TIDAK boleh ditandatangani secret
  // bawaan yang diketahui publik (token bisa dipalsukan siapa pun).
  if (process.env.NODE_ENV === 'production')
    throw new Error('ADMIN_SESSION_SECRET/ENCRYPTION_KEY belum terpasang untuk sesi afiliator.');
  return 'portaluang-affiliate-dev-secret';
};
function signSession(email: string, hours = 12) {
  const payload = Buffer.from(JSON.stringify({ email, exp: Date.now() + hours * 3600 * 1000, scope: 'affiliate' })).toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function verifySession(token: string): string | null {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  let expected: string;
  try { expected = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url'); }
  catch { return null; } // secret belum terpasang di production: semua sesi ditolak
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

// Status transfer pencairan: pending (menunggu keputusan admin) ->
// approved + awaiting_transfer (disetujui, admin belum mentransfer saldo
// JargonPayment) -> transferred (sudah ditransfer manual) / transfer_failed
// (gagal, admin bisa tandai ulang setelah mencoba lagi). Data lama yang
// approved tanpa transferStatus dianggap sudah ditransfer (perilaku lama).
export const payoutTransferStatus = (p: any) =>
  p.status === 'approved' ? (p.transferStatus || 'transferred') : p.status;

// Privasi admin: respons admin hanya field yang perlu untuk approval/transfer.
// idempotencyKey dan field internal lain tidak pernah ikut terkirim.
const publicPayout = (p: any) => ({
  id: p.id, payoutId: p.payoutId, affiliateEmail: maskEmail(p.affiliateEmail),
  amount: p.amount, status: p.status, transferStatus: payoutTransferStatus(p),
  createdAt: p.createdAt, decidedAt: p.decidedAt, note: p.note || '',
  transferReference: p.transferReference || '', transferNote: p.transferNote || '',
  transferUpdatedAt: p.transferUpdatedAt, transferredAt: p.transferredAt,
});
const publicCommission = (c: any) => ({
  id: c.id, merchantOrderId: c.merchantOrderId,
  affiliateEmail: maskEmail(c.affiliateEmail), buyerEmail: maskEmail(c.buyerEmail),
  planId: c.planId, amount: c.amount, rate: c.rate, commission: c.commission,
  status: commissionState(c), level: c.level || 1, isRenewal: Boolean(c.isRenewal),
  createdAt: c.createdAt, availableAt: c.availableAt,
});

export function affiliateBalances(store: Store, email: string) {
  let pending = 0, available = 0, paid = 0, awaitingTransfer = 0;
  for (const c of store.commissions.filter((x) => x.affiliateEmail === email)) {
    const s = commissionState(c);
    if (s === 'pending') pending += c.commission;
    else if (s === 'available') available += c.commission;
  }
  for (const p of store.payouts.filter((x) => x.affiliateEmail === email)) {
    if (p.status === 'pending' || p.status === 'approved') available -= p.amount;
    if (p.status === 'approved' && payoutTransferStatus(p) === 'transferred') paid += p.amount;
    if (p.status === 'approved' && payoutTransferStatus(p) !== 'transferred') awaitingTransfer += p.amount;
  }
  // Defisit = komisi dibatalkan (refund) setelah dipakai pencairan: tercatat
  // sebagai utang saldo, pencairan baru ditahan sampai tertutup komisi baru.
  return { pending, available: Math.max(0, available), deficit: Math.max(0, -available), paid, awaitingTransfer };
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
  payoutAmount?: any; availableBalance?: any; deficit?: any; affiliateStatus?: any; planPrice?: any;
}) {
  const clampInt = (v: any, min: number, max: number, dflt: number) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
  };
  const downlineLevel1 = clampInt(input.downlineLevel1, 0, 100000, 0);
  const periods = clampInt(input.periods, 1, 120, 1);
  const planId = PAID_PLANS.has(String(input.planId)) ? String(input.planId) : '';
  const planValid = Boolean(planId);
  const suppliedPrice = Math.floor(Number(input.planPrice));
  const planPrice = !planValid ? 0 : (Number.isFinite(suppliedPrice) && suppliedPrice > 0 ? Math.min(suppliedPrice, 1000000000) : AFFILIATE_PLAN_PRICES[planId]);
  const commissionPerPayment = Math.floor(planPrice * AFFILIATE_COMMISSION_RATE);
  const commissionPerPeriod = commissionPerPayment * downlineLevel1;
  const totalCommission = commissionPerPeriod * periods;
  const availableBalance = Math.max(0, Math.floor(Number(input.availableBalance) || 0));
  const deficit = Math.max(0, Math.floor(Number(input.deficit) || 0));
  const simulatedAvailable = Math.max(0, availableBalance + totalCommission - deficit);
  const rawPayout = Number(input.payoutAmount);
  const payoutAmount = Number.isFinite(rawPayout) ? Math.min(1000000000000, Math.max(0, Math.floor(rawPayout))) : 0;
  const payoutChecks = {
    meetsMinimum: payoutAmount >= AFFILIATE_MIN_PAYOUT,
    withinSimulatedAvailable: payoutAmount <= simulatedAvailable,
    deficitCovered: totalCommission + availableBalance >= deficit,
    affiliateActive: !input.affiliateStatus || input.affiliateStatus === 'active',
  };
  return {
    simulation: true, level: 1, rate: AFFILIATE_COMMISSION_RATE,
    downlineLevel1, downlineLevel2Commission: 0,
    planId, planValid, planPrice, periods,
    commissionPerPayment, commissionPerPeriod, totalCommission,
    holdDays: AFFILIATE_HOLD_DAYS, minPayout: AFFILIATE_MIN_PAYOUT,
    availableBalance, deficit, simulatedAvailable, payoutAmount,
    payoutEligible: planValid && payoutChecks.meetsMinimum && payoutChecks.withinSimulatedAvailable && payoutChecks.deficitCovered && payoutChecks.affiliateActive,
    payoutChecks,
    remainingAfterPayout: Math.max(0, simulatedAvailable - payoutAmount),
  };
}

// Dipanggil HANYA dari callback pembayaran sukses terverifikasi.
// Outbox: transaksi masuk antrean commissionOutbox dulu (idempoten per
// merchantOrderId), lalu diproses atomik (CAS). Bila pemrosesan gagal,
// antrean tetap tersimpan dan dicoba lagi berkala oleh
// processAffiliateCommissionOutbox, jadi komisi tidak hilang diam-diam
// hanya karena error sesaat. Komisi dobel tetap mustahil: cek
// merchantOrderId di dalam mutasi yang sama dengan pembuatan komisi.
async function processCommissionTx(pool: any, tx: any): Promise<boolean> {
  const buyer = String(tx.email || tx.userId || '').toLowerCase().trim();
  await mutateStore(pool, (store) => {
    const prevEntry = (store.commissionOutbox || []).find((o: any) => o.merchantOrderId === tx.merchantOrderId);
    const prevAttempts = Number(prevEntry?.attempts) || 0;
    store.commissionOutbox = (store.commissionOutbox || []).filter((o: any) => o.merchantOrderId !== tx.merchantOrderId);
    // SUCCESS telat yang masuk lewat retry outbox (bukan record baru):
    // hidupkan komisi cancelled payment_failed + cabut tombstone di
    // mutasi yang sama. Tombstone refund/chargeback/admin tetap mengunci
    // (helper memeriksa alasan, bukan sekadar keberadaan tombstone).
    reviveLateSuccessCommission(store, tx);
    if (hasTombstone(store, tx.merchantOrderId))
      return { save: true, value: null }; // pembayaran dibatalkan/gagal: komisi tidak boleh hidup lagi dari retry
    if (store.commissions.some((c) => c.merchantOrderId === tx.merchantOrderId))
      return { save: true, value: null }; // idempotent, antrean dibersihkan (revival di atas ikut tersimpan: save:true)
    const attr = store.attributions[buyer];
    const code = String(attr?.code || tx.affiliateCode || '').toUpperCase(); // first-touch menang, perpanjangan tidak bisa dibajak kode lain
    const affiliate: any = Object.values(store.affiliates).find((a: any) => a.code === code);
    if (!code) return { save: true, value: null }; // tanpa kode ajakan: permanen, antrean dibersihkan
    // Atribusi first-touch yang baru dicatat SESUDAH pembayaran lunas
    // tidak berhak komisi pembayaran itu (retry outbox afiliator
    // suspended bisa berhari-hari: jendela backdating). Kode yang
    // memang tersimpan di transaksi saat checkout tetap sah.
    const paidAtCheck = new Date(tx.paidAt || tx.createdAt || 0).getTime();
    const attrFirstAt = new Date(attr?.firstAt || 0).getTime();
    if (attr && attr.code === code && String(tx.affiliateCode || '').toUpperCase() !== code
        && Number.isFinite(paidAtCheck) && paidAtCheck > 0
        && Number.isFinite(attrFirstAt) && attrFirstAt > paidAtCheck + 5 * 60000) {
      audit(store, 'commission_rejected_late_attribution', buyer, tx.merchantOrderId);
      return { save: true, value: null };
    }
    if (!affiliate || affiliate.status !== 'active') {
      // Afiliator ditangguhkan/belum terdaftar saat callback: jangan buang
      // komisi permanen, kembalikan ke outbox untuk retry berkala.
      store.commissionOutbox = store.commissionOutbox || [];
      if (!store.commissionOutbox.some((o: any) => o.merchantOrderId === tx.merchantOrderId))
        store.commissionOutbox.push({ merchantOrderId: tx.merchantOrderId, tx: { merchantOrderId: tx.merchantOrderId, email: buyer, planId: tx.planId, paidAt: tx.paidAt || tx.createdAt || undefined, amount: Math.round(Number(tx.amount)), affiliateCode: code, status: tx.status || undefined }, attempts: prevAttempts + 1, queuedAt: prevEntry?.queuedAt || new Date().toISOString() });
      return { save: true, value: null };
    }
    if (affiliate.email === buyer) {
      audit(store, 'commission_rejected_self', buyer, tx.merchantOrderId);
      return { save: true, value: null };
    }
    const flagged = Boolean(
      (attr?.ipHash && affiliate.ipHash && attr.ipHash === affiliate.ipHash) ||
      (attr?.deviceHash && affiliate.deviceHash && attr.deviceHash === affiliate.deviceHash),
    );
    const now = new Date();
    // Masa tahan dihitung dari tanggal pembayaran terverifikasi, bukan dari
    // waktu outbox berhasil diproses (retry tidak memperpanjang masa tahan).
    const paidAtRaw = new Date(tx.paidAt || tx.createdAt || now);
    const paidAt = Number.isFinite(paidAtRaw.getTime()) && paidAtRaw.getTime() <= now.getTime() + 5 * 60000 ? paidAtRaw : now;
    const priorCount = store.commissions.filter((c) => c.buyerEmail === buyer && c.affiliateEmail === affiliate.email && c.status !== 'cancelled').length;
    // Level 1 saja: komisi hanya ke afiliator yang langsung mengajak pembeli.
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
      createdAt: paidAt.toISOString(),
      availableAt: new Date(paidAt.getTime() + AFFILIATE_HOLD_DAYS * 86400000).toISOString(),
    });
    audit(store, flagged ? 'commission_flagged' : 'commission_pending', affiliate.email, `${tx.merchantOrderId}:recurring-${priorCount + 1}`);
    return { save: true, value: null };
  });
  return true;
}

export async function processAffiliateCommissionOutbox(pool: any): Promise<number> {
  let done = 0;
  try {
    const store = await loadStore(pool);
    for (const entry of (store.commissionOutbox || []).slice(0, 50)) {
      try { await processCommissionTx(pool, entry.tx); done++; }
      catch (e) {
        console.error('[affiliate] outbox retry failed', entry.merchantOrderId, e);
        await mutateStore(pool, (st) => {
          const o = (st.commissionOutbox || []).find((x: any) => x.merchantOrderId === entry.merchantOrderId);
          if (o) { o.attempts = (Number(o.attempts) || 0) + 1; o.lastErrorAt = new Date().toISOString(); }
          return { save: Boolean(o), value: null };
        }).catch(() => {});
      }
    }
  } catch (e) { console.error('[affiliate] outbox scan failed', e); }
  return done;
}

export async function recordAffiliateCommission(pool: any, tx: any) {
  try {
    if (!tx || tx.env === 'compensation' || tx.isCompensation) return;
    // Paket custom buatan admin yang dibayar terverifikasi juga berhak
    // komisi 30% level 1, sama seperti aktivasi langganannya; yang
    // ditolak hanya trial/slug tidak sah/nominal nol.
    const commissionPlanId = String(tx.planId || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(commissionPlanId) || commissionPlanId === 'free_trial' || !(Number(tx.amount) > 0)) return;
    const buyer = String(tx.email || tx.userId || '').toLowerCase().trim();
    if (!buyer || !tx.merchantOrderId) return;
    // 1) Masuk outbox dulu (idempoten): jejak persisten sebelum diproses.
    await mutateStore(pool, (store) => {
      // SUCCESS telat sesudah callback FAILED/EXPIRED: tombstone lama
      // tidak boleh membunuh komisi pembayaran yang terbukti lunas.
      // KRITIS: revival wajib save:true — versi sebelumnya return
      // save:false di cabang komisi-sudah-ada, sehingga pencabutan
      // tombstone + penghidupan komisi dibuang mutateStore dan
      // komisi tetap cancelled selamanya (kasus utama revival).
      // Helper hanya mencabut tombstone payment_failed; tombstone
      // refund/chargeback/admin tetap ada dan cabang di bawah menolak.
      const revived = reviveLateSuccessCommission(store, tx);
      if (hasTombstone(store, tx.merchantOrderId)) return { save: revived, value: null };
      store.commissionOutbox = store.commissionOutbox || [];
      if (store.commissions.some((c) => c.merchantOrderId === tx.merchantOrderId)) return { save: revived, value: null };
      if (store.commissionOutbox.some((o: any) => o.merchantOrderId === tx.merchantOrderId)) return { save: revived, value: null };
      store.commissionOutbox.push({ merchantOrderId: tx.merchantOrderId, tx: {
        merchantOrderId: tx.merchantOrderId, email: buyer, planId: tx.planId, paidAt: tx.paidAt || tx.createdAt || undefined,
        amount: Math.round(Number(tx.amount)), affiliateCode: tx.affiliateCode || undefined, status: tx.status || undefined,
      }, attempts: 0, queuedAt: new Date().toISOString() });
      return { save: true, value: null };
    });
    // 2) Proses sekarang; gagal = tetap di outbox untuk retry berkala.
    await processCommissionTx(pool, tx);
  } catch (e) { console.error('[affiliate] record commission failed, stays in outbox', e); }
}

// Refund/chargeback/gagal setelah sukses: komisi belum cair dibatalkan.
// Atomik agar tidak menimpa mutasi bersamaan (pencairan/keputusan admin).
export async function cancelAffiliateCommission(pool: any, merchantOrderId: string, reason: string) {
  try {
    const id = String(merchantOrderId || '').trim();
    if (!id) return;
    // Alasan kosong/asing fail-closed non-revivable, bukan ditebak
    // payment_failed; alias refund/chargeback dinormalkan.
    const cancelReason = normalizeCancelReason(reason);
    await mutateStore(pool, (store) => {
      let changed = false;
      for (const c of store.commissions) {
        if (!sameOrderId(c.merchantOrderId, id)) continue;
        if (['pending', 'flagged'].includes(c.status)) {
          c.cancelledFrom = c.status; // revival SUCCESS telat mengembalikan flagged, bukan lolos jadi pending
          c.status = 'cancelled'; c.cancelReason = cancelReason; changed = true;
        } else if (c.status === 'cancelled' && cancelReason !== 'payment_failed'
            && normalizeCancelReason(c.cancelReason) === 'payment_failed') {
          // FAILED dulu, refund/chargeback menyusul sebelum SUCCESS telat:
          // upgrade alasan agar revival tidak menghidupkan komisi refund.
          // Alasan non-revivable lama tidak pernah diturunkan. Baris
          // cancelled tanpa alasan (batal admin lama) tidak ditimpa:
          // sudah non-revivable dan audit asalnya dipertahankan.
          c.cancelReason = cancelReason; changed = true;
        }
      }
      // Komisi yang masih di outbox (belum sempat diproses) dulu tidak
      // ikut batal: retry berkala membuatnya sesudah pembayaran gagal.
      // Buang antreannya + pasang tombstone agar record/retry berikutnya
      // tidak menghidupkannya lagi.
      const beforeOutbox = (store.commissionOutbox || []).length;
      store.commissionOutbox = (store.commissionOutbox || []).filter((o: any) => !sameOrderId(o.merchantOrderId, id));
      if (store.commissionOutbox.length !== beforeOutbox) changed = true;
      if (upsertTombstone(store, id, cancelReason)) changed = true;
      if (changed) audit(store, 'commission_cancelled', 'system', `${id}:${cancelReason}`);
      return { save: changed, value: null };
    });
  } catch (e) { console.error('[affiliate] cancel commission failed', e); }
}

export function registerAffiliateRoutes(app: express.Express, pool: any) {
  // Retry outbox komisi berkala (60 detik): komisi callback yang gagal
  // diproses tidak hilang, dicoba lagi sampai berhasil.
  const outboxTimer = setInterval(() => { processAffiliateCommissionOutbox(pool).catch(() => {}); }, 60000);
  if (typeof (outboxTimer as any).unref === 'function') (outboxTimer as any).unref();
  setTimeout(() => { processAffiliateCommissionOutbox(pool).catch(() => {}); }, 15000).unref?.();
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

  // Atribusi referral first-touch: satu akun pembeli hanya satu afiliator,
  // tidak bisa diganti. Atomik (CAS): dua request bersamaan dengan kode
  // berbeda, yang pertama tersimpan menang dan yang lain menerima kode
  // pemenang sebagai alreadyAttributed, bukan menimpa atribusi.
  app.post('/api/affiliate/attribute', strict, async (req, res) => {
    try {
      const code = String(req.body?.code || '').trim().toUpperCase();
      const buyer = String(req.body?.email || '').toLowerCase().trim();
      if (!code || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(buyer))
        return res.status(400).json({ success: false, error: 'Kode referral atau email tidak valid.' });
      // Atribusi first-touch tidak bisa diracuni orang lain: hanya pembeli
      // sendiri (token member sah untuk email itu) yang boleh mengunci
      // atribusi emailnya. Tahu email orang saja tidak cukup.
      const buyerAccess = await checkUserAccess(pool, req, buyer);
      if (!buyerAccess.ok)
        return res.status(buyerAccess.status).json({ success: false, code: buyerAccess.code,
          error: 'Atribusi referral hanya bisa dicatat setelah kamu login sebagai member Portal Uang dengan email yang sama.' });
      const result = await mutateStore(pool, (store) => {
        if (store.attributions[buyer])
          return { save: false, value: { alreadyAttributed: true, code: store.attributions[buyer].code } };
        const affiliate: any = Object.values(store.affiliates).find((a: any) => a.code === code && a.status === 'active');
        if (!affiliate) throw httpError(404, { success: false, error: 'Kode referral tidak ditemukan.' });
        if (affiliate.email === buyer) throw httpError(400, { success: false, error: 'Tidak bisa memakai kode referral sendiri.' });
        store.attributions[buyer] = {
          code, affiliateEmail: affiliate.email, firstAt: new Date().toISOString(),
          ipHash: hashSignal(String(req.ip || '')), deviceHash: hashSignal(String(req.body?.deviceId || '')),
        };
        audit(store, 'attribution', buyer, code);
        return { save: true, value: { alreadyAttributed: false, code } };
      });
      res.json({ success: true, ...result });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal mencatat referral.' });
    }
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
  // Gabung baru & pengikatan kode lama atomik (CAS): kode JargonPayment tidak
  // bisa terikat ke dua afiliator oleh request bersamaan, dan submit dobel
  // gabung dengan PIN sama tetap login (idempoten), PIN beda ditolak.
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
      const badPin = async () => {
        const f = await recordLoginFailure('affiliate_pin', req, email, 'bad_pin');
        await firewallSleep(f.delayMs);
        return res.status(401).json({ success: false, error: 'PIN afiliator salah.' });
      };
      const existing = (await loadStore(pool)).affiliates[email];
      // Klaim PIN pertama & pengikatan kode lama wajib token member sah:
      // orang lain yang hanya tahu email member tidak bisa membuat PIN
      // afiliator dan mengunci nomor JargonPayment atas nama member itu.
      // Login afiliator yang sudah terkunci tetap email + PIN seperti biasa.
      const needsMemberClaim = !existing || !(existing.codeLocked && isValidJargonPaymentId(existing.code));
      if (needsMemberClaim) {
        const memberAccess = await checkUserAccess(pool, req, email);
        if (!memberAccess.ok)
          return res.status(memberAccess.status).json({ success: false, code: memberAccess.code, needMemberLogin: true,
            error: 'Untuk gabung afiliasi pertama kali, login dulu sebagai member Portal Uang di browser ini dengan email yang sama, lalu buat PIN afiliator. Ini mencegah orang lain mengklaim akun afiliasimu.' });
      }
      let affiliate: any;
      if (!existing) {
        if (!isValidJargonPaymentId(jargonPaymentId))
          return res.status(400).json({ success: false, needJargonPaymentId: true,
            error: 'Isi user ID JargonPayment milikmu (J00001 sampai J10000). ID ini menjadi kode referralmu dan terkunci, tidak bisa diubah.' });
        affiliate = await mutateStore(pool, (store) => {
          const raced = store.affiliates[email];
          if (raced) {
            // Request gabung bersamaan sudah membuat akun ini: hanya PIN yang
            // sama yang boleh lanjut login, selain itu PIN salah.
            if (!pinMatches(pin, raced)) throw httpError(401, { success: false, error: 'PIN afiliator salah.', badPin: true });
            return { save: false, value: raced };
          }
          if (codeTaken(store, jargonPaymentId))
            throw httpError(409, { success: false, error: 'ID JargonPayment ini sudah terikat ke afiliator lain.' });
          const salt = crypto.randomBytes(8).toString('hex');
          const created = {
            email, code: jargonPaymentId, jargonPaymentId, codeLocked: true,
            codeLockedAt: new Date().toISOString(),
            status: 'active', createdAt: new Date().toISOString(),
            pinSalt: salt, pinHash: pinHash(pin, salt),
            ipHash: hashSignal(String(req.ip || '')), deviceHash: hashSignal(String(req.body?.deviceId || '')),
          };
          store.affiliates[email] = created;
          audit(store, 'affiliate_joined_code_locked', email, created.code);
          return { save: true, value: created };
        }).catch((e: any) => { if (e?.body?.badPin) return null; throw e; });
        if (!affiliate) return badPin();
      } else {
        if (!pinMatches(pin, existing)) return badPin();
        if (existing.status !== 'active')
          return res.status(403).json({ success: false, error: 'Akun afiliator sedang ditangguhkan. Hubungi admin.' });
        if (existing.codeLocked && isValidJargonPaymentId(existing.code)) {
          // Autolock: kode yang sudah terkunci tidak bisa diganti, oleh siapa pun.
          if (jargonPaymentId && jargonPaymentId !== existing.code)
            return res.status(409).json({ success: false, codeLocked: true, code: existing.code,
              error: `Kode referralmu sudah terkunci sama dengan user ID JargonPayment ${existing.code} dan tidak bisa diubah.` });
          affiliate = { ...existing, jargonPaymentId: existing.code };
        } else {
          // Afiliator lama (kode acak lama): ikat sekali ke user ID JargonPayment, lalu terkunci. Atomik.
          if (!isValidJargonPaymentId(jargonPaymentId))
            return res.status(400).json({ success: false, needJargonPaymentId: true,
              error: 'Isi user ID JargonPayment milikmu (J00001 sampai J10000) sekali ini. ID ini menjadi kode referralmu dan langsung terkunci, tidak bisa diubah lagi.' });
          affiliate = await mutateStore(pool, (store) => {
            const a = store.affiliates[email];
            if (!a) throw httpError(404, { success: false, error: 'Afiliator tidak ditemukan.' });
            if (!pinMatches(pin, a)) throw httpError(401, { success: false, error: 'PIN afiliator salah.', badPin: true });
            if (a.codeLocked && isValidJargonPaymentId(a.code)) {
              if (jargonPaymentId !== a.code)
                throw httpError(409, { success: false, codeLocked: true, code: a.code,
                  error: `Kode referralmu sudah terkunci sama dengan user ID JargonPayment ${a.code} dan tidak bisa diubah.` });
              return { save: false, value: a };
            }
            if (codeTaken(store, jargonPaymentId, email))
              throw httpError(409, { success: false, error: 'ID JargonPayment ini sudah terikat ke afiliator lain.' });
            const legacyCode = a.code;
            a.legacyCode = legacyCode;
            a.code = jargonPaymentId;
            a.jargonPaymentId = jargonPaymentId;
            a.codeLocked = true;
            a.codeLockedAt = new Date().toISOString();
            // Atribusi lama ikut pindah agar referral yang sudah ada tetap menghasilkan komisi level 1.
            for (const attr of Object.values(store.attributions) as any[])
              if (attr.affiliateEmail === email) attr.code = jargonPaymentId;
            audit(store, 'affiliate_code_locked', email, `${legacyCode}->${jargonPaymentId}`);
            return { save: true, value: a };
          }).catch((e: any) => { if (e?.body?.badPin) return null; throw e; });
          if (!affiliate) return badPin();
        }
      }
      await recordLoginSuccess('affiliate_pin', req, email);
      const sessCfg = await loadSessionSettings(pool);
      res.json({ success: true, token: signSession(email, sessCfg.affiliateHours), code: affiliate.code,
        jargonPaymentId: affiliate.jargonPaymentId || affiliate.code, codeLocked: true });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal masuk dashboard afiliator.' });
    }
  });

  // Ganti PIN afiliator: wajib PIN saat ini, atomik, firewall sama seperti
  // login PIN. Sesi yang sedang berjalan tetap berlaku sampai kedaluwarsa.
  app.post('/api/affiliate/pin', strict, auth, async (req: any, res) => {
    try {
      const currentPin = String(req.body?.currentPin || '');
      const newPin = String(req.body?.newPin || '');
      if (!/^\d{6}$/.test(currentPin) || !/^\d{6}$/.test(newPin))
        return res.status(400).json({ success: false, error: 'PIN saat ini dan PIN baru harus 6 digit angka.' });
      if (currentPin === newPin)
        return res.status(400).json({ success: false, error: 'PIN baru harus berbeda dari PIN saat ini.' });
      const fw = await checkLoginAttempt('affiliate_pin', req, req.affiliateEmail);
      if (fw.blocked) {
        if (fw.retryAfterSec) res.setHeader('Retry-After', String(fw.retryAfterSec));
        return res.status(fw.status).json({ success: false, error: fw.error, retryAfterSec: fw.retryAfterSec });
      }
      const changed = await mutateStore(pool, (store) => {
        const a = store.affiliates[req.affiliateEmail];
        if (!a) throw httpError(404, { success: false, error: 'Afiliator tidak ditemukan.' });
        if (!pinMatches(currentPin, a)) return { save: false, value: false };
        const salt = crypto.randomBytes(8).toString('hex');
        a.pinSalt = salt;
        a.pinHash = pinHash(newPin, salt);
        a.pinChangedAt = new Date().toISOString();
        audit(store, 'affiliate_pin_changed', req.affiliateEmail, a.code);
        return { save: true, value: true };
      });
      if (!changed) {
        const f = await recordLoginFailure('affiliate_pin', req, req.affiliateEmail, 'bad_pin_change');
        await firewallSleep(f.delayMs);
        return res.status(401).json({ success: false, error: 'PIN saat ini salah.' });
      }
      await recordLoginSuccess('affiliate_pin', req, req.affiliateEmail);
      res.json({ success: true, message: 'PIN afiliator berhasil diganti.' });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal mengganti PIN afiliator.' });
    }
  });

  app.get('/api/affiliate/me', auth, async (req: any, res) => {
    const store = await loadStore(pool);
    const a = store.affiliates[req.affiliateEmail];
    if (!a) return res.status(404).json({ success: false, error: 'Afiliator tidak ditemukan.' });
    const referrals = Object.entries(store.attributions)
      .filter(([, v]: any) => v.affiliateEmail === req.affiliateEmail)
      .map(([buyer, v]: any) => ({ buyer: maskEmail(buyer), firstAt: v.firstAt }));
    res.json({
      success: true, version: Number(store.version) || 0, serverTime: new Date().toISOString(),
      code: a.code, jargonPaymentId: a.jargonPaymentId || a.code,
      codeLocked: Boolean(a.codeLocked), level: 1, status: a.status, rate: AFFILIATE_COMMISSION_RATE,
      holdDays: AFFILIATE_HOLD_DAYS, minPayout: AFFILIATE_MIN_PAYOUT,
      // Saldo KOMISI afiliator saja, terpisah dari saldo/dompet member.
      balance: affiliateBalances(store, req.affiliateEmail),
      referrals,
      commissions: store.commissions.filter((c) => c.affiliateEmail === req.affiliateEmail)
        .map((c) => ({ ...c, buyerEmail: maskEmail(c.buyerEmail), status: commissionState(c) })).reverse(),
      payouts: store.payouts.filter((p) => p.affiliateEmail === req.affiliateEmail)
        .map((p) => ({ ...p, transferStatus: payoutTransferStatus(p) })).reverse(),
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
      const { available, deficit } = affiliateBalances(store, req.affiliateEmail);
      const en = req.body?.lang === 'en';
      // Plan simulasi wajib plan berbayar yang valid; plan tidak dikenal /
      // uji coba gratis tidak diam-diam diganti paket tahunan.
      if (!PAID_PLANS.has(String(req.body?.planId)))
        return res.status(400).json({ success: false, error: en
          ? 'Choose a valid paid plan for the simulation (Monthly, 6 Months, or 1 Year). Free trial earns no commission.'
          : 'Pilih paket berbayar yang valid untuk simulasi (Bulanan, 6 Bulan, atau 1 Tahun). Uji coba gratis tidak menghasilkan komisi.' });
      let realtimePlanPrice: number | undefined;
      try {
        const pr = await pool.query("SELECT data FROM app_state WHERE id = 'subscriptions'");
        const rawPlans = typeof pr.rows[0]?.data === 'string' ? JSON.parse(pr.rows[0].data) : pr.rows[0]?.data;
        if (Array.isArray(rawPlans) && rawPlans.length) {
          const plan = rawPlans.find((x: any) => x?.id === req.body?.planId);
          // Plan ada di database tetapi nonaktif / harga tidak valid: tolak,
          // jangan pakai harga hardcoded lama.
          if (!plan || plan.isActive === false || !(Number(plan.price) > 0))
            return res.status(400).json({ success: false, error: en
              ? 'That plan is not currently available. Choose another active plan.'
              : 'Paket itu sedang tidak tersedia. Pilih paket aktif lain.' });
          realtimePlanPrice = Number(plan.price);
        }
      } catch { /* database plan tidak terbaca: fallback harga bawaan plan valid */ }
      const result = simulateAffiliateLevel1({
        downlineLevel1: req.body?.downlineLevel1, planId: req.body?.planId,
        periods: req.body?.periods, payoutAmount: req.body?.payoutAmount,
        availableBalance: available, deficit, affiliateStatus: a.status, planPrice: realtimePlanPrice,
      });
      res.json({ success: true, ...result, payoutId, code: payoutId, codeLocked: true,
        note: en ? 'Simulation only: no payout is requested, no balance changes, and no money moves. Commission is level 1 only (direct referrals); there is no level 2 or beyond. Real commission is held for ' + AFFILIATE_HOLD_DAYS + ' days before it can be paid out.' : 'Simulasi saja: tidak ada pencairan diajukan, tidak ada saldo berubah, dan tidak ada uang bergerak. Komisi hanya level 1 (langsung), tidak ada level 2 dan seterusnya. Komisi asli ditahan ' + AFFILIATE_HOLD_DAYS + ' hari sebelum bisa dicairkan.' });
    } catch { res.status(500).json({ success: false, error: 'Gagal menjalankan simulasi afiliasi.' }); }
  });

  // Pencairan: ID selalu sama dengan kode referral/user ID JargonPayment yang
  // terkunci (J00001-J10000), tidak diisi bebas dan tidak bisa diganti.
  // Konfirmasi ulang PIN + persetujuan. Atomik (CAS): saldo tersedia dicek
  // ulang dan payout dibuat dalam mutasi yang sama, jadi dua pengajuan
  // bersamaan tidak bisa menghabiskan saldo yang sama dua kali.
  // Idempotency-Key (header atau body) membuat klik/retry dobel mengembalikan
  // pencairan yang sama, bukan membuat pencairan kedua.
  app.post('/api/affiliate/payout', payoutLimiter, auth, async (req: any, res) => {
    try {
      const requestedId = normalizeJargonPaymentId(req.body?.payoutId || req.body?.jargonPaymentId);
      const amount = Math.round(Number(req.body?.amount));
      const pin = String(req.body?.pin || '');
      const idempotencyKey = String(req.headers['idempotency-key'] || req.body?.idempotencyKey || '').slice(0, 80);
      if (req.body?.confirm !== true)
        return res.status(400).json({ success: false, error: 'Konfirmasi pencairan wajib dicentang.' });
      if (!/^\d{6}$/.test(pin))
        return res.status(400).json({ success: false, error: 'Konfirmasi PIN afiliator harus 6 digit angka.' });
      const fwPay = await checkLoginAttempt('affiliate_pin', req, req.affiliateEmail);
      if (fwPay.blocked) {
        if (fwPay.retryAfterSec) res.setHeader('Retry-After', String(fwPay.retryAfterSec));
        return res.status(fwPay.status).json({ success: false, error: fwPay.error, retryAfterSec: fwPay.retryAfterSec });
      }
      const before = (await loadStore(pool)).affiliates[req.affiliateEmail];
      if (!before || !pinMatches(pin, before)) {
        const f = await recordLoginFailure('affiliate_pin', req, req.affiliateEmail, 'bad_payout_pin');
        await firewallSleep(f.delayMs);
        return res.status(401).json({ success: false, error: 'Konfirmasi PIN salah.' });
      }
      await recordLoginSuccess('affiliate_pin', req, req.affiliateEmail);
      const payout = await mutateStore(pool, (store) => {
        if (idempotencyKey) {
          const dup = store.payouts.find((p) => p.affiliateEmail === req.affiliateEmail && p.idempotencyKey === idempotencyKey);
          if (dup) return { save: false, value: { ...dup, transferStatus: payoutTransferStatus(dup), duplicate: true } };
        }
        const a = store.affiliates[req.affiliateEmail];
        if (!a) throw httpError(404, { success: false, error: 'Afiliator tidak ditemukan.' });
        if (a.status !== 'active')
          throw httpError(403, { success: false, error: 'Akun afiliator sedang ditangguhkan. Pencairan tidak bisa diajukan.' });
        const payoutId = normalizeJargonPaymentId(a.jargonPaymentId || a.code);
        if (!a.codeLocked || !isValidJargonPaymentId(payoutId))
          throw httpError(400, { success: false, needJargonPaymentId: true,
            error: 'Kode referralmu belum terkunci ke user ID JargonPayment. Keluar lalu masuk lagi dan isi ID JargonPayment milikmu sekali untuk menguncinya.' });
        if (requestedId && requestedId !== payoutId)
          throw httpError(409, { success: false, codeLocked: true, code: payoutId,
            error: `ID pencairan terkunci sama dengan kode referral/user ID JargonPayment ${payoutId} dan tidak bisa diganti.` });
        if (!Number.isFinite(amount) || amount < AFFILIATE_MIN_PAYOUT)
          throw httpError(400, { success: false, error: `Minimal pencairan Rp${AFFILIATE_MIN_PAYOUT.toLocaleString('id-ID')}.` });
        const { available, deficit } = affiliateBalances(store, req.affiliateEmail);
        if (deficit > 0)
          throw httpError(400, { success: false, error: 'Ada komisi yang dibatalkan setelah pencairan sebelumnya. Pencairan baru ditahan sampai saldo komisi baru menutup selisihnya.' });
        if (amount > available)
          throw httpError(400, { success: false, error: 'Saldo komisi tersedia tidak cukup (komisi masa tahan belum bisa dicairkan).' });
        const created = { id: 'PAY-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
          payoutId, affiliateEmail: req.affiliateEmail, amount, status: 'pending',
          transferStatus: 'pending', idempotencyKey: idempotencyKey || undefined,
          createdAt: new Date().toISOString() };
        store.payouts.push(created);
        audit(store, 'payout_requested', req.affiliateEmail, `${payoutId}:${amount}`);
        return { save: true, value: created };
      });
      res.json({ success: true, payout });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal mengajukan pencairan.' });
    }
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
    const awaiting = store.payouts.filter((p) => p.status === 'approved' && payoutTransferStatus(p) !== 'transferred');
    res.json({
      success: true, version: Number(store.version) || 0, serverTime: new Date().toISOString(),
      stats: {
        totalUsers, totalAffiliates: affiliates.length,
        totalReferrals: Object.keys(store.attributions).length,
        totalCommission: store.commissions.filter((c) => !['cancelled', 'flagged'].includes(c.status)).reduce((s, c) => s + c.commission, 0),
        flaggedCommission: store.commissions.filter((c) => c.status === 'flagged').reduce((s, c) => s + c.commission, 0),
        pendingPayouts: store.payouts.filter((p) => p.status === 'pending').length,
        pendingPayoutAmount: store.payouts.filter((p) => p.status === 'pending').reduce((s, p) => s + p.amount, 0),
        awaitingTransferPayouts: awaiting.length,
        awaitingTransferAmount: awaiting.reduce((s, p) => s + p.amount, 0),
        commissionOutboxPending: (store.commissionOutbox || []).length,
      },
      affiliates,
      commissions: store.commissions.map(publicCommission).reverse(),
      payouts: store.payouts.map(publicPayout).reverse(),
      audit: store.audit.slice(-50).reverse(),
    });
  });

  // Keputusan admin atomik: pencairan yang sudah diputuskan admin lain /
  // request bersamaan tidak bisa diputuskan dua kali.
  app.post('/api/admin/affiliate/payout/:id/decision', async (req, res) => {
    const decision = String(req.body?.decision || '');
    if (!['approved', 'rejected'].includes(decision))
      return res.status(400).json({ success: false, error: 'Keputusan tidak valid.' });
    try {
      const payout = await mutateStore(pool, (store) => {
        const p = store.payouts.find((x) => x.id === req.params.id);
        if (!p || p.status !== 'pending')
          throw httpError(404, { success: false, error: 'Pencairan pending tidak ditemukan.' });
        if (decision === 'approved') {
          // Cek ulang saldo saat approval: komisi bisa dibatalkan (refund/admin)
          // setelah pencairan diajukan. Pending sudah mengurangi available,
          // jadi saldo sebelum pencairan ini = available + nominalnya.
          const owner: any = store.affiliates[p.affiliateEmail];
          if (!owner || owner.status !== 'active')
            throw httpError(409, { success: false, error: 'Afiliator sedang ditangguhkan/tidak ditemukan. Pencairan tidak bisa disetujui, tolak atau aktifkan dulu.' });
          const bal = affiliateBalances(store, p.affiliateEmail);
          if (bal.deficit > 0 || p.amount > bal.available + p.amount)
            throw httpError(409, { success: false, error: 'Saldo komisi tidak lagi cukup (ada komisi dibatalkan/defisit). Pencairan tidak bisa disetujui, tolak pencairan ini.' });
        }
        p.status = decision;
        // Disetujui != sudah ditransfer: transfer saldo JargonPayment manual
        // ditandai terpisah lewat endpoint transfer di bawah.
        p.transferStatus = decision === 'approved' ? 'awaiting_transfer' : 'rejected';
        p.decidedAt = new Date().toISOString();
        p.note = String(req.body?.note || '').slice(0, 200);
        audit(store, 'payout_' + decision, 'admin', `${p.payoutId}:${p.amount}`);
        return { save: true, value: publicPayout(p) };
      });
      res.json({ success: true, payout });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal menyimpan keputusan pencairan.' });
    }
  });

  // Status transfer manual saldo JargonPayment. Hanya pencairan approved yang
  // belum transferred yang bisa ditandai; transferred bersifat final dan
  // idempoten (tandai ulang mengembalikan status yang sama). Gagal transfer
  // tidak mengembalikan saldo tersedia selama status masih approved, admin
  // mencoba lagi lalu menandai transferred.
  app.post('/api/admin/affiliate/payout/:id/transfer', async (req, res) => {
    const decision = String(req.body?.decision || '');
    if (!['transferred', 'transfer_failed'].includes(decision))
      return res.status(400).json({ success: false, error: 'Status transfer tidak valid.' });
    const transferReference = String(req.body?.reference || req.body?.note || '').trim().slice(0, 200);
    if (decision === 'transferred' && transferReference.length < 3)
      return res.status(400).json({ success: false, error: 'Isi referensi/bukti transfer saldo JargonPayment dulu sebelum menandai sudah ditransfer.' });
    try {
      const payout = await mutateStore(pool, (store) => {
        const p = store.payouts.find((x) => x.id === req.params.id);
        if (!p || p.status !== 'approved')
          throw httpError(404, { success: false, error: 'Pencairan yang disetujui tidak ditemukan.' });
        if (payoutTransferStatus(p) === 'transferred')
          return { save: false, value: { ...publicPayout(p), duplicate: true } };
        p.transferStatus = decision;
        p.transferUpdatedAt = new Date().toISOString();
        if (decision === 'transferred') p.transferredAt = p.transferUpdatedAt;
        p.transferNote = transferReference;
        if (decision === 'transferred') p.transferReference = transferReference;
        audit(store, 'payout_' + decision, 'admin', `${p.payoutId}:${p.amount}`);
        return { save: true, value: publicPayout(p) };
      });
      res.json({ success: true, payout });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal menyimpan status transfer.' });
    }
  });

  app.post('/api/admin/affiliate/commission/:id/decision', async (req, res) => {
    const decision = String(req.body?.decision || '');
    if (!['release', 'cancel'].includes(decision))
      return res.status(400).json({ success: false, error: 'Keputusan tidak valid.' });
    try {
      await mutateStore(pool, (store) => {
        const c = store.commissions.find((x) => x.id === req.params.id);
        if (!c || !['flagged', 'pending'].includes(c.status))
          throw httpError(404, { success: false, error: 'Komisi tidak ditemukan.' });
        if (decision === 'release') {
          // Baris pending/flagged yang masih ada di order bertombstone
          // refund/chargeback/admin (duplikat lama/data tidak konsisten)
          // tidak boleh dilepas jadi bisa dicairkan: uangnya sudah
          // dikembalikan atau keputusan admin sudah final.
          if (hasNonRevivableTombstone(store, c.merchantOrderId))
            throw httpError(409, { success: false, error: 'Komisi order ini sudah dibatalkan final (refund/chargeback/admin) dan tidak bisa dilepas.' });
          c.status = 'pending';
          delete c.cancelReason; delete c.cancelledFrom;
        } else {
          // Batal admin bersifat final: catat alasan + tombstone + buang
          // outbox, sama seperti refund. Dulu hanya status cancelled tanpa
          // alasan/tombstone, jadi jalur SUCCESS telat berikutnya bisa
          // mencabut tombstone payment_failed dan mengaburkan keputusan
          // admin di audit (barisnya sendiri memang tidak revival).
          // Semua duplikat baris order yang sama ikut dibatalkan/di-upgrade:
          // membatalkan satu baris saja menyisakan duplikat pending yang
          // tetap bisa dicairkan untuk order yang sama.
          for (const row of store.commissions) {
            if (!sameOrderId(row.merchantOrderId, c.merchantOrderId)) continue;
            if (['pending', 'flagged'].includes(row.status)) {
              row.cancelledFrom = row.status;
              row.status = 'cancelled'; row.cancelReason = 'admin_cancelled';
            } else if (row.status === 'cancelled' && normalizeCancelReason(row.cancelReason) === 'payment_failed') {
              row.cancelReason = 'admin_cancelled';
            }
          }
          store.commissionOutbox = (store.commissionOutbox || [])
            .filter((o: any) => !sameOrderId(o.merchantOrderId, c.merchantOrderId));
          upsertTombstone(store, c.merchantOrderId, 'admin_cancelled');
        }
        audit(store, 'commission_' + decision, 'admin', c.id);
        return { save: true, value: null };
      });
      res.json({ success: true });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal menyimpan keputusan komisi.' });
    }
  });

  app.post('/api/admin/affiliate/:code/status', async (req, res) => {
    const status = String(req.body?.status || '');
    if (!['active', 'suspended'].includes(status))
      return res.status(400).json({ success: false, error: 'Status tidak valid.' });
    try {
      await mutateStore(pool, (store) => {
        const a: any = Object.values(store.affiliates).find((x: any) => x.code === String(req.params.code).toUpperCase());
        if (!a) throw httpError(404, { success: false, error: 'Afiliator tidak ditemukan.' });
        a.status = status;
        audit(store, 'affiliate_' + status, 'admin', a.code);
        return { save: true, value: null };
      });
      res.json({ success: true });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal mengubah status afiliator.' });
    }
  });
}
