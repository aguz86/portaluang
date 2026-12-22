// Pricing, plan quota, and coupons: one Supabase-backed source of truth.
// Data lives in app_state rows `subscriptions` and `coupons` (existing keys).
// Every mutation that can race (admin CRUD, checkout reservation, payment
// finalisation/release) runs in one Postgres transaction with both rows
// locked FOR UPDATE, so stock/quota can never be oversold by parallel
// checkouts or overwritten by a stale admin screen.
import crypto from 'crypto';

export type PricingPlan = any;
export type PricingCoupon = any;

const nowIso = () => new Date().toISOString();
const int = (v: any, d = 0) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? n : d; };
const slug = (v: any) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
export const normalizeCouponCode = (v: any) => String(v || '').trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '').slice(0, 64);

export const DEFAULT_PLANS: PricingPlan[] = [
  { id: 'free_trial', name: 'Uji Coba Gratis', badge: 'Uji Coba 24 Jam', durationLabel: 'Aktif 24 jam sejak email terdaftar', durationShort: '24 Jam', durationDays: 1, durationHours: 24, price: 0, tagline: 'Coba semua fitur gratis, tanpa komitmen dan tanpa kartu kredit.', features: ['Akses penuh ke semua fitur unggulan', 'Aktif 24 jam sejak email terdaftar', 'Anggaran terencana dan banyak dompet', 'Asisten keuangan AI dan bot Telegram', 'Gratis, tanpa biaya tersembunyi'], isActive: true, quota: null, soldCount: 0, sortOrder: 1 },
  { id: 'monthly', name: 'Paket Bulanan', badge: 'Fleksibel', durationLabel: 'Aktif 30 Hari', durationShort: '30 Hari', durationDays: 30, price: 49000, tagline: 'Pilihan fleksibel per bulan untuk mengelola arus kas pribadi.', features: ['Akses penuh ke semua fitur selama 30 hari', 'Konsultasi dengan penasihat keuangan AI', 'Pencatatan cepat melalui bot Telegram', 'Sinkronisasi di banyak perangkat', 'Pembaruan otomatis dan bantuan prioritas'], isActive: true, quota: null, soldCount: 0, sortOrder: 2 },
  { id: 'semi_annual', name: 'Paket 6 Bulan', badge: 'Hemat 32%', discountText: 'Hemat 32%', durationLabel: 'Aktif 180 Hari', durationShort: '180 Hari', durationDays: 180, price: 199000, originalPrice: 294000, tagline: 'Pilihan hemat selama 6 bulan untuk membangun disiplin keuangan.', features: ['Akses penuh ke semua fitur selama 180 hari', 'Lebih hemat dibanding paket bulanan', 'Pelacak investasi saham dan logam mulia', 'Panduan melunasi utang dari saldo terkecil', 'Unduh laporan keuangan dalam format Excel dan PDF'], isActive: true, quota: null, soldCount: 0, sortOrder: 3 },
  { id: 'annual', name: 'Paket 1 Tahun', badge: 'Paling Populer', discountText: 'Hemat 41%', durationLabel: 'Aktif 365 Hari', durationShort: '365 Hari', durationDays: 365, price: 349000, originalPrice: 588000, popular: true, tagline: 'Nilai terbaik untuk kendali keuangan penuh.', features: ['Akses penuh ke semua fitur selama 365 hari', 'Akses prioritas ke fitur AI terbaru', 'Penyimpanan cadangan cloud tanpa batas', 'Konsultasi dan bantuan prioritas 24/7'], isActive: true, quota: null, soldCount: 0, sortOrder: 4 },
];

// Coupons are admin-created only. Never seed promo codes: the legacy
// hard-coded codes were public knowledge, so seeding them (unlimited,
// valid to 2099) would hand every visitor a permanent discount.
export const DEFAULT_COUPONS: PricingCoupon[] = [];

