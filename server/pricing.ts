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
// Strict integer parse: Number() read Indonesian thousand strings as
// decimals ("49.000" -> 49, a plan/coupon silently sold at Rp49) and
// junk-suffixed stock ("10 slot") as NaN, which quota/maxUses then read
// as UNLIMITED. Accept plain numbers, plain numeric strings, and
// id-ID grouped strings ("49.000", "1.234.567,00"); anything else
// (boolean, object, junk suffix, "Rp49.000") is NaN so callers can
// fail closed instead of minting price/stock from corrupt data.
export const strictNum = (v: any): number => {
  if (typeof v === 'number')
    return Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER ? v : NaN;
  if (typeof v !== 'string') return NaN;
  // NFKC folds fullwidth digits/punctuation (４９．０００) and NBSP
  // grouping pasted from Indonesian spreadsheets into ASCII first.
  // Zero-width/format chars inside a pasted number ("49\u200b000")
  // and non-Latin digits (Arabic-Indic ٤٩٠٠٠) read NaN and killed
  // the row fail-closed; fold both before the strict patterns.
  let t = v.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF\u2060]/g, '')
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x6F0))
    .replace(/[\u0966-\u096F]/g, (c) => String(c.charCodeAt(0) - 0x966))
    .replace(/[\u09E6-\u09EF]/g, (c) => String(c.charCodeAt(0) - 0x9E6))
    .replace(/[\u0E50-\u0E59]/g, (c) => String(c.charCodeAt(0) - 0xE50))
    .trim();
  // Exact-rupiah notation "49.000,-" / "49000,-" and its English-grouped
  // twin "49,000.-" are unambiguous.
  if (/^[+-]?[\d., ]+[.,]-$/.test(t)) t = t.slice(0, -2);
  // Truncated grouping "49.00"/"49,00" is ambiguous with an English
  // decimal and read as Rp49 sellable (admin integer check passed).
  // Fail closed: type 49000, "49.000", or "49000,00" instead. A
  // 4+-digit integer part ("49000,00") is unambiguous and still reads.
  if (/^[+-]?[1-9]\d{0,2}[.,]0{1,2}$/.test(t)) return NaN;
  let n = NaN;
  if (/^[+-]?\d+$/.test(t)) n = Number(t);
  // English grouping pasted from spreadsheets: "49,000" read as the
  // id-ID decimal 49.000 = Rp49, "1,000" stock as 1, fixed coupon
  // "50,000" as Rp50. Multi-group / dot-decimal forms are unambiguous;
  // a single ",000" group with a non-zero head is grouping too, while
  // "12,500" (non-zero fraction) stays the id-ID decimal 12.5.
  else if (/^[+-]?\d{1,3}(,\d{3}){2,}(\.\d+)?$/.test(t)
    || /^[+-]?\d{1,3},\d{3}\.\d+$/.test(t)
    || /^[+-]?[1-9]\d{0,2},000$/.test(t))
    n = Number(t.replace(/,/g, ''));
  // Underscore/apostrophe grouping pasted from code/spreadsheets
  // ("49_000", "49'000.00") read NaN and killed the row fail-closed.
  else if (/^[+-]?\d{1,3}([_'])\d{3}(\1\d{3})*([.,]\d+)?$/.test(t))
    n = Number(t.replace(/[_']/g, '').replace(',', '.'));
  // id-ID grouping with '.' or space, optional decimal comma:
  // "49.000", "49 000", "1.234.567,00".
  else if (/^[+-]?\d{1,3}([. ])\d{3}(\1\d{3})*(,\d+)?$/.test(t))
    n = Number(t.replace(/[. ]/g, '').replace(',', '.'));
  // Plain decimal comma is the Indonesian decimal separator:
  // "49000,00" is Rp49.000 and stock "0,5" is a half slot. Reading
  // these as NaN made price fall back/free and stock fail closed.
  else if (/^[+-]?(\d+,\d*|,\d+)$/.test(t)) n = Number(t.replace(',', '.'));
  else if (/^[+-]?(\d+\.\d*|\.\d+)$/.test(t)) n = Number(t);
  return Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? n : NaN;
};
export const strictInt = (v: any): number => { const n = strictNum(v); return Number.isFinite(n) ? Math.floor(n) : NaN; };
const int = (v: any, d = 0) => { const n = strictInt(v); return Number.isFinite(n) ? n : d; };
// Legacy/admin boolean spellings: only an explicit true spelling is
// active/popular. "False"/"FALSE"/" false "/"no"/"off"/"nonaktif"
// used to read ACTIVE, resurrecting price-0 plan/coupon tombstones.
// Fold fullwidth/zero-width/accented spellings before identity checks:
// plan id "Ｍonthly", coupon code "ＨＥＭＡＴ２０" and type "ｆｉｘｅｄ"
// used to slug/strip to a different (or empty) identity than typed.
const foldId = (v: any) => String(v || '').normalize('NFKC')
  .replace(/[\u200B-\u200D\uFEFF]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
// "01"/"001" (spreadsheet boolean export) read neither true nor
// false, and "tidak-aktif"/"non_aktif" spellings fell through too:
// an inactive plan/coupon could stay sellable. Normalise separators
// and leading-zero ones/zeroes like the client pricing lane.
const boolWord = (v: any) => foldId(v).trim().toLowerCase().replace(/[\s_-]+/g, '');
const boolTrue = (v: any) => v === true || v === 1
  || (typeof v === 'string' && (['true', 'yes', 'ya', 'aktif', 'active', 'on'].includes(boolWord(v))
    || /^0*1$/.test(boolWord(v))));
const boolFalse = (v: any) => v === false || v === 0
  || (typeof v === 'string' && (['false', 'no', 'tidak', 'nonaktif', 'tidakaktif', 'inactive', 'off', ''].includes(boolWord(v))
    || /^0+$/.test(boolWord(v))));
// Plain slice(0, 64) made two long plan ids / coupon codes that share a
// 64-char prefix collide into one row/code: the second plan's quota and
// the second coupon's stock silently became the first one's. Hash the
// tail past the cap instead, same rule as long coupon row ids.
const capWithHash = (clean: string) => clean.length <= 64 ? clean
  : `${clean.slice(0, 47)}-${crypto.createHash('sha256').update(clean).digest('hex').slice(0, 16)}`;
const slug = (v: any) => capWithHash(foldId(v).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, ''));
export const normalizePlanId = slug;
export const normalizeCouponCode = (v: any) => {
  const clean = foldId(v).trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '');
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
  // Legacy epoch seconds/ms (number or numeric string) and compact
  // YYYYMMDD rows read as Invalid Date and silently killed the coupon.
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    // A numeric YYYYMMDD (20261231) is a calendar date, not epoch
    // seconds in 1970 that silently expired the coupon.
    if (Number.isInteger(v) && v >= 20000101 && v <= 20991231) return couponDateMs(String(v), endOfDay);
    return v > 1e12 ? v : v * 1000;
  }
  // Fullwidth/zero-width pasted dates ("２０２６-１２-３１") missed
  // every pattern and fell to Date.parse as Invalid/UTC.
  const t = String(v || '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  // Indonesian DD/MM/YYYY (or DD-MM-YYYY): Date.parse read "01/02/2026"
  // as US Jan 2 and "12-31-2026" as Dec 31. Parse day-first as a
  // Jakarta date; a month over 12 is a US spelling we refuse to guess.
  const dmy = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?$/);
  if (dmy) {
    const [, d, mo, y, hh, mi, ss = '00', ms = '0'] = dmy;
    const probe = new Date(Date.UTC(+y, +mo - 1, +d));
    if (+mo > 12 || probe.getUTCFullYear() !== +y || probe.getUTCMonth() !== +mo - 1
      || probe.getUTCDate() !== +d || (hh && (+hh > 23 || +mi > 59 || +ss > 59))) return NaN;
    const pad = (x: string) => x.padStart(2, '0');
    return new Date(`${y}-${pad(mo)}-${pad(d)}T${hh ? `${pad(hh)}:${pad(mi)}:${pad(ss)}.${String(ms).slice(0, 3).padEnd(3, '0')}`
      : endOfDay ? '23:59:59.999' : '00:00:00.000'}+07:00`).getTime();
  }
  // YYYY/MM/DD and YYYY.MM.DD fell through to Date.parse (UTC midnight):
  // a validUntil of "2026/12/31" expired 07:00 WIB on its last day, and
  // "31.12.2026" was NaN. Both are Jakarta calendar dates like the rest.
  const ymd = t.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?$/);
  if (ymd) {
    const [, y, mo, d, hh, mi, ss = '00', ms = '0'] = ymd;
    const probe = new Date(Date.UTC(+y, +mo - 1, +d));
    if (probe.getUTCFullYear() !== +y || probe.getUTCMonth() !== +mo - 1
      || probe.getUTCDate() !== +d || (hh && (+hh > 23 || +mi > 59 || +ss > 59))) return NaN;
    const pad = (x: string) => x.padStart(2, '0');
    return new Date(`${y}-${pad(mo)}-${pad(d)}T${hh ? `${pad(hh)}:${pad(mi)}:${pad(ss)}.${String(ms).slice(0, 3).padEnd(3, '0')}`
      : endOfDay ? '23:59:59.999' : '00:00:00.000'}+07:00`).getTime();
  }
  if (!t) return NaN;
  if (/^\d{10}$/.test(t)) return Number(t) * 1000;
  if (/^\d{13}$/.test(t)) return Number(t);
  if (/^\d{8}$/.test(t)) {
    const y = t.slice(0, 4), mo = t.slice(4, 6), d = t.slice(6, 8);
    const probe = new Date(Date.UTC(+y, +mo - 1, +d));
    if (probe.getUTCFullYear() !== +y || probe.getUTCMonth() !== +mo - 1 || probe.getUTCDate() !== +d) return NaN;
    return new Date(`${y}-${mo}-${d}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+07:00`).getTime();
  }
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i);
  if (!m) return new Date(t).getTime();
  const [, y, mo, d, hh = '00', mi = '00', ss = '00', ms = '0', tz] = m;
  const probe = new Date(Date.UTC(+y, +mo - 1, +d, +hh, +mi, +ss));
  if (probe.getUTCFullYear() !== +y || probe.getUTCMonth() !== +mo - 1 || probe.getUTCDate() !== +d
    || +hh > 23 || +mi > 59 || +ss > 59) return NaN;
  // Impossible zone offsets ("+15:00", "+07:99") shifted the coupon
  // window by hours instead of failing closed.
  if (tz && tz.toUpperCase() !== 'Z') {
    const zo = tz.replace(':', '');
    const zh = +zo.slice(1, 3), zm = +(zo.slice(3, 5) || '0');
    if (zh > 14 || zm > 59 || (zh === 14 && zm > 0)) return NaN;
  }
  if (!m[4]) return new Date(`${y}-${mo}-${d}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+07:00`).getTime();
  // Microsecond fractions and hour-only offsets ("+07") used to miss
  // this regex entirely and fall through to Date.parse as UTC.
  const zone = tz ? (tz.toUpperCase() === 'Z' ? 'Z'
    : /^[+-]\d{2}$/.test(tz) ? `${tz}:00` : tz.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : '+07:00';
  return new Date(`${y}-${mo}-${d}T${hh}:${mi}:${ss}.${String(ms).slice(0, 3).padEnd(3, '0')}${zone}`).getTime();
};
// Canonical mailbox for per-email coupon limits: case, +tag and Gmail dots
// must not mint a fresh allowance (same rule as trial/free-coupon claims).
// Align with auth canonicalisation: fullwidth/zero-width spellings, a
// trailing-dot domain and IDNA/punycode domains are the same inbox, so
// they must share one coupon allowance and one live-hold bucket.
export const canonicalEmail = (v: any) => {
  let raw = String(v || '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  // Header/mailto pastes ("Nama <a@b.co>", "mailto:a%40b.co?subject=")
  // minted a different allowance bucket than the bare address.
  const angle = raw.match(/<([^<>]+)>\s*$/);
  if (angle) raw = angle[1].trim();
  if (/^mailto:/i.test(raw)) {
    raw = raw.slice(7).split('?')[0];
    try { raw = decodeURIComponent(raw); } catch { /* keep raw */ }
  }
  const clean = raw.trim().toLowerCase().normalize('NFC');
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
  // Double-encoded JSON rows (legacy saves) read as a string and
  // silently emptied plans/coupons; unwrap at most twice.
  let cur = raw;
  for (let i = 0; i < 2 && typeof cur === 'string'; i++) {
    try { cur = JSON.parse(cur); } catch { return null; }
  }
  return typeof cur === 'string' ? null : cur;
}
// A reservation with a missing/broken expiresAt (legacy/orphan row) must
// still free its stock: fall back to createdAt + 25h, the normal lifetime.
// No usable date at all = already expired, never a permanent stock lock.
const dateMs = (v: any) => {
  if (typeof v === 'number' && Number.isFinite(v)) return v > 1e12 ? v : v * 1000;
  const t = String(v || '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (/^\d{10,13}$/.test(t)) return t.length === 10 ? Number(t) * 1000 : Number(t);
  if (!t) return NaN;
  // Impossible ISO dates ("2026-02-31") rolled over in Date.parse,
  // extending a reservation hold into March; fail closed instead.
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (iso) {
    const [, y, mo, d, hh = '0', mi = '0', ss = '0'] = iso;
    const probe = new Date(Date.UTC(+y, +mo - 1, +d));
    if (probe.getUTCFullYear() !== +y || probe.getUTCMonth() !== +mo - 1
      || probe.getUTCDate() !== +d || +hh > 23 || +mi > 59 || +ss > 59) return NaN;
  }
  return new Date(t).getTime();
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
// A stored discount claim in any common spelling goes stale the moment
// admin changes price/originalPrice: percent ("Diskon 50%", "-50%",
// "41% OFF"), percent in words ("Hemat 41 persen", "50% lebih hemat"),
// amount ("Hemat Rp199.000", "Diskon Rp199rb"), half-price ("Hemat
// setengah harga") and fullwidth ("Hemat ４１％", folded by text()).
// Claims also hide in name/tagline/long features, not only badge/
// discountText/short features, so every public text field is rewritten
// in place from the live numbers (or the claim phrase is dropped when
// there is no real strikethrough). Non-claims ("Cashback 10%",
// "Promo 17 Agustus", "Lebih hemat dibanding bulanan") stay untouched.
// Range claims ("Hemat 30-50%") must match whole: matching only the
// "-50%" tail garbled the text into "Hemat 30Hemat 41%".
// Ranges also spelled "30% s/d 50%", capped "hingga/sampai/up to 50%"
// and tailed "50%+": matching only the first percent left the stale
// tail standing ("Hemat 51% s/d 50%", "Up to Hemat 51%").
const pctNum = String.raw`\d+(?:[.,]\d+)?`;
const pctUnit = String.raw`(?:%|persen|percent|pct\b)`;
// Em dash / tilde ranges ("30—50%", "30~50%") slipped whole.
const rangeSep = String.raw`(?:\s*[-\u2013\u2014~]\s*|\s+(?:s\.?\/?d\.?|sampai|hingga|to|and|dan)\s+)`;
// Cashback/bonus percents are not price discounts: "Cashback hingga
// 50%" used to match the hingga branch and ship "Cashback Hemat 51%",
// "promo cashback 50%" the keyword gap. Temper the gap and guard the
// bare hingga/off branches with a cashback/bonus lookbehind.
const claimGap = String.raw`(?:(?!\b(?:cashback|bonus)\b)[^%\d]){0,24}`;
const notCashback = String.raw`(?<!\b(?:cashback|bonus)(?:\s+\w+){0,2}\s+)`;
const percentClaimRe = new RegExp(
  String.raw`${notCashback}(?<!\bharga\s+sebelum\s)(?:hemat(?:nya)?|diskon(?:nya)?|discounted|discount|potongan(?:nya)?|penghematan(?:nya)?|save|off|promo|sale|savings?|reduction|price\s+(?:cut|drop)|markdown|lebih\s+murah|harga\s+turun|tambahan|ekstra)\b${claimGap}(?:${pctNum}\s*${pctUnit}${rangeSep}${pctNum}\s*${pctUnit}|${pctNum}(?:${rangeSep}${pctNum})?\s*${pctUnit})\+?(?:\s+off(?![-\w]))?`
  // "Cheaper by 41%" / "Price slashed by 41%" / "Marked down 41%"
  // shipped stale: only reduced/cut-by was anchored.
  + String.raw`|(?:reduced|cut|slashed|dropped|cheaper|lower|marked\s+down|turun)\s+(?:by\s+)?${pctNum}\s*${pctUnit}\+?`
  + String.raw`|${notCashback}(?:hingga|sampai|up\s+to)\s+${pctNum}(?:${rangeSep}${pctNum})?\s*${pctUnit}(?:\s*(?:off|diskon|discount))?\+?`
  + String.raw`|${notCashback}(?<!\d)${pctNum}\s*${pctUnit}${rangeSep}${pctNum}\s*${pctUnit}(?:\s*(?:off|diskon|discount|cheaper|lebih\s+(?:hemat|murah)))?\+?`
  + String.raw`|-\s*${pctNum}\s*${pctUnit}\+?`
  // "41% savings" / "41% reduction" / "41% price cut" shipped stale;
  // cashback savings stay cashback via the lookbehind. A badge that is
  // only "41%" is a claim too, anchored whole-field so prose percents
  // ("tingkat keberhasilan 41%") are not rewritten.
  // "Pay 41% less" / "41% lower price" / "41% markdown" too.
  + String.raw`|${notCashback}(?<!\d)${pctNum}\s*${pctUnit}\s*(?:off|diskon|discounted|discount|cheaper|additional\s+savings?|savings?|reduction|price\s+(?:cut|drop)|markdown|slashed|(?:extra|additional|ekstra)\s+(?:off|diskon|discounted|discount)|(?:more|further)\s+(?:off|discount|diskon)|bonus\s+(?:discount|diskon|off)|ekstra|tambahan|(?:less|lower)(?:\s+price)?|lebih\s+(?:hemat|murah)|potongan|hemat|penghematan)\b\+?`
  + String.raw`|^\s*${pctNum}\s*${pctUnit}\s*$`, 'gi');
// "potongan harga Rp199.000" (harga between keyword and amount) and a
// trailing ",-" used to slip past / leave residue. Amount ranges
// ("Hemat Rp50.000-100.000", "Hemat Rp50rb s.d. Rp100rb") matched only
// the first amount and left "-100.000" / "S.d. Rp100rb" standing.
// "k" slang unit: "Hemat Rp200k" matched only "Rp200" and shipped
// "Hemat Rp298.000k"; bare "Hemat 200k" slipped whole.
// EN units: "Save Rp300 thousand" matched only "Rp300" and shipped
// "Hemat Rp300.000 thousand"; "Save 300 thousand rupiah" slipped.
const amountUnit = String.raw`(?:rb|ribu|jt|juta|k|thousand|million)`;
const amountCore = String.raw`(?:(?:rp\.?|idr)\s*\d(?:[\d.,]*\d)?(?:[ ]?${amountUnit}\b)?|\d[\d.,]*\s*${amountUnit}\b|\d{1,3}(?:[., ]\d{3})+)`;
const amountClaimRe = new RegExp(
  // "Savings of Rp300.000" / "Total savings: Rp300.000" / "Price
  // reduction Rp300.000" / "Discount: Rp300.000" (colon) shipped
  // stale: savings/reduction were percent-only, colon unallowed.
  String.raw`${notCashback}(?<!\bharga\s)(?<!\bharga\s+sebelum\s)(?:hemat(?:nya)?|diskon(?:nya)?|discounted|discount|potongan(?:nya)?|penghematan(?:nya)?|save|promo|sale|savings?|reduction|price\s+(?:cut|drop)|markdown|lebih\s+murah|harga\s+turun)\b\s*:?\s*(?:harga\s+|sebesar\s*|of\s+|hingga\s+|sampai\s+|up\s+to\s+|tambahan\s+|ekstra\s+|additional\s+|extra\s+|between\s+|antara\s+){0,2}${amountCore}`
  + String.raw`(?:${rangeSep}(?:(?:rp\.?|idr)\s*)?\d(?:[\d.,]*\d)?(?:[ ]?${amountUnit}\b)?)?(?:\s+(?:rupiah|idr))?(?:\s*,-|-an\b)?`
  // "Reduced by Rp300.000" and bare "Rp300.000 off" / "300k off".
  + String.raw`|(?:reduced|cut|slashed|cheaper|lower|turun)\s+(?:by\s+)?${amountCore}(?:\s+(?:rupiah|idr))?`
  + String.raw`|${notCashback}(?:(?:hingga|sampai|up\s+to)\s+)?${amountCore}\s*(?:off|discount|markdown)\b`
  // "Rp250rb lebih murah" / "250 ribu lebih hemat": amount first,
  // comparison after, shipped stale whole.
  + String.raw`|${notCashback}${amountCore}\s+lebih\s+(?:murah|hemat)\b`
  // Bare first endpoint ("Hemat 50-100rb") has no unit of its own.
  + String.raw`|(?:hemat|diskon|discount|potongan|save|promo|sale)\b\s*:?\s*(?:harga\s+|sebesar\s*)?\d[\d.,]*${rangeSep}\d[\d.,]*\s*${amountUnit}\b(?:\s*,-|-an\b)?`, 'gi');
// Number-word claims ("Hemat empat puluh satu persen", "hemat dua
// ratus ribu") carry no digit for the patterns above and shipped
// stale. Bounded Indonesian number words only, keyword-anchored.
const numWord = String.raw`(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|belas|puluh|ratus|seratus|ribu|seribu)`;
const numWordSeq = String.raw`(?:${numWord}\s+){0,4}${numWord}`;
// English number words (EN mode): "save forty percent", hyphenated
// "forty-one percent", ranges "forty to fifty percent" shipped stale;
// Indonesian word ranges ("tiga puluh sampai lima puluh persen") too.
const enNumWord = String.raw`(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)`;
const enNumWordSeq = String.raw`${enNumWord}(?:[-\s]+${enNumWord}){0,3}`;
// Maximum-ceiling spellings (v67): sepadan majemuk delapan kata +
// sinonim delapan kata, EN tujuh kata sifat dan tujuh kata benda
// same/equal-in/on-par. (v66): tujuh kata; (v65): enam kata.
// (v64): sepadan majemuk empat/lima kata +
// sinonim selaras/serasi/senada/seirama/sejalan/searah/sefrekuensi +
// intensifier majemuk betul-betul/sungguh-sungguh/amat sangat/sekali
// banget di antara kata majemuk; EN empat kata sifat commensurate/
// proportionate/matched/equal, same/equal-in empat kata benda, on par
// peer level standing rank. (v63): sepadan majemuk tiga kata +
// konektor dan/serta/juga/sekaligus/plus/dengan + intensifier/level/kelas
// di antara kata majemuk, kata kedua seposisi/setaraf; EN dua kata
// commensurate/proportionate/matched/equal/comparable/worthy/befitting
// (and), on par and peer level, equal in rank and standing, same class
// and league. (v61): sepadan majemuk dua kata
// (seimbang/setimpal/seukuran/sedudukan/sederajat/sepangkat/sekasta/
// sebanding/sama rata), berpadanan/padanan/memadani majemuk, intensifier
// betul-betul/sungguh-sungguh/amat sangat/sekali banget, sepadan (dengan)
// level/kelas/tingkat sultan; EN commensurate to, befitting/worthy of a
// sultan, matched/match to, proportionate/in proportion to, sultan-worthy,
// on sultan standard, equal in standing to, par/peer-level with. (v60): sepadan lurus/sejajar/
// selevel, berpadanan/memadani/padanan, sepadan-padannya, intensifier
// tengah betul/sungguh/amat/sekali/pol/abis/total/gila/parah/beneran,
// sepadan mentok sultan; EN commensurate with/worthy of/befitting/
// matched with/a match for/up to sultan standard. (v59): sebanding lurusnya/sama
// ratanya/sederajatnya/sepangkatnya/sekastanya, sebanding sama persis
// dengan/persis sama, sepadan/setimpal/seukuran/seposisi/sedudukan
// (nya) sultan, sebandingnya banget dengan sultan; EN comparable in
// rank to/on the same footing with/same bracket as/level pegging
// with/on level terms with/abreast with sultan. (v58): sebandingnya/sejajarnya/
// sama-rata/sebanding lurus/setara persis dengan sultan; EN
// comparable with/on equal footing/neck and neck/shoulder to
// shoulder/equal in rank to/same league with sultan. (v57): sebanding/sejajar/
// seimbang/setaraf/sama rata, setara bagaikan/persis/mirip,
// kaum/kalangan/tuan sultan; EN comparable to/on a par with/
// in line with/up there with sultan, equivalent to sultans,
// level/tier/of sultan class. (v56): setara sama/kayak/seperti/
// bak/laksana/ibarat/ala sang/si sultan; EN equivalent to the
// sultan, peers/matching/rivaling sultan. (v55): sekelasnya/setara dengan/
// sederajat/sepangkat/sekasta/kelasnya sultan, sekelas sultan
// banget maksimal; EN maximum same class as/on the same level
// with/in the same league as/equivalent to/as high as sultan.
// (v54): sekelas/setingkat/setara/
// selevel para sultan, super sekelas boss, sekelas boss maksimal;
// EN maximum same level as/on par with/equal to sultan. (v53): selevel/levelnya/tingkat/
// strata/kasta/grade/tier sultan, ala-ala/gaya-gaya, level dewa/
// juara/maksimal, sultan level, level sultan maksimal, paling/
// super level sultan; EN maximum boss class/god level/level
// sultan/boss/champion, sultan grade/rank/league, max level
// sultan, boss-level possible ever. sultannyaaa/bossnyaaa,
// maksimal level/kelas/ala/gaya sultan, maksimal-sultannya,
// sultannya-maksimal(+banget), paling/super sultannya; EN maximum
// boss-level/sultan-level/top-tier, boss-level maximum, maximum
// sultans/bosses. sultannya/bossnya/topnya,
// sultannn/bosss/toppp, sultan satu, EN maximum sultan/boss/top;
// juara/dewa di semua cabang
// (maksimal-maksimalnya juara, juara/dewa maksimal, maksimal
// maksimal juara, juaraaa, juara satu/nomor satu, sultan/boss/bos/
// legendaris/top, super juara maksimal; EN maximum champion,
// god-tier/legendary maximum). rantai 7-12 intensifier,
// maksimal juara/dewa/sakti/mantap/keren, semaksimal-maksimalnya,
// paling maksimal-maksimalnya, maksimal-maksimalnya+intensifier,
// parah/banget maksimal; EN maximum/maximally possible ever. rantai 4-6 intensifier,
// ejaan memanjang bangettt/parahhh/abisss/polll, bgt, edan/gokil,
// reduplikasi banget-banget/super-super/maksimal maksimal/
// paling-paling maksimal; EN absolutely truly/really really/
// super duper maximum, maximum maximum, utmost utmost, max max,
// absolutely maximally possible. intensifier berantai
// (maksimal parah banget/abis parah/pol parah), maksimal
// gila/super/full/penuh, super/full maksimal, mentok abis,
// mentok-mentoknya; EN absolutely/truly/really/totally/fully/
// absolute/utmost/super/highest maximal, maximal possible,
// maximum ever/super, absolutely utmost, utmost possible.
// maksimal parah/beneran/
// tenan/sungguhan/total/abis-abisan, semaksimal/paling maksimal +
// intensifier, maks banget, mentok parah, semaksimal mungkin
// banget; EN maximally possible, utmost, absolutely/truly/really
// maximum. maksimal banget/pol/sekali/
// abis, semaksimalnya, paling maksimalnya, maksimal-maksimal,
// berlaku/aktif maks+maksimalnya; EN valid/active maximum/max,
// maximal/maximally. maksimal bare, nyentuh/
// kena plafon, mentok di batas/plafon atas + upper limit, berlaku/
// aktif mentok; EN topped out at bare, at the ceiling of, limited
// to a maximum of, valid for a maximum of. mentok di
// plafon maksimal/pada plafon/di batas-limit maksimal, plafon
// maksimalnya/paling tinggi, batas plafon maksimal; EN maxed/
// topped out at the ceiling, ceiling maximum/tops out/capped.
// mentok di/sudah
// mentok/plafon maksimal/batas akhir/ujung plafon; EN ceilinged
// at/hits the ceiling/roof/topmost/peaks at. mentok/plafon bare/
// ambang maksimum/pagu atas/semaksimal mungkin/tidak melampaui;
// EN hard ceiling/firm-strict-absolute cap/top-highest limit/
// topping out/maxes out/longest possible/at the outside. ID maksimumnya/batas
// maksimum/paling maksimal/setinggi-tingginya, batas atas/tertinggi/
// absolut, plafonnya, ambang atas, pagu maksimum, durasi
// terpanjang, hingga batas maksimum, tidak melebihi maksimum;
// EN at a/the/its maximum, at the very most, absolute maximum,
// maximum limit, hard cap, cap/ceiling at, topped/tops out at,
// no higher than, never/does not exceed, uppermost limit.
const maxGuard = String.raw`(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)`;
const maxIdKw = String.raw`(?:(?:masa\s+)?(?:cakupan|perlindungan|proteksi)(?:nya|\s+paket|\s+(?:penuh|total|lengkap|menyeluruh))?|dilindungi|terlindungi|melindungi|tercover|terproteksi|diproteksi|berlaku|aktif)`;
const maxIdPhrase = String.raw`(?:(?:sepadan(?:-padan)?(?:nya)?\s+mentok\s+(?:(?:dengan|sama|kayak|seperti)\s+)?(?:(?:para|sang|si|kaum|kalangan|golongan|tuan)\s+){0,2}(?:(?:level|kelas|tingkat)(?:nya)?\s+)?(?:sultan|boss|bos)(?:nya)?)|(?:se(?:maksimal|maksimum)-(?:maksimal|maksimum)(?:nya)?|paling\s+(?:maksimal|maksimum)-(?:maksimal|maksimum)(?:nya)?|(?:maksimal|maksimum)-(?:maksimal|maksimum)nya\s+(?:banget+|bgt|pol+|sekali|abis-abisan|abis+|parah+|beneran|tenan|sungguhan|total|gila|super|full|penuh|edan|gokil|(?:sultan|boss|bos|legendaris|legend|top)(?:nya+)?(?:\s+(?:satu|1)|[-\s]+(?:level|tier|kelas|grade))|juara\s+satu|nomor\s+satu|(?:(?:se)?level(?:nya)?|sekelas(?:nya)?|setingkat(?:nya)?|setara(?:nya)?|sebanding(?:nya)?(?:\s+lurus(?:nya)?)?|sejajar(?:nya)?|seimbang(?:nya)?|setaraf(?:nya)?|sama[-\s]+rata(?:nya)?|sederajat(?:nya)?|sepangkat(?:nya)?|sekasta(?:nya)?|(?:sepadan(?:-padan)?(?:nya)?(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21}|(?:berpadanan(?:nya)?|memadani|padanan(?:nya)?)(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21})|setimpal(?:nya)?|seukuran(?:nya)?|seposisi(?:nya)?|sedudukan(?:nya)?|kelas(?:nya)?|ala(?:-ala)?|gaya(?:-gaya)?|tingkat|strata|kasta|grade|tier)\s+(?:(?:banget+|betul-betul|betul|benar-benar|sungguh-sungguh|sungguh|amat\s+sangat|amat|sekali\s+banget+|sekali|pol+|abis+|total|gila|parah+|beneran)\s+)?(?:mentok\s+)?(?:(?:sama\s+persis\s+dengan|persis\s+sama|persis\s+dengan|dengan|sama|kayak|seperti|bak|laksana|ibarat|ala|bagaikan|bagai|umpama|persis|mirip|menyerupai)\s+)?(?:(?:para|sang|si|kaum|kalangan|golongan|tuan)\s+){0,2}(?:(?:level|kelas|tingkat)(?:nya)?\s+)?(?:sultan|boss|bos|legendaris|legend|top|juara|dewa|sakti|mantap|keren|maksimal|maksimum|mentok)(?:nya+)?(?:\s+(?:satu|1))?|(?:juara|dewa|sakti|mantap|keren|sultan|boss|bos|legendaris|legend|top)nya+|juara+|dewa+|sakti|mantap|keren|sultan+|boss+|bos+|legendaris+|legend+|top+)(?:[-\s]+(?:maksimal|maksimum|mentok|paling|banget+|bgt|pol+|sekali|abis-abisan|abis+|parah+|beneran|tenan|sungguhan|total|gila|super|full|penuh|edan|gokil|(?:sultan|boss|bos|legendaris|legend|top)(?:nya+)?(?:\s+(?:satu|1)|[-\s]+(?:level|tier|kelas|grade))|juara\s+satu|nomor\s+satu|(?:(?:se)?level(?:nya)?|sekelas(?:nya)?|setingkat(?:nya)?|setara(?:nya)?|sebanding(?:nya)?(?:\s+lurus(?:nya)?)?|sejajar(?:nya)?|seimbang(?:nya)?|setaraf(?:nya)?|sama[-\s]+rata(?:nya)?|sederajat(?:nya)?|sepangkat(?:nya)?|sekasta(?:nya)?|(?:sepadan(?:-padan)?(?:nya)?(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21}|(?:berpadanan(?:nya)?|memadani|padanan(?:nya)?)(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21})|setimpal(?:nya)?|seukuran(?:nya)?|seposisi(?:nya)?|sedudukan(?:nya)?|kelas(?:nya)?|ala(?:-ala)?|gaya(?:-gaya)?|tingkat|strata|kasta|grade|tier)\s+(?:(?:banget+|betul-betul|betul|benar-benar|sungguh-sungguh|sungguh|amat\s+sangat|amat|sekali\s+banget+|sekali|pol+|abis+|total|gila|parah+|beneran)\s+)?(?:mentok\s+)?(?:(?:sama\s+persis\s+dengan|persis\s+sama|persis\s+dengan|dengan|sama|kayak|seperti|bak|laksana|ibarat|ala|bagaikan|bagai|umpama|persis|mirip|menyerupai)\s+)?(?:(?:para|sang|si|kaum|kalangan|golongan|tuan)\s+){0,2}(?:(?:level|kelas|tingkat)(?:nya)?\s+)?(?:sultan|boss|bos|legendaris|legend|top|juara|dewa|sakti|mantap|keren|maksimal|maksimum|mentok)(?:nya+)?(?:\s+(?:satu|1))?|(?:juara|dewa|sakti|mantap|keren|sultan|boss|bos|legendaris|legend|top)nya+|juara+|dewa+|sakti|mantap|keren|sultan+|boss+|bos+|legendaris+|legend+|top+)){0,11}|(?:(?:super|full)\s+)?(?:(?:selevel|sekelas|setingkat|setara|sebanding|sejajar|seimbang|setaraf|sederajat|sepangkat|sekasta|sepadan(?:-padan)?(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21}|(?:berpadanan|memadani|padanan)(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21}|setimpal|seukuran|seposisi|sedudukan|level)(?:nya)?\s+(?:(?:banget+|betul-betul|betul|benar-benar|sungguh-sungguh|sungguh|amat\s+sangat|amat|sekali\s+banget+|sekali|pol+|abis+|total|gila|parah+|beneran)\s+)?(?:mentok\s+)?(?:(?:sama\s+persis\s+dengan|persis\s+sama|persis\s+dengan|dengan|sama|kayak|seperti|bak|laksana|ibarat|ala|bagaikan|bagai|umpama|persis|mirip|menyerupai)\s+)?(?:(?:para|sang|si|kaum|kalangan|golongan|tuan)\s+){0,2}(?:(?:level|kelas|tingkat)(?:nya)?\s+)?(?:sultan|boss|bos|legendaris|legend|top|juara|dewa)(?:nya+)?|parah|banget|pol|abis|total|gila|edan|gokil|(?:juara|dewa|sakti|mantap|keren|sultan|boss|bos|legendaris|legend|top)nya+|juara+|dewa+|sakti|mantap|keren|sultan+|boss+|bos+|legendaris+|legend+|top+)(?:\s+(?:banget+|parah+|pol+|abis+|total|gila|edan|gokil))?[-\s]+(?:maksimal|maksimum|mentok)(?:nya)?(?:[-\s]+(?:banget+|bgt|pol+|sekali|abis-abisan|abis+|parah+|beneran|tenan|sungguhan|total|gila|super|full|penuh|edan|gokil)){0,11})|(?:se(?:maksimal|maksimum)\s+mungkin|semaksimal|semaksimum|paling(?:-paling)?\s+(?:maksimal|maksimum|mentok)|maksimal|maksimum|maks\.?|mentok)(?:nya)?[-\s]+(?:maksimal|maksimum|mentok|paling|banget+|bgt|pol+|sekali|abis-abisan|abis+|parah+|beneran|tenan|sungguhan|total|gila|super|full|penuh|edan|gokil|(?:sultan|boss|bos|legendaris|legend|top)(?:nya+)?(?:\s+(?:satu|1)|[-\s]+(?:level|tier|kelas|grade))|juara\s+satu|nomor\s+satu|(?:(?:se)?level(?:nya)?|sekelas(?:nya)?|setingkat(?:nya)?|setara(?:nya)?|sebanding(?:nya)?(?:\s+lurus(?:nya)?)?|sejajar(?:nya)?|seimbang(?:nya)?|setaraf(?:nya)?|sama[-\s]+rata(?:nya)?|sederajat(?:nya)?|sepangkat(?:nya)?|sekasta(?:nya)?|(?:sepadan(?:-padan)?(?:nya)?(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21}|(?:berpadanan(?:nya)?|memadani|padanan(?:nya)?)(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21})|setimpal(?:nya)?|seukuran(?:nya)?|seposisi(?:nya)?|sedudukan(?:nya)?|kelas(?:nya)?|ala(?:-ala)?|gaya(?:-gaya)?|tingkat|strata|kasta|grade|tier)\s+(?:(?:banget+|betul-betul|betul|benar-benar|sungguh-sungguh|sungguh|amat\s+sangat|amat|sekali\s+banget+|sekali|pol+|abis+|total|gila|parah+|beneran)\s+)?(?:mentok\s+)?(?:(?:sama\s+persis\s+dengan|persis\s+sama|persis\s+dengan|dengan|sama|kayak|seperti|bak|laksana|ibarat|ala|bagaikan|bagai|umpama|persis|mirip|menyerupai)\s+)?(?:(?:para|sang|si|kaum|kalangan|golongan|tuan)\s+){0,2}(?:(?:level|kelas|tingkat)(?:nya)?\s+)?(?:sultan|boss|bos|legendaris|legend|top|juara|dewa|sakti|mantap|keren|maksimal|maksimum|mentok)(?:nya+)?(?:\s+(?:satu|1))?|(?:juara|dewa|sakti|mantap|keren|sultan|boss|bos|legendaris|legend|top)nya+|juara+|dewa+|sakti|mantap|keren|sultan+|boss+|bos+|legendaris+|legend+|top+)(?:[-\s]+(?:maksimal|maksimum|mentok|paling|banget+|bgt|pol+|sekali|abis-abisan|abis+|parah+|beneran|tenan|sungguhan|total|gila|super|full|penuh|edan|gokil|(?:sultan|boss|bos|legendaris|legend|top)(?:nya+)?(?:\s+(?:satu|1)|[-\s]+(?:level|tier|kelas|grade))|juara\s+satu|nomor\s+satu|(?:(?:se)?level(?:nya)?|sekelas(?:nya)?|setingkat(?:nya)?|setara(?:nya)?|sebanding(?:nya)?(?:\s+lurus(?:nya)?)?|sejajar(?:nya)?|seimbang(?:nya)?|setaraf(?:nya)?|sama[-\s]+rata(?:nya)?|sederajat(?:nya)?|sepangkat(?:nya)?|sekasta(?:nya)?|(?:sepadan(?:-padan)?(?:nya)?(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21}|(?:berpadanan(?:nya)?|memadani|padanan(?:nya)?)(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21})|setimpal(?:nya)?|seukuran(?:nya)?|seposisi(?:nya)?|sedudukan(?:nya)?|kelas(?:nya)?|ala(?:-ala)?|gaya(?:-gaya)?|tingkat|strata|kasta|grade|tier)\s+(?:(?:banget+|betul-betul|betul|benar-benar|sungguh-sungguh|sungguh|amat\s+sangat|amat|sekali\s+banget+|sekali|pol+|abis+|total|gila|parah+|beneran)\s+)?(?:mentok\s+)?(?:(?:sama\s+persis\s+dengan|persis\s+sama|persis\s+dengan|dengan|sama|kayak|seperti|bak|laksana|ibarat|ala|bagaikan|bagai|umpama|persis|mirip|menyerupai)\s+)?(?:(?:para|sang|si|kaum|kalangan|golongan|tuan)\s+){0,2}(?:(?:level|kelas|tingkat)(?:nya)?\s+)?(?:sultan|boss|bos|legendaris|legend|top|juara|dewa|sakti|mantap|keren|maksimal|maksimum|mentok)(?:nya+)?(?:\s+(?:satu|1))?|(?:juara|dewa|sakti|mantap|keren|sultan|boss|bos|legendaris|legend|top)nya+|juara+|dewa+|sakti|mantap|keren|sultan+|boss+|bos+|legendaris+|legend+|top+)){0,11}|(?:maksimal|maksimum|mentok)(?:nya)?\s+(?:maksimal|maksimum|mentok)(?:nya)?(?:\s+(?:banget+|bgt|pol+|sekali|abis-abisan|abis+|parah+|beneran|tenan|sungguhan|total|gila|super|full|penuh|edan|gokil|(?:sultan|boss|bos|legendaris|legend|top)(?:nya+)?(?:\s+(?:satu|1)|[-\s]+(?:level|tier|kelas|grade))|juara\s+satu|nomor\s+satu|(?:(?:se)?level(?:nya)?|sekelas(?:nya)?|setingkat(?:nya)?|setara(?:nya)?|sebanding(?:nya)?(?:\s+lurus(?:nya)?)?|sejajar(?:nya)?|seimbang(?:nya)?|setaraf(?:nya)?|sama[-\s]+rata(?:nya)?|sederajat(?:nya)?|sepangkat(?:nya)?|sekasta(?:nya)?|(?:sepadan(?:-padan)?(?:nya)?(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21}|(?:berpadanan(?:nya)?|memadani|padanan(?:nya)?)(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21})|setimpal(?:nya)?|seukuran(?:nya)?|seposisi(?:nya)?|sedudukan(?:nya)?|kelas(?:nya)?|ala(?:-ala)?|gaya(?:-gaya)?|tingkat|strata|kasta|grade|tier)\s+(?:(?:banget+|betul-betul|betul|benar-benar|sungguh-sungguh|sungguh|amat\s+sangat|amat|sekali\s+banget+|sekali|pol+|abis+|total|gila|parah+|beneran)\s+)?(?:mentok\s+)?(?:(?:sama\s+persis\s+dengan|persis\s+sama|persis\s+dengan|dengan|sama|kayak|seperti|bak|laksana|ibarat|ala|bagaikan|bagai|umpama|persis|mirip|menyerupai)\s+)?(?:(?:para|sang|si|kaum|kalangan|golongan|tuan)\s+){0,2}(?:(?:level|kelas|tingkat)(?:nya)?\s+)?(?:sultan|boss|bos|legendaris|legend|top|juara|dewa|sakti|mantap|keren|maksimal|maksimum|mentok)(?:nya+)?(?:\s+(?:satu|1))?|(?:juara|dewa|sakti|mantap|keren|sultan|boss|bos|legendaris|legend|top)nya+|juara+|dewa+|sakti|mantap|keren|sultan+|boss+|bos+|legendaris+|legend+|top+)(?:[-\s]+(?:maksimal|maksimum|mentok|paling|banget+|bgt|pol+|sekali|abis-abisan|abis+|parah+|beneran|tenan|sungguhan|total|gila|super|full|penuh|edan|gokil|(?:sultan|boss|bos|legendaris|legend|top)(?:nya+)?(?:\s+(?:satu|1)|[-\s]+(?:level|tier|kelas|grade))|juara\s+satu|nomor\s+satu|(?:(?:se)?level(?:nya)?|sekelas(?:nya)?|setingkat(?:nya)?|setara(?:nya)?|sebanding(?:nya)?(?:\s+lurus(?:nya)?)?|sejajar(?:nya)?|seimbang(?:nya)?|setaraf(?:nya)?|sama[-\s]+rata(?:nya)?|sederajat(?:nya)?|sepangkat(?:nya)?|sekasta(?:nya)?|(?:sepadan(?:-padan)?(?:nya)?(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21}|(?:berpadanan(?:nya)?|memadani|padanan(?:nya)?)(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21})|setimpal(?:nya)?|seukuran(?:nya)?|seposisi(?:nya)?|sedudukan(?:nya)?|kelas(?:nya)?|ala(?:-ala)?|gaya(?:-gaya)?|tingkat|strata|kasta|grade|tier)\s+(?:(?:banget+|betul-betul|betul|benar-benar|sungguh-sungguh|sungguh|amat\s+sangat|amat|sekali\s+banget+|sekali|pol+|abis+|total|gila|parah+|beneran)\s+)?(?:mentok\s+)?(?:(?:sama\s+persis\s+dengan|persis\s+sama|persis\s+dengan|dengan|sama|kayak|seperti|bak|laksana|ibarat|ala|bagaikan|bagai|umpama|persis|mirip|menyerupai)\s+)?(?:(?:para|sang|si|kaum|kalangan|golongan|tuan)\s+){0,2}(?:(?:level|kelas|tingkat)(?:nya)?\s+)?(?:sultan|boss|bos|legendaris|legend|top|juara|dewa|sakti|mantap|keren|maksimal|maksimum|mentok)(?:nya+)?(?:\s+(?:satu|1))?|(?:juara|dewa|sakti|mantap|keren|sultan|boss|bos|legendaris|legend|top)nya+|juara+|dewa+|sakti|mantap|keren|sultan+|boss+|bos+|legendaris+|legend+|top+)){0,11})?|paling-paling\s+(?:maksimal|maksimum|mentok)(?:nya)?|(?:paling|super|full)\s+(?:(?:selevel|sekelas|setingkat|setara|sebanding|sejajar|seimbang|setaraf|sederajat|sepangkat|sekasta|sepadan(?:-padan)?(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21}|(?:berpadanan|memadani|padanan)(?:(?:\s*[,/]\s*|\s+|-\s*)(?:(?:dan|serta|juga|sekaligus|plus|dengan|betul-betul|sungguh-sungguh|benar-benar|amat\s+sangat|sekali\s+banget+|banget+|betul|sekali|level|kelas|tingkat)\s+)?(?:lurus|sejajar|selevel|setara|sekelas|setingkat|seimbang|setimpal|seukuran|seposisi|sedudukan|setaraf|sederajat|sepangkat|sekasta|sebanding|sama[-\s]+rata|selaras|serasi|senada|seirama|sejalan|searah|sefrekuensi|kelas|tingkat|strata|kasta|grade|tier|level)(?:nya)?){0,21}|setimpal|seukuran|seposisi|sedudukan|level)(?:nya)?\s+(?:(?:banget+|betul-betul|betul|benar-benar|sungguh-sungguh|sungguh|amat\s+sangat|amat|sekali\s+banget+|sekali|pol+|abis+|total|gila|parah+|beneran)\s+)?(?:mentok\s+)?(?:(?:sama\s+persis\s+dengan|persis\s+sama|persis\s+dengan|dengan|sama|kayak|seperti|bak|laksana|ibarat|ala|bagaikan|bagai|umpama|persis|mirip|menyerupai)\s+)?(?:(?:para|sang|si|kaum|kalangan|golongan|tuan)\s+){0,2})?(?:sultan|boss|bos|legendaris|legend|top|juara|dewa)(?:nya+)?|(?:super|full)(?:-(?:super|full))?\s+(?:maksimal|maksimum|mentok)|mentok-mentok(?:nya)?|se(?:maksimal|maksimum)\s+mungkin\s+(?:banget|pol|sekali|abis|parah|beneran|tenan|sungguhan|total)|(?:semaksimal|semaksimum|paling\s+(?:maksimal|maksimum))(?:nya)?\s+(?:banget|pol|sekali|abis|parah|beneran|tenan|sungguhan|total|abis-abisan)|(?:maksimal|maksimum)(?:nya)?\s+(?:parah|beneran|tenan|sungguhan|total|abis-abisan)|maks\.?\s+(?:banget|pol|sekali|abis|parah|beneran|tenan|sungguhan|total)|mentok(?:nya)?\s+(?:parah|beneran|tenan|sungguhan|total|abis-abisan)|(?:maksimal|maksimum)\s+(?:banget|pol|sekali|abis)|semaksimalnya|semaksimumnya|paling\s+(?:maksimalnya|maksimumnya)|maksimal-maksimal|maksimum-maksimum|maks\.?|maksimalnya|(?:nyentuh|menyentuh|kena|terkena)\s+(?:plafon|batas|limit)(?:nya)?(?:\s+(?:maksimal|maksimum|tertinggi|atas))?|mentok(?:nya)?\s+(?:di|pada)\s+upper\s+limit|upper\s+limit|mentok(?:nya)?\s+plafonnya|(?:(?:sudah|udah)\s+)?mentok(?:nya)?\s+(?:di|pada)\s+(?:plafon|batas|limit|angka|masa|durasi)(?:nya)?(?:\s+(?:maksimal|maksimum|tertinggi|akhir|mentok|atas))?|mentok(?:nya)?\s+(?:pada|di)|mentok(?:nya)?\s+(?:plafon|maksimal|maksimum)|(?:maksimal|maksimum)\s+mentok|plafon(?:nya)?\s+(?:maksimalnya|maksimumnya|paling\s+tinggi|tertinggi\s+(?:maksimal|maksimum)|durasi\s+(?:maksimal|maksimum))|batas\s+plafon\s+(?:maksimal|maksimum|tertinggi)|limit\s+(?:maksimalnya|maksimumnya)|(?:sudah|udah)\s+mentok(?:nya)?|(?:paling\s+)?mentok(?:nya)?\s+(?:di|sampai|hingga|banget|pol|sekali|limit)|plafon(?:nya)?\s+(?:di|maksimal|tertinggi|akhir|mentok)|batas\s+(?:plafon|akhir|mentok)|ujung\s+plafon|limit\s+mentok|maksimumnya|maksimal-maksimalnya|maksimum-maksimumnya|semaksimal|semaksimum|paling\s+(?:maksimal|tinggi|panjang)|setinggi-tingginya|setinggi\s+mungkin|sebanyak-banyaknya|(?:dengan\s+)?(?:batas|batasan|limit|plafon|durasi|masa|periode|jangka|pagu)\s+maksimum|(?:batas|ambang)\s+(?:atas|tertinggi|absolut)|plafonnya|batasannya|limitnya|(?:durasi|masa|periode|jangka)\s+terpanjang|maksimum\s+absolut|(?:maksimum|maksimal)\s+(?:hingga|sampai)|(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)\s+(?:maksimumnya|batas\s+(?:maksimum|atas|tertinggi))|dibatasi\s+maksimum|tidak\s+(?:lebih\s+(?:dari\s+)?|melebihi\s+)maksimum|ambang\s+maksimum|pagu\s+atas|batas\s+teratas|puncak\s+maksimum|(?:maksimum|maksimal)\s+mutlak|(?:paling\s+)?mentok(?:nya)?|se(?:maksimal|maksimum)\s+mungkin|(?:selama|sepanjang)\s+mungkin|paling\s+lama\s+mungkin|(?:tidak|tak)\s+(?:boleh\s+)?(?:melampaui|melebihi)(?:\s+(?:batas\s+(?:atas|maksimum)|maksimum))?|(?:hingga|sampai)\s+plafon(?:nya)?|batas\s+maksimalnya|(?:limit|plafon)\s+atas|batas\s+atasnya|(?:maksimumnya|maksimalnya)\s+(?:hingga|sampai)|terpanjang|paling\s+ujung|ujung\s+maksimum|maksimal|maksimum|plafon|batas)`;
const maxEnKw = String.raw`(?:valid|active|coverage|protection|covered|protected|safeguarded|insured|covers?|protects?|covering|protecting)`;
const maxEnPhrase = String.raw`(?:(?:maximum|maximal(?:ly)?|max\.?)\s+(?:(?:commensurate|proportionate|matched|equal|equivalent|comparable|worthy|befitting)(?:\s*[,/]?\s+(?:and\s+)?(?:commensurate|proportionate|matched|equal|equivalent|comparable|worthy|befitting)){0,19}\s+(?:to|with|of)|on\s+par\s+(?:and\s+)?peer[-\s]level\s+(?:and\s+)?standing(?:\s*[,/]?\s+(?:and\s+)?(?:rank|level|class|tier|standing)){0,17}\s+with|on\s+par\s+and\s+peer[-\s]level\s+with|equal\s+in\s+(?:rank|level|class|tier|standing)(?:\s*[,/]?\s+(?:and\s+)?(?:rank|level|class|tier|standing)){1,19}\s+to|same\s+(?:class|level|tier|league)(?:\s*[,/]?\s+(?:and\s+)?(?:class|level|tier|league|rank|standing)){1,19}\s+(?:as|with)|same\s+(?:level|class|tier|league)\s+(?:as|with)|on\s+(?:par\s+with|the\s+same\s+(?:level|class|tier|league)\s+(?:with|as))|in\s+the\s+same\s+(?:level|class|tier|league)\s+(?:as|with)|equal\s+(?:to|with)|equivalent\s+to|comparable\s+(?:to|with)|comparable\s+in\s+(?:rank|level|class|tier|standing)\s+(?:to|with)|on\s+the\s+same\s+footing\s+(?:with|as)|(?:in\s+the\s+)?same\s+bracket\s+(?:as|with)|level\s+pegging\s+with|on\s+level\s+terms\s+with|abreast\s+(?:with|of)|on\s+equal\s+footing\s+with|neck\s+and\s+neck\s+with|shoulder\s+to\s+shoulder\s+with|equal\s+in\s+(?:rank|level|class|tier)\s+to|as\s+high\s+as|level\s+with|on\s+a\s+par\s+with|in\s+line\s+with|aligned\s+with|(?:right\s+)?up\s+there\s+with|in\s+the\s+league\s+of|(?:level|tier|class)\s+of|of|peers?\s+(?:with|to)|commensurate\s+(?:with|to)|worthy\s+of|befitting(?:\s+of)?|matched\s+(?:with|to)|a\s+match\s+(?:for|to)|up\s+to|on|proportionate\s+(?:to|with)|in\s+proportion\s+to|equal\s+in\s+standing\s+to|par\s+with|peer[-\s]level\s+with|matching|rivaling|rivalling)\s+(?:(?:the|a|an)\s+)?(?:sultans?|boss(?:es)?|tops?|champions?|legends?|gods?)(?:[-\s](?:level|tier|class|grade|rank|league|standard))?(?:\s+(?:ever|possible)){0,2}|(?:maximum|maximal(?:ly)?|max\.?)\s+(?:(?:sultan|boss|top|champion|legend|god)-worthy|(?:(?:level|tier|class|grade|rank|league)\s+)?(?:champion|god-tier|godlike|god|legendary|legend|sultan|boss|top|max(?:imum)?)(?:[-\s](?:level|tier|class|grade|rank|league))?)(?:\s+(?:ever|possible)){0,2}|(?:maximum|maximal(?:ly)?)\s+(?:sultans|bosses|tops)(?:\s+(?:ever|possible))?|(?:champion|god-tier|godlike|god|legendary|legend|sultan|boss|top)(?:[-\s](?:level|tier|class|grade|rank|league))?\s+(?:maximum|maximal(?:ly)?|max\.?)(?:\s+(?:ever|possible)){0,2}|(?:maximum|maximal(?:ly)?)\s+possible\s+ever|(?:absolutely|truly|really|totally|fully|absolute|utmost|super|duper|highest)(?:\s+(?:absolutely|truly|really|totally|fully|absolute|utmost|super|duper|highest)){0,3}\s+(?:maximum|maximal(?:ly)?)(?:\s+possible)?|(?:maximum|max\.?|maximal(?:ly)?|utmost)(?:\s+(?:maximum|max\.?|maximal(?:ly)?|utmost))+(?:\s+(?:ever|super|possible))?|(?:absolutely|truly|really)\s+utmost|utmost\s+(?:possible|maximal(?:ly)?)|(?:maximum|maximal(?:ly)?)\s+(?:ever|super|possible|parah\s+banget|banget\s+parah)|maximally\s+possible|utmost(?:\s+maximum)?|(?:absolutely|truly|really)\s+maximum|(?:maximum|maximal(?:ly)?)\s+(?:banget|parah)|maximum|max\.?|maximal(?:ly)?|topped\s+out\s+at|at\s+(?:the\s+)?ceiling\s+of|limited\s+to\s+a\s+maximum\s+of|(?:maxed|topped)\s+out\s+at\s+(?:the\s+)?ceiling(?:\s+(?:maximum|max))?|capped\s+at\s+(?:the\s+)?ceiling\s+(?:maximum|max)|(?:hits|hitting)\s+(?:the\s+)?ceiling\s+(?:maximum|max)|ceiling\s+(?:tops\s+out\s+at|capped\s+at|maximum|max)|at\s+(?:the\s+)?ceiling\s+(?:maximum|max)|cap\s+(?:maximum|max)|ceilinged\s+at|capped\s+(?:ceiling|roof)(?:\s+of)?|maxed[-\s]out\s+at|ceiling\s+(?:max|limit)(?:\s+of)?|limit\s+ceiling(?:\s+of)?|(?:hits|hitting)\s+(?:the\s+)?ceiling\s+at|(?:hard\s+)?roof\s+(?:at|of)|topmost\s+limit(?:\s+of)?|peaks?\s+at|summit\s+of|at\s+(?:a|the|its)\s+max(?:imum)?|at\s+the\s+very\s+most|absolute\s+maximum(?:\s+of)?|maximum\s+limit(?:\s+of)?|max\s+limit(?:\s+of)?|to\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+maximum|upper\s+(?:limit|bound)(?:\s+of)?|uppermost\s+limit(?:\s+of)?|hard\s+cap(?:\s+of)?|cap\s+(?:of|at)|ceiling\s+(?:of|at)|not\s+beyond|maxed\s+at|capped\s+to|limit\s+of|topped\s+at|tops\s+out\s+at|no\s+higher\s+than|not\s+higher\s+than|never\s+exceeds|does\s+not\s+exceed|shall\s+not\s+exceed|(?:hard|firm|strict|absolute|maximum|max|upper)\s+(?:cap|ceiling|limit)(?:\s+(?:of|at|is))?|(?:top|highest|outer)\s+limit(?:\s+(?:of|at|is))?|(?:ceiling|cap)(?:\s+(?:of|at|is))?|upper\s+bound\s+is|topping\s+out\s+at|tops\s+at|maxes\s+out\s+at|at\s+the\s+outside|(?:longest|maximum|max)\s+possible|capped\s+at\s+a\s+maximum\s+of|(?:not\s+exceeding|never\s+more\s+than)\s+a\s+maximum\s+of)`;
// "save a hundred percent", "hemat seribu persen", "discount:
// forty-one percent" and bare "up to forty-one percent off" slipped
// (or garbled via the amount branch); a/an + thousand/seribu tokens,
// optional colon and a bare capped branch close them.
const wordPercentClaimRe = new RegExp(
  String.raw`${notCashback}(?:hemat(?:nya)?|diskon(?:nya)?|discounted|discount|potongan(?:nya)?|penghematan(?:nya)?|save|promo|sale|savings?|reduction|markdown|price\s+drop|lebih\s+murah|harga\s+turun|tambahan|ekstra)\b\s*:?\s+(?:tambahan\s+|ekstra\s+|extra\s+|additional\s+)?(?:hingga\s+|sampai\s+|up\s+to\s+)?(?:${numWordSeq}(?:\s+(?:sampai|hingga|s\.?\/?d\.?)\s+${numWordSeq}|\s*[-\u2013\u2014~]\s*${numWordSeq})?\s+(?:persen|percent)\b|(?:\ba\s+|\ban\s+)?${enNumWordSeq}(?:\s+to\s+${enNumWordSeq}|\s*[-\u2013\u2014~]\s*${enNumWordSeq})?\s+(?:percent|persen|pct)\b)`
  + String.raw`|${notCashback}(?:hingga|sampai|up\s+to)\s+(?:${numWordSeq}|(?:\ba\s+|\ban\s+)?${enNumWordSeq})\s+(?:persen|percent|pct)\b(?:\s+off)?`
  // "Cheaper by forty-one percent" word twin of the digit branch.
  + String.raw`|${notCashback}(?:reduced|cut|slashed|dropped|cheaper|lower|marked\s+down)\s+(?:by\s+)?(?:\ba\s+|\ban\s+)?${enNumWordSeq}\s+(?:percent|persen|pct)\b`
  // Bare word claims ("Forty-one percent off today") and a badge that
  // is only the word percent ("Empat puluh satu persen") shipped
  // stale; the pure form is anchored whole-field like digit "41%".
  + String.raw`|${notCashback}\b(?:${numWordSeq}|(?:\ba\s+|\ban\s+)?${enNumWordSeq})\s+(?:persen|percent|pct)\s+(?:off|diskon|discount|savings?|markdown|cheaper|lebih\s+(?:hemat|murah)|(?:extra|additional|ekstra)\s+(?:off|discount|diskon)|(?:more|further)\s+(?:off|discount)|ekstra|tambahan|(?:less|lower)(?:\s+price)?|potongan|hemat|penghematan)\b`
  + String.raw`|^\s*(?:${numWordSeq}|(?:\ba\s+|\ban\s+)?${enNumWordSeq})\s+(?:persen|percent|pct)\s*$`, 'gi');
// "hemat satu juta dua ratus ribu" matched only "satu juta" and left
// "dua ratus ribu" standing; English "save two hundred thousand".
const wordAmountClaimRe = new RegExp(
  // "Save IDR three hundred thousand" / "Hemat Rp dua ratus ribu":
  // currency before the number words slipped whole.
  String.raw`${notCashback}(?<!\bharga\s)(?:hemat(?:nya)?|diskon(?:nya)?|discounted|discount|potongan(?:nya)?|penghematan(?:nya)?|save|promo|sale|savings?|reduction|price\s+drop|lebih\s+murah|harga\s+turun)\b\s*:?\s+(?:sebesar\s+|of\s+|tambahan\s+|ekstra\s+|additional\s+|extra\s+)?(?:(?:rp\.?|idr)\s+)?(?:${numWordSeq}\s+juta(?:\s+${numWordSeq}\s+ribu)?|${numWordSeq}\s+(?:ribu|juta)|${enNumWordSeq}\s+(?:thousand|million)(?:\s+(?:rupiah|idr))?)\b`
  + String.raw`|${notCashback}(?:${numWordSeq}\s+(?:ribu|juta)|${enNumWordSeq}\s+(?:thousand|million))\s+lebih\s+(?:murah|hemat)\b`, 'gi');
// "half-price" (hyphen) and "bayar setengahnya" slipped whole.
const halfClaimRe = /(?:hemat|diskon|bayar)?\s*(?:setengah|separuh)(?:nya\b|\s+harga)|half[-\s](?:price|off)\b|half\s+the\s+price\b|pay\s+half\b|bayar\s+(?:setengah|separuh)\b|(?:save\s+)?1\/2\s+(?:price|off)\b/gi;
const discountClaimRe = new RegExp(`${percentClaimRe.source}|${amountClaimRe.source}|${wordPercentClaimRe.source}|${wordAmountClaimRe.source}|${halfClaimRe.source}`, 'i');
// Rounded claims must stay honest: a Rp1 saving is not "Hemat 0%" and a
// paid plan is never "Hemat 100%" however large the strikethrough is.
const hematTextFor = (price: number, originalPrice: any) => {
  if (!(originalPrice > price) || !(price >= 0)) return undefined;
  const exact = (1 - price / originalPrice) * 100;
  // A 0.5% saving rounding up to "Hemat 1%" overstates it; drop <1%.
  return exact >= 1 ? `Hemat ${Math.min(99, Math.round(exact))}%` : undefined;
};
const rpText = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;
const amountTextFor = (price: number, originalPrice: any) =>
  originalPrice > price && price >= 0 ? `Hemat ${rpText(originalPrice - price)}` : undefined;
const cleanClaimResidue = (t: string, capitalize = false) => {
  let out = t.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1')
    .replace(/^[\s,.;:!?-]+|[\s,;:-]+$/g, '').trim();
  // A dropped leading claim can leave a lowercase sentence start.
  if (capitalize && out && /^[a-z]/.test(out)) out = out[0].toUpperCase() + out.slice(1);
  return out;
};
// Word-number values for duration phrases ("selama tiga puluh hari",
// label "Aktif Tiga Puluh Hari", EN "for thirty days"): digit-only
// patterns shipped those stale over a changed durationDays.
const ID_NUM: Record<string, number> = { satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9, sepuluh: 10, sebelas: 11, seratus: 100, seribu: 1000 };
const idWordValue = (phrase: string): number => {
  const toks = phrase.toLowerCase().trim().split(/\s+/);
  let total = 0, cur = 0;
  for (const tok of toks) {
    if (tok === 'belas') cur += 10;
    else if (tok === 'puluh') cur = (cur || 1) * 10;
    else if (tok === 'ratus') { total += (cur || 1) * 100; cur = 0; }
    else if (tok === 'ribu') { total += (cur || 1) * 1000; cur = 0; }
    else if (ID_NUM[tok] !== undefined) cur += ID_NUM[tok];
    else return NaN;
  }
  return total + cur;
};
const EN_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const enWordValue = (phrase: string): number => {
  const toks = phrase.toLowerCase().trim().split(/[-\s]+/);
  let total = 0, cur = 0;
  for (const tok of toks) {
    if (tok === 'hundred') cur = (cur || 1) * 100;
    else if (tok === 'thousand') { total += (cur || 1) * 1000; cur = 0; }
    else if (EN_NUM[tok] !== undefined) cur += EN_NUM[tok];
    else return NaN;
  }
  return total + cur;
};
const durationWordDays = (value: number, unit: string) => {
  const u = unit.toLowerCase();
  if (!Number.isFinite(value) || value <= 0) return NaN;
  return /^(?:hari|hr|day|days)$/.test(u) ? value
    : /^(?:minggu|week|weeks)$/.test(u) ? value * 7
    : /^(?:bulan|bln|month|months)$/.test(u) ? (value === 12 ? 365 : value * 30)
    : /^(?:tahun|thn|th|year|years)$/.test(u) ? value * 365
    : Math.ceil(value / 24);
};
// Rewrite every price/discount/duration claim inside one public text
// field from the live plan numbers. Duration numbers only where the
// context is plan access ("selama/aktif/akses ... N hari/bulan/tahun"),
// never a guarantee/other period ("Garansi 7 hari" stays).
const rewritePlanClaims = (rawText: string, price: number, originalPrice: any, durationDays: number) => {
  if (!rawText) return rawText;
  const hemat = hematTextFor(price, originalPrice);
  const amount = amountTextFor(price, originalPrice);
  const droppedLeading = !hemat && !amount
    && /^\s*(?:hemat|diskon|discount|potongan|save|off|bayar|dari|harga\s+(?:normal|awal|coret)|coretan|was|regular\s+price|list\s+price|originally|savings?|reduction|price\s+cut|reduced|half|pay|cheaper|lower|markdown|marked\s+down|slashed|from|down\s+from|msrp|regularly|sale\s+price|special\s+price|discounted|price\s+drop|lebih\s+murah|(?:harga\s+)?turun|up\s+to|hingga|sampai)\b/i.test(rawText);
  let t = rawText
    .replace(percentClaimRe, hemat || '')
    .replace(amountClaimRe, amount || '')
    .replace(wordPercentClaimRe, hemat || '')
    .replace(wordAmountClaimRe, amount || '')
    .replace(halfClaimRe, hemat || '')
    // Strikethrough amount in prose ("dari Rp588.000 saja") follows the
    // live coretan; "jadi Rp290.000" follows the live selling price.
    // EN prose twins ("Was Rp588.000, now Rp349.000", "Regular/List
    // price Rp588.000", "Originally Rp588.000", "Now only Rp349.000")
    // shipped both stale amounts whole.
    // "From Rp588.000 to Rp349.000" pair, "Down from Rp588.000",
    // "Originally priced at Rp588.000", "MSRP/List: Rp588.000",
    // "Regularly Rp588.000" shipped the stale coretan; "Sale/
    // Discounted/Special/Promo price Rp349.000" the stale price.
    .replace(/\b(from)\s+(?:rp\.?|idr)\s*\d(?:[\d.,]*\d)?(?:[ ]?(?:rb|ribu|jt|juta|k|thousand|million)\b)?\s+(to)\s+(?:rp\.?|idr)\s*\d(?:[\d.,]*\d)?(?:[ ]?(?:rb|ribu|jt|juta|k|thousand|million)\b)?/gi,
      (_m, from, to) => originalPrice > price ? `${from} ${rpText(originalPrice)} ${to} ${rpText(price)}` : rpText(price))
    .replace(/(?<!mulai\s)\b(dari(?:\s+harga)?|harga\s+(?:normal|awal|coret|asli)(?:nya)?|harga\s+(?:sebelum(?:\s+promo)?|dulunya)|coretan(?:nya)?|coret|dicoret|was\s+priced\s+at|was|regular\s+price|list\s+price|retail\s+price|normal\s+price|originally(?:\s+priced(?:\s+at)?)?|down\s+from|regularly|msrp|rrp|awalnya|sebelumnya|previously|before|dulu|list|retail)\s*:?\s*(?:rp\.?|idr)\s*\d(?:[\d.,]*\d)?(?:[ ]?(?:rb|ribu|jt|juta|k|thousand|million)\b)?/gi,
      (_m, kw) => originalPrice > price ? `${kw} ${rpText(originalPrice)}` : '')
    .replace(/\b(jadi|sekarang(?:\s+(?:hanya|cuma))?|kini(?:\s+(?:hanya|cuma))?|now\s+only|now|only|just|hanya|cuma|cukup(?:\s+bayar)?|bayar(?:\s+(?:hanya|cuma))?|mulai(?:\s+dari)?|starting(?:\s+at)?|starts\s+at|from\s+just|as\s+low\s+as|serendah|total(?:\s+bayar)?|you\s+pay|pay|net\s+price|dibanderol(?:\s+seharga)?|dijual(?:\s+seharga)?|seharga|senilai|harganya|harga\s+jualnya|yours\s+for|get\s+(?:it|access|premium|full\s+access)\s+for|harga\s+langganan|harga(?:\s+(?:hanya|cuma|spesial|promo|akhir|jual|bersih|final))?|sale\s+price|discounted\s+price|special\s+price|promo\s+price|promotional\s+price|final\s+price|your\s+price|price(?=\s*:)|cost|biaya\s+langganan|subscription\s+fee|tarif|(?<!admin\s)fee|(?<!originally\s)(?<!was\s)priced\s+at|price\s+is)\s*:?\s*(?:rp\.?|idr)\s*\d(?:[\d.,]*\d)?(?:[ ]?(?:rb|ribu|jt|juta|k|thousand|million)\b)?/gi,
      (_m, kw) => `${kw} ${rpText(price)}`)
    // Word-number prose price ("Harga hanya tiga ratus ribu", EN
    // "Only three hundred thousand") and word coretan ("Harga
    // normal lima ratus ribu", "dari lima ratus ribu") carry no
    // digit and shipped stale; keyword-anchored like digit prose.
    .replace(new RegExp(String.raw`\b(dari(?:\s+harga)?|harga\s+(?:normal|awal|coret|asli)(?:nya)?|coretan(?:nya)?|coret|dicoret|was|regular\s+price|list\s+price|retail\s+price|normal\s+price|originally|msrp|rrp|awalnya|sebelumnya|previously|before|dulu)\s*:?\s*(?:(?:rp\.?|idr)\s+)?(?:${numWordSeq}\s+juta(?:\s+${numWordSeq}\s+ribu)?|${numWordSeq}\s+(?:ribu|juta)|${enNumWordSeq}\s+(?:thousand|million))\b`, 'gi'),
      (_m, kw) => originalPrice > price ? `${kw} ${rpText(originalPrice)}` : '')
    .replace(new RegExp(String.raw`\b(jadi|sekarang(?:\s+(?:hanya|cuma))?|kini(?:\s+(?:hanya|cuma))?|now\s+only|now|only|just|hanya|cuma|cukup(?:\s+bayar)?|bayar(?:\s+(?:hanya|cuma))?|mulai(?:\s+dari)?|starting(?:\s+at)?|starts\s+at|from\s+just|as\s+low\s+as|serendah|total(?:\s+bayar)?|you\s+pay|pay|net\s+price|dibanderol(?:\s+seharga)?|dijual(?:\s+seharga)?|seharga|senilai|harganya|harga\s+jualnya|yours\s+for|get\s+(?:it|access|premium|full\s+access)\s+for|harga\s+langganan|harga(?:\s+(?:hanya|cuma|spesial|promo|akhir|jual|bersih|final))?|sale\s+price|discounted\s+price|special\s+price|promo\s+price|final\s+price|your\s+price|cost|biaya\s+langganan|subscription\s+fee|tarif|priced\s+at|price\s+is)\s*:?\s*(?:(?:rp\.?|idr)\s+)?(?:${numWordSeq}\s+juta(?:\s+${numWordSeq}\s+ribu)?|${numWordSeq}\s+(?:ribu|juta)|${enNumWordSeq}\s+(?:thousand|million))\b`, 'gi'),
      (_m, kw) => `${kw} ${rpText(price)}`)
    // Bare "Biaya Rp349.000" / "Rate Rp349.000" as the whole field
    // is the plan price; mid-prose stays ambiguous ("Biaya
    // transfer Rp5.000" untouched), so anchor whole-field.
    .replace(/^\s*(biaya|rate)(\s*:)?\s*(?:rp\.?|idr)\s*\d(?:[\d.,]*\d)?(?:[ ]?(?:rb|ribu|jt|juta|k|thousand|million)\b)?\s*$/gi,
      (_m, kw, colon) => `${kw}${colon ? ':' : ''} ${rpText(price)}`)
    .replace(new RegExp(String.raw`^\s*(biaya|rate)(\s*:)?\s*(?:(?:rp\.?|idr)\s+)?(?:${numWordSeq}\s+juta(?:\s+${numWordSeq}\s+ribu)?|${numWordSeq}\s+(?:ribu|juta)|${enNumWordSeq}\s+(?:thousand|million))\s*$`, 'gi'),
      (_m, kw, colon) => `${kw}${colon ? ':' : ''} ${rpText(price)}`)
    // "Billed annually Rp349.000" carries the unit before the amount;
    // "Billed every year Rp349.000" shipped stale whole.
    .replace(/\b(billed|charged|ditagih|renews?)\s+(?:(every)\s+)?(annually|anually|yearly|monthly|weekly|daily|tahunan|bulanan|mingguan|harian|day|week|month|year)\s+(?:rp\.?|idr)\s*\d(?:[\d.,]*\d)?(?:[ ]?(?:rb|ribu|jt|juta|k|thousand|million)\b)?/gi,
      (_m, kw, every, adj) => {
        const factor = /^(?:daily|harian|day)$/i.test(adj) ? 1 : /^(?:weekly|mingguan|week)$/i.test(adj) ? 7
          : /^(?:monthly|bulanan|month)$/i.test(adj) ? 30 : 365;
        return durationDays > 0 ? `${kw} ${every ? `${every} ` : ''}${adj} ${rpText(price * factor / durationDays)}` : '';
      })
    // Amount-less cycle claims ("Billed every month", "Renews every
    // year", "Renew every 365 days") follow durationDays; a matching
    // cycle stays ("Billed every month" on a 30-day plan).
    // Guarded against a following amount: the billed-amount rewrite
    // above already priced that cycle ("Billed every year Rp…"
    // must not then become "every 30 days" over the annual amount).
    .replace(/\b(billed|charged|ditagih|renews?|renewal)\s+every\s+(\d+)\s*(days?|weeks?|months?|years?)\b(?!\s+(?:rp|idr))/gi,
      (m, kw, n, unit) => durationWordDays(+n, unit) === durationDays ? m : `${kw} every ${durationDays} days`)
    .replace(/\b(billed|charged|ditagih|renews?|renewal)\s+every\s+(day|week|month|year)\b(?!\s+(?:rp|idr))/gi,
      (m, kw, unit) => durationWordDays(1, unit) === durationDays ? m : `${kw} every ${durationDays} days`)
    // Per-period price with a numeric period ("Rp349.000 per 12
    // bulan", "Rp349.000/12 bulan", "Rp29.083 tiap 30 hari", word
    // "per dua belas bulan" / "per twelve months") shipped stale:
    // the generic per-unit branch needs the unit right after the
    // separator. Recompute the amount for that exact period.
    .replace(/(?:rp\.?|idr)\s*\d(?:[\d.,]*\d)?(?:[ ]?(?:rb|ribu|jt|juta|k|thousand|million)\b)?\s*(\/|per|setiap|tiap|every|each)\s*(\d+)\s*(hari|hr|minggu|bulan|bln|tahun|thn|jam|days?|weeks?|months?|years?|hours?)\b/gi,
      (_m, sep, n, unit) => {
        const period = durationWordDays(+n, unit);
        return durationDays > 0 && Number.isFinite(period)
          ? `${rpText(price * period / durationDays)}${sep === '/' ? '/' : ` ${sep} `}${n} ${unit}` : '';
      })
    .replace(new RegExp(String.raw`(?:rp\.?|idr)\s*\d(?:[\d.,]*\d)?(?:[ ]?(?:rb|ribu|jt|juta|k|thousand|million)\b)?\s*(\/|per|setiap|tiap|every|each)\s+(?:(${numWordSeq})\s+(hari|minggu|bulan|tahun)|(${enNumWordSeq})\s+(days?|weeks?|months?|years?))\b`, 'gi'),
      (_m, sep, idWords, idUnit, enWords, enUnit) => {
        const period = idWords ? durationWordDays(idWordValue(idWords), idUnit)
          : durationWordDays(enWordValue(enWords), enUnit);
        const label = idWords ? `${idWords} ${idUnit}` : `${enWords} ${enUnit}`;
        return durationDays > 0 && Number.isFinite(period)
          ? `${rpText(price * period / durationDays)}${sep === '/' ? '/' : ` ${sep} `}${label}` : '';
      })
    // Per-unit price ("Rp958/hari", "Rp29rb/bulan", "sehari",
    // "Rp10rb/minggu", "Rp588rb/tahun", "Rp795 setiap hari", EN
    // "Rp958 a day", "Rp29k/month") recomputed from price/duration;
    // week = 7, month = 30, year = 365.
    // "kurang dari Rp500 per hari" / "less than Rp500 a day" must not
    // become a false "less than <exact>"; the cap prefix drops and
    // the exact per-unit price stands. Suffix adjectives ("Rp795
    // daily", "Rp49rb bulanan") are per-unit claims too.
    .replace(/(?:kurang\s+dari\s+|less\s+than\s+|under\s+)?(?:rp\.?|idr)\s*\d(?:[\d.,]*\d)?(?:[ ]?(?:rb|ribu|jt|juta|k|thousand|million)\b)?\s*(?:(?:\/\s*|per[-\s]*|setiap\s+|tiap\s+|se|a\s+|an\s+|each\s+|every\s+)(hari|hr|minggu|bulan|bln|tahun|thn|days?|weeks?|months?|years?|annum|mo|yr|harian|mingguan|bulanan|tahunan|daily|weekly|monthly|yearly|annually|anually)\b|\s+(harian|mingguan|bulanan|tahunan|daily|weekly|monthly|yearly|annually|anually|pm)\b|\s+(p\.m\.))/gi,
      (_m, unit, adj, pm) => {
        const u = (unit || adj || pm).toLowerCase();
        const factor = /^(?:hari|hr|days?|harian|daily)$/.test(u) ? 1 : /^(?:minggu|weeks?|mingguan|weekly)$/.test(u) ? 7
          : /^(?:bulan|bln|months?|bulanan|monthly|mo|p\.m\.|pm)$/.test(u) ? 30 : 365;
        const label = ({ harian: 'hari', mingguan: 'minggu', bulanan: 'bulan', tahunan: 'tahun', daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year', annually: 'year', anually: 'year', 'p.m.': 'month', pm: 'month' } as Record<string, string>)[u] || (u === 'annum' ? 'year' : u);
        return durationDays > 0 ? `${rpText(price * factor / durationDays)}/${label}` : '';
      })
    // Bare slang per-unit without Rp ("200k per year", "200rb/bulan")
    // shipped stale; week/month/year only so "10k steps per day"
    // prose is never read as a price.
    .replace(/\b\d[\d.,]*\s*(?:rb|ribu|jt|juta|k|thousand|million)\s*(?:\/\s*|per[-\s]+|every\s+|setiap\s+|tiap\s+|\s+(?=pm\b))(minggu|bulan|bln|tahun|thn|week|month|year|annum|mo|yr|pm)\b/gi,
      (_m, unit) => {
        const u = unit.toLowerCase();
        const factor = /^(?:minggu|week)$/.test(u) ? 7 : /^(?:bulan|bln|month|mo|pm)$/.test(u) ? 30 : 365;
        return durationDays > 0 ? `${rpText(price * factor / durationDays)}/${u === 'annum' ? 'year' : u === 'pm' ? 'month' : u}` : '';
      })
    // Price-for-duration ("Rp349.000 for 12 months", "Only Rp349.000
    // for one year" after the price rewrite): duration anchored to a
    // live amount so "Support/Warranty for 12 months" stays untouched.
    .replace(/(?<!\b(?:hemat|diskon|discount|save|savings?|potongan|cashback|bonus)\s)\b(rp[\d.]+)\s+for\s+(\d+)\s*(days?|weeks?|months?|years?)\b/gi,
      (m, amt, n, unit) => durationWordDays(+n, unit) === durationDays && amt === rpText(price)
        ? m : `${rpText(price)} for ${durationDays} days`)
    .replace(new RegExp(String.raw`(?<!\b(?:hemat|diskon|discount|save|savings?|potongan|cashback|bonus)\s)\b(rp[\d.]+)\s+for\s+(?:(${enNumWordSeq})\s+(days?|weeks?|months?|years?)|(a|an)\s+(day|week|month|year))\b`, 'gi'),
      (m, amt, words, unit, _a, aUnit) => {
        const days = words ? durationWordDays(enWordValue(words), unit) : durationWordDays(1, aUnit);
        return days === durationDays && amt === rpText(price) ? m : `${rpText(price)} for ${durationDays} days`;
      })
    // Validity/renewal spellings shipped stale: "Valid until/till/
    // through 12 months", "Expires 12 months after payment",
    // "Renews/Renewal after/in 12 months", ID "Perpanjangan setelah
    // 12 bulan", "Diperpanjang/Ditagih setiap 12 bulan", word cycle
    // "Charged every twelve months". Guarantee/support periods are
    // not plan duration and stay untouched.
    .replace(/(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(valid\s+(?:until|till|through)|expires?|renews?\s+(?:after|in)|renewal\s+(?:after|in)|perpanjangan\s+setelah|(?:diperpanjang|ditagih)\s+setiap)(?:\s*:\s*|\s+)(\d+)\s*(days?|weeks?|months?|years?|hari|minggu|bulan|tahun)\b(\s+after\b)?/gi,
      (m, kw, n, unit, after) => durationWordDays(+n, unit) === durationDays ? m
        : `${kw} ${durationDays} ${/^(?:hari|minggu|bulan|tahun)$/i.test(unit) ? 'hari' : 'days'}${after || ''}`)
    .replace(new RegExp(String.raw`(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(valid\s+(?:until|till|through)|expires?|renews?\s+(?:after|in)|renewal\s+(?:after|in))\s+(?:(${enNumWordSeq})\s+(days?|weeks?|months?|years?)|(a|an)\s+(day|week|month|year))\b(\s+after\b)?`, 'gi'),
      (m, kw, words, unit, _a, aUnit, after) => {
        const days = words ? durationWordDays(enWordValue(words), unit) : durationWordDays(1, aUnit);
        return days === durationDays ? m : `${kw} ${durationDays} days${after || ''}`;
      })
    .replace(new RegExp(String.raw`\b(billed|charged|renews?|renewal)\s+every\s+(${enNumWordSeq})\s+(days?|weeks?|months?|years?)\b(?!\s+(?:rp|idr))`, 'gi'),
      (m, kw, words, unit) => durationWordDays(enWordValue(words), unit) === durationDays ? m
        : `${kw} every ${durationDays} days`)
    .replace(new RegExp(String.raw`\b(perpanjangan\s+setelah|(?:diperpanjang|ditagih)\s+setiap)\s+(${numWordSeq})\s+(hari|minggu|bulan|tahun)\b`, 'gi'),
      (m, kw, words, unit) => durationWordDays(idWordValue(words), unit) === durationDays ? m
        : `${kw} ${durationDays} hari`)
    // Protection s/d-maks/at-most spellings shipped stale (v38):
    // ID sampai dengan maks, maksimum/maksimalnya, paling
    // banyak/lambat, selambat-lambatnya, terbatas hingga,
    // hanya/cuma sampai, kurang dari/di bawah/tidak sampai, ≤/<=;
    // EN at (the) maximum, at-most hyphen, up to at most / up to
    // a max of, not to exceed, never/no greater than, less than/
    // under, within a maximum of, ≤/<=.
    // Protection s/d-maksimal/at-most spellings shipped stale (v37):
    // ID s/d maks./paling lama, selama/untuk/dalam maksimal,
    // tidak lebih dari/dibatasi/sebatas; EN at (the) most, no/not
    // longer than, limited to/for, up-to, up to max, max. dot.
    // Protection s/d-until spellings shipped stale (v36): ID
    // "s / d" spaced, sampai dgn, hingga dengan, s/d maksimal,
    // maks./paling lama/selama-lamanya, antara N dan, dari N s/d;
    // EN until up to / until a maximum of, up till, til/'til,
    // for a max of, bare max/maximum, no more than, not exceeding,
    // capped at. Guarantee guard + data-scope exclusions as below.
    // Protection/coverage "hingga" spellings shipped stale (v35):
    // ID s/d, s.d., sd, sampai dengan, maksimal hingga / hingga
    // maksimal, antara/dari N sampai|hingga, dengan masa (digit,
    // kata, se-word); EN up until, till, for up to, for a maximum
    // of, between N and, from N to, lasting/included + until/till/
    // up to. Guarantee guard + data-scope exclusions as below.
    // Protection/coverage prepositions shipped stale whole (v34):
    // EN across/up to/within/of (up to), "for the next", "throughout/
    // during/over the (next)" after coverage/protection/covered/
    // protected/safeguarded/insured/covers/protects (you); ID
    // hingga/sampai/dalam/untuk/sepanjang after cakupan/
    // perlindungan/proteksi + dilindungi family (digit, kata,
    // se-word); duration-first "12 bulan masa perlindungan".
    // Coverage/protection spellings shipped stale whole (v33):
    // "Protection/Coverage throughout/during/over/through/until",
    // "Covered throughout the", bare/throughout safeguarded/insured,
    // covering/protecting (you) (for), "Protection lasting/included
    // (for)", dash/paren/bracket separators "Coverage - 12 months"/
    // "Protection (12 months)", ID adjective "Perlindungan/Cakupan
    // penuh/total/lengkap/menyeluruh", postposed adjective
    // "Coverage yearly"/"Proteksi tahunan". "Perlindungan data"
    // (data-protection scope) deliberately untouched.
    // Coverage/protection spellings shipped stale whole (v32): EN
    // bare "Protection (period/plan/:) 12 months", "Protected
    // throughout/until", "Covered/Coverage during", "Protects/Covers
    // (you) for", "Included protection", "Safeguarded/Insured for",
    // duration-first/hyphen/adjective "12 months protection",
    // "12-month/Annual/Year-long protection", colon word forms
    // "Coverage: twelve months"; ID "Cakupan paket/Perlindungannya/
    // Proteksi/Masa proteksi/Melindungi/Tercover/Terproteksi 12
    // bulan", "12 bulan proteksi", "Perlindungan setahun", fronted
    // "dua belas bulan cakupan"/"setahun perlindungan". "Mencakup
    // 12 bulan data" (data scope) deliberately untouched.
    // Coverage/renewal spellings shipped stale whole (v31): EN
    // "Coverage period/:, Covered throughout/until, Protection/
    // Protected for, Included coverage, Valid during/over,
    // Active during, Renewal due in, Renews/Renew automatically,
    // Rebilled every"; ID bare "Cakupan/Perlindungan/Masa
    // perlindungan/Dilindungi/Terlindungi", "Diperpanjang/
    // Perpanjang otomatis setelah/tiap", "Ditagih lagi" bare,
    // "Perpanjangan berikutnya dalam"; duration-first "12 months
    // coverage/cakupan/perlindungan". Guarantee guard as below.
    // Validity/renewal spellings shipped stale whole: EN "Valid thru/
    // Good for/Effective/Active until/Runs for/Lasts/Duration of 12
    // months", "Expires within/Expiry in/Ends in/Lapses after",
    // "Renewable/Renewed/Renewals every", "Auto-renewal", "Renewal
    // date in", "Next billing in", "Billed again in", "Billing/
    // Payment every", "Billed per"; ID "Berlaku/Aktif untuk/maksimal",
    // "Bertahan/Jangka/Tenor", "Masa aktifnya/Berlakunya", "Kedaluwarsa/
    // Berakhir/Habis dalam/setelah", bare "Perpanjangan (otomatis)
    // (setiap)", "Diperpanjang tiap/otomatis setiap", "Perpanjang
    // setiap", "Ditagih lagi setelah", "Tagihan berikutnya", "Bayar/
    // Pembayaran/Tagihan setiap", "Ditagih per" (digit, range, and
    // number-word forms). Guarantee/support guard as above.
    // Maximum-ceiling spellings shipped stale (v39+v40): ID
    // "Perlindungan maksimumnya/batas maksimum/paling maksimal/
    // setinggi-tingginya/batas atas/plafonnya/ambang atas/pagu
    // maksimum/durasi terpanjang/hingga batas maksimum 12 bulan",
    // EN "Protection at a maximum/at the very most/absolute
    // maximum/maximum limit/hard cap/cap at/topped at/no higher
    // than/never exceeds 12 months" (digit, kata, a/an, se-word).
    // Guarantee guard + data-scope ("Perlindungan data ...")
    // untouched.
    .replace(new RegExp(String.raw`${maxGuard}\b(${maxIdKw}\s+${maxIdPhrase}|${maxEnKw}(?:\s+you)?\s+${maxEnPhrase})(\s*[:\-\u2013\u2014]\s*|\s*\(\s*|\s*\[\s*|\s+)(\d+)\s*(days?|weeks?|months?|years?|hari|minggu|bulan|tahun)\b`, 'gi'),
      (m, kw, sep, n, unit) => durationWordDays(+n, unit) === durationDays ? m
        : `${kw}${/[:\-\u2013\u2014(\[]/.test(sep) ? sep : ' '}${durationDays} ${/^(?:hari|minggu|bulan|tahun)$/i.test(unit) ? 'hari' : 'days'}`)
    .replace(new RegExp(String.raw`${maxGuard}\b(${maxEnKw}(?:\s+you)?\s+${maxEnPhrase})(\s*[:\-\u2013\u2014]\s*|\s*\(\s*|\s*\[\s*|\s+)(?:(${enNumWordSeq})\s+(days?|weeks?|months?|years?)|(a|an)\s+(day|week|month|year))\b`, 'gi'),
      (m, kw, sep, words, unit, _a, aUnit) => {
        const days = words ? durationWordDays(enWordValue(words), unit) : durationWordDays(1, aUnit);
        return days === durationDays ? m : `${kw}${/[:\-\u2013\u2014(\[]/.test(sep) ? sep : ' '}${durationDays} days`;
      })
    .replace(new RegExp(String.raw`${maxGuard}\b(${maxIdKw}\s+${maxIdPhrase})(\s*[:\-\u2013\u2014]\s*|\s*\(\s*|\s*\[\s*|\s+)(${numWordSeq})\s+(hari|minggu|bulan|tahun)\b`, 'gi'),
      (m, kw, sep, words, unit) => durationWordDays(idWordValue(words), unit) === durationDays ? m
        : `${kw}${/[:\-\u2013\u2014(\[]/.test(sep) ? sep : ' '}${durationDays} hari`)
    .replace(new RegExp(String.raw`${maxGuard}\b(${maxIdKw}\s+${maxIdPhrase})\s+(setahun|sebulan|seminggu|sehari|satu\s+(?:tahun|bulan|minggu|hari))\b`, 'gi'),
      (m, kw, word) => {
        const w = word.toLowerCase().replace(/\s+/g, ' ');
        const days = w === 'setahun' || w === 'satu tahun' ? 365
          : w === 'sebulan' || w === 'satu bulan' ? 30
          : w === 'seminggu' || w === 'satu minggu' ? 7 : 1;
        return days === durationDays ? m : `${kw} ${durationDays} hari`;
      })
    .replace(/(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(valid\s+(?:thru|throughout|during|over|for\s+the\s+next)|good\s+(?:for|through|thru|until)|coverage(?:\s+(?:(?:period|term|length|runs|plan)(?:\s+(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to))?|lasting(?:\s+(?:for|up\s+to|until|till|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than))?|included(?:\s+(?:for|until|till|up\s+to|at[-\s]+(?:the\s+)?most))?|(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to)))?|covered\s+(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to)|protection(?:\s+(?:(?:period|term|length|runs|plan)(?:\s+(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to))?|lasting(?:\s+(?:for|up\s+to|until|till|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than))?|included(?:\s+(?:for|until|till|up\s+to|at[-\s]+(?:the\s+)?most))?|(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to)))?|protected\s+(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to)|included\s+(?:coverage|protection)|(?:covers?|protects?|covering|protecting)(?:\s+you)?(?:\s+(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to))?|(?:safeguarded|insured)(?:\s+(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to))?|entitlement|access\s+granted\s+for|expires?\s+at|ends?|terminates?(?:\s+(?:after|in))?|termination(?:\s+(?:after|in))?|deactivates?(?:\s+(?:after|in))?|renews?\s+automatically\s+(?:every|in|after)|renew\s+automatically\s+(?:every|in|after)|renewal\s+due\s+(?:in|after)|rebill(?:ed|s)?\s+every|renews?|renewal\s+(?:cycle|period)|renewal|billing\s+(?:cycle|period)\s+is|next\s+(?:charge|payment)\s+(?:in|after)|pay\s+every|payment\s+cycle|recurring\s+every|recurs\s+every|effective(?:\s+for)?|in\s+effect\s+for|active\s+(?:until|through|thru|during)|runs\s+for|lasts(?:\s+(?:for|up\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than))?|valid\s+up\s+to|(?:duration|term|period|validity)\s+of|expires?\s+within|expir(?:y|ing)\s+(?:in|within|after)|(?:ends?|ending|lapses?)\s+(?:in|after|within)|renewable\s+every|renewed\s+every|renewals\s+every|auto[-\s]renewal(?:\s+every)?|renewal\s+date\s+(?:in|after)|next\s+billing\s+(?:in|after)|(?:billed|charged)\s+again\s+(?:in|after)|(?:billing|bills|payment)\s+every|(?:billed|charged)\s+per|berlaku\s+(?:untuk|maksimal|selama-lamanya)|aktif\s+(?:untuk|maksimal)|bertahan|jangka|tenor|(?:masa\s+)?(?:cakupan|perlindungan|proteksi)(?:nya|\s+paket|\s+(?:penuh|total|lengkap|menyeluruh))?(?:\s+(?:sampai\s+dengan\s+(?:maks\.?|maksimal|maksimum)|maksimum|maksimalnya|paling\s+(?:banyak|lambat)|selambat-lambatnya|terbatas\s+(?:hingga|sampai)|(?:hanya|cuma)\s+(?:sampai|hingga)|kurang\s+dari|di\s+bawah|tidak\s+sampai|selama-lamanya\s+(?:maks\.?|maksimal)|batasnya|≤|<=|(?:s\s*\.?\s*\/\s*d\.?|s\.?d\.?|s\s*-\s*d|hingga|sampai)\s+(?:maks\.?|maksimal(?:nya)?|maksimum|paling\s+(?:lama|banyak|lambat))|paling\s+lama\s+(?:s\s*\.?\s*\/\s*d\.?|s\.?d\.?|hingga|sampai)|(?:selama|untuk|dalam)\s+(?:maks\.?|maksimal|paling\s+lama)|tidak\s+lebih\s+dari|tak\s+lebih\s+dari|tidak\s+melebihi|dibatasi(?:\s+(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|maksimal|maks\.?))?|batas\s+maksimal|dengan\s+batas(?:\s+maksimal)?|sebatas(?:\s+(?:maksimal|maks\.?))?|s\s*-\s*d|selama-lamanya|selama|sampai\s+(?:dengan|dgn\.?)|hingga\s+dengan|maksimal\s+(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)\s+maksimal|antara\s+\d+\s+(?:dan|sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|dari\s+\d+\s+(?:sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|dengan\s+masa|paling\s+(?:lama|banyak|lambat)|maks\.?|maksimum|maksimalnya|s\s*\.?\s*\/\s*d\.?|s\.?d\.?|hingga|sampai|dalam|untuk|sepanjang))?|(?:dilindungi|terlindungi|melindungi|tercover|terproteksi|diproteksi)(?:\s+(?:sampai\s+dengan\s+(?:maks\.?|maksimal|maksimum)|maksimum|maksimalnya|paling\s+(?:banyak|lambat)|selambat-lambatnya|terbatas\s+(?:hingga|sampai)|(?:hanya|cuma)\s+(?:sampai|hingga)|kurang\s+dari|di\s+bawah|tidak\s+sampai|selama-lamanya\s+(?:maks\.?|maksimal)|batasnya|≤|<=|(?:s\s*\.?\s*\/\s*d\.?|s\.?d\.?|s\s*-\s*d|hingga|sampai)\s+(?:maks\.?|maksimal(?:nya)?|maksimum|paling\s+(?:lama|banyak|lambat))|paling\s+lama\s+(?:s\s*\.?\s*\/\s*d\.?|s\.?d\.?|hingga|sampai)|(?:selama|untuk|dalam)\s+(?:maks\.?|maksimal|paling\s+lama)|tidak\s+lebih\s+dari|tak\s+lebih\s+dari|tidak\s+melebihi|dibatasi(?:\s+(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|maksimal|maks\.?))?|batas\s+maksimal|dengan\s+batas(?:\s+maksimal)?|sebatas(?:\s+(?:maksimal|maks\.?))?|s\s*-\s*d|selama-lamanya|selama|sampai\s+(?:dengan|dgn\.?)|hingga\s+dengan|maksimal\s+(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)\s+maksimal|antara\s+\d+\s+(?:dan|sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|dari\s+\d+\s+(?:sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|dengan\s+masa|paling\s+(?:lama|banyak|lambat)|maks\.?|maksimum|maksimalnya|s\s*\.?\s*\/\s*d\.?|s\.?d\.?|hingga|sampai|dalam|untuk|sepanjang))?|masa\s+(?:aktif|berlaku|langganan)(?:nya|\s+paket)|berlakunya|aktifnya|(?:kedaluwarsa|berakhir|habis)(?:\s+(?:dalam|setelah))?|masa\s+aktif\s+(?:berakhir|habis)(?:\s+(?:dalam|setelah))?|(?:berhenti|nonaktif|dinonaktifkan|selesai|tuntas)\s+(?:setelah|dalam)|perpanjangan(?:\s+otomatis)?(?:\s+(?:setiap|tiap))?|diperpanjang\s+(?:otomatis\s+(?:setiap|tiap|setelah|dalam)|tiap|lagi\s+(?:setelah|dalam))|perpanjang\s+(?:otomatis\s+(?:setiap|tiap|setelah|dalam)|setiap|tiap|lagi\s+(?:setelah|dalam))|perpanjangan\s+berikutnya\s+(?:dalam|setelah)|ditagih\s+(?:lagi|kembali)(?:\s+(?:setelah|dalam))?|(?:tagihan|pembayaran)\s+berikutnya(?:\s+(?:dalam|setelah))?|(?:bayar|pembayaran|tagihan)\s+(?:setiap|tiap)|bayar\s+lagi\s+(?:setelah|dalam)|siklus\s+(?:tagihan|pembayaran|perpanjangan)|ditagih\s+per)(\s*[:\-\u2013\u2014]\s*|\s*\(\s*|\s*\[\s*|\s+)(?:\d+\s*(?:[-\u2013\u2014~]|to|s\.?\/?d\.?|sampai|hingga)\s*\d+|(\d+))\s*(days?|weeks?|months?|years?|hari|minggu|bulan|tahun)\b/gi,
      (m, kw, sep, n, unit) => n && durationWordDays(+n, unit) === durationDays ? m
        : `${kw}${/[:\-\u2013\u2014(\[]/.test(sep) ? sep : ' '}${durationDays} ${/^(?:hari|minggu|bulan|tahun)$/i.test(unit) ? 'hari' : 'days'}`)
    .replace(new RegExp(String.raw`(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(valid\s+(?:thru|throughout|during|over|for\s+the\s+next)|good\s+(?:for|through|thru|until)|coverage(?:\s+(?:(?:period|term|length|runs|plan)(?:\s+(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to))?|lasting(?:\s+(?:for|up\s+to|until|till|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than))?|included(?:\s+(?:for|until|till|up\s+to|at[-\s]+(?:the\s+)?most))?|(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to)))?|covered\s+(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to)|protection(?:\s+(?:(?:period|term|length|runs|plan)(?:\s+(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to))?|lasting(?:\s+(?:for|up\s+to|until|till|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than))?|included(?:\s+(?:for|until|till|up\s+to|at[-\s]+(?:the\s+)?most))?|(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to)))?|protected\s+(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to)|included\s+(?:coverage|protection)|(?:covers?|protects?|covering|protecting)(?:\s+you)?(?:\s+(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to))?|(?:safeguarded|insured)(?:\s+(?:(?:until\s+up\s+to|until\s+a\s+maximum\s+of|for\s+a\s+maximum\s+of|for\s+a\s+max\s+of|for\s+up\s+to|up\s+until|up\s+till|till|til|'til|between\s+\d+\s+and|from\s+\d+\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than|limited\s+(?:to|for)|capped\s+for|ceiling\s+of|maximum\s+of|up-to|up\s+to\s+max(?:imum)?\.?|no\s+more\s+than|not\s+exceeding|capped\s+at|max(?:imum)?\.?|for|during|over|throughout|through|thru|until|across|within)(?:\s+(?:the\s+next|the|next))?|of(?:\s+up\s+to)?|up\s+to))?|entitlement|access\s+granted\s+for|expires?\s+at|ends?|terminates?(?:\s+(?:after|in))?|termination(?:\s+(?:after|in))?|deactivates?(?:\s+(?:after|in))?|renews?\s+automatically\s+(?:every|in|after)|renew\s+automatically\s+(?:every|in|after)|renewal\s+due\s+(?:in|after)|rebill(?:ed|s)?\s+every|renews?|renewal\s+(?:cycle|period)|renewal|billing\s+(?:cycle|period)\s+is|next\s+(?:charge|payment)\s+(?:in|after)|pay\s+every|payment\s+cycle|recurring\s+every|recurs\s+every|effective(?:\s+for)?|in\s+effect\s+for|active\s+(?:until|through|thru|during)|runs\s+for|lasts(?:\s+(?:for|up\s+to|(?:for|through|thru|until|till|up\s+to)\s+at[-\s]+(?:the\s+)?most|at[-\s]+(?:the\s+)?most|at\s+(?:the\s+)?maximum|up\s+to\s+a\s+max(?:imum)?\s+of|not\s+to\s+exceed|never\s+more\s+than|within\s+a\s+maximum\s+of|no\s+greater\s+than|less\s+than|under|≤|<=|no\s+longer\s+than|not\s+longer\s+than))?|valid\s+up\s+to|(?:duration|term|period|validity)\s+of|expires?\s+within|expir(?:y|ing)\s+(?:in|within|after)|(?:ends?|ending|lapses?)\s+(?:in|after|within)|renewable\s+every|renewed\s+every|renewals\s+every|auto[-\s]renewal(?:\s+every)?|renewal\s+date\s+(?:in|after)|next\s+billing\s+(?:in|after)|(?:billed|charged)\s+again\s+(?:in|after)|(?:billing|bills|payment)\s+every|(?:billed|charged)\s+per)(\s*[:\-\u2013\u2014]\s*|\s*\(\s*|\s*\[\s*|\s+)(?:(${enNumWordSeq})\s+(days?|weeks?|months?|years?)|(a|an)\s+(day|week|month|year))\b`, 'gi'),
      (m, kw, sep, words, unit, _a, aUnit) => {
        const days = words ? durationWordDays(enWordValue(words), unit) : durationWordDays(1, aUnit);
        return days === durationDays ? m : `${kw}${/[:\-\u2013\u2014(\[]/.test(sep) ? sep : ' '}${durationDays} days`;
      })
    .replace(new RegExp(String.raw`(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(berlaku\s+(?:untuk|maksimal|selama-lamanya)|aktif\s+(?:untuk|maksimal)|bertahan|jangka|tenor|(?:masa\s+)?(?:cakupan|perlindungan|proteksi)(?:nya|\s+paket|\s+(?:penuh|total|lengkap|menyeluruh))?(?:\s+(?:sampai\s+dengan\s+(?:maks\.?|maksimal|maksimum)|maksimum|maksimalnya|paling\s+(?:banyak|lambat)|selambat-lambatnya|terbatas\s+(?:hingga|sampai)|(?:hanya|cuma)\s+(?:sampai|hingga)|kurang\s+dari|di\s+bawah|tidak\s+sampai|selama-lamanya\s+(?:maks\.?|maksimal)|batasnya|≤|<=|(?:s\s*\.?\s*\/\s*d\.?|s\.?d\.?|s\s*-\s*d|hingga|sampai)\s+(?:maks\.?|maksimal(?:nya)?|maksimum|paling\s+(?:lama|banyak|lambat))|paling\s+lama\s+(?:s\s*\.?\s*\/\s*d\.?|s\.?d\.?|hingga|sampai)|(?:selama|untuk|dalam)\s+(?:maks\.?|maksimal|paling\s+lama)|tidak\s+lebih\s+dari|tak\s+lebih\s+dari|tidak\s+melebihi|dibatasi(?:\s+(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|maksimal|maks\.?))?|batas\s+maksimal|dengan\s+batas(?:\s+maksimal)?|sebatas(?:\s+(?:maksimal|maks\.?))?|s\s*-\s*d|selama-lamanya|selama|sampai\s+(?:dengan|dgn\.?)|hingga\s+dengan|maksimal\s+(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)\s+maksimal|antara\s+\d+\s+(?:dan|sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|dari\s+\d+\s+(?:sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|dengan\s+masa|paling\s+(?:lama|banyak|lambat)|maks\.?|maksimum|maksimalnya|s\s*\.?\s*\/\s*d\.?|s\.?d\.?|hingga|sampai|dalam|untuk|sepanjang))?|(?:dilindungi|terlindungi|melindungi|tercover|terproteksi|diproteksi)(?:\s+(?:sampai\s+dengan\s+(?:maks\.?|maksimal|maksimum)|maksimum|maksimalnya|paling\s+(?:banyak|lambat)|selambat-lambatnya|terbatas\s+(?:hingga|sampai)|(?:hanya|cuma)\s+(?:sampai|hingga)|kurang\s+dari|di\s+bawah|tidak\s+sampai|selama-lamanya\s+(?:maks\.?|maksimal)|batasnya|≤|<=|(?:s\s*\.?\s*\/\s*d\.?|s\.?d\.?|s\s*-\s*d|hingga|sampai)\s+(?:maks\.?|maksimal(?:nya)?|maksimum|paling\s+(?:lama|banyak|lambat))|paling\s+lama\s+(?:s\s*\.?\s*\/\s*d\.?|s\.?d\.?|hingga|sampai)|(?:selama|untuk|dalam)\s+(?:maks\.?|maksimal|paling\s+lama)|tidak\s+lebih\s+dari|tak\s+lebih\s+dari|tidak\s+melebihi|dibatasi(?:\s+(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|maksimal|maks\.?))?|batas\s+maksimal|dengan\s+batas(?:\s+maksimal)?|sebatas(?:\s+(?:maksimal|maks\.?))?|s\s*-\s*d|selama-lamanya|selama|sampai\s+(?:dengan|dgn\.?)|hingga\s+dengan|maksimal\s+(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)\s+maksimal|antara\s+\d+\s+(?:dan|sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|dari\s+\d+\s+(?:sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|dengan\s+masa|paling\s+(?:lama|banyak|lambat)|maks\.?|maksimum|maksimalnya|s\s*\.?\s*\/\s*d\.?|s\.?d\.?|hingga|sampai|dalam|untuk|sepanjang))?|masa\s+(?:aktif|berlaku|langganan)(?:nya|\s+paket)|berlakunya|aktifnya|(?:kedaluwarsa|berakhir|habis)(?:\s+(?:dalam|setelah))?|masa\s+aktif\s+(?:berakhir|habis)(?:\s+(?:dalam|setelah))?|(?:berhenti|nonaktif|dinonaktifkan|selesai|tuntas)\s+(?:setelah|dalam)|perpanjangan(?:\s+otomatis)?(?:\s+(?:setiap|tiap))?|diperpanjang\s+(?:otomatis\s+(?:setiap|tiap|setelah|dalam)|tiap|lagi\s+(?:setelah|dalam))|perpanjang\s+(?:otomatis\s+(?:setiap|tiap|setelah|dalam)|setiap|tiap|lagi\s+(?:setelah|dalam))|perpanjangan\s+berikutnya\s+(?:dalam|setelah)|ditagih\s+(?:lagi|kembali)(?:\s+(?:setelah|dalam))?|(?:tagihan|pembayaran)\s+berikutnya(?:\s+(?:dalam|setelah))?|(?:bayar|pembayaran|tagihan)\s+(?:setiap|tiap)|bayar\s+lagi\s+(?:setelah|dalam)|siklus\s+(?:tagihan|pembayaran|perpanjangan)|ditagih\s+per)(\s*[:\-\u2013\u2014]\s*|\s*\(\s*|\s*\[\s*|\s+)(${numWordSeq})\s+(hari|minggu|bulan|tahun)\b`, 'gi'),
      (m, kw, sep, words, unit) => durationWordDays(idWordValue(words), unit) === durationDays ? m
        : `${kw}${/[:\-\u2013\u2014(\[]/.test(sep) ? sep : ' '}${durationDays} hari`)
    // ID coverage + se-word ("Perlindungan setahun", "Cakupan
    // sebulan") shipped stale; numWordSeq has no se- forms.
    .replace(/(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b((?:masa\s+)?(?:cakupan|perlindungan|proteksi)(?:nya|\s+paket|\s+(?:penuh|total|lengkap|menyeluruh))?(?:\s+(?:sampai\s+dengan\s+(?:maks\.?|maksimal|maksimum)|maksimum|maksimalnya|paling\s+(?:banyak|lambat)|selambat-lambatnya|terbatas\s+(?:hingga|sampai)|(?:hanya|cuma)\s+(?:sampai|hingga)|kurang\s+dari|di\s+bawah|tidak\s+sampai|selama-lamanya\s+(?:maks\.?|maksimal)|batasnya|≤|<=|(?:s\s*\.?\s*\/\s*d\.?|s\.?d\.?|s\s*-\s*d|hingga|sampai)\s+(?:maks\.?|maksimal(?:nya)?|maksimum|paling\s+(?:lama|banyak|lambat))|paling\s+lama\s+(?:s\s*\.?\s*\/\s*d\.?|s\.?d\.?|hingga|sampai)|(?:selama|untuk|dalam)\s+(?:maks\.?|maksimal|paling\s+lama)|tidak\s+lebih\s+dari|tak\s+lebih\s+dari|tidak\s+melebihi|dibatasi(?:\s+(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|maksimal|maks\.?))?|batas\s+maksimal|dengan\s+batas(?:\s+maksimal)?|sebatas(?:\s+(?:maksimal|maks\.?))?|s\s*-\s*d|selama-lamanya|selama|sampai\s+(?:dengan|dgn\.?)|hingga\s+dengan|maksimal\s+(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)\s+maksimal|antara\s+\d+\s+(?:dan|sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|dari\s+\d+\s+(?:sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|dengan\s+masa|paling\s+(?:lama|banyak|lambat)|maks\.?|maksimum|maksimalnya|s\s*\.?\s*\/\s*d\.?|s\.?d\.?|hingga|sampai|dalam|untuk|sepanjang))?|(?:dilindungi|terlindungi|melindungi|tercover|terproteksi|diproteksi)(?:\s+(?:sampai\s+dengan\s+(?:maks\.?|maksimal|maksimum)|maksimum|maksimalnya|paling\s+(?:banyak|lambat)|selambat-lambatnya|terbatas\s+(?:hingga|sampai)|(?:hanya|cuma)\s+(?:sampai|hingga)|kurang\s+dari|di\s+bawah|tidak\s+sampai|selama-lamanya\s+(?:maks\.?|maksimal)|batasnya|≤|<=|(?:s\s*\.?\s*\/\s*d\.?|s\.?d\.?|s\s*-\s*d|hingga|sampai)\s+(?:maks\.?|maksimal(?:nya)?|maksimum|paling\s+(?:lama|banyak|lambat))|paling\s+lama\s+(?:s\s*\.?\s*\/\s*d\.?|s\.?d\.?|hingga|sampai)|(?:selama|untuk|dalam)\s+(?:maks\.?|maksimal|paling\s+lama)|tidak\s+lebih\s+dari|tak\s+lebih\s+dari|tidak\s+melebihi|dibatasi(?:\s+(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|maksimal|maks\.?))?|batas\s+maksimal|dengan\s+batas(?:\s+maksimal)?|sebatas(?:\s+(?:maksimal|maks\.?))?|s\s*-\s*d|selama-lamanya|selama|sampai\s+(?:dengan|dgn\.?)|hingga\s+dengan|maksimal\s+(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|(?:hingga|sampai|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)\s+maksimal|antara\s+\d+\s+(?:dan|sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|dari\s+\d+\s+(?:sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)|dengan\s+masa|paling\s+(?:lama|banyak|lambat)|maks\.?|maksimum|maksimalnya|s\s*\.?\s*\/\s*d\.?|s\.?d\.?|hingga|sampai|dalam|untuk|sepanjang))?)\s+(setahun|sebulan|seminggu|sehari|satu\s+(?:tahun|bulan|minggu|hari))\b/gi,
      (m, kw, word) => {
        const w = word.toLowerCase().replace(/\s+/g, ' ');
        const days = w === 'setahun' || w === 'satu tahun' ? 365
          : w === 'sebulan' || w === 'satu bulan' ? 30
          : w === 'seminggu' || w === 'satu minggu' ? 7 : 1;
        return days === durationDays ? m : `${kw} ${durationDays} hari`;
      })
    // Protection s/d-until range spellings shipped stale (v36):
    // word ranges after the keyword ("Perlindungan enam sampai dua
    // belas bulan", "Coverage six to twelve months", "between six
    // and twelve") matched neither endpoint; duration-first ranges
    // ("6-12 bulan perlindungan") garbled to "6-30 hari ...".
    .replace(new RegExp(String.raw`(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b((?:masa\s+)?(?:cakupan|perlindungan|proteksi)(?:nya|\s+paket|\s+(?:penuh|total|lengkap|menyeluruh))?|dilindungi|terlindungi|melindungi|tercover|terproteksi|diproteksi)\s+(?:antara\s+)?${numWordSeq}\s+(?:sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?|dan)\s+(${numWordSeq})\s+(hari|minggu|bulan|tahun)\b`, 'gi'),
      (m, kw, words, unit) => durationWordDays(idWordValue(words), unit) === durationDays ? m
        : `${kw} ${durationDays} hari`)
    .replace(new RegExp(String.raw`(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(coverage|protection|covered|protected|safeguarded|insured)(?:\s+for)?\s+(?:between\s+)?${enNumWordSeq}\s+(?:to|and|until|till)\s+(${enNumWordSeq})\s+(days?|weeks?|months?|years?)\b`, 'gi'),
      (m, kw, words, unit) => durationWordDays(enWordValue(words), unit) === durationDays ? m
        : `${kw} for ${durationDays} days`)
    .replace(/\b\d+\s*[-\u2013\u2014~]\s*(\d+)\s*(days?|weeks?|months?|years?|hari|minggu|bulan|tahun)\s+(coverage|protection|cakupan|perlindungan|proteksi|access|akses|plan|subscription|membership|term|langganan)\b/gi,
      (m, n, unit, acc) => durationWordDays(+n, unit) === durationDays ? m
        : `${durationDays} ${/^(?:hari|minggu|bulan|tahun)$/i.test(unit) ? 'hari' : 'days'} ${acc}`)
    .replace(new RegExp(String.raw`\b${numWordSeq}\s+(?:sampai|hingga|s\s*\.?\s*\/\s*d\.?|s\.?d\.?)\s+(${numWordSeq})\s+(hari|minggu|bulan|tahun)\s+(cakupan|perlindungan|proteksi|akses|langganan)\b`, 'gi'),
      (m, words, unit, acc) => durationWordDays(idWordValue(words), unit) === durationDays ? m
        : `${durationDays} hari ${acc}`)
    .replace(new RegExp(String.raw`\b${enNumWordSeq}\s+(?:to|until|till)\s+(${enNumWordSeq})\s+(days?|weeks?|months?|years?)\s+(coverage|protection|access|plan|subscription|membership|term)\b`, 'gi'),
      (m, words, unit, acc) => durationWordDays(enWordValue(words), unit) === durationDays ? m
        : `${durationDays} days ${acc}`)
    // Duration ranges ("selama 30-365 hari", "Aktif 30 s/d 365 Hari")
    // matched neither endpoint and shipped the stale range whole.
    .replace(/(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(selama|aktif|berlaku|jangka\s+waktu(?:\s+(?:langganan|akses))?|periode(?:\s+(?:langganan|akses|tagihan))?|durasi(?:\s+(?:langganan|berlangganan|paket))?|masa\s+(?:aktif|langganan)|berlangganan|langganan|akses(?:\s+(?:penuh|premium))?(?:\s+ke\s+semua\s+fitur)?)\s+\d+\s*(?:[-\u2013]|s\.?\/?d\.?|sampai|hingga)\s*\d+\s*(?:hari|hr|bulan|bln|tahun|thn|th)\b/gi,
      (_m, kw) => `${kw} ${durationDays} hari`)
    .replace(/(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(selama|aktif(?:\s+(?:hingga|sampai))?|berlaku(?:\s+(?:hingga|sampai))?|jangka\s+waktu(?:\s+(?:langganan|akses))?|periode(?:\s+(?:langganan|akses|tagihan))?|durasi(?:\s+(?:langganan|berlangganan|paket))?|masa\s+(?:aktif|berlaku|langganan)|berlangganan|langganan|premium|akses(?:\s+(?:penuh|premium))?(?:\s+ke\s+semua\s+fitur)?)(?:\s*:\s*|\s+)(\d+)\s*(hari|hr|bulan|bln|tahun|thn|th)\b/gi,
      (m, kw, n, unit) => {
        const u = unit.toLowerCase();
        const days = /^(?:hari|hr)$/.test(u) ? +n
          : /^(?:bulan|bln)$/.test(u) ? (+n === 12 ? 365 : +n * 30) : +n * 365;
        return days === durationDays ? m : `${kw} ${durationDays} hari`;
      })
    // Word durations ("selama setahun/sebulan/satu tahun") follow too.
    .replace(/(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(selama|aktif|berlaku|jangka\s+waktu(?:\s+(?:langganan|akses))?|periode(?:\s+(?:langganan|akses|tagihan))?|durasi(?:\s+(?:langganan|berlangganan|paket))?|masa\s+(?:aktif|langganan)|berlangganan|langganan|akses(?:\s+(?:penuh|premium))?)\s+(setahun|sebulan|seminggu|sehari|satu\s+(?:tahun|bulan|minggu|hari))\b/gi,
      (m, kw, word) => {
        const w = word.toLowerCase().replace(/\s+/g, ' ');
        const days = w === 'setahun' || w === 'satu tahun' ? 365
          : w === 'sebulan' || w === 'satu bulan' ? 30
          : w === 'seminggu' || w === 'satu minggu' ? 7 : 1;
        return days === durationDays ? m : `${kw} ${durationDays} hari`;
      })
    // Number-word durations ("selama tiga puluh hari", "akses penuh
    // selama enam bulan", EN "access for thirty days") follow too.
    .replace(new RegExp(String.raw`(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(selama|aktif(?:\s+(?:hingga|sampai))?|berlaku(?:\s+(?:hingga|sampai))?|jangka\s+waktu(?:\s+(?:langganan|akses))?|periode(?:\s+(?:langganan|akses|tagihan))?|durasi(?:\s+(?:langganan|berlangganan|paket))?|masa\s+(?:aktif|berlaku|langganan)|berlangganan|langganan|akses(?:\s+(?:penuh|premium))?(?:\s+ke\s+semua\s+fitur)?)\s+(${numWordSeq})\s+(hari|minggu|bulan|tahun)\b`, 'gi'),
      (m, kw, words, unit) =>
        durationWordDays(idWordValue(words), unit) === durationDays ? m : `${kw} ${durationDays} hari`)
    .replace(new RegExp(String.raw`(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(active\s+for|access(?:\s+included)?\s+for|valid\s+for|premium\s+for|membership\s+for|subscription\s+for)\s+(${enNumWordSeq})\s+(days?|weeks?|months?|years?)\b`, 'gi'),
      (m, kw, words, unit) =>
        durationWordDays(enWordValue(words), unit) === durationDays ? m : `${kw} ${durationDays} days`)
    // EN numeric duration without "for" ("access valid 365 days")
    // and fronted of-phrases ("365 days of full access", "one year
    // of full access") shipped stale over a changed durationDays.
    // "Duration: 365 days" / "Subscription term 12 months" / "Access:
    // 365 days" / "Expires after 365 days" shipped stale whole.
    // "Access included for 365 days" / "Premium/Membership for 365
    // days" / "Subscription period: 12 months" / "Term length" /
    // "Billing cycle" / "Plan length" shipped stale whole.
    // EN duration ranges ("Access for 30 to 365 days", "Valid
    // 30-365 days") matched neither endpoint and shipped stale;
    // ID ranges were already rewritten above.
    .replace(/(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(active|access(?:\s+(?:included|period|length))?|valid|duration|period(?=\s*:)|length(?=\s*:)|unlimited|subscription(?:\s+(?:term|period|length|validity))?|term(?:\s+length)?|billing\s+(?:cycle|period)|plan\s+(?:length|duration|period|validity)|membership(?:\s+(?:period|term|length))?|premium|validity(?:\s+period)?|expiry|expiration|expires?\s+(?:after|in))(?:\s+(for))?(?:\s*:\s*|\s+)\d+\s*(?:[-\u2013\u2014~]|to)\s*\d+\s*(?:days?|weeks?|months?|years?)\b/gi,
      (_m, kw, forKw) => `${kw}${forKw ? ' for' : ''} ${durationDays} days`)
    .replace(/(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(active|access(?:\s+(?:included|period|length))?|valid|duration|period(?=\s*:)|length(?=\s*:)|unlimited|subscription(?:\s+(?:term|period|length|validity))?|term(?:\s+length)?|billing\s+(?:cycle|period)|plan(?:\s+(?:length|duration|period|validity)|(?=\s*:))|membership\s+(?:period|term|length)|premium|membership|validity(?:\s+period)?|expiry|expiration|expires?\s+(?:after|in))(?:\s+(for))?(?:\s*:\s*|\s+)(\d+)\s*(days?|weeks?|months?|years?)\b/gi,
      (m, kw, forKw, n, unit) => durationWordDays(+n, unit) === durationDays ? m
        : `${kw}${forKw ? ' for' : ''} ${durationDays} days`)
    .replace(new RegExp(String.raw`(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(duration|access\s+(?:period|length)|period(?=\s*:)|length(?=\s*:)|subscription\s+(?:term|period|length)|term(?:\s+length)?|billing\s+(?:cycle|period)|plan\s+(?:length|duration|period|validity)|membership\s+(?:period|term|length)|validity(?:\s+period)?|expiry|expiration|subscription\s+validity|expires?\s+(?:after|in))(?:\s*:\s*|\s+)(?:(${enNumWordSeq})\s+(days?|weeks?|months?|years?)|(a|an)\s+(day|week|month|year))\b`, 'gi'),
      (m, kw, words, unit, _a, aUnit) => {
        const days = words ? durationWordDays(enWordValue(words), unit)
          : durationWordDays(1, aUnit);
        return days === durationDays ? m : `${kw} ${durationDays} days`;
      })
    // "Valid/access/active for a year" (a/an, not a number word).
    .replace(/(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(active\s+for|access(?:\s+included)?\s+for|valid\s+for|premium\s+for|membership\s+for)\s+(?:a|an)\s+(day|week|month|year)\b/gi,
      (m, kw, unit) => durationWordDays(1, unit) === durationDays ? m : `${kw} ${durationDays} days`)
    // "Half a year of access" matched only "a year of" and garbled
    // into "Half 30 days of access"; half-year = 180, half-month 15.
    .replace(/\bhalf\s+(?:a\s+)?(year|month)\s+of\b/gi,
      (m, unit) => (unit.toLowerCase() === 'year' ? 180 : 15) === durationDays ? m : `${durationDays} days of`)
    .replace(/\bhalf\s+a\s+(year|month)\s+((?:full\s+|premium\s+)?(?:access|akses))\b/gi,
      (m, unit, acc) => (unit.toLowerCase() === 'year' ? 180 : 15) === durationDays ? m : `${durationDays} days ${acc}`)
    // "A year of full access" (a/an fronted of-phrase).
    .replace(/(?<!half\s)\b(?:a|an)\s+(day|week|month|year)\s+of\b/gi,
      (m, unit) => durationWordDays(1, unit) === durationDays ? m : `${durationDays} days of`)
    // Hyphen/adjective access ("Year-long access", "One-year access",
    // "12-month access", "Annual/Yearly access", ID "Akses tahunan"
    // word order aside): access-anchored so a "365-day money-back
    // guarantee" is never rewritten.
    .replace(/\b(day|week|month|year)-long\s+(access|akses|plan|subscription|membership|term|coverage|protection)\b/gi,
      (m, unit, acc) => durationWordDays(1, unit) === durationDays ? m : `${durationDays}-day ${acc}`)
    // Hyphen before plan nouns too ("365-day plan", "One-year
    // subscription", "12-month term" in features shipped stale;
    // guarantee noun stays excluded).
    .replace(new RegExp(String.raw`\b(${enNumWordSeq})-(days?|weeks?|months?|years?)\s+(access|akses|plan|subscription|membership|term|billing|validity|coverage|protection)\b`, 'gi'),
      (m, words, unit, acc) => durationWordDays(enWordValue(words), unit) === durationDays ? m : `${durationDays}-day ${acc}`)
    .replace(/\b(\d+)-(days?|weeks?|months?|years?|hari|minggu|bulan|tahun)\s+(access|akses|plan|subscription|membership|term|billing|validity|coverage|protection|proteksi)\b/gi,
      (m, n, unit, acc) => durationWordDays(+n, unit) === durationDays ? m : `${durationDays}-day ${acc}`)
    // "Annual plan" / "Monthly billing" / "Quarterly access" /
    // "Semiannual access" / "Half-year access" shipped stale.
    .replace(/\b(annual|yearly|monthly|weekly|daily|quarterly|semi[-\s]?annual|half[-\s]year|tahunan|bulanan|mingguan|harian|semesteran)\s+(access|akses|plan|subscription|membership|term|billing|validity|coverage|protection|proteksi)\b/gi,
      (m, word, acc) => {
        const key = word.toLowerCase().replace(/[-\s]+/g, '');
        const days = ({ annual: 365, yearly: 365, monthly: 30, weekly: 7, daily: 1,
          quarterly: 90, semiannual: 180, halfyear: 180,
          tahunan: 365, bulanan: 30, mingguan: 7, harian: 1, semesteran: 180 } as Record<string, number>)[key]!;
        return days === durationDays ? m : `${durationDays}-day ${acc}`;
      })
    // Postposed adjective duration ("Coverage yearly", "Protection
    // annually", ID "Proteksi tahunan"/"Cakupan bulanan") shipped
    // stale; adjective-before-noun above never sees this order.
    .replace(/(?<!\b(?:garansi|jaminan|warranty|guarantee|support|dukungan|bantuan)(?:\s+\w+){0,2}\s)\b(coverage|protection|proteksi|perlindungan|cakupan)\s+(annual|yearly|annually|monthly|weekly|daily|quarterly|semi[-\s]?annual|half[-\s]year|tahunan|bulanan|mingguan|harian|semesteran)\b/gi,
      (m, acc, word) => {
        const key = word.toLowerCase().replace(/[-\s]+/g, '');
        const days = ({ annual: 365, yearly: 365, annually: 365, monthly: 30, weekly: 7, daily: 1,
          quarterly: 90, semiannual: 180, halfyear: 180,
          tahunan: 365, bulanan: 30, mingguan: 7, harian: 1, semesteran: 180 } as Record<string, number>)[key]!;
        if (days === durationDays) return m;
        return /^(?:proteksi|perlindungan|cakupan)$/i.test(acc)
          ? `${acc} ${durationDays} hari` : `${acc} for ${durationDays} days`;
      })
    // Numeric/word unit directly before access ("12 months access",
    // "365 hari akses penuh", "one year access"); "365 days full
    // access" / "12 months membership" slipped on the intervening
    // adjective / other noun. "Includes 365 days" / "365 days
    // included" shipped stale too.
    .replace(/\b(\d+)\s*(days?|weeks?|months?|years?|hari|minggu|bulan|tahun)\s+((?:full\s+|premium\s+)?(?:access|akses)|membership|subscription|included|plan|term|langganan|masa\s+(?:aktif|berlaku|cakupan|perlindungan|proteksi)|premium|penuh|full|unlimited|pro|validity|valid|billing\s+(?:period|cycle)|period|periode|coverage|protection|cakupan|perlindungan|proteksi)\b/gi,
      (m, n, unit, acc) => durationWordDays(+n, unit) === durationDays ? m
        : `${durationDays} ${/^(?:hari|minggu|bulan|tahun)$/i.test(unit) ? 'hari' : 'days'} ${acc}`)
    .replace(new RegExp(String.raw`\b(${enNumWordSeq})\s+(days?|weeks?|months?|years?)\s+((?:full\s+|premium\s+)?access|membership|subscription|included|plan|term|premium|full|unlimited|pro|validity|valid|period|coverage|protection)\b`, 'gi'),
      (m, words, unit, acc) => durationWordDays(enWordValue(words), unit) === durationDays ? m : `${durationDays} days ${acc}`)
    .replace(/\b(includes?|including)\s+(\d+)\s*(days?|weeks?|months?|years?)\b/gi,
      (m, kw, n, unit) => durationWordDays(+n, unit) === durationDays ? m : `${kw} ${durationDays} days`)
    .replace(new RegExp(String.raw`\b(includes?|including)\s+(${enNumWordSeq})\s+(days?|weeks?|months?|years?)\b`, 'gi'),
      (m, kw, words, unit) => durationWordDays(enWordValue(words), unit) === durationDays ? m : `${kw} ${durationDays} days`)
    .replace(/\b(\d+)\s*(days?|weeks?|months?|years?)\s+of\b/gi,
      (m, n, unit) => durationWordDays(+n, unit) === durationDays ? m : `${durationDays} days of`)
    .replace(new RegExp(String.raw`\b(${enNumWordSeq})\s+(days?|weeks?|months?|years?)\s+of\b`, 'gi'),
      (m, words, unit) => durationWordDays(enWordValue(words), unit) === durationDays ? m : `${durationDays} days of`)
    // Fronted word duration ("Setahun akses penuh") shipped stale;
    // the keyword-first branch above needs selama/akses before it.
    .replace(/\b(setahun|sebulan|seminggu|sehari|satu\s+(?:tahun|bulan|minggu|hari))\s+((?:full\s+|premium\s+)?(?:akses|access)|langganan|masa\s+(?:cakupan|perlindungan|proteksi)|cakupan|perlindungan|proteksi)\b/gi,
      (m, word, acc) => {
        const w = word.toLowerCase().replace(/\s+/g, ' ');
        const days = w === 'setahun' || w === 'satu tahun' ? 365
          : w === 'sebulan' || w === 'satu bulan' ? 30
          : w === 'seminggu' || w === 'satu minggu' ? 7 : 1;
        return days === durationDays ? m : `${durationDays} hari ${acc}`;
      })
    .replace(new RegExp(String.raw`\b(${numWordSeq})\s+(hari|minggu|bulan|tahun)\s+(akses|full|langganan|masa\s+(?:cakupan|perlindungan|proteksi)|cakupan|perlindungan|proteksi)\b`, 'gi'),
      (m, words, unit, acc) => durationWordDays(idWordValue(words), unit) === durationDays ? m
        : `${durationDays} hari ${acc === 'full' ? 'akses' : acc}`);
  return cleanClaimResidue(t, droppedLeading);
};
// Explicit duration in a label/short/name ("Aktif 365 Hari", "Paket
// 1 Tahun") must match durationDays or the label is regenerated / the
// numeric phrase rewritten: admin changing durationDays alone used to
// ship the old label over the new duration.
const labelDurationDays = (t: string) => {
  // A duration range ("30-365 Hari") is never the plan duration:
  // sentinel mismatch so the label regenerates instead of matching
  // only its tail endpoint.
  if (/\d+\s*(?:[-\u2013\u2014~]|s\.?\/?d\.?|sampai|hingga|to)\s*\d+\s*(?:hari|hr|bulan|bln|tahun|thn|th|jam|days?|weeks?|months?|years?|mos?|mon|mths?|yrs?|wks?|dys|semester|d|w|m|y)\b/i.test(t)) return -1;
  // Abbreviations ("30 hr", "12 bln", "1 thn", EN "12 mo", "1 yr",
  // short "12M"/"1Y"/"365D") and word forms ("setahun", "a year",
  // "year-long", bare "Annual") are explicit durations too; missing
  // them shipped the stale label over a changed durationDays.
  // "per year" / "Quarterly" / "Semiannual" / "Half-year" /
  // "12 mon" / "12 mths" / "365 dys" / "1 semester" slipped too.
  const w = t.match(/\b(setahun|sebulan|seminggu|sehari|satu\s+(?:tahun|bulan|minggu|hari)|(?:a|an)\s+(?:year|month|week|day)|(?:year|month|week|day)-long|annual|yearly|monthly|weekly|daily|quarterly|semi[-\s]?annual|half[-\s]year|semesteran|per\s+(?:year|month|week|day)|tahunan|bulanan|mingguan|harian)\b/i);
  const m = t.match(/(\d+)[-\s]*(hari|hr|bulan|bln|tahun|thn|th|jam|days?|weeks?|months?|years?|mos?|mon|mths?|yrs?|wks?|dys|semester|d|w|m|y)\b/i);
  if (!m && w) {
    const word = w[1].toLowerCase().replace(/\s+/g, ' ');
    return /^(?:setahun|satu tahun|a year|an year|year-long|annual|yearly|tahunan|per year)$/.test(word) ? 365
      : /^(?:semi[-\s]?annual|half[-\s]year|semesteran)$/.test(word) ? 180
      : /^quarterly$/.test(word) ? 90
      : /^(?:sebulan|satu bulan|a month|month-long|monthly|bulanan|per month)$/.test(word) ? 30
      : /^(?:seminggu|satu minggu|a week|week-long|weekly|mingguan|per week)$/.test(word) ? 7 : 1;
  }
  if (!m) {
    // Number-word label ("Aktif Tiga Puluh Hari", EN "Active Thirty
    // Days") and word ranges are explicit durations too.
    if (new RegExp(String.raw`\b${numWordSeq}\s+(?:sampai|hingga|s\.?\/?d\.?)\s+${numWordSeq}\s+(?:hari|minggu|bulan|tahun)\b`, 'i').test(t)) return -1;
    const idw = t.match(new RegExp(String.raw`\b(${numWordSeq})\s+(hari|minggu|bulan|tahun|jam)\b`, 'i'));
    if (idw) return durationWordDays(idWordValue(idw[1]), idw[2]);
    const enw = t.match(new RegExp(String.raw`\b(${enNumWordSeq})\s+(days?|weeks?|months?|years?)\b`, 'i'));
    if (enw) return durationWordDays(enWordValue(enw[1]), enw[2]);
    return null;
  }
  const n = +m[1], unit = m[2].toLowerCase();
  // EN label units ("Valid 12 months", "365 Days") were invisible:
  // the stale label shipped over a changed durationDays.
  return /^(?:hari|hr|days?|dys|d)$/.test(unit) ? n
    : /^(?:minggu|weeks?|wks?|w)$/.test(unit) ? n * 7
    : /^(?:bulan|bln|months?|mos?|mon|mths?|m)$/.test(unit) ? (n === 12 ? 365 : n * 30)
    : /^semester$/.test(unit) ? n * 180
    : /^(?:tahun|thn|th|years?|yrs?|y)$/.test(unit) ? n * 365 : Math.ceil(n / 24);
};
// Word-duration plan names ("Paket Tahunan" over 30 days, "Paket
// Bulanan" over 365) carry no digit for the numeric name rewrite and
// shipped stale. Name fields only: features legitimately compare
// against "paket bulanan".
const rewriteNameDurationWords = (t: string, durationDays: number) =>
  // "Pro Quarterly" shipped stale, "Pro Half-Year" garbled into
  // "Pro Half-30 Hari" (only the year half matched).
  t.replace(/\b(semi[-\s]?annual|half[-\s]year|quarterly|semester|tahunan|semesteran|bulanan|mingguan|harian|setahun|sebulan|seminggu|sehari|satu\s+(?:tahun|bulan|minggu|hari)|annual|yearly|monthly|weekly|daily|year|month)\b/gi, (m) => {
    const key = m.toLowerCase().replace(/[-\s]+/g, ' ');
    const days = ({ 'semi annual': 180, 'half year': 180, quarterly: 90, semester: 180,
      tahunan: 365, semesteran: 180, bulanan: 30, mingguan: 7, harian: 1,
      setahun: 365, sebulan: 30, seminggu: 7, sehari: 1, 'satu tahun': 365, 'satu bulan': 30,
      'satu minggu': 7, 'satu hari': 1, annual: 365, yearly: 365, monthly: 30, weekly: 7, daily: 1,
      year: 365, month: 30 } as Record<string, number>)[key]!;
    return days === durationDays ? m : `${durationDays} Hari`;
  })
    // Hyphenated EN name ("One-Year Plan", "Twelve-Month Plan").
    .replace(new RegExp(String.raw`\b(${enNumWordSeq})-(days?|weeks?|months?|years?)\b`, 'gi'),
      (m, words, unit) => durationWordDays(enWordValue(words), unit) === durationDays ? m : `${durationDays} Hari`)
    // Number-word name phrase ("Paket Tiga Puluh Hari" over 365).
    .replace(new RegExp(String.raw`\b(${numWordSeq})\s+(hari|minggu|bulan|tahun)\b`, 'gi'),
      (m, words, unit) => durationWordDays(idWordValue(words), unit) === durationDays ? m : `${durationDays} Hari`)
    .replace(new RegExp(String.raw`\b(${enNumWordSeq})\s+(days?|weeks?|months?|years?)\b`, 'gi'),
      (m, words, unit) => durationWordDays(enWordValue(words), unit) === durationDays ? m : `${durationDays} Hari`);

export function normalizePlan(raw: any, fallback?: any): PricingPlan {
  const base = fallback || {};
  const p = { ...base, ...(raw || {}) };
  const quotaRaw = p.quota === '' || p.quota === undefined ? base.quota : p.quota;
  const id = slug(p.id);
  const present = (k: string) => raw && raw[k] !== undefined && raw[k] !== null && raw[k] !== '';
  // Present-but-junk price/duration used to fall back silently: a custom
  // plan became Rp0 for 30 days and stayed ACTIVE (free checkout), a core
  // plan resurrected its default price. Fail closed instead: keep the
  // fallback numbers for display/accounting, but never sell the row.
  // Fractional price/duration floors silently (49000,50 -> 49000,
  // 0.5 hari -> 1 hari sellable); admin save rejects fractions, so a
  // present-but-fractional or out-of-range row fails closed on read.
  const priceJunk = present('price')
    && (!Number.isFinite(strictNum(raw.price)) || !Number.isInteger(strictNum(raw.price)));
  const durationJunk = present('durationDays')
    && (!Number.isFinite(strictNum(raw.durationDays)) || !Number.isInteger(strictNum(raw.durationDays))
      || strictNum(raw.durationDays) < 1 || strictNum(raw.durationDays) > 3650);
  const price = id === 'free_trial' ? 0 : Math.max(0, int(p.price, base.price || 0));
  const durationDays = id === 'free_trial' ? 1
    : Math.min(3650, Math.max(1, int(p.durationDays, base.durationDays || 30)));
  const hoursRaw = strictNum(p.durationHours);
  // Display text only from strings/numbers: an object name/tagline
  // shipped "[object Object]" to the public pricing page.
  // NFKC + zero-width strip so fullwidth claims ("Hemat ４１％") match
  // the claim patterns instead of shipping stale.
  const text = (v: any) => (typeof v === 'string'
    ? v.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
    : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
  // A strikethrough at or below the selling price (or on the free
  // trial) is a false discount, and a stored "Hemat 41%" goes stale
  // the moment admin changes the price: recompute it from the live
  // numbers, drop it when there is no real strikethrough.
  const origRaw = strictNum(p.originalPrice);
  const originalPrice = id !== 'free_trial' && Number.isInteger(origRaw) && origRaw > price
    ? origRaw : undefined;
  const discountField = (v: any) => {
    const t = rewritePlanClaims(text(v), price, originalPrice, durationDays);
    return t ? t.slice(0, 80) : undefined;
  };
  // Name/tagline claims rewrite in place; a name that was only a claim
  // falls back to the base/id name, a numeric duration in the name
  // ("Paket 1 Tahun" over 30 days) follows durationDays.
  const nameText = rewriteNameDurationWords(rewritePlanClaims(text(p.name), price, originalPrice, durationDays)
    .replace(/(\d+)[-\s]*(hari|hr|bulan|bln|tahun|thn|th|days?|weeks?|months?|years?|mos?|mon|mths?|yrs?|wks?|dys|semester|d|w|m|y)\b/gi, (m) =>
      labelDurationDays(m) === durationDays ? m : `${durationDays} Hari`), durationDays);
  const labelText = (v: any, fallback: string) => {
    // Labels can carry claims too ("Aktif 365 Hari Hemat 41%"): the
    // duration check alone shipped the stale claim when duration
    // still matched.
    const t = rewritePlanClaims(text(v), price, originalPrice, durationDays);
    return t && labelDurationDays(t) !== null && labelDurationDays(t) !== durationDays ? fallback : t || fallback;
  };
  return {
    ...p,
    id,
    name: (nameText || rewritePlanClaims(text(base.name), price, originalPrice, durationDays) || id || 'Paket').slice(0, 120),
    badge: discountField(p.badge),
    discountText: discountField(p.discountText),
    durationLabel: (id === 'free_trial' ? (text(base.durationLabel) || 'Aktif 24 jam sejak email terdaftar')
      : durationJunk ? `Aktif ${durationDays} Hari`
      : labelText(p.durationLabel, text(base.durationLabel) && labelDurationDays(text(base.durationLabel)) === durationDays
        ? text(base.durationLabel) : `Aktif ${durationDays} Hari`)).slice(0, 120),
    durationShort: (id === 'free_trial' ? (text(base.durationShort) || '24 Jam')
      : durationJunk ? `${durationDays} Hari`
      : labelText(p.durationShort, `${durationDays} Hari`)).slice(0, 40),
    durationDays,
    // Junk/negative hours became a 1-hour plan; absent/junk = no hours.
    // free_trial is always 24 jam (admin save already forces this; a
    // legacy DB row must not turn the trial into a free year).
    durationHours: id === 'free_trial' ? 24
      : Number.isFinite(hoursRaw) && hoursRaw > 0 ? Math.min(8760, Math.max(1, Math.floor(hoursRaw))) : undefined,
    price,
    originalPrice,
    tagline: (rewritePlanClaims(text(p.tagline), price, originalPrice, durationDays)
      || rewritePlanClaims(text(base.tagline), price, originalPrice, durationDays)).slice(0, 300),
    // A single string feature is one feature, not the default list.
    // Claim phrases inside features of any length ("Hemat 41%
    // dibanding paket bulanan") follow the live numbers in place.
    features: (Array.isArray(p.features) ? p.features
      : text(p.features) ? [p.features] : base.features || [])
      .map((f: any) => rewritePlanClaims(text(f).slice(0, 200), price, originalPrice, durationDays))
      .filter(Boolean).slice(0, 30),
    popular: boolTrue(p.popular),
    // Legacy rows can carry string booleans: "false" must not read active,
    // or a price-0 plan tombstone becomes sellable again.
    // A paid plan at Rp0 (negative/junk/legacy) is never sellable:
    // admin save already forbids it, the read path must too.
    isActive: (p.isActive === undefined || p.isActive === null ? true : boolTrue(p.isActive) && !boolFalse(p.isActive))
      && !priceJunk && !durationJunk && (id === 'free_trial' || price > 0),
    // A fractional quota (0.5) floored to 0 read as sold-out forever;
    // any positive quota means at least one sellable slot.
    // 0/empty = unlimited, but a negative legacy/admin typo must fail
    // closed as sold out, never silently become unlimited quota.
    // Present-but-junk quota ("10 slot", {}) is corrupt, not unlimited:
    // NaN used to fall through to null. Only absent/0 means unlimited;
    // a positive fraction still means at least one slot.
    quota: quotaRaw === null || quotaRaw === undefined || quotaRaw === '' ? null
      : !Number.isFinite(strictNum(quotaRaw)) ? 0
      : strictNum(quotaRaw) === 0 ? null
      : strictNum(quotaRaw) > 0 ? Math.max(1, int(quotaRaw)) : 0,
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
  // Legacy aliases map to their real type; an UNKNOWN type must never
  // default to percentage: a fixed "nominal" Rp50.000 row became 100%
  // (capped) and a "hari" bonus became a percent discount. Unknown =
  // value 0 + inactive below, accounting history untouched.
  const typeRaw = foldId(c.discountType).trim().toLowerCase();
  const discountType = ['percentage', 'percent', 'persen', '%'].includes(typeRaw) ? 'percentage'
    : ['fixed', 'nominal', 'rupiah', 'amount', 'fixed_amount'].includes(typeRaw) ? 'fixed'
    : ['duration', 'hari', 'days', 'bonus', 'bonus_days'].includes(typeRaw) ? 'duration'
    : 'percentage';
  const typeKnown = !typeRaw || ['percentage', 'percent', 'persen', '%', 'fixed', 'nominal',
    'rupiah', 'amount', 'fixed_amount', 'duration', 'hari', 'days', 'bonus', 'bonus_days'].includes(typeRaw);
  // Admin save rejects out-of-range/fractional values, but the read path
  // capped them: a legacy percentage "20.000" (=20000) became a live
  // 100% free coupon and "20,5" floored to 20. Fail closed like an
  // unknown type instead of minting discount from corrupt rows.
  const rawValue = strictNum(c.discountValue);
  const valueJunk = typeKnown && (c.discountValue === undefined || c.discountValue === null
    || c.discountValue === '' || !Number.isFinite(rawValue) || !Number.isInteger(rawValue)
    || rawValue < 0 || (discountType === 'percentage' && rawValue > 100)
    || (discountType === 'duration' && rawValue > 3650));
  // Coupons never apply to the free trial (quote rejects them), so a
  // trial-only restriction is unusable stock that still read live/
  // available in admin and summary. Mixed lists drop the trial entry;
  // trial-only keeps its list for admin visibility but reads inactive
  // (empty would read as unrestricted if ever reactivated raw).
  const rawPlanIds = [...new Set((Array.isArray(c.planIds) ? c.planIds
    : String(c.planIds || '').split(/[,;\s]+/)).map(slug).filter(Boolean))];
  const trialOnly = rawPlanIds.length > 0 && rawPlanIds.every((x) => x === 'free_trial');
  const planIds = trialOnly ? rawPlanIds : rawPlanIds.filter((x) => x !== 'free_trial');
  return {
    ...c,
    // Plain slice(0, 80) made two long ids sharing a prefix collide, so
    // admin save/delete by id hit the wrong coupon: hash the tail instead.
    id: rawId.length <= 80 ? rawId
      : `${rawId.slice(0, 63)}-${crypto.createHash('sha256').update(rawId).digest('hex').slice(0, 16)}`,
    code: normalizeCouponCode(c.code),
    discountType,
    discountValue: !typeKnown || valueJunk ? 0 : Math.min(
      discountType === 'percentage' ? 100 : discountType === 'duration' ? 3650 : Number.MAX_SAFE_INTEGER,
      Math.max(0, int(c.discountValue))),
    // Present-but-junk dates (0/false/object) stay junk and fail closed
    // in couponDateMs; only absent/empty means no start / far future.
    validFrom: c.validFrom === undefined || c.validFrom === null || c.validFrom === ''
      ? undefined : String(c.validFrom).slice(0, 40),
    validUntil: String(c.validUntil === undefined || c.validUntil === null || c.validUntil === ''
      ? '2099-12-31' : c.validUntil).slice(0, 40),
    // Fractional stock (0.5) floored to 0 read as UNLIMITED: any positive
    // limit means at least one use, never an open stock reset.
    // 0 = tanpa batas; negative is a typo/corrupt row and must fail
    // closed (stock 0 / already-used), never reset to unlimited.
    // Present-but-junk stock ("10x", {}) must fail closed (-1), never
    // NaN -> 0 = unlimited. Absent/empty/0 stays unlimited; a positive
    // fraction still means at least one use.
    maxUses: c.maxUses === undefined || c.maxUses === null || c.maxUses === '' ? 0
      : strictNum(c.maxUses) > 0 ? Math.max(1, int(c.maxUses))
      : strictNum(c.maxUses) === 0 ? 0 : -1,
    maxUsesPerEmail: c.maxUsesPerEmail === undefined || c.maxUsesPerEmail === null || c.maxUsesPerEmail === '' ? 0
      : strictNum(c.maxUsesPerEmail) > 0 ? Math.max(1, int(c.maxUsesPerEmail))
      : strictNum(c.maxUsesPerEmail) === 0 ? 0 : -1,
    // Stock accounting never goes below proven unique redemptions.
    usedCount: Math.max(0, int(c.usedCount), redemptions.length),
    // String "false" is still inactive: a value-0 coupon tombstone must
    // never read live (and its shape check in admin save relies on this).
    isActive: (c.isActive === undefined || c.isActive === null ? true : boolTrue(c.isActive) && !boolFalse(c.isActive))
      && typeKnown && !valueJunk && !trialOnly,
    planIds,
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
      const nextDuration = int(next.durationDays);
      next.durationDays = Math.min(int(prev.durationDays), nextDuration);
      // The merged (shorter) duration must not keep the longer row's
      // label: "Aktif 365 Hari" over a 30-day merged plan overpromises.
      if (id !== 'free_trial' && next.durationDays !== nextDuration) {
        next.durationLabel = `Aktif ${next.durationDays} Hari`;
        next.durationShort = `${next.durationDays} Hari`;
        next.durationHours = undefined;
      }
      // Merged price can overtake the strikethrough: never ship a
      // coretan at/below the selling price or its stale Hemat text.
      // A valid coretan from the other duplicate still counts when the
      // surviving row's own coretan was dropped as at/below price.
      if (!(next.originalPrice > next.price) && prev.originalPrice > next.price)
        next.originalPrice = prev.originalPrice;
      if (!(next.originalPrice > next.price)) {
        next.originalPrice = undefined;
        if (discountClaimRe.test(next.discountText || '')) next.discountText = undefined;
        if (discountClaimRe.test(next.badge || '')) next.badge = undefined;
      } else {
        const hemat = hematTextFor(next.price, next.originalPrice);
        if (discountClaimRe.test(next.discountText || '')) next.discountText = hemat;
        if (discountClaimRe.test(next.badge || '')) next.badge = hemat;
        // The surviving row's claim was dropped with its invalid
        // coretan before the merge restored the other row's coretan.
        if (hemat && !next.badge && !next.discountText) {
          if (discountClaimRe.test(prev.badge || '')) next.badge = hemat;
          else if (discountClaimRe.test(prev.discountText || '')) next.discountText = hemat;
        }
      }
      // Merged price/duration/original can differ from the surviving
      // row's own numbers: its feature/tagline/name claims ("Hemat
      // 50%", "Akses penuh selama 365 hari") were rewritten against
      // that row alone and go stale under the merge. Rewrite again
      // against the merged numbers (idempotent when unchanged).
      next.features = (next.features || [])
        .map((f: any) => rewritePlanClaims(String(f || ''), next.price, next.originalPrice, next.durationDays))
        .filter(Boolean);
      next.tagline = rewritePlanClaims(next.tagline || '', next.price, next.originalPrice, next.durationDays);
      next.name = rewriteNameDurationWords(rewritePlanClaims(next.name || '', next.price, next.originalPrice, next.durationDays)
        .replace(/(\d+)[-\s]*(hari|hr|bulan|bln|tahun|thn|th|days?|weeks?|months?|years?|mos?|mon|mths?|yrs?|wks?|dys|semester|d|w|m|y)\b/gi, (m: string) =>
          labelDurationDays(m) === next.durationDays ? m : `${next.durationDays} Hari`), next.durationDays) || id || 'Paket';
      // Label/short claims follow merged numbers too (duration-equal
      // merge can still raise price over the label's Hemat claim).
      // A bare range short ("30-365 Hari") has no context keyword for
      // the range rewrite: regenerate it outright.
      next.durationLabel = (labelDurationDays(next.durationLabel || '') === -1
        ? '' : rewritePlanClaims(next.durationLabel || '', next.price, next.originalPrice, next.durationDays))
        || `Aktif ${next.durationDays} Hari`;
      next.durationShort = (labelDurationDays(next.durationShort || '') === -1
        ? '' : rewritePlanClaims(next.durationShort || '', next.price, next.originalPrice, next.durationDays))
        || `${next.durationDays} Hari`;
      if (next.badge) next.badge = rewritePlanClaims(next.badge, next.price, next.originalPrice, next.durationDays) || undefined;
      if (next.discountText) next.discountText = rewritePlanClaims(next.discountText, next.price, next.originalPrice, next.durationDays) || undefined;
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
  // Value-0 rows (tombstone/junk) are not live stock, whatever isActive
  // says: summary/admin "available" must match quote's rejection.
  if (!c.isActive || !(int(c.discountValue) >= 1)) return false;
  // Defense for rows built without normalizeCoupon: trial-only is
  // never live stock (quote rejects coupons on the free trial).
  if ((c.planIds || []).length && (c.planIds || []).every((x: any) => slug(x) === 'free_trial')) return false;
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
  // Fullwidth/zero-width paste spellings fold to the stored code;
  // symbols/dots still reject instead of silently changing the code.
  if (rawCode && !/^[A-Za-z0-9_-]+$/.test(foldId(rawCode).trim()))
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
    else if (coupon.discountType === 'duration') bonusDays = Math.min(3650, Math.max(0, int(coupon.discountValue)));
    else return { ok: false, status: 409, code: 'coupon_inactive', error: 'Kupon ini sedang tidak aktif.' };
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
