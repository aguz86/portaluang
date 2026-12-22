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
  if (['payment_failed', 'failed', 'failure', 'fail', 'payment_fail', 'declined', 'denied', 'expired', 'payment_expired', '02'].includes(r)) return 'payment_failed';
  if (['charge_back', 'chargeback'].includes(r)) return 'chargeback';
  if (['refund', 'refunded'].includes(r)) return 'refund';
  if (['admin', 'admin_cancel', 'admin_canceled', 'admin_cancelled'].includes(r)) return 'admin_cancelled';
  return r || 'unknown_cancelled';
};
const commissionStatus = (c: any) => String(c?.status || '').trim().toLowerCase();
const cancelReasonStrength = (reason: string) =>
  reason === 'payment_failed' ? 0 : reason === 'unknown_cancelled' ? 1 : 2;
const sameOrderId = (a: any, b: any) => String(a || '').trim() === String(b || '').trim() && Boolean(String(a || '').trim());
const tombstoneOrderId = (entry: any) =>
  (typeof entry === 'string' ? entry : String(entry?.merchantOrderId || '')).trim();
const tombstoneReason = (entry: any) =>
  typeof entry === 'string' ? 'payment_failed' : normalizeCancelReason(entry?.reason);
const findTombstone = (store: Store, merchantOrderId: string) =>
  (store.cancelledCommissionOrders || []).find((e: any) => sameOrderId(tombstoneOrderId(e), merchantOrderId));
const hasTombstone = (store: Store, merchantOrderId: string) => Boolean(findTombstone(store, merchantOrderId));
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
    if (cancelReasonStrength(normalized.reason) > cancelReasonStrength(existing.reason)) byId.set(id, normalized);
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
  // Upgrade alasan (termasuk unknown_cancelled -> alasan spesifik agar
  // audit jujur): FAILED dulu lalu refund/chargeback/admin sebelum
  // SUCCESS telat tiba harus mengunci revival. Sebaliknya alasan
  // non-revivable tidak pernah diturunkan jadi payment_failed.
  if (cancelReasonStrength(normalizedReason) > cancelReasonStrength(existingReason)) {
    store.cancelledCommissionOrders[idx] = { merchantOrderId: id, reason: normalizedReason, at: new Date().toISOString() };
    return true;
  }
  return changed;
};
// Tanggal legacy bisa epoch ms/detik (angka atau string numerik):
// new Date("1735689600000") invalid dan new Date(1735689600) = 1970,
// keduanya membuat masa tahan fail-closed selamanya / basis epoch.
const parseDateMs = (v: any): number => {
  if (typeof v === 'number' || (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim()))) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return NaN;
    return n < 1e11 ? n * 1000 : n; // detik -> ms
  }
  return new Date(v).getTime();
};
const validPaidMs = (tx: any): number => {
  const nowMs = Date.now();
  const paidMs = parseDateMs(tx?.paidAt);
  const invoiceMs = parseDateMs(tx?.createdAt);
  // Pembayaran tidak bisa mendahului invoice dibuat: paidAt yang jauh
  // lebih tua dari createdAt invoice adalah backdating/rusak, masa
  // tahan dihitung dari yang lebih baru. paidAt epoch/sebelum 2020
  // atau masa depan jauh tidak dipercaya.
  let base = Number.isFinite(paidMs) && paidMs >= Date.UTC(2020,0,1) && paidMs <= nowMs + 5*60000 ? paidMs : NaN;
  if (Number.isFinite(invoiceMs) && invoiceMs >= Date.UTC(2020,0,1) && invoiceMs <= nowMs + 5*60000)
    base = Number.isFinite(base) ? Math.max(base, invoiceMs) : invoiceMs;
  return Number.isFinite(base) ? base : nowMs;
};

// Revival SUCCESS telat: hanya bila SEMUA tombstone order ini
// payment_failed dan tidak ada baris cancelled beralasan lain/tanpa
// alasan (batal admin format lama). Mengembalikan true bila tombstone
// dicabut (pemanggil wajib save:true agar tidak dibuang mutateStore).
// Lantai masa tahan dari queuedAt outbox (kapan komisi pertama diketahui
// sistem): paidAt+createdAt snapshot yang sama-sama backdated konsisten
// dulu lolos validPaidMs dan revival/komisi baru langsung available,
// padahal antrean baru masuk hari ini. queuedAt sah (>=2020, tidak masa
// depan jauh) jadi lantai; queuedAt hilang/rusak dari entri outbox
// fail-closed ke sekarang (masa tahan mulai ulang, bukan dilewati).
export const outboxHoldFloorMs = (queuedAt: any): number => {
  const ms = parseDateMs(queuedAt);
  const nowMs = Date.now();
  return Number.isFinite(ms) && ms >= Date.UTC(2020,0,1) && ms <= nowMs + 5*60000 ? ms : nowMs;
};
export const reviveLateSuccessCommission = (store: Store, tx: any, holdFloorMs?: number): boolean => {
  // PAID diterima processCommissionTx sebagai status lunas sah, tetapi
  // revival dulu hanya mengakui SUCCESS: snapshot legacy berstatus PAID
  // sesudah callback FAILED tidak pernah revival dan tombstone
  // payment_failed membunuh komisinya permanen. Samakan definisinya.
  if (!['SUCCESS', 'PAID'].includes(String(tx?.status || '').trim().toUpperCase())) return false;
  const id = String(tx?.merchantOrderId || '').trim();
  if (!id) return false;
  const tombstones = (store.cancelledCommissionOrders || [])
    .filter((e: any) => sameOrderId(tombstoneOrderId(e), id));
  if (!tombstones.length || tombstones.some((e: any) => tombstoneReason(e) !== 'payment_failed')) return false;
  if (store.commissions.some((c) => sameOrderId(c.merchantOrderId, id)
      && commissionStatus(c) === 'cancelled' && normalizeCancelReason(c.cancelReason) !== 'payment_failed')) return false;
  store.cancelledCommissionOrders = (store.cancelledCommissionOrders || [])
    .filter((e: any) => !sameOrderId(tombstoneOrderId(e), id));
  // Masa tahan revival dihitung dari pembayaran terverifikasi yang
  // menghidupkan komisi ini, bukan createdAt baris lama: baris legacy
  // createdAt/availableAt lampau (atau backdated) dulu langsung
  // available begitu revival, melewati 14 hari sejak uang benar-benar
  // lunas. Basis tidak pernah mundur dari createdAt sah yang ada.
  const paidBaseMs = Math.max(validPaidMs(tx), Number.isFinite(holdFloorMs) ? Number(holdFloorMs) : 0);
  for (const c of store.commissions) {
    if (sameOrderId(c.merchantOrderId, id) && commissionStatus(c) === 'cancelled' && normalizeCancelReason(c.cancelReason) === 'payment_failed') {
      c.status = String(c.cancelledFrom || '').trim().toLowerCase() === 'flagged' ? 'flagged' : 'pending';
      c.merchantOrderId = id;
      const createdMs = parseDateMs(c.createdAt);
      // createdAt masa depan jauh (korup/backdated ke depan) tidak
      // dipercaya: dulu baseMs ikut ke tahun 9999, komisi revival
      // pending selamanya karena commissionCreatedMs menolaknya.
      const baseMs = Number.isFinite(createdMs) && createdMs >= Date.UTC(2020,0,1)
          && createdMs <= Date.now() + 5 * 60000
        ? Math.max(createdMs, paidBaseMs) : paidBaseMs;
      c.createdAt = new Date(baseMs).toISOString();
      const availableMs = parseDateMs(c.availableAt);
      const minAvailableMs = baseMs + AFFILIATE_HOLD_DAYS * 86400000;
      c.availableAt = new Date(Number.isFinite(availableMs)
        ? Math.min(Math.max(availableMs, minAvailableMs), baseMs + 365 * 86400000)
        : minAvailableMs).toISOString();
      delete c.cancelReason; delete c.cancelledFrom;
    }
  }
  audit(store, 'commission_revived_late_success', 'system', id);
  return true;
};