// A previous build briefly seeded the legacy codes above into Supabase.
// Recognise those exact untouched rows (seed id + code + value + unlimited
// stock) and neutralise them on read: unused ones are dropped, used ones
// are deactivated so their history stays visible in admin. A coupon admin
// deliberately created/edited (different id, value, stock, or expiry) is
// never touched.
const LEGACY_SEED_COUPONS = [
  { id: 'coupon-hemat20', code: 'HEMAT20', discountType: 'percentage', discountValue: 20, maxUsesPerEmail: 0 },
  { id: 'coupon-diskon20', code: 'DISKON20', discountType: 'percentage', discountValue: 20, maxUsesPerEmail: 0 },
  { id: 'coupon-portal10', code: 'PORTAL10', discountType: 'percentage', discountValue: 10, maxUsesPerEmail: 0 },
  { id: 'coupon-launch50', code: 'LAUNCH50', discountType: 'fixed', discountValue: 50000, maxUsesPerEmail: 1 },
  { id: 'coupon-merdeka', code: 'MERDEKA', discountType: 'percentage', discountValue: 15, maxUsesPerEmail: 0 },
];
export function sanitizeLegacySeedCoupons(coupons: PricingCoupon[]): PricingCoupon[] {
  return coupons.flatMap((c: any) => {
    const seed = LEGACY_SEED_COUPONS.find((s) => s.id === c.id && s.code === c.code
      && s.discountType === c.discountType && s.discountValue === int(c.discountValue)
      && s.maxUsesPerEmail === int(c.maxUsesPerEmail));
    const untouched = seed && !int(c.maxUses) && !(c.planIds || []).length
      && String(c.validUntil || '').startsWith('2099-12-31');
    if (!untouched) return [c];
    const used = int(c.usedCount) > 0 || (c.redemptions || []).length > 0;
    if (!used && !(c.reservations || []).length) return [];
    return [{ ...c, isActive: false }];
  });
}

function parseData(raw: any): any {
  if (typeof raw === 'string') { try { return JSON.parse(raw); } catch { return null; } }
  return raw;
}
const activeReservations = (item: any) => (Array.isArray(item?.reservations) ? item.reservations : [])
  .filter((r: any) => r?.status === 'reserved' && (!r.expiresAt || new Date(r.expiresAt).getTime() > Date.now()));

export function normalizePlan(raw: any, fallback?: any): PricingPlan {
  const base = fallback || {};
  const p = { ...base, ...(raw || {}) };
  const quotaRaw = p.quota === '' || p.quota === undefined ? base.quota : p.quota;
  return {
    ...p,
    id: slug(p.id),
    name: String(p.name || base.name || p.id || 'Paket').slice(0, 120),
    badge: p.badge ? String(p.badge).slice(0, 80) : undefined,
    discountText: p.discountText ? String(p.discountText).slice(0, 80) : undefined,
    durationLabel: String(p.durationLabel || base.durationLabel || `Aktif ${int(p.durationDays, 30)} Hari`).slice(0, 120),
    durationShort: String(p.durationShort || base.durationShort || `${int(p.durationDays, 30)} Hari`).slice(0, 40),
    durationDays: Math.min(3650, Math.max(1, int(p.durationDays, base.durationDays || 30))),
    durationHours: p.durationHours ? Math.min(8760, Math.max(1, int(p.durationHours))) : undefined,
    price: Math.max(0, int(p.price, base.price || 0)),
    originalPrice: p.originalPrice ? Math.max(0, int(p.originalPrice)) : undefined,
    tagline: String(p.tagline || base.tagline || '').slice(0, 300),
    features: (Array.isArray(p.features) ? p.features : base.features || []).map((f: any) => String(f).slice(0, 200)).filter(Boolean).slice(0, 30),
    popular: Boolean(p.popular),
    isActive: p.isActive !== false,
    quota: quotaRaw === null || quotaRaw === undefined || Number(quotaRaw) <= 0 ? null : int(quotaRaw),
    soldCount: Math.max(0, int(p.soldCount)),
    sortOrder: int(p.sortOrder, base.sortOrder || 99),
    reservations: Array.isArray(p.reservations) ? p.reservations.slice(-1000) : [],
    updatedAt: p.updatedAt || nowIso(),
  };
}
export function normalizeCoupon(raw: any): PricingCoupon {
  const c = raw || {};
  return {
    ...c,
    id: String(c.id || `coupon-${crypto.randomBytes(4).toString('hex')}`).slice(0, 80),
    code: normalizeCouponCode(c.code),
    discountType: ['percentage', 'fixed', 'duration'].includes(c.discountType) ? c.discountType : 'percentage',
    discountValue: Math.max(0, int(c.discountValue)),
    validFrom: c.validFrom ? String(c.validFrom).slice(0, 40) : undefined,
    validUntil: String(c.validUntil || '2099-12-31').slice(0, 40),
    maxUses: Math.max(0, int(c.maxUses)), // 0 = tanpa batas
    maxUsesPerEmail: Math.max(0, int(c.maxUsesPerEmail)), // 0 = tanpa batas
    usedCount: Math.max(0, int(c.usedCount)),
    isActive: c.isActive !== false,
    planIds: (Array.isArray(c.planIds) ? c.planIds : String(c.planIds || '').split(',')).map(slug).filter(Boolean),
    reservations: Array.isArray(c.reservations) ? c.reservations.slice(-1000) : [],
    redemptions: Array.isArray(c.redemptions) ? c.redemptions.slice(-5000) : [],
    updatedAt: c.updatedAt || nowIso(),
  };
}
export function normalizePlans(raw: any): PricingPlan[] {
  const rows = Array.isArray(parseData(raw)) ? parseData(raw) : [];
  const byId = new Map<string, any>();
  for (const d of DEFAULT_PLANS) byId.set(d.id, normalizePlan(d, d));
  for (const row of rows) {
    const id = slug(row?.id); if (!id) continue;
    byId.set(id, normalizePlan(row, byId.get(id)));
  }
  // A plan admin deleted from a non-empty DB list stays deleted, except the
  // four core ids are always present so checkout can never lose its plans.
  return [...byId.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.price - b.price);
}
export const normalizeCoupons = (raw: any): PricingCoupon[] =>
  (Array.isArray(parseData(raw)) ? parseData(raw) : []).map(normalizeCoupon).filter((c: any) => c.code);

