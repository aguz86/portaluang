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
export const normalizePlanId = slug;
export const normalizeCouponCode = (v: any) => String(v || '').trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '').slice(0, 64);
// Tanggal kupon tanpa jam adalah tanggal Asia/Jakarta: mulai 00:00 WIB,
// berakhir 23:59:59.999 WIB. Tanpa ini validFrom bergeser ke 07:00 WIB.
export const couponDateMs = (v: any, endOfDay = false) => {
  const t = String(v || '').trim();
  if (!t) return NaN;
  return new Date(t.length <= 10 ? `${t}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+07:00` : t).getTime();
};
// Canonical mailbox for per-email coupon limits: case, +tag and Gmail dots
// must not mint a fresh allowance (same rule as trial/free-coupon claims).
export const canonicalEmail = (v: any) => {
  const clean = String(v || '').trim().toLowerCase();
  const at = clean.lastIndexOf('@');
  if (at < 1) return clean;
  let local = clean.slice(0, at).split('+')[0];
  let domain = clean.slice(at + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.replace(/\./g, '');
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
};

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
// A reservation with a missing/broken expiresAt (legacy/orphan row) must
// still free its stock: fall back to createdAt + 25h, the normal lifetime.
// No usable date at all = already expired, never a permanent stock lock.
const reservationExpiryMs = (r: any) => {
  const exp = r?.expiresAt ? new Date(r.expiresAt).getTime() : NaN;
  if (Number.isFinite(exp)) return exp;
  const created = r?.createdAt ? new Date(r.createdAt).getTime() : NaN;
  return Number.isFinite(created) ? created + 25 * 3600e3 : 0;
};
const isActiveReservation = (r: any) => r?.status === 'reserved' && reservationExpiryMs(r) > Date.now();
// One merchantOrderId holds stock once, however many duplicate rows legacy
// saves left behind: keep the row with the latest expiry per order.
const dedupeReservations = (rows: any) => {
  const byOrder = new Map<string, any>();
  const anonymous: any[] = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const key = String(r?.merchantOrderId || '');
    if (!key) { anonymous.push(r); continue; }
    const prev = byOrder.get(key);
    if (!prev || reservationExpiryMs(r) >= reservationExpiryMs(prev)) byOrder.set(key, r);
  }
  return [...anonymous, ...byOrder.values()];
};
// Cap stored history without ever dropping an active hold: expired/released
// rows go first, and >1000 live holds are all kept (dropping one would
// make its stock look free and oversell).
const capReservations = (rows: any) => {
  const list = dedupeReservations(rows);
  const active = list.filter(isActiveReservation);
  const rest = list.filter((r: any) => !active.includes(r));
  // slice(-0) is slice(0): with >1000 active holds the history cap must be
  // an explicit empty slice, not the whole stale history back again.
  const keepRest = Math.max(0, 1000 - active.length);
  return [...(keepRest ? rest.slice(-keepRest) : []), ...active];
};
// Order ids whose plan quota was already counted as sold. A late SUCCESS
// callback can arrive after its reservation was released/pruned; the
// marker lets finalize count that sale exactly once from the transaction
// snapshot instead of resurrecting quota, and repeated finalize polls
// (check-status) never double-count. Capped: ids older than the cap can
// only re-finalize via a transaction that old, which retention drops first.
const capSoldOrderIds = (rows: any) => [...new Set((Array.isArray(rows) ? rows : [])
  .map((x: any) => String(x || '').trim()).filter(Boolean))].slice(-5000);