// Guard release admin lapis 10. Tombstone saja tidak cukup untuk data
// lama: baris saudara cancelled refund/admin/payment_failed bisa ada
// tanpa tombstone (tombstone ter-prune/format lama), dan melepas baris
// pending/flagged duplikatnya membuat komisi pembayaran yang sudah
// dibatalkan bisa dicairkan. Pengecualian hanya duplicate_commission:
// baris itu memang dibatalkan karena baris lain order yang sama dipilih.
// Release juga tidak boleh menghidupkan baris tanpa order, afiliator
// hilang/ditangguhkan, komisi ke diri sendiri, atau nominal rusak/
// melebihi 30% pembayaran (baris legacy/korup bisa menggelembungkan
// saldo atau membuat available NaN).
// Kanonis untuk deteksi komisi ke diri sendiri: alias Gmail/googlemail
// (titik +tag) dan +tag domain lain adalah inbox yang sama, jadi
// buyer u.ser+promo@gmail.com untuk afiliator user@gmail.com tetap self.
const canonicalMoneyEmail = (v: any) => {
  const email = String(v || '').trim().toLowerCase().replace(/\.$/, '');
  const at = email.lastIndexOf('@');
  if (at <= 0) return email;
  let local = email.slice(0, at).split('+')[0];
  let domain = email.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return `${local}@${domain}`;
};

export function adminCommissionReleaseBlock(store: Store, c: any): string | null {
  const orderId = String(c?.merchantOrderId || '').trim();
  if (!orderId) return 'missing_order';
  if (hasTombstone(store, orderId)) return 'tombstoned';
  const affiliateEmail = String(c?.affiliateEmail || '').trim().toLowerCase();
  const affiliateMatches = Object.values(store.affiliates || {})
    .filter((a: any) => String(a?.email || '').trim().toLowerCase() === affiliateEmail);
  if (!affiliateEmail || !affiliateMatches.length) return 'affiliate_missing';
  // Duplikat record afiliator email sama (status/kode beda) ambigu:
  // find() pertama bisa memilih record aktif padahal record sahnya
  // ditangguhkan, atau saldo masuk ke kode JargonPayment yang salah.
  if (affiliateMatches.length > 1) return 'affiliate_ambiguous';
  const affiliate: any = affiliateMatches[0];
  if (String(affiliate.status || '').trim().toLowerCase() !== 'active') return 'affiliate_not_active';
  const buyerEmail = String(c?.buyerEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)
      || canonicalMoneyEmail(buyerEmail) === canonicalMoneyEmail(affiliateEmail)) return 'self_or_missing_buyer';
  // Komisi HANYA level 1 dan hanya paket berbayar: baris legacy level 2
  // atau trial yang ter-flagged tidak boleh dihidupkan admin.
  const level = c?.level == null ? 1 : Number(c.level);
  const planId = String(c?.planId || '').trim().toLowerCase();
  if (level !== 1 || !planId || ['free_trial', 'trial', 'free'].includes(planId)) return 'invalid_plan_or_level';
  // Atribusi first-touch adalah sumber kebenaran penerima komisi. Bila
  // atribusi pembeli ada tetapi menunjuk afiliator lain, baris ini
  // (legacy/korup) tidak boleh dilepas ke afiliator yang salah.
  const attribution = Object.entries(store.attributions || {})
    .find(([buyer]) => canonicalMoneyEmail(buyer) === canonicalMoneyEmail(buyerEmail))?.[1] as any;
  if (attribution && canonicalMoneyEmail(attribution.affiliateEmail) !== canonicalMoneyEmail(affiliateEmail))
    return 'attribution_mismatch';
  const amount = Number(c?.amount);
  const commission = Number(c?.commission);
  const rate = Number(c?.rate);
  const effectiveRate = Number.isFinite(rate) && rate > 0 ? rate : AFFILIATE_COMMISSION_RATE;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000
      || !Number.isFinite(commission) || commission <= 0
      || effectiveRate > AFFILIATE_COMMISSION_RATE
      || commission > Math.floor(amount * effectiveRate)) return 'invalid_amount';
  const blockedSibling = (store.commissions || []).some((row: any) =>
    row !== c && sameOrderId(row?.merchantOrderId, orderId)
    && commissionStatus(row) === 'cancelled'
    && normalizeCancelReason(row?.cancelReason) !== 'duplicate_commission');
  if (blockedSibling) return 'cancelled_sibling';
  // Saudara yang sudah paid/approved/available/transferred (status
  // legacy di luar pending/flagged/cancelled) berarti order ini sudah
  // menghasilkan komisi hidup; melepas baris kedua = dobel bayar.
  const paidSibling = (store.commissions || []).some((row: any) =>
    row !== c && sameOrderId(row?.merchantOrderId, orderId)
    && !['pending', 'flagged', 'cancelled'].includes(commissionStatus(row)));
  if (paidSibling) return 'paid_sibling';
  return null;
}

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
// Masa tahan 14 hari wajib dijaga di SEMUA jalur baca saldo, bukan hanya
// release admin (lapis 11): baris pending legacy dengan availableAt epoch/
// dimundurkan, atau status tersimpan 'available', dulu langsung terhitung
// tersedia dan bisa dicairkan sebelum masa tahan. Tanggal tersedia efektif
// = maksimum(availableAt, createdAt+14 hari). createdAt rusak/epoch/masa
// depan jauh tidak dipercaya: baris tetap pending (fail-closed) sampai
// admin me-release-nya, yang menormalkan createdAt/availableAt. availableAt
// korup jauh di masa depan dibatasi createdAt+365 hari agar komisi sah
// tidak terkunci selamanya.
const COMMISSION_EPOCH_FLOOR_MS = Date.UTC(2020, 0, 1);
export const commissionCreatedMs = (c: any): number | null => {
  const ms = parseDateMs(c?.createdAt);
  return Number.isFinite(ms) && ms >= COMMISSION_EPOCH_FLOOR_MS && ms <= Date.now() + 5 * 60000 ? ms : null;
};
export const commissionEffectiveAvailableMs = (c: any): number | null => {
  const createdMs = commissionCreatedMs(c);
  if (createdMs == null) return null;
  const minMs = createdMs + AFFILIATE_HOLD_DAYS * 86400000;
  const availableMs = parseDateMs(c?.availableAt);
  const effective = Number.isFinite(availableMs) ? Math.max(minMs, availableMs) : minMs;
  return Math.min(effective, createdMs + 365 * 86400000);
};
export const commissionState = (c: any) => {
  const status = commissionStatus(c);
  if (status !== 'pending' && status !== 'available') return status;
  const effectiveMs = commissionEffectiveAvailableMs(c);
  return effectiveMs != null && effectiveMs <= Date.now() ? 'available' : 'pending';
};