export const planReservedCount = (p: any) => activeReservations(p).length;
export const planRemainingQuota = (p: any) => p.quota === null ? null : Math.max(0, p.quota - int(p.soldCount) - planReservedCount(p));
export const couponReservedCount = (c: any) => activeReservations(c).length;
export const couponRemaining = (c: any) => !int(c.maxUses) ? null : Math.max(0, int(c.maxUses) - int(c.usedCount) - couponReservedCount(c));
export const couponIsLive = (c: any) => {
  if (!c.isActive) return false;
  const t = Date.now();
  if (c.validFrom && new Date(c.validFrom).getTime() > t) return false;
  const until = new Date(String(c.validUntil).length <= 10 ? `${c.validUntil}T23:59:59.999+07:00` : c.validUntil).getTime();
  return Number.isFinite(until) && until >= t && couponRemaining(c) !== 0;
};
export function publicPlan(p: any) {
  const { reservations, ...rest } = p;
  const remainingQuota = planRemainingQuota(p);
  return { ...rest, reservedCount: planReservedCount(p), remainingQuota, available: p.isActive && remainingQuota !== 0 };
}
export function adminCoupon(c: any) {
  return { ...c, reservedCount: couponReservedCount(c), remaining: couponRemaining(c), available: couponIsLive(c),
    reservations: (c.reservations || []).map((r: any) => ({ ...r, email: mask(r.email) })),
    redemptions: (c.redemptions || []).map((r: any) => ({ ...r, email: mask(r.email) })) };
}
const mask = (email: any) => { const [u, d] = String(email || '').split('@'); return d ? `${u.slice(0, 2)}***@${d}` : '***'; };

export function pricingSummary(plans: any[], coupons: any[]) {
  const liveCoupons = coupons.filter(couponIsLive);
  return {
    planCount: plans.length,
    activePlanCount: plans.filter((p) => p.isActive).length,
    availablePlanCount: plans.filter((p) => publicPlan(p).available).length,
    soldOutPlanCount: plans.filter((p) => p.isActive && planRemainingQuota(p) === 0).length,
    totalSold: plans.reduce((s, p) => s + int(p.soldCount), 0),
    totalPlanReserved: plans.reduce((s, p) => s + planReservedCount(p), 0),
    couponCount: coupons.length,
    activeCouponCount: liveCoupons.length,
    couponUsedCount: coupons.reduce((s, c) => s + int(c.usedCount), 0),
    couponReservedCount: coupons.reduce((s, c) => s + couponReservedCount(c), 0),
    // null when any live coupon is unlimited
    couponRemainingCount: liveCoupons.some((c) => couponRemaining(c) === null) ? null
      : liveCoupons.reduce((s, c) => s + (couponRemaining(c) || 0), 0),
    nearestCouponExpiry: liveCoupons.map((c) => c.validUntil).sort()[0] || null,
  };
}