const dedupeRedemptions = (rows: any) => {
  const seen = new Set<string>();
  return (Array.isArray(rows) ? rows : []).filter((r: any) => {
    const key = String(r?.merchantOrderId || `${canonicalEmail(r?.email)}|${r?.at || ''}`);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
const activeReservations = (item: any) => dedupeReservations(item?.reservations).filter(isActiveReservation);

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
    // Stock accounting never goes below proven counted orders: a stale
    // admin save that lost soldCount self-heals from the markers, the
    // same way coupon usedCount heals from redemptions.
    soldCount: Math.max(0, int(p.soldCount), capSoldOrderIds(p.soldOrderIds).length),
    soldOrderIds: capSoldOrderIds(p.soldOrderIds),
    sortOrder: int(p.sortOrder, base.sortOrder || 99),
    reservations: capReservations(p.reservations),
    updatedAt: p.updatedAt || nowIso(),
  };
}
export function normalizeCoupon(raw: any): PricingCoupon {
  const c = raw || {};
  const redemptions = dedupeRedemptions(c.redemptions);
  return {
    ...c,
    id: String(c.id || `coupon-${crypto.randomBytes(4).toString('hex')}`).slice(0, 80),
    code: normalizeCouponCode(c.code),
    discountType: ['percentage', 'fixed', 'duration'].includes(c.discountType) ? c.discountType : 'percentage',
    discountValue: Math.min(
      ['percentage', 'fixed', 'duration'].includes(c.discountType)
        ? (c.discountType === 'percentage' ? 100 : c.discountType === 'duration' ? 3650 : Number.MAX_SAFE_INTEGER)
        : 100,
      Math.max(0, int(c.discountValue))),
    validFrom: c.validFrom ? String(c.validFrom).slice(0, 40) : undefined,
    validUntil: String(c.validUntil || '2099-12-31').slice(0, 40),
    maxUses: Math.max(0, int(c.maxUses)), // 0 = tanpa batas
    maxUsesPerEmail: Math.max(0, int(c.maxUsesPerEmail)), // 0 = tanpa batas
    // Stock accounting never goes below proven unique redemptions.
    usedCount: Math.max(0, int(c.usedCount), redemptions.length),
    isActive: c.isActive !== false,
    planIds: (Array.isArray(c.planIds) ? c.planIds : String(c.planIds || '').split(',')).map(slug).filter(Boolean),
    reservations: capReservations(c.reservations),
    // Redemption history is per-email limit accounting: never cap it, or
    // the oldest redeemers could reuse the coupon after 5000 rows.
    redemptions,
    updatedAt: c.updatedAt || nowIso(),
  };
}
export function normalizePlans(raw: any): PricingPlan[] {
  const rows = Array.isArray(parseData(raw)) ? parseData(raw) : [];
  const byId = new Map<string, any>();
  for (const d of DEFAULT_PLANS) byId.set(d.id, normalizePlan(d, d));
  const seenInDb = new Set<string>();
  for (const row of rows) {
    const id = slug(row?.id); if (!id) continue;
    const next = normalizePlan(row, byId.get(id));
    const prev = byId.get(id);
    if (prev && seenInDb.has(id)) {
      // Duplicate plan rows (legacy array saves) must not lose the first
      // row's sold/reserved accounting or resurrect quota: merge holds,
      // keep the tightest quota, never undercharge or over-deliver days.
      next.soldOrderIds = capSoldOrderIds([...(prev.soldOrderIds || []), ...(next.soldOrderIds || [])]);
      // Union of markers can exceed either row's soldCount (each row sold
      // different orders): heal from the union or quota resurrects.
      next.soldCount = Math.max(int(prev.soldCount), int(next.soldCount), next.soldOrderIds.length);
      next.reservations = capReservations([...(prev.reservations || []), ...(next.reservations || [])]);
      if (int(prev.quota) > 0) next.quota = int(next.quota) > 0 ? Math.min(int(prev.quota), int(next.quota)) : int(prev.quota);
      next.isActive = prev.isActive && next.isActive;
      next.price = Math.max(int(prev.price), int(next.price));
      next.durationDays = Math.min(int(prev.durationDays), int(next.durationDays));
    }
    seenInDb.add(id);
    byId.set(id, next);
  }
  // A plan admin deleted from a non-empty DB list stays deleted, except the
  // four core ids are always present so checkout can never lose its plans.
  return [...byId.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.price - b.price);
}
export function normalizeCoupons(raw: any): PricingCoupon[] {
  const rows = (Array.isArray(parseData(raw)) ? parseData(raw) : []).map(normalizeCoupon).filter((c: any) => c.code);
  // Duplicate codes (legacy array saves) would split stock across rows and
  // quote/reserve only ever sees the first: merge accounting into one row,
  // conservatively (tightest stock/limits/window, smallest discount).
  const byCode = new Map<string, any>();
  for (const c of rows) {
    const prev = byCode.get(c.code);
    if (!prev) { byCode.set(c.code, c); continue; }
    prev.redemptions = dedupeRedemptions([...(prev.redemptions || []), ...(c.redemptions || [])]);
    prev.usedCount = Math.max(int(prev.usedCount), int(c.usedCount), prev.redemptions.length);
    // A tombstone row (inactive, value 0, accounting history) merged with a
    // live duplicate must keep its identity/shape: otherwise the merged
    // row looks like an ordinary inactive coupon, admin re-saving it
    // as-is fails value>0 validation, and recreating the code dead-ends
    // on 409 instead of adopting the accounting.
    const tombShape = (x: any) => !x.isActive && int(x.discountValue) < 1
      && (int(x.usedCount) > 0 || (x.redemptions || []).length > 0);
    if (tombShape(c) && !tombShape(prev)) { prev.id = c.id; prev.discountType = c.discountType; prev.discountValue = 0; }
    else if (tombShape(prev)) prev.discountValue = 0;
    prev.reservations = capReservations([...(prev.reservations || []), ...(c.reservations || [])]);
    if (int(c.maxUses) > 0) prev.maxUses = int(prev.maxUses) > 0 ? Math.min(int(prev.maxUses), int(c.maxUses)) : int(c.maxUses);
    if (int(c.maxUsesPerEmail) > 0) prev.maxUsesPerEmail = int(prev.maxUsesPerEmail) > 0
      ? Math.min(int(prev.maxUsesPerEmail), int(c.maxUsesPerEmail)) : int(c.maxUsesPerEmail);
    prev.isActive = prev.isActive && c.isActive && prev.discountType === c.discountType;
    if (prev.discountType === c.discountType) prev.discountValue = Math.min(int(prev.discountValue), int(c.discountValue));
    // Broken dates fail closed in a merge too: NaN comparisons are false,
    // so a duplicate row with an unparseable window was silently ignored
    // and the merged coupon stayed live.
    if ((c.validFrom && !Number.isFinite(couponDateMs(c.validFrom)))
      || (prev.validFrom && !Number.isFinite(couponDateMs(prev.validFrom)))
      || !Number.isFinite(couponDateMs(c.validUntil, true))
      || !Number.isFinite(couponDateMs(prev.validUntil, true))) prev.isActive = false;
    if (c.validFrom && (!prev.validFrom || couponDateMs(c.validFrom) > couponDateMs(prev.validFrom))) prev.validFrom = c.validFrom;
    if (couponDateMs(c.validUntil, true) < couponDateMs(prev.validUntil, true)) prev.validUntil = c.validUntil;
    if ((prev.planIds || []).length && (c.planIds || []).length) {
      prev.planIds = prev.planIds.filter((id: string) => c.planIds.includes(id));
      // Empty intersection must not read as "all plans" (empty = unrestricted):
      // two restricted duplicates with no common plan merge to unusable.
      if (!prev.planIds.length) prev.isActive = false;
    }
    else prev.planIds = [...new Set([...(prev.planIds || []), ...(c.planIds || [])])];
  }
  return [...byCode.values()];
}

export const planReservedCount = (p: any) => activeReservations(p).length;
export const planRemainingQuota = (p: any) => p.quota === null ? null : Math.max(0, p.quota - int(p.soldCount) - planReservedCount(p));
export const couponReservedCount = (c: any) => activeReservations(c).length;
export const couponRemaining = (c: any) => !int(c.maxUses) ? null : Math.max(0, int(c.maxUses) - int(c.usedCount) - couponReservedCount(c));
export const couponIsLive = (c: any) => {
  if (!c.isActive) return false;
  const t = Date.now();
  // Broken validFrom fails closed; date-only values are Asia/Jakarta days.
  if (c.validFrom && !(couponDateMs(c.validFrom) <= t)) return false;
  const until = couponDateMs(c.validUntil, true);
  return Number.isFinite(until) && until >= t && couponRemaining(c) !== 0;
};
export function publicPlan(p: any) {
  // soldOrderIds is internal accounting (buyer order ids): never ship it
  // in the public/admin plan payload.
  const { reservations, soldOrderIds, ...rest } = p;
  const remainingQuota = planRemainingQuota(p);
  return { ...rest, reservedCount: planReservedCount(p), remainingQuota, available: p.isActive && remainingQuota !== 0 };
}
export function adminCoupon(c: any) {
  return { ...c, reservedCount: couponReservedCount(c), remaining: couponRemaining(c), available: couponIsLive(c),
    // Admin payload stays light; stock counts above use the full data.
    reservations: (c.reservations || []).slice(-100).map((r: any) => ({ ...r, email: mask(r.email) })),
    redemptions: (c.redemptions || []).slice(-100).map((r: any) => ({ ...r, email: mask(r.email) })) };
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

export function quotePricing(plans: any[], coupons: any[], input: { planId: any; couponCode?: any; email?: any; ignoreReservationOrderId?: string }) {
  const plan = plans.find((p) => p.id === slug(input.planId));
  if (!plan) return { ok: false, status: 400, error: 'Paket tidak ditemukan.' };
  if (!plan.isActive) return { ok: false, status: 409, error: 'Paket ini sedang tidak tersedia.' };
  const ownPlanHolds = input.ignoreReservationOrderId
    ? activeReservations(plan).filter((r: any) => r.merchantOrderId === input.ignoreReservationOrderId).length : 0;
  const remainingQuota = plan.quota === null ? null
    : Math.max(0, int(plan.quota) - int(plan.soldCount) - planReservedCount(plan) + ownPlanHolds);
  if (remainingQuota === 0) return { ok: false, status: 409, code: 'plan_sold_out', error: 'Kuota paket ini sudah habis.' };
  const code = normalizeCouponCode(input.couponCode);
  let coupon: any = null, discount = 0, bonusDays = 0, couponStockLeft: number | null = null;
  if (code && (plan.id === 'free_trial' || !(plan.price > 0)))
    return { ok: false, status: 400, code: 'coupon_trial_not_allowed', error: 'Kupon tidak berlaku untuk Uji Coba Gratis. Kupon hanya untuk paket berbayar.' };
  if (code) {
    coupon = coupons.find((c) => c.code === code);
    if (!coupon) return { ok: false, status: 400, code: 'coupon_invalid', error: 'Kode kupon tidak valid. Periksa kembali kodenya, lalu coba lagi.' };
    if (!coupon.isActive) return { ok: false, status: 409, code: 'coupon_inactive', error: 'Kupon ini sedang tidak aktif.' };
    if (coupon.validFrom && !(couponDateMs(coupon.validFrom) <= Date.now()))
      return { ok: false, status: 409, code: 'coupon_not_started', error: 'Kupon ini belum mulai berlaku.' };
    const ownCouponHolds = input.ignoreReservationOrderId
      ? activeReservations(coupon).filter((r: any) => r.merchantOrderId === input.ignoreReservationOrderId).length : 0;
    couponStockLeft = !int(coupon.maxUses) ? null
      : Math.max(0, int(coupon.maxUses) - int(coupon.usedCount) - couponReservedCount(coupon) + ownCouponHolds);
    if (!(couponDateMs(coupon.validUntil, true) >= Date.now()) || couponStockLeft === 0)
      return { ok: false, status: 409, code: 'coupon_expired_or_exhausted', error: 'Kupon ini sudah kedaluwarsa atau kuotanya habis.' };
    if (coupon.planIds.length && !coupon.planIds.includes(plan.id))
      return { ok: false, status: 400, code: 'coupon_plan_mismatch', error: 'Kupon ini tidak berlaku untuk paket yang dipilih.' };
    const email = canonicalEmail(input.email);
    if (email && int(coupon.maxUsesPerEmail) > 0) {
      const usedByEmail = dedupeRedemptions(coupon.redemptions).filter((r: any) => canonicalEmail(r.email) === email).length
        + activeReservations(coupon).filter((r: any) => canonicalEmail(r.email) === email
          && r.merchantOrderId !== input.ignoreReservationOrderId).length;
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
      // Own-hold-adjusted like the stock check above: a retry must not be
      // told 0 remaining by the reservation it already owns.
      remaining: couponStockLeft, maxUses: coupon.maxUses, usedCount: coupon.usedCount,
      reservedCount: couponReservedCount(coupon), validUntil: coupon.validUntil,
    } : null,
    price: plan.price, discount, bonusDays, total: Math.max(0, plan.price - discount),
    remainingQuota,
  };
}

const pruneReservations = (item: any) => {
  item.reservations = capReservations(item.reservations).filter(isActiveReservation);
};
// Reserve plan quota + coupon stock atomically for one checkout order.
export async function reserveCheckout(pool: any, input: { planId: any; couponCode?: any; email: string; merchantOrderId: string; expiresAt?: string }) {
  const merchantOrderId = String(input.merchantOrderId || '').trim();
  const email = canonicalEmail(input.email);
  if (!merchantOrderId || !email.includes('@'))
    return { ok: false, status: 400, code: 'reservation_invalid', error: 'Reservasi pembayaran tidak valid. Muat ulang halaman pembayaran.' };
  return withPricing(pool, ({ plans, coupons }) => {
    const planHold = plans.map((p) => ({ item: p, hold: activeReservations(p).find((r: any) => r.merchantOrderId === merchantOrderId) })).find((x) => x.hold);
    const couponHold = coupons.map((c) => ({ item: c, hold: activeReservations(c).find((r: any) => r.merchantOrderId === merchantOrderId) })).find((x) => x.hold);
    const held = planHold?.hold || couponHold?.hold;
    if (held) {
      // Same order id but different buyer/plan/coupon is a collision, not a retry.
      if (canonicalEmail(held.email) !== email || held.planId !== slug(input.planId)
        || String(held.couponCode || '') !== normalizeCouponCode(input.couponCode))
        return abortPricing({ ok: false, status: 409, code: 'reservation_conflict', error: 'Nomor tagihan bentrok dengan reservasi lain. Buat tagihan baru.' });
      // Quote ignoring our own hold, otherwise a plan/coupon sold out BY
      // this reservation (or its per-email limit) fails its own retry.
      const q: any = quotePricing(plans, coupons, { ...input, email, ignoreReservationOrderId: merchantOrderId });
      if (!q.ok) return abortPricing(q);
      // Repair a missing half of the hold (pruned/legacy) so both the plan
      // quota and the coupon stock stay locked for this order.
      const plan = plans.find((p) => p.id === q.plan.id);
      if (!activeReservations(plan).some((r: any) => r.merchantOrderId === merchantOrderId)) {
        pruneReservations(plan); plan.reservations.push(held); plan.updatedAt = nowIso();
      }
      if (q.coupon) {
        const coupon = coupons.find((c) => c.code === q.coupon.code);
        if (!activeReservations(coupon).some((r: any) => r.merchantOrderId === merchantOrderId)) {
          pruneReservations(coupon); coupon.reservations.push(held); coupon.updatedAt = nowIso();
        }
      }
      return { ...q, reserved: true, idempotent: true, reservationId: held.id,
        remainingQuota: planRemainingQuota(plan),
        coupon: q.coupon ? { ...q.coupon, remaining: couponRemaining(coupons.find((c) => c.code === q.coupon.code)) } : null };
    }
    // One live checkout hold per buyer, enforced inside the same locked
    // transaction: parallel checkouts cannot double-hold quota/stock while
    // the single-pending-invoice check outside is still racing.
    const otherHold = [...plans, ...coupons].some((item) =>
      activeReservations(item).some((r: any) => canonicalEmail(r.email) === email));
    if (otherHold)
      return abortPricing({ ok: false, status: 409, code: 'PENDING_INVOICE_EXISTS', error: 'Kamu masih memiliki tagihan aktif yang belum dibayar. Selesaikan pembayaran tersebut atau tunggu hingga masa berlakunya berakhir sebelum membuat tagihan baru.' });
    const q: any = quotePricing(plans, coupons, { ...input, email });
    if (!q.ok) return abortPricing(q);
    const plan = plans.find((p) => p.id === q.plan.id);
    // Reservation lifetime follows the invoice (VA/retail 24h, e-wallet
    // 60m + callback grace from the caller); broken/past input falls back
    // to 25h and anything absurd is capped, so stock is never locked
    // forever nor freed while its invoice is still payable.
    const wantedExpiry = input.expiresAt ? new Date(input.expiresAt).getTime() : NaN;
    const expiryMs = Number.isFinite(wantedExpiry) && wantedExpiry > Date.now()
      ? Math.min(wantedExpiry, Date.now() + 49 * 3600e3)
      : Date.now() + 25 * 3600e3;
    const reservation = { id: `RSV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      merchantOrderId, email, planId: plan.id,
      couponCode: q.coupon?.code || '', status: 'reserved', createdAt: nowIso(),
      expiresAt: new Date(expiryMs).toISOString() };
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
export type ReservationSnapshot = { planId?: any; couponCode?: any; email?: any; userId?: any };
async function settleReservation(pool: any, merchantOrderId: string, outcome: 'consumed' | 'released', snapshot?: ReservationSnapshot) {
  if (!merchantOrderId) return false;
  return withPricing(pool, ({ plans, coupons }) => {
    let changed = false, countedPlan = false, countedCoupon = false, movedRedemption: any = null;
    if (outcome === 'consumed') {
      // Legacy double-settle could count this order on the WRONG plan/coupon
      // row. Snapshot/reservation names the real target: move the accounting
      // there instead of counting a second sale/redemption on top.
      const resPlan = plans.find((x: any) => (x.reservations || []).some((r: any) => r.merchantOrderId === merchantOrderId && r.status === 'reserved'));
      const targetPlanId = slug(snapshot?.planId) || resPlan?.id || '';
      if (targetPlanId) for (const plan of plans) {
        if (plan.id === targetPlanId) continue;
        const markers = capSoldOrderIds(plan.soldOrderIds);
        if (!markers.includes(merchantOrderId)) continue;
        plan.soldOrderIds = markers.filter((x: string) => x !== merchantOrderId);
        plan.soldCount = Math.max(plan.soldOrderIds.length, int(plan.soldCount) - 1);
        changed = true;
      }
      const resCoupon = coupons.find((x: any) => (x.reservations || []).some((r: any) => r.merchantOrderId === merchantOrderId && r.status === 'reserved'));
      const targetCouponCode = normalizeCouponCode(snapshot?.couponCode) || resCoupon?.code || '';
      if (targetCouponCode) for (const coupon of coupons) {
        if (coupon.code === targetCouponCode) continue;
        const reds = dedupeRedemptions(coupon.redemptions);
        const moved = reds.find((x: any) => x.merchantOrderId === merchantOrderId);
        if (!moved) continue;
        // Keep the moved redemption's buyer/time: recreating it from a
        // snapshot without email would erase the per-email limit record.
        if (!movedRedemption) movedRedemption = moved;
        coupon.redemptions = reds.filter((x: any) => x.merchantOrderId !== merchantOrderId);
        coupon.usedCount = Math.max(coupon.redemptions.length, int(coupon.usedCount) - 1);
        changed = true;
      }
    }
    // A verified-payment snapshot names the plan/coupon that was actually
    // bought: it outranks a stray duplicate reservation row left on a
    // different plan/coupon by a legacy save, which must only be removed,
    // never counted. Without a snapshot the live reservation decides.
    const snapshotPlanId = slug(snapshot?.planId);
    const snapshotCouponCode = normalizeCouponCode(snapshot?.couponCode);
    for (const plan of plans) {
      const r = (plan.reservations || []).find((x: any) => x.merchantOrderId === merchantOrderId && x.status === 'reserved');
      if (r) changed = true;
      if (outcome === 'consumed' && !countedPlan) {
        const alreadyCounted = capSoldOrderIds(plan.soldOrderIds).includes(merchantOrderId);
        // Count from the live reservation, or — when a late SUCCESS lands
        // after the hold was released/pruned — from the transaction
        // snapshot. Without the snapshot path that paid sale never
        // consumed quota/stock and the freed slot sold again (oversell).
        const isTargetPlan = snapshotPlanId ? plan.id === snapshotPlanId : Boolean(r);
        if (!alreadyCounted && isTargetPlan && (r || snapshotPlanId)) {
          plan.soldCount = int(plan.soldCount) + 1;
          changed = true;
        }
        // Even when already counted, this order is settled: a duplicate
        // reservation row on another plan must not count it again.
        if (isTargetPlan && (r || snapshotPlanId)) countedPlan = true;
        if (isTargetPlan && (r || snapshotPlanId)) {
          // Refresh the marker's age on every finalize: re-adding an
          // existing id through a Set keeps its old position, so an
          // actively polled order aged out of the 5000 cap and the next
          // poll recounted its sale.
          plan.soldOrderIds = capSoldOrderIds([...capSoldOrderIds(plan.soldOrderIds)
            .filter((x: string) => x !== merchantOrderId), merchantOrderId]);
        }
      }
      plan.reservations = (plan.reservations || []).filter((x: any) => x.merchantOrderId !== merchantOrderId);
    }
    // Late SUCCESS for a custom plan admin deleted while its hold was
    // released (delete guard only sees sold/reserved = 0 then): keep a
    // tombstone row so the sale stays counted and recreating the same id
    // cannot resurrect fresh quota. Inactive, never sellable again.
    if (outcome === 'consumed' && snapshotPlanId && !countedPlan
      && !plans.some((p) => capSoldOrderIds(p.soldOrderIds).includes(merchantOrderId))) {
      plans.push(normalizePlan({ id: snapshotPlanId, name: snapshotPlanId, price: 0,
        isActive: false, quota: null, soldCount: 1, soldOrderIds: [merchantOrderId],
        reservations: [], sortOrder: 99 }));
      changed = true;
    }
    for (const coupon of coupons) {
      const r = (coupon.reservations || []).find((x: any) => x.merchantOrderId === merchantOrderId && x.status === 'reserved');
      if (r) changed = true;
      if (outcome === 'consumed' && !countedCoupon) {
        const isTargetCoupon = snapshotCouponCode ? coupon.code === snapshotCouponCode : Boolean(r);
        if (isTargetCoupon && (r || snapshotCouponCode)) {
          countedCoupon = true;
          // A redemption already recorded for this order (legacy double
          // settle / repeated check-status finalize) must not consume
          // stock a second time.
          const already = dedupeRedemptions(coupon.redemptions).some((x: any) => x.merchantOrderId === merchantOrderId);
          if (!already) {
            coupon.usedCount = int(coupon.usedCount) + 1;
            coupon.redemptions = [...dedupeRedemptions(coupon.redemptions),
              { email: canonicalEmail(r?.email || snapshot?.email || snapshot?.userId || movedRedemption?.email),
                planId: r?.planId || slug(snapshot?.planId) || movedRedemption?.planId || '',
                merchantOrderId, at: movedRedemption?.at || nowIso() }];
            changed = true;
          }
        }
      }
      coupon.reservations = (coupon.reservations || []).filter((x: any) => x.merchantOrderId !== merchantOrderId);
    }
    // Same tombstone rule for a coupon deleted after its hold was
    // released: the late paid redemption stays counted, so recreating
    // the code cannot reset stock or the per-email limit.
    if (outcome === 'consumed' && snapshotCouponCode && !countedCoupon
      && !coupons.some((c) => dedupeRedemptions(c.redemptions).some((x: any) => x.merchantOrderId === merchantOrderId))) {
      // Hash suffix: a 64-char code made the plain tombstone id exceed
      // normalizeCoupon's 80-char id cap and truncate, so two long codes
      // differing only at the end shared one id and admin save/delete by
      // id hit the wrong row.
      coupons.push(normalizeCoupon({ id: `coupon-tombstone-${snapshotCouponCode.toLowerCase().slice(0, 40)}-${crypto.createHash('sha256').update(snapshotCouponCode).digest('hex').slice(0, 8)}`,
        code: snapshotCouponCode, discountType: 'percentage', discountValue: 0,
        isActive: false, maxUses: 0, maxUsesPerEmail: 0, usedCount: 1, reservations: [],
        redemptions: [{ email: canonicalEmail(snapshot?.email || snapshot?.userId || movedRedemption?.email),
          planId: snapshotPlanId || movedRedemption?.planId || '', merchantOrderId,
          at: movedRedemption?.at || nowIso() }] }));
      changed = true;
    }
    return changed;
  });
}
export const finalizeCheckoutReservation = (pool: any, orderId: string, snapshot?: ReservationSnapshot) =>
  settleReservation(pool, orderId, 'consumed', snapshot);
export const releaseCheckoutReservation = (pool: any, orderId: string) => settleReservation(pool, orderId, 'released');