// Status transfer pencairan: pending (menunggu keputusan admin) ->
// approved + awaiting_transfer (disetujui, admin belum mentransfer saldo
// JargonPayment) -> transferred (sudah ditransfer manual) / transfer_failed
// (gagal, admin bisa tandai ulang setelah mencoba lagi). Data lama yang
// approved tanpa transferStatus dianggap sudah ditransfer (perilaku lama).
export const payoutStatus = (p: any) => String(p?.status || '').trim().toLowerCase();
export const payoutTransferStatus = (p: any) =>
  payoutStatus(p) === 'approved'
    ? (String(p?.transferStatus || '').trim().toLowerCase() || 'transferred')
    : payoutStatus(p);

// Privasi admin: respons admin hanya field yang perlu untuk approval/transfer.
// idempotencyKey dan field internal lain tidak pernah ikut terkirim.
const publicPayout = (p: any) => ({
  id: p.id, payoutId: p.payoutId, affiliateEmail: maskEmail(p.affiliateEmail),
  amount: p.amount, status: p.status, transferStatus: payoutTransferStatus(p),
  createdAt: p.createdAt, decidedAt: p.decidedAt, note: p.note || '',
  transferReference: p.transferReference || '', transferNote: p.transferNote || '',
  transferUpdatedAt: p.transferUpdatedAt, transferredAt: p.transferredAt,
});
const publicCommission = (c: any) => {
  const effectiveMs = commissionEffectiveAvailableMs(c);
  return {
    id: c.id, merchantOrderId: c.merchantOrderId,
    affiliateEmail: maskEmail(c.affiliateEmail), buyerEmail: maskEmail(c.buyerEmail),
    planId: c.planId, amount: c.amount, rate: c.rate, commission: c.commission,
    status: commissionState(c), level: c.level || 1, isRenewal: Boolean(c.isRenewal),
    createdAt: c.createdAt,
    // Tanggal tampil = tanggal efektif masa tahan, bukan availableAt
    // legacy epoch/dimundurkan yang menyesatkan admin/afiliator.
    availableAt: effectiveMs != null ? new Date(effectiveMs).toISOString() : c.availableAt,
  };
};

// Baris komisi yang boleh masuk saldo: sama ketatnya dengan guard release
// admin. Baris pending legacy tidak pernah melewati release, jadi tanpa
// cek ini komisi level 2/trial/self/nominal menggelembung/NaN/atribusi
// beda/tombstone tetap terhitung tersedia dan bisa dicairkan. Nominal
// NaN dulu juga meracuni available jadi NaN sehingga cek
// `amount > available` selalu false (pencairan lolos tanpa saldo).
const balanceCommissionValue = (store: Store, c: any, email: string): number | null => {
  const orderId = String(c?.merchantOrderId || '').trim();
  if (!orderId || hasTombstone(store, orderId)) return null;
  const affiliateEmail = String(c?.affiliateEmail || '').trim().toLowerCase();
  if (!affiliateEmail || affiliateEmail !== String(email || '').trim().toLowerCase()) return null;
  const buyerEmail = String(c?.buyerEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)
      || canonicalMoneyEmail(buyerEmail) === canonicalMoneyEmail(affiliateEmail)) return null;
  const level = c?.level == null ? 1 : Number(c.level);
  const planId = String(c?.planId || '').trim().toLowerCase();
  if (level !== 1 || !planId || ['free_trial', 'trial', 'free'].includes(planId)) return null;
  const attribution = Object.entries(store.attributions || {})
    .find(([buyer]) => canonicalMoneyEmail(buyer) === canonicalMoneyEmail(buyerEmail))?.[1] as any;
  if (attribution && canonicalMoneyEmail(attribution.affiliateEmail) !== canonicalMoneyEmail(affiliateEmail)) return null;
  const amount = Number(c?.amount);
  const commission = Number(c?.commission);
  const rate = Number(c?.rate);
  const effectiveRate = Number.isFinite(rate) && rate > 0 ? rate : AFFILIATE_COMMISSION_RATE;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000
      || !Number.isFinite(commission) || commission <= 0
      || effectiveRate > AFFILIATE_COMMISSION_RATE
      || commission > Math.floor(amount * effectiveRate)) return null;
  const blockedSibling = (store.commissions || []).some((row: any) =>
    row !== c && sameOrderId(row?.merchantOrderId, orderId)
    && ((commissionStatus(row) === 'cancelled'
      && normalizeCancelReason(row?.cancelReason) !== 'duplicate_commission')
      || commissionStatus(row) === 'flagged'
      // Duplikat pending/available order sama milik afiliator LAIN
      // (mis. dua baris cancelled revival ke afiliator berbeda):
      // keduanya dulu terhitung tersedia = dobel bayar satu order.
      // Fail-closed dua-duanya sampai admin membatalkan yang salah.
      || (['pending', 'available'].includes(commissionStatus(row))
        && canonicalMoneyEmail(row?.affiliateEmail) !== canonicalMoneyEmail(affiliateEmail))
      || !['pending', 'flagged', 'cancelled', 'available'].includes(commissionStatus(row))));
  if (blockedSibling) return null;
  return Math.floor(commission);
};