async function ensureRows(client: any) {
  await client.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ('subscriptions', $1, NOW()), ('coupons', $2, NOW())
     ON CONFLICT (id) DO NOTHING`,
    [JSON.stringify(DEFAULT_PLANS), JSON.stringify(DEFAULT_COUPONS)],
  );
}
async function readRows(client: any, lock = false) {
  await ensureRows(client);
  const r = await client.query(
    `SELECT id, data, updated_at FROM app_state WHERE id IN ('subscriptions','coupons') ORDER BY id ${lock ? 'FOR UPDATE' : ''}`,
  );
  const byId = Object.fromEntries(r.rows.map((x: any) => [x.id, x]));
  return {
    plans: normalizePlans(byId.subscriptions?.data),
    coupons: sanitizeLegacySeedCoupons(normalizeCoupons(byId.coupons?.data)),
    updatedAt: [byId.subscriptions?.updated_at, byId.coupons?.updated_at].filter(Boolean)
      .map((x: any) => new Date(x).toISOString()).sort().pop() || nowIso(),
  };
}
async function writeRows(client: any, plans: any[], coupons: any[]) {
  await client.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ('subscriptions', $1, NOW()), ('coupons', $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
    [JSON.stringify(plans), JSON.stringify(coupons)],
  );
}
let ownPool: any = null;
async function connectClient(pool: any) {
  if (pool?.connect) return pool.connect();
  if (!ownPool) {
    const { Pool } = require('pg');
    ownPool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false },
      max: 4, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000, query_timeout: 15000, statement_timeout: 15000, keepAlive: true });
    ownPool.on('error', (e: any) => console.error('[pricing] idle client error:', e?.message || e));
  }
  return ownPool.connect();
}
export async function loadPricing(pool: any) {
  const client = await connectClient(pool);
  try { return await readRows(client); } finally { client.release(); }
}
// Atomic read-modify-write. fn may return { error, status } to abort cleanly.
export async function withPricing<T>(pool: any, fn: (ctx: { plans: any[]; coupons: any[] }) => Promise<T> | T): Promise<T> {
  const client = await connectClient(pool);
  try {
    await client.query('BEGIN');
    const ctx = await readRows(client, true);
    const result: any = await fn(ctx);
    if (result?.__abort) { await client.query('ROLLBACK'); return result.value; }
    await writeRows(client, ctx.plans, ctx.coupons);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}
export const abortPricing = (value: any) => ({ __abort: true, value });

export function quotePricing(plans: any[], coupons: any[], input: { planId: any; couponCode?: any; email?: any }) {
  const plan = plans.find((p) => p.id === slug(input.planId));
  if (!plan) return { ok: false, status: 400, error: 'Paket tidak ditemukan.' };
  if (!plan.isActive) return { ok: false, status: 409, error: 'Paket ini sedang tidak tersedia.' };
  const remainingQuota = planRemainingQuota(plan);
  if (remainingQuota === 0) return { ok: false, status: 409, code: 'plan_sold_out', error: 'Kuota paket ini sudah habis.' };
  const code = normalizeCouponCode(input.couponCode);
  let coupon: any = null, discount = 0, bonusDays = 0;
  if (code) {
    coupon = coupons.find((c) => c.code === code);
    if (!coupon) return { ok: false, status: 400, code: 'coupon_invalid', error: 'Kode kupon tidak valid. Periksa kembali kodenya, lalu coba lagi.' };
    if (!coupon.isActive) return { ok: false, status: 409, code: 'coupon_inactive', error: 'Kupon ini sedang tidak aktif.' };
    if (coupon.validFrom && new Date(coupon.validFrom).getTime() > Date.now())
      return { ok: false, status: 409, code: 'coupon_not_started', error: 'Kupon ini belum mulai berlaku.' };
    if (!couponIsLive(coupon)) return { ok: false, status: 409, code: 'coupon_expired_or_exhausted', error: 'Kupon ini sudah kedaluwarsa atau kuotanya habis.' };
    if (coupon.planIds.length && !coupon.planIds.includes(plan.id))
      return { ok: false, status: 400, code: 'coupon_plan_mismatch', error: 'Kupon ini tidak berlaku untuk paket yang dipilih.' };
    const email = String(input.email || '').toLowerCase().trim();
    if (email && int(coupon.maxUsesPerEmail) > 0) {
      const usedByEmail = (coupon.redemptions || []).filter((r: any) => r.email === email).length
        + activeReservations(coupon).filter((r: any) => r.email === email).length;
      if (usedByEmail >= int(coupon.maxUsesPerEmail))
        return { ok: false, status: 409, code: 'coupon_already_used', error: 'Kupon ini sudah pernah dipakai untuk email ini.' };
    }
    if (coupon.discountType === 'percentage') discount = Math.round(plan.price * Math.min(100, coupon.discountValue) / 100);
    else if (coupon.discountType === 'fixed') discount = Math.min(coupon.discountValue, plan.price);
    else bonusDays = Math.min(3650, Math.max(0, int(coupon.discountValue)));
  }
  return {
    ok: true, plan: publicPlan(plan), coupon: coupon ? {
      code: coupon.code, discountType: coupon.discountType, discountValue: coupon.discountValue,
      remaining: couponRemaining(coupon), maxUses: coupon.maxUses, usedCount: coupon.usedCount,
      reservedCount: couponReservedCount(coupon), validUntil: coupon.validUntil,
    } : null,
    price: plan.price, discount, bonusDays, total: Math.max(0, plan.price - discount),
    remainingQuota,
  };
}

const pruneReservations = (item: any) => {
  item.reservations = (item.reservations || []).filter((r: any) =>
    r.status === 'reserved' && (!r.expiresAt || new Date(r.expiresAt).getTime() > Date.now()));
};
// Reserve plan quota + coupon stock atomically for one checkout order.
export async function reserveCheckout(pool: any, input: { planId: any; couponCode?: any; email: string; merchantOrderId: string; expiresAt?: string }) {
  return withPricing(pool, ({ plans, coupons }) => {
    const existingPlan = plans.find((p) => activeReservations(p).some((r: any) => r.merchantOrderId === input.merchantOrderId));
    if (existingPlan) {
      const q: any = quotePricing(plans, coupons, input);
      return q.ok ? { ...q, reserved: true, idempotent: true } : q;
    }
    const q: any = quotePricing(plans, coupons, input);
    if (!q.ok) return abortPricing(q);
    const plan = plans.find((p) => p.id === q.plan.id);
    const reservation = { id: `RSV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      merchantOrderId: input.merchantOrderId, email: input.email, planId: plan.id,
      couponCode: q.coupon?.code || '', status: 'reserved', createdAt: nowIso(),
      expiresAt: input.expiresAt || new Date(Date.now() + 25 * 3600e3).toISOString() };
    pruneReservations(plan); plan.reservations.push(reservation); plan.updatedAt = nowIso();
    if (q.coupon) {
      const coupon = coupons.find((c) => c.code === q.coupon.code);
      pruneReservations(coupon); coupon.reservations.push(reservation); coupon.updatedAt = nowIso();
    }
    return { ...q, reserved: true, reservationId: reservation.id,
      remainingQuota: planRemainingQuota(plan),
      coupon: q.coupon ? { ...q.coupon, remaining: couponRemaining(coupons.find((c) => c.code === q.coupon.code)) } : null };
  });
}
async function settleReservation(pool: any, merchantOrderId: string, outcome: 'consumed' | 'released') {
  if (!merchantOrderId) return false;
  return withPricing(pool, ({ plans, coupons }) => {
    let changed = false;
    for (const plan of plans) {
      const r = (plan.reservations || []).find((x: any) => x.merchantOrderId === merchantOrderId && x.status === 'reserved');
      if (r) { if (outcome === 'consumed') plan.soldCount = int(plan.soldCount) + 1; changed = true; }
      plan.reservations = (plan.reservations || []).filter((x: any) => x.merchantOrderId !== merchantOrderId);
    }
    for (const coupon of coupons) {
      const r = (coupon.reservations || []).find((x: any) => x.merchantOrderId === merchantOrderId && x.status === 'reserved');
      if (r && outcome === 'consumed') {
        coupon.usedCount = int(coupon.usedCount) + 1;
        coupon.redemptions = [...(coupon.redemptions || []), { email: r.email, planId: r.planId, merchantOrderId, at: nowIso() }].slice(-5000);
        changed = true;
      } else if (r) changed = true;
      coupon.reservations = (coupon.reservations || []).filter((x: any) => x.merchantOrderId !== merchantOrderId);
    }
    return changed;
  });
}
export const finalizeCheckoutReservation = (pool: any, orderId: string) => settleReservation(pool, orderId, 'consumed');
export const releaseCheckoutReservation = (pool: any, orderId: string) => settleReservation(pool, orderId, 'released');
