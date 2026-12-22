// Pricing, plan quota, and coupons: one Supabase-backed source of truth.
// Data lives in app_state rows `subscriptions` and `coupons` (existing keys).
// Every mutation that can race (admin CRUD, checkout reservation, payment
// finalisation/release) runs in one Postgres transaction with both rows
// locked FOR UPDATE, so stock/quota can never be oversold by parallel
// checkouts or overwritten by a stale admin screen.
import crypto from 'crypto';
import { domainToASCII } from 'url';

export type PricingPlan = any;
export type PricingCoupon = any;

const nowIso = () => new Date().toISOString();
const int = (v: any, d = 0) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? n : d; };
// Plain slice(0, 64) made two long plan ids / coupon codes that share a
// 64-char prefix collide into one row/code: the second plan's quota and
// the second coupon's stock silently became the first one's. Hash the
// tail past the cap instead, same rule as long coupon row ids.
const capWithHash = (clean: string) => clean.length <= 64 ? clean
  : `${clean.slice(0, 47)}-${crypto.createHash('sha256').update(clean).digest('hex').slice(0, 16)}`;
const slug = (v: any) => capWithHash(String(v || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, ''));
export const normalizePlanId = slug;
export const normalizeCouponCode = (v: any) => {
  const clean = String(v || '').trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '');
  return clean.length <= 64 ? clean
    : `${clean.slice(0, 47)}-${crypto.createHash('sha256').update(clean).digest('hex').slice(0, 16).toUpperCase()}`;
};
// Tanggal kupon tanpa jam adalah tanggal Asia/Jakarta: mulai 00:00 WIB,
// berakhir 23:59:59.999 WIB. Tanpa ini validFrom bergeser ke 07:00 WIB.
// A datetime-local value (no timezone) is also a Jakarta wall-clock time:
// Date.parse read it as UTC on the server, so a coupon ending 23:59 WIB
// stayed live until 06:59 WIB next day. Impossible calendar dates
// (2026-02-31) must fail closed, not roll over into March.
export const couponDateMs = (v: any, endOfDay = false) => {
  const t = String(v || '').trim();
  if (!t) return NaN;
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/i);
  if (!m) return new Date(t).getTime();
  const [, y, mo, d, hh = '00', mi = '00', ss = '00', ms = '0', tz] = m;
  const probe = new Date(Date.UTC(+y, +mo - 1, +d, +hh, +mi, +ss));
  if (probe.getUTCFullYear() !== +y || probe.getUTCMonth() !== +mo - 1 || probe.getUTCDate() !== +d
    || +hh > 23 || +mi > 59 || +ss > 59) return NaN;
  if (!m[4]) return new Date(`${y}-${mo}-${d}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+07:00`).getTime();
  const zone = tz ? (tz.toUpperCase() === 'Z' ? 'Z' : tz.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : '+07:00';
  return new Date(`${y}-${mo}-${d}T${hh}:${mi}:${ss}.${String(ms).padEnd(3, '0')}${zone}`).getTime();
};
// Canonical mailbox for per-email coupon limits: case, +tag and Gmail dots
// must not mint a fresh allowance (same rule as trial/free-coupon claims).
// Align with auth canonicalisation: fullwidth/zero-width spellings, a
// trailing-dot domain and IDNA/punycode domains are the same inbox, so
// they must share one coupon allowance and one live-hold bucket.
export const canonicalEmail = (v: any) => {
  const clean = String(v || '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim().toLowerCase().normalize('NFC');
  const at = clean.lastIndexOf('@');
  if (at < 1) return clean;
  let local = clean.slice(0, at).split('+')[0];
  let domain = clean.slice(at + 1).replace(/\.+$/, '');
  domain = domainToASCII(domain) || domain;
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
const dateMs = (v: any) => {
  if (typeof v === 'number' && Number.isFinite(v)) return v > 1e12 ? v : v * 1000;
  const t = String(v || '').trim();
  if (/^\d{10,13}$/.test(t)) return t.length === 10 ? Number(t) * 1000 : Number(t);
  return t ? new Date(t).getTime() : NaN;
};
const reservationExpiryMs = (r: any) => {
  const exp = dateMs(r?.expiresAt);
  if (Number.isFinite(exp)) return exp;
  const created = dateMs(r?.createdAt);
  return Number.isFinite(created) ? created + 25 * 3600e3 : 0;
};
const isReservedRow = (r: any) => String(r?.status || '').trim().toLowerCase() === 'reserved';
const isActiveReservation = (r: any) => isReservedRow(r) && reservationExpiryMs(r) > Date.now();
// One merchantOrderId holds stock once, however many duplicate rows legacy
// saves left behind. A still-reserved row must beat a released/consumed
// duplicate even when the dead row carries a later expiry, or the live
// hold vanishes and its stock sells again while the invoice is payable.
const dedupeReservations = (rows: any) => {
  const byOrder = new Map<string, any>();
  for (const r of Array.isArray(rows) ? rows : []) {
    const key = String(r?.merchantOrderId || '').trim();
    // A hold without an order id can never be finalized or released, so
    // counting it locks quota/stock behind a phantom invoice until its
    // expiry (legacy rows could carry a far-future one). Drop it.
    if (!key) continue;
    const row = key === r.merchantOrderId ? r : { ...r, merchantOrderId: key };
    const prev = byOrder.get(key);
    if (!prev || (isReservedRow(row) && !isReservedRow(prev))
      || (isReservedRow(row) === isReservedRow(prev) && reservationExpiryMs(row) >= reservationExpiryMs(prev)))
      byOrder.set(key, row);
  }
  return [...byOrder.values()];
};
// Cap stored history without ever dropping an active hold: expired/released
// rows go first, and >1000 live holds are all kept (dropping one would
// make its stock look free and oversell).
const capReservations = (rows: any) => {
  const list = dedupeReservations(rows);
  const active = list.filter(isActiveReservation);
  // History cap keeps the NEWEST dead rows: list order is insertion order
  // of first sighting, so slice(-n) on an unsorted merge could keep
  // ancient released rows and drop yesterday's.
  const rest = list.filter((r: any) => !active.includes(r))
    .sort((a: any, b: any) => reservationExpiryMs(a) - reservationExpiryMs(b));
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
// Keep the LAST occurrence position: a duplicate marker further down the
// list is fresher evidence of that order, and keep-first dedupe (Set)
// silently undid the finalize age-refresh whenever rows merged.
const capSoldOrderIds = (rows: any) => {
  const list = (Array.isArray(rows) ? rows : []).map((x: any) => String(x || '').trim()).filter(Boolean);
  const lastAt = new Map<string, number>();
  list.forEach((x, i) => lastAt.set(x, i));
  return list.filter((x, i) => lastAt.get(x) === i).slice(-5000);
};
// Duplicate redemption rows for one order merge instead of keep-first:
// the first copy may be the email-less legacy row, and dropping the
// richer copy erased the per-email limit record. Rows with neither an
// order id nor email/time are distinct legacy redemptions, never one.
const dedupeRedemptions = (rows: any) => {
  const byKey = new Map<string, any>();
  const order: string[] = [];
  (Array.isArray(rows) ? rows : []).forEach((r: any, i: number) => {
    const orderId = String(r?.merchantOrderId || '').trim();
    const email = canonicalEmail(r?.email);
    const key = orderId || (email || r?.at ? `${email}|${r?.at || ''}|${slug(r?.planId)}` : `__anon_${i}`);
    const row = { ...r, ...(orderId ? { merchantOrderId: orderId } : {}),
      ...(r?.planId ? { planId: slug(r.planId) } : {}) };
    const prev = byKey.get(key);
    if (!prev) { byKey.set(key, row); order.push(key); return; }
    // Merge field-wise preferring non-empty values: a later blank copy
    // must not erase the richer row's email/plan/time or any other
    // accounting field it happens to carry as ''/null.
    const merged: any = { ...prev };
    for (const [k, val] of Object.entries(row))
      if (val !== '' && val !== null && val !== undefined) merged[k] = val;
    byKey.set(key, merged);
    order.splice(order.indexOf(key), 1); order.push(key);
  });
  return order.map((k) => byKey.get(k));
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
    popular: p.popular === true || p.popular === 'true',
    // Legacy rows can carry string booleans: "false" must not read active,
    // or a price-0 plan tombstone becomes sellable again.
    isActive: !(p.isActive === false || p.isActive === 'false' || p.isActive === 0 || p.isActive === '0'),
    // A fractional quota (0.5) floored to 0 read as sold-out forever;
    // any positive quota means at least one sellable slot.
    // 0/empty = unlimited, but a negative legacy/admin typo must fail
    // closed as sold out, never silently become unlimited quota.
    quota: quotaRaw === null || quotaRaw === undefined || quotaRaw === '' || Number(quotaRaw) === 0 ? null
      : Number(quotaRaw) > 0 ? Math.max(1, int(quotaRaw)) : 0,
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
  const rawId = String(c.id || `coupon-${crypto.randomBytes(4).toString('hex')}`).trim();
  const discountType = ['percentage', 'fixed', 'duration'].includes(String(c.discountType || '').trim().toLowerCase())
    ? String(c.discountType).trim().toLowerCase() : 'percentage';
  return {
    ...c,
    // Plain slice(0, 80) made two long ids sharing a prefix collide, so
    // admin save/delete by id hit the wrong coupon: hash the tail instead.
    id: rawId.length <= 80 ? rawId
      : `${rawId.slice(0, 63)}-${crypto.createHash('sha256').update(rawId).digest('hex').slice(0, 16)}`,
    code: normalizeCouponCode(c.code),
    discountType,
    discountValue: Math.min(
      discountType === 'percentage' ? 100 : discountType === 'duration' ? 3650 : Number.MAX_SAFE_INTEGER,
      Math.max(0, int(c.discountValue))),
    validFrom: c.validFrom ? String(c.validFrom).slice(0, 40) : undefined,
    validUntil: String(c.validUntil || '2099-12-31').slice(0, 40),
    // Fractional stock (0.5) floored to 0 read as UNLIMITED: any positive
    // limit means at least one use, never an open stock reset.
    // 0 = tanpa batas; negative is a typo/corrupt row and must fail
    // closed (stock 0 / already-used), never reset to unlimited.
    maxUses: Number(c.maxUses) > 0 ? Math.max(1, int(c.maxUses)) : Number(c.maxUses) < 0 ? -1 : 0,
    maxUsesPerEmail: Number(c.maxUsesPerEmail) > 0 ? Math.max(1, int(c.maxUsesPerEmail))
      : Number(c.maxUsesPerEmail) < 0 ? -1 : 0,
    // Stock accounting never goes below proven unique redemptions.
    usedCount: Math.max(0, int(c.usedCount), redemptions.length),
    // String "false" is still inactive: a value-0 coupon tombstone must
    // never read live (and its shape check in admin save relies on this).
    isActive: !(c.isActive === false || c.isActive === 'false' || c.isActive === 0 || c.isActive === '0'),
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
      // Quota 0 (legacy negative typo, fail-closed sold out) in either
      // duplicate wins the merge: ignoring it resurrected sellable
      // quota from the other row, same rule as negative coupon stock.
      if (prev.quota === 0 || next.quota === 0) next.quota = 0;
      else if (int(prev.quota) > 0) next.quota = int(next.quota) > 0 ? Math.min(int(prev.quota), int(next.quota)) : int(prev.quota);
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
    // Negative stock in either duplicate is corrupt/fail-closed and must
    // win the merge; ignoring it resurrected unlimited stock.
    if (int(c.maxUses) !== 0) prev.maxUses = int(prev.maxUses) !== 0 ? Math.min(int(prev.maxUses), int(c.maxUses)) : int(c.maxUses);
    if (int(c.maxUsesPerEmail) !== 0) prev.maxUsesPerEmail = int(prev.maxUsesPerEmail) !== 0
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
  // Whitelist, not blacklist: reservations/soldOrderIds are internal
  // accounting, and any extra field a legacy/admin row carries (notes,
  // cost, internal flags) must not ship in the public plan payload.
  const remainingQuota = planRemainingQuota(p);
  return {
    id: p.id, name: p.name, badge: p.badge, discountText: p.discountText,
    durationLabel: p.durationLabel, durationShort: p.durationShort,
    durationDays: p.durationDays, durationHours: p.durationHours,
    price: p.price, originalPrice: p.originalPrice, tagline: p.tagline,
    features: p.features, popular: p.popular, isActive: p.isActive,
    quota: p.quota, soldCount: p.soldCount, sortOrder: p.sortOrder,
    updatedAt: p.updatedAt,
    reservedCount: planReservedCount(p), remainingQuota,
    available: p.isActive && remainingQuota !== 0,
  };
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
    // Sort by real expiry instant, not string: mixed date/datetime/
    // timezone spellings do not order lexicographically.
    nearestCouponExpiry: liveCoupons.slice()
      .sort((a, b) => couponDateMs(a.validUntil, true) - couponDateMs(b.validUntil, true))[0]?.validUntil || null,
  };
}

async function ensureRows(client: any) {
  await client.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ('subscriptions', $1, NOW()), ('coupons', $2, NOW())
     ON CONFLICT (id) DO NOTHING`,
    [JSON.stringify(DEFAULT_PLANS), JSON.stringify(DEFAULT_COUPONS)],
  );
}
// Corrupt pricing data must fail closed, never silently reset: an
// unparseable/non-array subscriptions or coupons row used to normalize
// to default plans + zero coupons, and the next locked mutation wrote
// that reset back over the real prices/stock accounting.
function parseRowsData(raw: any, label: string) {
  if (raw === null || raw === undefined) return null;
  let parsed = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return null;
    try { parsed = JSON.parse(raw); } catch { throw new Error(`Data ${label} rusak dan tidak bisa dibaca.`); }
  }
  if (parsed === null || parsed === undefined) return null;
  if (!Array.isArray(parsed)) throw new Error(`Data ${label} rusak dan tidak bisa dibaca.`);
  return parsed;
}
async function readRows(client: any, lock = false) {
  await ensureRows(client);
  const r = await client.query(
    `SELECT id, data, updated_at FROM app_state WHERE id IN ('subscriptions','coupons') ORDER BY id ${lock ? 'FOR UPDATE' : ''}`,
  );
  const byId = Object.fromEntries(r.rows.map((x: any) => [x.id, x]));
  parseRowsData(byId.subscriptions?.data, 'paket');
  parseRowsData(byId.coupons?.data, 'kupon');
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
  const ignoreOrderId = String(input.ignoreReservationOrderId || '').trim();
  const plan = plans.find((p) => p.id === slug(input.planId));
  if (!plan) return { ok: false, status: 400, error: 'Paket tidak ditemukan.' };
  if (!plan.isActive) return { ok: false, status: 409, error: 'Paket ini sedang tidak tersedia.' };
  const ownPlanHolds = ignoreOrderId
    ? activeReservations(plan).filter((r: any) => r.merchantOrderId === ignoreOrderId).length : 0;
  const remainingQuota = plan.quota === null ? null
    : Math.max(0, int(plan.quota) - int(plan.soldCount) - planReservedCount(plan) + ownPlanHolds);
  if (remainingQuota === 0) return { ok: false, status: 409, code: 'plan_sold_out', error: 'Kuota paket ini sudah habis.' };
  const rawCode = String(input.couponCode || '').trim();
  const code = normalizeCouponCode(input.couponCode);
  // A code made of symbols ("!!!") normalized to '' and was silently
  // ignored: checkout proceeded at full price instead of rejecting the
  // coupon, and "HEMAT.20" silently became a different code HEMAT20.
  if (rawCode && !/^[A-Za-z0-9_-]+$/.test(rawCode))
    return { ok: false, status: 400, code: 'coupon_invalid', error: 'Kode kupon tidak valid. Periksa kembali kodenya, lalu coba lagi.' };
  let coupon: any = null, discount = 0, bonusDays = 0, couponStockLeft: number | null = null;
  if (code && (plan.id === 'free_trial' || !(plan.price > 0)))
    return { ok: false, status: 400, code: 'coupon_trial_not_allowed', error: 'Kupon tidak berlaku untuk Uji Coba Gratis. Kupon hanya untuk paket berbayar.' };
  if (code) {
    coupon = coupons.find((c) => c.code === code);
    if (!coupon) return { ok: false, status: 400, code: 'coupon_invalid', error: 'Kode kupon tidak valid. Periksa kembali kodenya, lalu coba lagi.' };
    if (!coupon.isActive) return { ok: false, status: 409, code: 'coupon_inactive', error: 'Kupon ini sedang tidak aktif.' };
    // A legacy active coupon with value 0 gave no discount/bonus yet
    // still consumed stock and the per-email allowance on finalize.
    if (!(int(coupon.discountValue) >= 1))
      return { ok: false, status: 409, code: 'coupon_inactive', error: 'Kupon ini sedang tidak aktif.' };
    if (coupon.validFrom && !(couponDateMs(coupon.validFrom) <= Date.now()))
      return { ok: false, status: 409, code: 'coupon_not_started', error: 'Kupon ini belum mulai berlaku.' };
    const ownCouponHolds = ignoreOrderId
      ? activeReservations(coupon).filter((r: any) => r.merchantOrderId === ignoreOrderId).length : 0;
    couponStockLeft = !int(coupon.maxUses) ? null
      : Math.max(0, int(coupon.maxUses) - int(coupon.usedCount) - couponReservedCount(coupon) + ownCouponHolds);
    if (!(couponDateMs(coupon.validUntil, true) >= Date.now()) || couponStockLeft === 0)
      return { ok: false, status: 409, code: 'coupon_expired_or_exhausted', error: 'Kupon ini sudah kedaluwarsa atau kuotanya habis.' };
    if (coupon.planIds.length && !coupon.planIds.includes(plan.id))
      return { ok: false, status: 400, code: 'coupon_plan_mismatch', error: 'Kupon ini tidak berlaku untuk paket yang dipilih.' };
    const email = canonicalEmail(input.email);
    if (email && int(coupon.maxUsesPerEmail) !== 0) {
      const usedByEmail = dedupeRedemptions(coupon.redemptions).filter((r: any) => canonicalEmail(r.email) === email).length
        + activeReservations(coupon).filter((r: any) => canonicalEmail(r.email) === email
          && r.merchantOrderId !== ignoreOrderId).length;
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
  // Canonical shape, not just an '@': '@x.com', 'a@' and '+tag@gmail.com'
  // (canonical '@gmail.com') all passed includes('@') and shared one
  // hold/per-email bucket across unrelated buyers.
  if (!merchantOrderId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return { ok: false, status: 400, code: 'reservation_invalid', error: 'Reservasi pembayaran tidak valid. Muat ulang halaman pembayaran.' };
  return withPricing(pool, ({ plans, coupons }) => {
    // Every live hold carrying this order id, across all rows: a legacy
    // duplicate can sit on the wrong plan/coupon, and checking only the
    // first plan/coupon hold left that stray locking stock (and counted
    // in the retry quote) until expiry.
    const allHolds = [...plans, ...coupons].flatMap((item) =>
      activeReservations(item).filter((r: any) => r.merchantOrderId === merchantOrderId)
        .map((hold: any) => ({ item, hold })));
    const held = allHolds[0]?.hold;
    if (held) {
      // Same order id but different buyer/plan/coupon is a collision, not
      // a retry — check every copy, not just the first one found.
      const wantPlanId = slug(input.planId);
      const wantCouponCode = normalizeCouponCode(input.couponCode);
      if (allHolds.some(({ hold: h }) => canonicalEmail(h.email) !== email
        || (h.planId && slug(h.planId) !== wantPlanId)
        || normalizeCouponCode(h.couponCode) !== wantCouponCode))
        return abortPricing({ ok: false, status: 409, code: 'reservation_conflict', error: 'Nomor tagihan bentrok dengan reservasi lain. Buat tagihan baru.' });
      // Refresh the hold lifetime from the invoice on retry: a reissued/
      // extended invoice must not outlive its reservation, or the freed
      // quota/stock sells again while this invoice is still payable.
      const wantedExpiry = dateMs(input.expiresAt);
      const refreshedExpiry = Number.isFinite(wantedExpiry) && wantedExpiry > Date.now()
        ? new Date(Math.min(wantedExpiry, Date.now() + 49 * 3600e3)).toISOString() : null;
      const targetPlan = plans.find((p) => p.id === wantPlanId);
      const targetCoupon = wantCouponCode ? coupons.find((c) => c.code === wantCouponCode) : null;
      // Drop stray copies on non-target rows before quoting, or their
      // stock/per-email count fails this order's own retry. In-memory
      // only until the quote passes (abort rolls the transaction back).
      for (const { item } of allHolds) {
        if (item === targetPlan || item === targetCoupon) continue;
        item.reservations = (item.reservations || [])
          .filter((r: any) => String(r.merchantOrderId || '').trim() !== merchantOrderId);
        item.updatedAt = nowIso();
      }
      const liveHeld = { ...held, email, planId: wantPlanId, couponCode: wantCouponCode,
        ...(refreshedExpiry ? { expiresAt: refreshedExpiry } : {}) };
      for (const item of [targetPlan, targetCoupon]) {
        if (!item) continue;
        const rows = (item.reservations || [])
          .filter((r: any) => String(r.merchantOrderId || '').trim() !== merchantOrderId);
        if (rows.length !== (item.reservations || []).length) {
          item.reservations = [...rows, liveHeld]; item.updatedAt = nowIso();
        }
      }
      // Quote ignoring our own hold, otherwise a plan/coupon sold out BY
      // this reservation (or its per-email limit) fails its own retry.
      const q: any = quotePricing(plans, coupons, { ...input, email, ignoreReservationOrderId: merchantOrderId });
      if (!q.ok) return abortPricing(q);
      // Repair a missing half of the hold (pruned/legacy) so both the plan
      // quota and the coupon stock stay locked for this order.
      const plan = plans.find((p) => p.id === q.plan.id);
      if (!activeReservations(plan).some((r: any) => r.merchantOrderId === merchantOrderId)) {
        pruneReservations(plan); plan.reservations.push(liveHeld); plan.updatedAt = nowIso();
      }
      if (q.coupon) {
        const coupon = coupons.find((c) => c.code === q.coupon.code);
        if (!activeReservations(coupon).some((r: any) => r.merchantOrderId === merchantOrderId)) {
          pruneReservations(coupon); coupon.reservations.push(liveHeld); coupon.updatedAt = nowIso();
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
    const wantedExpiry = dateMs(input.expiresAt);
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
async function settleReservation(pool: any, rawOrderId: string, outcome: 'consumed' | 'released', snapshot?: ReservationSnapshot) {
  // Markers/redemptions store the trimmed id (reserve trims, normalize
  // trims): an untrimmed finalize id missed its own marker and recounted.
  const merchantOrderId = String(rawOrderId || '').trim();
  if (!merchantOrderId) return false;
  return withPricing(pool, ({ plans, coupons }) => {
    let changed = false, countedPlan = false, countedCoupon = false, movedRedemption: any = null;
    if (outcome === 'consumed') {
      // Legacy double-settle could count this order on the WRONG plan/coupon
      // row. Snapshot/reservation names the real target: move the accounting
      // there instead of counting a second sale/redemption on top.
      const resPlan = plans.find((x: any) => (x.reservations || []).some((r: any) => String(r.merchantOrderId || '').trim() === merchantOrderId && isReservedRow(r)));
      const targetPlanId = slug(snapshot?.planId) || resPlan?.id || '';
      if (targetPlanId) for (const plan of plans) {
        if (plan.id === targetPlanId) continue;
        const markers = capSoldOrderIds(plan.soldOrderIds);
        if (!markers.includes(merchantOrderId)) continue;
        plan.soldOrderIds = markers.filter((x: string) => x !== merchantOrderId);
        plan.soldCount = Math.max(plan.soldOrderIds.length, int(plan.soldCount) - 1);
        changed = true;
      }
      else {
        // No snapshot and no live reservation, but the marker sits on
        // several plan rows (legacy double-settle): one paid order is
        // one sale, so keep the first row's accounting and uncount the
        // duplicates instead of shrinking every plan's quota forever.
        let keptMarker = false;
        for (const plan of plans) {
          const markers = capSoldOrderIds(plan.soldOrderIds);
          if (!markers.includes(merchantOrderId)) continue;
          if (!keptMarker) { keptMarker = true; continue; }
          plan.soldOrderIds = markers.filter((x: string) => x !== merchantOrderId);
          plan.soldCount = Math.max(plan.soldOrderIds.length, int(plan.soldCount) - 1);
          changed = true;
        }
      }
      const resCoupon = coupons.find((x: any) => (x.reservations || []).some((r: any) => String(r.merchantOrderId || '').trim() === merchantOrderId && isReservedRow(r)));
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
      else {
        // Same one-order-one-redemption rule across coupon rows when
        // nothing names the target: keep the first, uncount duplicates.
        let keptRedemption = false;
        for (const coupon of coupons) {
          const reds = dedupeRedemptions(coupon.redemptions);
          if (!reds.some((x: any) => x.merchantOrderId === merchantOrderId)) continue;
          if (!keptRedemption) { keptRedemption = true; continue; }
          coupon.redemptions = reds.filter((x: any) => x.merchantOrderId !== merchantOrderId);
          coupon.usedCount = Math.max(coupon.redemptions.length, int(coupon.usedCount) - 1);
          changed = true;
        }
      }
    }
    // A verified-payment snapshot names the plan/coupon that was actually
    // bought: it outranks a stray duplicate reservation row left on a
    // different plan/coupon by a legacy save, which must only be removed,
    // never counted. Without a snapshot the live reservation decides.
    const snapshotPlanId = slug(snapshot?.planId);
    const snapshotCouponCode = normalizeCouponCode(snapshot?.couponCode);
    for (const plan of plans) {
      const r = (plan.reservations || []).find((x: any) => String(x.merchantOrderId || '').trim() === merchantOrderId && isReservedRow(x));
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
        } else if (alreadyCounted && !snapshotPlanId) {
          // Legacy transaction without planId and no live reservation:
          // nothing to count or move, but the paid order's marker still
          // ages out of the cap unless this finalize refreshes it.
          plan.soldOrderIds = capSoldOrderIds([...capSoldOrderIds(plan.soldOrderIds)
            .filter((x: string) => x !== merchantOrderId), merchantOrderId]);
          changed = true;
        }
      }
      plan.reservations = (plan.reservations || []).filter((x: any) => String(x.merchantOrderId || '').trim() !== merchantOrderId);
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
      const r = (coupon.reservations || []).find((x: any) => String(x.merchantOrderId || '').trim() === merchantOrderId && isReservedRow(x));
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
      coupon.reservations = (coupon.reservations || []).filter((x: any) => String(x.merchantOrderId || '').trim() !== merchantOrderId);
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
      coupons.push(normalizeCoupon({ id: `coupon-tombstone-${snapshotCouponCode.toLowerCase().slice(0, 40)}-${crypto.createHash('sha256').update(snapshotCouponCode).digest('hex').slice(0, 16)}`,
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