export function affiliateBalances(store: Store, email: string) {
  let pending = 0, available = 0, paid = 0, awaitingTransfer = 0;
  // Satu order hanya boleh menyumbang satu komisi ke saldo: duplikat
  // pending legacy order yang sama dulu terhitung semua (dobel bayar
  // tanpa release admin). Ambil nominal terkecil dan status paling
  // konservatif (tersedia hanya bila semua duplikat sudah lewat tahan).
  const byOrder = new Map<string, { value: number | null; available: boolean }>();
  for (const c of store.commissions || []) {
    const s = commissionState(c);
    if (s !== 'pending' && s !== 'available') continue;
    if (String(c?.affiliateEmail || '').trim().toLowerCase() !== String(email || '').trim().toLowerCase()) continue;
    const orderId = String(c.merchantOrderId || '').trim();
    if (!orderId) continue;
    // Masa tahan order ditentukan SEMUA baris pending/available order
    // itu, termasuk duplikat yang nominalnya tidak sah: dulu duplikat
    // invalid dilewati, jadi baris sah langsung available walau
    // duplikatnya masih dalam masa tahan pembayaran yang sama.
    const existing = byOrder.get(orderId) || { value: null, available: true };
    existing.available = existing.available && s === 'available';
    const value = balanceCommissionValue(store, c, email);
    if (value != null) existing.value = existing.value == null ? value : Math.min(existing.value, value);
    byOrder.set(orderId, existing);
  }
  for (const entry of byOrder.values()) {
    if (entry.value == null) continue;
    if (entry.available) available += entry.value;
    else pending += entry.value;
  }
  const ownerEmail = String(email || '').trim().toLowerCase();
  // Pencairan duplikat legacy (id sama atau idempotencyKey sama) hanya
  // mengurangi saldo sekali, nominal terbesar yang konservatif: dulu
  // retry yang tersimpan dobel mengunci saldo dua kali / defisit palsu.
  const payoutByKey = new Map<string, { value: number; status: string; transfer: string }>();
  let payoutSeq = 0;
  for (const p of store.payouts || []) {
    if (String(p?.affiliateEmail || '').trim().toLowerCase() !== ownerEmail) continue;
    const amount = Number(p?.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const value = Math.floor(amount);
    const status = payoutStatus(p);
    const transfer = payoutTransferStatus(p);
    const idem = String(p?.idempotencyKey || '').trim();
    const pid = String(p?.id || '').trim();
    const key = idem ? `idem:${idem}` : pid ? `id:${pid}` : `row:${payoutSeq++}`;
    const existing = payoutByKey.get(key);
    if (!existing) payoutByKey.set(key, { value, status, transfer });
    else {
      existing.value = Math.max(existing.value, value);
      // Status paling mengikat menang: approved > pending > lainnya.
      const rank = (x: string) => x === 'approved' ? 2 : x === 'pending' ? 1 : 0;
      if (rank(status) > rank(existing.status)) { existing.status = status; existing.transfer = transfer; }
      else if (status === 'approved' && transfer === 'transferred') existing.transfer = transfer;
    }
  }
  for (const entry of payoutByKey.values()) {
    if (entry.status === 'pending' || entry.status === 'approved') available -= entry.value;
    if (entry.status === 'approved' && entry.transfer === 'transferred') paid += entry.value;
    if (entry.status === 'approved' && entry.transfer !== 'transferred') awaitingTransfer += entry.value;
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
// Snapshot outbox WAJIB membawa createdAt invoice, bukan hanya paidAt:
// validPaidMs memakai createdAt sebagai lantai anti-backdating paidAt.
// Snapshot lama membuangnya, jadi retry outbox (afiliator sempat
// suspended) menerima paidAt yang mendahului invoice dibuat dan komisi
// langsung available melewati masa tahan 14 hari.
// Bersihkan antrean outbox sebelum scan retry: entri korup tanpa orderId/
// tx dulu tidak pernah terhapus (sameOrderId kosong selalu false) dan
// menempati jatah slice(0,50) selamanya; duplikat order sama diproses
// berulang. Simpan satu entri terbaik per order (attempts terkecil,
// queuedAt sah tertua), normalkan merchantOrderId. Mengembalikan true
// bila ada perubahan yang wajib disimpan.
// Entri legacy bisa hanya membawa orderId di dalam tx (merchantOrderId
// entri kosong/beda): pencarian/filter yang hanya membaca ID entri dulu
// tidak pernah membersihkannya — cancel refund tidak membuang antreannya,
// retry memproses order tx yang beda dari ID antrean (tombstone order
// antrean terlewati) lalu entri racun itu berputar selamanya menempati
// jatah scan. Semua jalur outbox wajib cocok lewat helper ini.
export const outboxEntryMatches = (entry: any, orderId: string): boolean =>
  sameOrderId(entry?.merchantOrderId, orderId) || sameOrderId(entry?.tx?.merchantOrderId, orderId);
const outboxAttempts = (e: any): number => {
  const n = Math.floor(Number(e?.attempts));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
// Gabung duplikat outbox per order secara field-wise: memilih satu entri
// "terbaik" (attempts/queuedAt) dulu bisa membuang snapshot sah —
// duplikat lama tanpa affiliateCode/nominal NaN menang atas duplikat
// baru yang lengkap, lalu komisi ditolak invalid/tanpa kode dan hilang
// permanen. Field sah menang atas field rusak; tanggal pembayaran
// memakai yang TERBARU sah (anti-backdating lewat duplikat lama),
// queuedAt memakai yang TERTUA sah (kapan komisi pertama diketahui),
// attempts terkecil ternormalisasi (negatif/NaN tidak mengunci urutan).
const mergeOutboxEntries = (a: any, b: any, orderId: string): any => {
  const txs = [a?.tx || {}, b?.tx || {}];
  const pick = (ok: (v: any) => boolean, get: (tx: any) => any) => {
    for (const tx of txs) { const v = get(tx); if (ok(v)) return v; }
    return get(txs[0]);
  };
  const validAmount = (v: any) => Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= 1000000000;
  const validPlan = (v: any) => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(String(v || '').trim().toLowerCase())
    && String(v || '').trim().toLowerCase() !== 'free_trial';
  const latestDate = (get: (tx: any) => any) => {
    let best: any; let bestMs = -Infinity;
    for (const tx of txs) { const ms = parseDateMs(get(tx)); if (Number.isFinite(ms) && ms > bestMs) { bestMs = ms; best = get(tx); } }
    return best;
  };
  const queued = [a?.queuedAt, b?.queuedAt]
    .map((q) => ({ q, ms: parseDateMs(q) }))
    .filter((x) => Number.isFinite(x.ms))
    .sort((x, y) => x.ms - y.ms)[0]?.q;
  return {
    merchantOrderId: orderId,
    tx: {
      merchantOrderId: orderId,
      email: pick((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim()), (tx) => tx.email || tx.userId),
      planId: pick(validPlan, (tx) => tx.planId),
      paidAt: latestDate((tx) => tx.paidAt),
      createdAt: latestDate((tx) => tx.createdAt),
      amount: pick(validAmount, (tx) => tx.amount),
      affiliateCode: pick((v) => Boolean(String(v || '').trim()), (tx) => tx.affiliateCode),
      status: pick((v) => ['SUCCESS', 'PAID'].includes(String(v || '').trim().toUpperCase()), (tx) => tx.status),
    },
    attempts: Math.min(outboxAttempts(a), outboxAttempts(b)),
    queuedAt: queued || a?.queuedAt || b?.queuedAt,
  };
};
export const dedupeCommissionOutbox = (store: Store): boolean => {
  const before = store.commissionOutbox || [];
  const byOrder = new Map<string, any>();
  let changed = false;
  for (const entry of before) {
    const orderId = String(entry?.merchantOrderId || entry?.tx?.merchantOrderId || '').trim();
    if (!orderId || !entry?.tx || typeof entry.tx !== 'object' || Array.isArray(entry.tx)) { changed = true; continue; }
    // ID antrean otoritatif: tx.merchantOrderId yang beda dulu membuat
    // komisi tercipta untuk order lain (melewati tombstone order antrean)
    // dan entri tidak pernah terfilter bersih. Samakan ke orderId.
    const normalized = (entry.merchantOrderId === orderId
        && entry.tx.merchantOrderId === orderId
        && entry.attempts === outboxAttempts(entry))
      ? entry
      : { ...entry, merchantOrderId: orderId, attempts: outboxAttempts(entry), tx: { ...entry.tx, merchantOrderId: orderId } };
    if (normalized !== entry) changed = true;
    const existing = byOrder.get(orderId);
    if (!existing) { byOrder.set(orderId, normalized); continue; }
    changed = true;
    byOrder.set(orderId, mergeOutboxEntries(existing, normalized, orderId));
  }
  const deduped = [...byOrder.values()];
  if (deduped.length !== before.length) changed = true;
  store.commissionOutbox = deduped;
  return changed;
};
const commissionTxSnapshot = (tx: any, buyer: string, code?: string) => ({
  merchantOrderId: String(tx.merchantOrderId || '').trim(), email: buyer, planId: tx.planId,
  paidAt: tx.paidAt || undefined, createdAt: tx.createdAt || undefined,
  amount: Math.round(Number(tx.amount)),
  affiliateCode: code || tx.affiliateCode || undefined, status: tx.status || undefined,
});
async function processCommissionTx(pool: any, tx: any, queuedAt?: any): Promise<boolean> {
  const buyer = String(tx.email || tx.userId || '').toLowerCase().trim();
  await mutateStore(pool, (store) => {
    const orderId = String(tx.merchantOrderId || '').trim();
    const prevEntry = (store.commissionOutbox || []).find((o: any) => outboxEntryMatches(o, orderId));
    const prevAttempts = outboxAttempts(prevEntry);
    store.commissionOutbox = (store.commissionOutbox || []).filter((o: any) => !outboxEntryMatches(o, orderId));
    // SUCCESS telat yang masuk lewat retry outbox (bukan record baru):
    // hidupkan komisi cancelled payment_failed + cabut tombstone di
    // mutasi yang sama. Tombstone refund/chargeback/admin tetap mengunci
    // (helper memeriksa alasan, bukan sekadar keberadaan tombstone).
    reviveLateSuccessCommission(store, tx, queuedAt === undefined ? undefined : outboxHoldFloorMs(queuedAt));
    if (hasTombstone(store, orderId))
      return { save: true, value: null }; // pembayaran dibatalkan/gagal: komisi tidak boleh hidup lagi dari retry
    if (store.commissions.some((c) => sameOrderId(c.merchantOrderId, orderId)))
      return { save: true, value: null }; // idempotent, antrean dibersihkan (revival di atas ikut tersimpan: save:true)
    // Entri outbox korup/legacy tidak boleh menciptakan komisi: status
    // tersimpan bukan SUCCESS (FAILED/EXPIRED/PENDING), paket trial/slug
    // tidak sah, atau nominal NaN/negatif/raksasa dulu tetap dibuatkan
    // baris komisi (saldo memang menolaknya, tetapi baris junk itu bisa
    // di-release admin / mengotori audit). Status kosong legacy tetap
    // diterima: antrean historis hanya dibuat dari callback sukses.
    const txStatus = String(tx.status || '').trim().toUpperCase();
    const txPlanId = String(tx.planId || '').trim().toLowerCase();
    const txAmount = Number(tx.amount);
    if ((txStatus && !['SUCCESS', 'PAID'].includes(txStatus))
        || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(txPlanId) || txPlanId === 'free_trial'
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyer)
        || !Number.isFinite(txAmount) || txAmount <= 0 || txAmount > 1000000000
        || Math.floor(txAmount * AFFILIATE_COMMISSION_RATE) <= 0) {
      audit(store, 'commission_rejected_invalid_outbox_tx', buyer, orderId);
      return { save: true, value: null };
    }
    // Atribusi first-touch tersimpan atas ejaan persis saat klik; buyer
    // yang membayar dengan alias Gmail/+tag inbox sama dulu tidak
    // menemukan atribusinya (kode hilang / flag IP-device terlewat).
    const attr = store.attributions[buyer]
      || Object.entries(store.attributions || {})
        .find(([email]) => canonicalMoneyEmail(email) === canonicalMoneyEmail(buyer))?.[1];
    const code = String(attr?.code || tx.affiliateCode || '').trim().toUpperCase(); // first-touch menang, perpanjangan tidak bisa dibajak kode lain
    // Kode/status legacy kapital-spasi ('j00002' / 'Active') dulu tidak
    // pernah cocok dan komisi mengantre selamanya. Duplikat record kode
    // sama ambigu: jangan tebak penerima uang, antrekan (fail-closed).
    const affiliateMatches = Object.values(store.affiliates)
      .filter((a: any) => String(a?.code || '').trim().toUpperCase() === code && code);
    const affiliate: any = affiliateMatches.length === 1 ? affiliateMatches[0] : undefined;
    if (!code) return { save: true, value: null }; // tanpa kode ajakan: permanen, antrean dibersihkan
    // Atribusi first-touch yang baru dicatat SESUDAH pembayaran lunas
    // tidak berhak komisi pembayaran itu (retry outbox afiliator
    // suspended bisa berhari-hari: jendela backdating). Kode yang
    // memang tersimpan di transaksi saat checkout tetap sah.
    const paidAtCheck = validPaidMs(tx);
    const attrFirstAt = parseDateMs(attr?.firstAt);
    if (attr && String(attr.code || '').trim().toUpperCase() === code && String(tx.affiliateCode || '').trim().toUpperCase() !== code
        && Number.isFinite(paidAtCheck) && paidAtCheck > 0
        && Number.isFinite(attrFirstAt) && attrFirstAt > paidAtCheck + 5 * 60000) {
      audit(store, 'commission_rejected_late_attribution', buyer, tx.merchantOrderId);
      return { save: true, value: null };
    }
    if (!affiliate || String(affiliate.status || '').trim().toLowerCase() !== 'active'
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(affiliate.email || '').trim())) {
      // Record afiliator tanpa email sah juga antre (bukan komisi ke
      // affiliateEmail kosong yang saldonya tidak pernah bisa dicairkan);
      // admin memperbaiki record-nya, retry berikutnya berhasil.
      // Afiliator ditangguhkan/belum terdaftar saat callback: jangan buang
      // komisi permanen, kembalikan ke outbox untuk retry berkala.
      store.commissionOutbox = store.commissionOutbox || [];
      if (!store.commissionOutbox.some((o: any) => outboxEntryMatches(o, orderId)))
        store.commissionOutbox.push({ merchantOrderId: orderId, tx: commissionTxSnapshot(tx, buyer, code), attempts: prevAttempts + 1, queuedAt: prevEntry?.queuedAt || new Date().toISOString() });
      return { save: true, value: null };
    }
    if (canonicalMoneyEmail(affiliate.email) === canonicalMoneyEmail(buyer)) {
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
    // paidAt epoch/sebelum 2020, masa depan jauh, atau jauh mendahului
    // invoice dibuat tidak dipercaya: dulu paidAt 2021 membuat komisi
    // baru langsung available melewati masa tahan 14 hari.
    const paidAt = new Date(Math.max(validPaidMs(tx), queuedAt === undefined ? 0 : outboxHoldFloorMs(queuedAt)));
    const priorCount = store.commissions.filter((c) =>
      canonicalMoneyEmail(c.buyerEmail) === canonicalMoneyEmail(buyer)
      && canonicalMoneyEmail(c.affiliateEmail) === canonicalMoneyEmail(affiliate.email)
      && commissionStatus(c) !== 'cancelled').length;
    // Level 1 saja: komisi hanya ke afiliator yang langsung mengajak pembeli.
    store.commissions.push({
      level: 1,
      recurringCount: priorCount + 1,
      isRenewal: priorCount > 0,
      // 8 byte: ID 4 byte bertabrakan di puluhan ribu komisi dan
      // keputusan admin atas ID duplikat terpaksa ditahan 409.
      id: 'COM-' + crypto.randomBytes(8).toString('hex').toUpperCase(),
      merchantOrderId: orderId,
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
    // Buang entri korup/duplikat dulu (hanya simpan bila berubah), lalu
    // urutkan attempts terkecil + queuedAt tertua: slice(0,50) urutan
    // array lama membuat 50 afiliator suspended di depan mengunci
    // antrean di belakangnya selamanya (starvasi), walau afiliatornya
    // aktif. Attempts naik tiap requeue, jadi giliran berputar.
    await mutateStore(pool, (st) => ({ save: dedupeCommissionOutbox(st), value: null })).catch(() => {});
    const store = await loadStore(pool);
    const queuedMs = (e: any) => { const q = parseDateMs(e?.queuedAt); return Number.isFinite(q) ? q : Number.MAX_SAFE_INTEGER; };
    const entries = [...(store.commissionOutbox || [])]
      .sort((a: any, b: any) => (outboxAttempts(a) - outboxAttempts(b)) || (queuedMs(a) - queuedMs(b)))
      .slice(0, 50);
    for (const entry of entries) {
      // queuedAt SELALU jadi lantai masa tahan, bukan hanya fallback
      // createdAt hilang: snapshot paidAt+createdAt yang sama-sama
      // backdated konsisten dulu lolos dan langsung available.
      // Komisi sah lama tidak dirugikan: queuedAt-nya memang setua
      // pembayarannya, masa tahan tetap dari pembayaran/queuedAt.
      try { await processCommissionTx(pool, { ...entry.tx, createdAt: entry.tx?.createdAt || entry.queuedAt }, entry.queuedAt); done++; }
      catch (e) {
        console.error('[affiliate] outbox retry failed', entry.merchantOrderId, e);
        await mutateStore(pool, (st) => {
          const o = (st.commissionOutbox || []).find((x: any) => outboxEntryMatches(x, String(entry.merchantOrderId || '').trim()));
          if (o) { o.attempts = outboxAttempts(o) + 1; o.lastErrorAt = new Date().toISOString(); }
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
      if (store.commissions.some((c) => sameOrderId(c.merchantOrderId, tx.merchantOrderId))) return { save: revived, value: null };
      if (store.commissionOutbox.some((o: any) => outboxEntryMatches(o, String(tx.merchantOrderId || '').trim()))) return { save: revived, value: null };
      store.commissionOutbox.push({ merchantOrderId: String(tx.merchantOrderId).trim(),
        tx: commissionTxSnapshot(tx, buyer), attempts: 0, queuedAt: new Date().toISOString() });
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
        if (['pending', 'flagged'].includes(commissionStatus(c))) {
          c.cancelledFrom = commissionStatus(c); // revival SUCCESS telat mengembalikan flagged, bukan lolos jadi pending
          c.status = 'cancelled'; c.cancelReason = cancelReason; changed = true;
        } else if (commissionStatus(c) === 'cancelled'
            && cancelReasonStrength(cancelReason) > cancelReasonStrength(normalizeCancelReason(c.cancelReason))) {
          // FAILED dulu, refund/chargeback menyusul sebelum SUCCESS telat:
          // upgrade alasan agar revival tidak menghidupkan komisi refund.
          // Alasan spesifik lama tidak pernah diturunkan; baris tanpa
          // alasan (unknown) di-upgrade ke alasan spesifik refund/
          // chargeback/admin agar audit jujur, tetap non-revivable.
          c.cancelReason = cancelReason; changed = true;
        }
      }
      // Komisi yang masih di outbox (belum sempat diproses) dulu tidak
      // ikut batal: retry berkala membuatnya sesudah pembayaran gagal.
      // Buang antreannya + pasang tombstone agar record/retry berikutnya
      // tidak menghidupkannya lagi.
      const beforeOutbox = (store.commissionOutbox || []).length;
      store.commissionOutbox = (store.commissionOutbox || []).filter((o: any) => !outboxEntryMatches(o, id));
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
      commissions: store.commissions
        .filter((c) => String(c?.affiliateEmail || '').trim().toLowerCase() === req.affiliateEmail)
        .map((c) => {
          const effectiveMs = commissionEffectiveAvailableMs(c);
          return { ...c, buyerEmail: maskEmail(c.buyerEmail), status: commissionState(c),
            availableAt: effectiveMs != null ? new Date(effectiveMs).toISOString() : c.availableAt };
        }).reverse(),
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
    const awaiting = store.payouts.filter((p) => payoutStatus(p) === 'approved' && payoutTransferStatus(p) !== 'transferred');
    res.json({
      success: true, version: Number(store.version) || 0, serverTime: new Date().toISOString(),
      stats: {
        totalUsers, totalAffiliates: affiliates.length,
        totalReferrals: Object.keys(store.attributions).length,
        totalCommission: store.commissions
          .filter((c) => !['cancelled', 'flagged'].includes(commissionStatus(c)))
          .reduce((s, c) => s + (Number.isFinite(Number(c.commission)) && Number(c.commission) > 0 ? Math.floor(Number(c.commission)) : 0), 0),
        flaggedCommission: store.commissions
          .filter((c) => commissionStatus(c) === 'flagged')
          .reduce((s, c) => s + (Number.isFinite(Number(c.commission)) && Number(c.commission) > 0 ? Math.floor(Number(c.commission)) : 0), 0),
        pendingPayouts: store.payouts.filter((p) => payoutStatus(p) === 'pending').length,
        pendingPayoutAmount: store.payouts.filter((p) => payoutStatus(p) === 'pending')
          .reduce((s, p) => s + (Number.isFinite(Number(p.amount)) && Number(p.amount) > 0 ? Math.floor(Number(p.amount)) : 0), 0),
        awaitingTransferPayouts: awaiting.length,
        awaitingTransferAmount: awaiting
          .reduce((s, p) => s + (Number.isFinite(Number(p.amount)) && Number(p.amount) > 0 ? Math.floor(Number(p.amount)) : 0), 0),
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
        const wantedId = String(req.params.id || '').trim();
        const matches = store.payouts.filter((x) => String(x?.id || '').trim() === wantedId && wantedId);
        if (matches.length > 1)
          throw httpError(409, { success: false, error: 'ID pencairan duplikat ditemukan. Keputusan ditahan agar tidak mengenai pencairan yang salah.' });
        const p = matches[0];
        // Status legacy kapital/spasi tetap mengurangi saldo (balances
        // menormalkan), jadi admin harus bisa memutuskannya; dulu 404
        // dan saldo terkunci selamanya.
        if (!p || payoutStatus(p) !== 'pending')
          throw httpError(404, { success: false, error: 'Pencairan pending tidak ditemukan.' });
        if (decision === 'approved') {
          const amount = Math.floor(Number(p.amount));
          if (!Number.isFinite(amount) || amount < AFFILIATE_MIN_PAYOUT)
            throw httpError(409, { success: false, error: 'Nominal pencairan tidak sah/di bawah minimum. Tolak pencairan ini.' });
          p.amount = amount;
          p.affiliateEmail = String(p.affiliateEmail || '').trim().toLowerCase();
          // Cek ulang saldo saat approval: komisi bisa dibatalkan (refund/admin)
          // setelah pencairan diajukan. Pending sudah mengurangi available,
          // jadi saldo sebelum pencairan ini = available + nominalnya.
          const owner: any = store.affiliates[p.affiliateEmail];
          if (!owner || owner.status !== 'active')
            throw httpError(409, { success: false, error: 'Afiliator sedang ditangguhkan/tidak ditemukan. Pencairan tidak bisa disetujui, tolak atau aktifkan dulu.' });
          const bal = affiliateBalances(store, p.affiliateEmail);
          // Pending ini sudah mengurangi available; defisit berarti
          // komisi tersedia tidak lagi menutup pencairan yang diajukan.
          if (bal.deficit > 0)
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
        const wantedId = String(req.params.id || '').trim();
        const matches = store.payouts.filter((x) => String(x?.id || '').trim() === wantedId && wantedId);
        if (matches.length > 1)
          throw httpError(409, { success: false, error: 'ID pencairan duplikat ditemukan. Transfer ditahan agar tidak mengenai pencairan yang salah.' });
        const p = matches[0];
        if (!p || payoutStatus(p) !== 'approved')
          throw httpError(404, { success: false, error: 'Pencairan yang disetujui tidak ditemukan.' });
        if (!Number.isFinite(Number(p.amount)) || Math.floor(Number(p.amount)) < AFFILIATE_MIN_PAYOUT)
          throw httpError(409, { success: false, error: 'Nominal pencairan tidak sah/di bawah minimum. Transfer ditahan.' });
        p.amount = Math.floor(Number(p.amount));
        p.status = 'approved';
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
    const decision = String(req.body?.decision || '').trim().toLowerCase();
    if (!['release', 'cancel'].includes(decision))
      return res.status(400).json({ success: false, error: 'Keputusan tidak valid.' });
    try {
      await mutateStore(pool, (store) => {
        const wantedId = String(req.params.id || '').trim();
        const matches = store.commissions.filter((x) => String(x?.id || '').trim() === wantedId && wantedId);
        // ID duplikat (data lama/korup) membuat keputusan admin ambigu:
        // find() pertama bisa melepas/membatalkan order yang salah.
        if (matches.length > 1)
          throw httpError(409, { success: false, error: 'ID komisi duplikat ditemukan. Keputusan ditahan agar tidak mengenai order yang salah.' });
        const c = matches[0];
        if (!c || !['flagged', 'pending'].includes(commissionStatus(c)))
          throw httpError(404, { success: false, error: 'Komisi tidak ditemukan.' });
        if (decision === 'release') {
          // Baris pending/flagged di order bertombstone APA PUN tidak
          // boleh dilepas: refund/chargeback/admin = final, sedangkan
          // payment_failed = pembayaran belum terbukti lunas (SUCCESS
          // telat yang sah mencabut tombstone itu lebih dulu lewat
          // revival). Melepasnya membuat komisi pembayaran gagal bisa
          // dicairkan. Guard lapis 10 juga menolak baris saudara
          // cancelled tanpa tombstone, order kosong, afiliator
          // hilang/ditangguhkan, komisi diri sendiri, dan nominal rusak.
          const block = adminCommissionReleaseBlock(store, c);
          if (block)
            throw httpError(409, { success: false, code: block, error: 'Komisi ini tidak bisa dilepas: order/afiliator/nominal tidak sah atau pembayaran order ini sudah dibatalkan.' });
          const affiliate: any = Object.values(store.affiliates)
            .find((a: any) => String(a?.email || '').trim().toLowerCase() === String(c.affiliateEmail || '').trim().toLowerCase());
          c.merchantOrderId = String(c.merchantOrderId).trim();
          c.affiliateEmail = affiliate.email; // kanonis: saldo filter email persis
          c.buyerEmail = String(c.buyerEmail).trim().toLowerCase();
          c.amount = Math.round(Number(c.amount));
          c.commission = Math.floor(Number(c.commission));
          // Masa tahan 14 hari tidak boleh dilewati availableAt rusak/
          // dimundurkan (epoch, sebelum createdAt+14 hari) pada baris
          // flagged legacy: release dulu langsung available dan bisa
          // dicairkan sebelum masa tahan. availableAt yang lebih lama
          // dari minimum (perpanjangan admin) tetap dihormati.
          // createdAt masa depan jauh juga tidak dipercaya sebagai basis.
          {
            // createdAt epoch/sebelum 2020 juga tidak dipercaya (lapis
            // 12): basis epoch membuat minimum masa tahan ikut lampau
            // dan release langsung available. availableAt korup jauh
            // di masa depan dibatasi agar release tidak terkunci abadi.
            const createdMs = commissionCreatedMs(c);
            const nowMs = Date.now();
            const baseMs = createdMs ?? nowMs;
            const minAvailableMs = baseMs + AFFILIATE_HOLD_DAYS * 86400000;
            const availableMs = parseDateMs(c.availableAt);
            if (!Number.isFinite(availableMs) || availableMs < minAvailableMs
                || availableMs > baseMs + 365 * 86400000)
              c.availableAt = new Date(minAvailableMs).toISOString();
            if (createdMs == null)
              c.createdAt = new Date(nowMs).toISOString();
          }
          // Rate legacy kosong/rusak dinormalkan agar tampilan dan
          // saldo memakai rate yang sama dengan guard release.
          if (!(Number(c.rate) > 0)) c.rate = AFFILIATE_COMMISSION_RATE;
          c.level = 1;
          c.planId = String(c.planId).trim().toLowerCase();
          c.status = 'pending';
          // Outbox order yang sama wajib dibuang saat release: retry
          // berkala outbox sesudahnya bisa menciptakan baris komisi
          // kedua untuk order yang barusan dilepas (dobel bayar).
          store.commissionOutbox = (store.commissionOutbox || [])
            .filter((o: any) => !outboxEntryMatches(o, String(c.merchantOrderId || '').trim()));
          delete c.cancelReason; delete c.cancelledFrom;
          // Duplikat aktif order yang sama tidak boleh ikut dicairkan:
          // hanya baris yang dipilih admin yang hidup.
          for (const row of store.commissions) {
            if (row === c || !sameOrderId(row.merchantOrderId, c.merchantOrderId)) continue;
            if (['pending', 'flagged'].includes(commissionStatus(row))) {
              row.merchantOrderId = String(row.merchantOrderId).trim();
              row.cancelledFrom = commissionStatus(row);
              row.status = 'cancelled'; row.cancelReason = 'duplicate_commission';
            }
          }
        } else {
          // Batal admin bersifat final: catat alasan + tombstone + buang
          // outbox, sama seperti refund. Dulu hanya status cancelled tanpa
          // alasan/tombstone, jadi jalur SUCCESS telat berikutnya bisa
          // mencabut tombstone payment_failed dan mengaburkan keputusan
          // admin di audit (barisnya sendiri memang tidak revival).
          // Semua duplikat baris order yang sama ikut dibatalkan/di-upgrade:
          // membatalkan satu baris saja menyisakan duplikat pending yang
          // tetap bisa dicairkan untuk order yang sama.
          // Order kosong/spasi: sameOrderId selalu false, jadi loop di
          // bawah dulu tidak membatalkan apa pun tetapi endpoint tetap
          // sukses palsu dan baris flagged tetap hidup. Batalkan baris
          // pilihan admin langsung; tombstone/outbox memang tidak ada
          // order untuk dikunci.
          if (!String(c.merchantOrderId || '').trim()) {
            c.cancelledFrom = commissionStatus(c);
            c.status = 'cancelled'; c.cancelReason = 'admin_cancelled';
          }
          for (const row of store.commissions) {
            if (!sameOrderId(row.merchantOrderId, c.merchantOrderId)) continue;
            row.merchantOrderId = String(row.merchantOrderId).trim();
            if (['pending', 'flagged'].includes(commissionStatus(row))) {
              row.cancelledFrom = commissionStatus(row);
              row.status = 'cancelled'; row.cancelReason = 'admin_cancelled';
            } else if (commissionStatus(row) === 'cancelled' && cancelReasonStrength('admin_cancelled') > cancelReasonStrength(normalizeCancelReason(row.cancelReason))) {
              row.cancelReason = 'admin_cancelled';
            }
          }
          store.commissionOutbox = (store.commissionOutbox || [])
            .filter((o: any) => !outboxEntryMatches(o, String(c.merchantOrderId || '').trim()));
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
