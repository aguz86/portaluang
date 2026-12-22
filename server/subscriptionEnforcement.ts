// Enforcement trial & langganan otoritatif di server Portal Uang.
//
// Prinsip:
// - Client tidak pernah menentukan langganan. Sync hanya menerima
//   langganan yang sudah tercatat di server (profil user_profile_<email>,
//   buku trial, atau transaksi Duitku SUCCESS terverifikasi).
// - Trial 24 jam hanya sekali per email: klaim atomik baris
//   trial_claim_<email> di app_state (INSERT ... ON CONFLICT DO NOTHING),
//   jadi ganti browser / hapus localStorage / edit sync tidak mengulang.
// - User lama yang sudah punya langganan apa pun di profil/sync dianggap
//   trial sudah terpakai; klaim baru ditolak, langganan lamanya dihormati
//   apa adanya (tidak diperpanjang, tidak dipotong).
// - Paket berbayar hanya aktif dari callback Duitku terverifikasi
//   (signature + order dikenal + nominal persis), status Duitku
//   server-to-server bertanda tangan, kupon Rp0 sekali per email, atau
//   kompensasi admin terautentikasi. Lihat docs/subscription-enforcement.md.

import { canonicalEmail } from './userAuth';

// Definisi kanonis tunggal di userAuth (NFKC/zero-width/+tag/Gmail);
// nama lama dipertahankan untuk pemanggil existing.
export const canonicalClaimEmail = canonicalEmail;

export const PAID_PLAN_IDS = ['monthly', 'semi_annual', 'annual'] as const;
export const TRIAL_HOURS = 24;

const profileKey = (email: string) => `user_profile_${email}`;
const trialKey = (email: string) => `trial_claim_${canonicalClaimEmail(email)}`;
const legacyTrialKey = (email: string) => `trial_claim_${String(email || '').trim().toLowerCase()}`;
// Kode kupon kanonis: salin-tempel fullwidth/zero-width/kapital kecil
// tidak boleh jadi klaim Rp0 kedua untuk kode yang sama.
export function canonicalCouponCode(code: unknown): string {
  return typeof code === 'string'
    ? code.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').trim().toUpperCase()
    : '';
}
const couponKey = (email: string, code: string) => `coupon_claim_${canonicalClaimEmail(email)}_${canonicalCouponCode(code)}`;

function parseData(raw: any): any {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return null; }
  }
  return raw;
}

async function readRow(pool: any, id: string): Promise<any> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [id]);
  return parseData(r.rows?.[0]?.data);
}

async function writeRow(pool: any, id: string, data: any) {
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [id, JSON.stringify(data)],
  );
}

// Sisipkan hanya bila belum ada. true = baris ini yang menang klaim.
async function insertRowOnce(pool: any, id: string, data: any): Promise<boolean> {
  const r = await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [id, JSON.stringify(data)],
  );
  return Array.isArray(r.rows) && r.rows.length > 0 ? true : Number(r.rowCount || 0) > 0;
}

export interface ServerSubscription {
  planId: string;
  planName: string;
  price: number;
  durationDays: number;
  planDurationDays?: number;
  bonusDays?: number;
  durationHours?: number;
  startDate: string;
  expiresAt: string;
  status: 'active' | 'expired';
  paymentMethod?: string;
  invoiceId?: string;
  source?: string;
}

const PLAN_NAMES: Record<string, string> = {
  free_trial: 'Uji Coba Gratis',
  monthly: 'Paket Bulanan',
  semi_annual: 'Paket 6 Bulan',
  annual: 'Paket 1 Tahun',
};


const stripInvisible = (v: string) => v.normalize('NFKC')
  .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u0000-\u001f\u007f]/g, '');

// Angka server bentuk string tergrup ("49.000", "Rp 349.000,00",
// "49,000", desimal koma "1,5") terbaca benar; hex/notasi ilmiah/
// boolean/objek data rusak ditolak, bukan jadi nominal nyata.
function plainNum(v: any): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let t = stripInvisible(v).trim()
    .replace(/^(?:rp|idr)\.?\s*/i, '').replace(/\s*(?:idr|rupiah)$/i, '').replace(/,-$/, '');
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else if (/^[+-]?\d{1,3}([.\s]\d{3})+(,\d+)?$/.test(t)) t = t.replace(/[.\s]/g, '').replace(',', '.');
  else if (/^[+-]?\d+,\d+$/.test(t)) t = t.replace(',', '.');
  return /^[+-]?\d+(?:\.\d+)?$/.test(t) ? Number(t) : null;
}

// Instant server: ISO sah (tanggal kalender mustahil 2026-02-31 tidak
// di-rollover), epoch detik/milidetik angka atau string desimal polos,
// fullwidth/zero-width dibersihkan. Offset zona mustahil ditolak.
function parseInstant(v: any): number {
  if (typeof v === 'number') {
    return Number.isFinite(v) && v > 0 ? (v < 1e11 ? v * 1000 : v) : NaN;
  }
  if (typeof v !== 'string') return NaN;
  const t = stripInvisible(v).trim();
  if (!t) return NaN;
  if (/^\d+(?:\.\d+)?$/.test(t)) {
    const n = Number(t);
    return n > 0 ? (n < 1e11 ? n * 1000 : n) : NaN;
  }
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/i);
  if (!m) return NaN;
  const [y, mo, d, hh = '0', mi = '0', ss = '0'] = m.slice(1);
  const check = new Date(Date.UTC(+y, +mo - 1, +d));
  if (check.getUTCFullYear() !== +y || check.getUTCMonth() !== +mo - 1 || check.getUTCDate() !== +d) return NaN;
  if (+hh > 23 || +mi > 59 || +ss > 59) return NaN;
  const zone = m[7];
  if (zone && zone.toUpperCase() !== 'Z') {
    const zm = zone.match(/^[+-](\d{2}):?(\d{2})$/);
    if (!zm || +zm[1] > 14 || +zm[2] > 59 || (+zm[1] === 14 && +zm[2] > 0)) return NaN;
  }
  return Date.parse(t.replace(' ', 'T'));
}

function cleanText(v: any, max: number): string {
  return typeof v === 'string' ? [...stripInvisible(v).trim()].slice(0, max).join('') : '';
}

// Normalisasi langganan dari baris server. Status dihitung dari jam
// server, bukan status kiriman client. Trial sync legacy dibatasi maks 24 jam dari
// startDate server; paket berbayar tidak diubah masa berlakunya.
export function normalizeServerSubscription(
  raw: any,
  nowMs = Date.now(),
  opts?: { trustTrialHours?: boolean },
): ServerSubscription | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  // Id bawaan dikanonikkan (kapital/fullwidth/zero-width); id custom
  // admin tetap peka huruf persis agar lookup client menemukannya —
  // sebelumnya semua di-lowercase sehingga paket custom kapital
  // jatuh ke fallback trial di client.
  const rawPlanId = typeof raw.planId === 'string' ? stripInvisible(raw.planId).trim() : '';
  const lowerPlanId = rawPlanId.toLowerCase();
  const planId = ['free_trial', 'monthly', 'semi_annual', 'annual'].includes(lowerPlanId)
    ? lowerPlanId : rawPlanId;
  // Paket custom buatan admin (slug sah, bukan trial) juga langganan sah:
  // baris profil hanya ditulis server dari pembayaran/kupon terverifikasi,
  // dan sync legacy berbayar tetap tidak dipercaya di bawah.
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(planId)) return null;
  const startMs = parseInstant(raw.startDate);
  let expiresMs = parseInstant(raw.expiresAt);
  if (!Number.isFinite(expiresMs)) return null;
  // Expiry korup jauh masa depan (9999) dijepit, bukan ditolak:
  // menolaknya membuat trial lama terlihat belum terpakai.
  expiresMs = Math.min(expiresMs, nowMs + 8000 * 24 * 60 * 60 * 1000);
  // Trial bertanggal mulai masa depan (kiriman client legacy) tidak sah.
  if (planId === 'free_trial' && Number.isFinite(startMs) && startMs > nowMs + 5 * 60 * 1000) return null;
  // Durasi trial admin >24 jam hanya dipercaya dari baris server
  // (profil/buku klaim); trial sync legacy client tetap maks 24 jam
  // agar durationHours kiriman client tidak memperpanjang trial.
  const rawTrialHours = plainNum(raw.durationHours);
  const trialHours = planId === 'free_trial'
    ? (opts?.trustTrialHours && rawTrialHours !== null && rawTrialHours > 0
      ? Math.min(366 * 24, Math.max(1 / 60, rawTrialHours)) : TRIAL_HOURS)
    : null;
  if (planId === 'free_trial' && Number.isFinite(startMs)) {
    expiresMs = Math.min(expiresMs, startMs + (trialHours as number) * 60 * 60 * 1000);
  }
  const priceRaw = plainNum(raw.price);
  const daysRaw = plainNum(raw.durationDays);
  const planDaysRaw = plainNum(raw.planDurationDays);
  const bonusRaw = plainNum(raw.bonusDays);
  const hoursRaw = plainNum(raw.durationHours);
  // Durasi pecahan admin (1,5 hari / 36 jam) dipertahankan, tidak
  // dibulatkan naik menjanjikan masa aktif lebih lama dari ketetapan.
  const durationDays = planId === 'free_trial'
    ? (trialHours as number) / 24
    : (daysRaw !== null && daysRaw > 0 ? Math.min(3650, Math.max(1 / 1440, daysRaw)) : 0);
  const paidHours = planId !== 'free_trial' && hoursRaw !== null && hoursRaw > 0
    ? Math.min(3650 * 24, Math.max(1 / 60, hoursRaw)) : null;
  const paymentMethod = cleanText(raw.paymentMethod, 120);
  const invoiceId = cleanText(raw.invoiceId, 80);
  const source = cleanText(raw.source, 40);
  return {
    planId,
    planName: cleanText(raw.planName, 120) || PLAN_NAMES[planId] || 'Paket Langganan',
    // Harga positif <Rp0,5 tidak membulat jadi gratis; rusak = 0,
    // bukan NaN yang tersimpan null.
    price: planId === 'free_trial' || priceRaw === null || priceRaw <= 0
      ? 0 : Math.min(999999999999, Math.max(1, Math.round(priceRaw))),
    durationDays,
    ...(planId !== 'free_trial' && planDaysRaw !== null && planDaysRaw > 0
      ? { planDurationDays: Math.min(3650, Math.max(1 / 1440, planDaysRaw)) } : {}),
    ...(planId !== 'free_trial' && bonusRaw !== null && bonusRaw > 0
      ? { bonusDays: Math.min(3650, Math.max(1 / 1440, bonusRaw)) } : {}),
    ...(planId === 'free_trial'
      ? { durationHours: trialHours as number }
      // durationHours paket pendek sah ikut; yang basi pada paket
      // multi-hari dibuang agar tidak memotong masa aktif.
      : (paidHours !== null && (durationDays <= 2
        ? paidHours <= Math.max(48, durationDays * 24)
        : Math.abs(paidHours - durationDays * 24) < 1e-9)
        ? { durationHours: paidHours } : {})),
    // Mulai sesudah kedaluwarsa tidak konsisten: jepit ke expiry.
    startDate: Number.isFinite(startMs)
      ? new Date(Math.min(startMs, expiresMs)).toISOString()
      : new Date(expiresMs).toISOString(),
    expiresAt: new Date(expiresMs).toISOString(),
    status: expiresMs > nowMs ? 'active' : 'expired',
    ...(paymentMethod ? { paymentMethod } : {}),
    ...(invoiceId ? { invoiceId } : {}),
    ...(source ? { source } : {}),
  };
}

export interface TrialClaimRecord {
  email: string;
  claimedAt: string;
  subscription: ServerSubscription;
  legacy?: boolean;
}

export async function getTrialClaim(pool: any, email: string): Promise<TrialClaimRecord | null> {
  const rec = (await readRow(pool, trialKey(email)))
    || (legacyTrialKey(email) !== trialKey(email) ? await readRow(pool, legacyTrialKey(email)) : null);
  return rec && typeof rec === 'object' && !Array.isArray(rec)
    && typeof rec.email === 'string' && rec.email.trim() ? rec : null;
}

// Langganan otoritatif: profil server lebih dulu (ditulis callback
// Duitku / kupon / admin / klaim trial), lalu buku trial, lalu trial
// lama di baris sync (legacy, dibatasi 24 jam). Paket berbayar di baris
// sync TIDAK dipercaya karena sync bisa ditulis client pada masa legacy.
export async function getAuthoritativeSubscription(
  pool: any,
  email: string,
): Promise<{ subscription: ServerSubscription | null; trialUsed: boolean; source: string | null }> {
  const [profile, claim, sync] = await Promise.all([
    readRow(pool, profileKey(email)),
    getTrialClaim(pool, email),
    readRow(pool, email),
  ]);
  const profileSub = normalizeServerSubscription(profile?.subscription, Date.now(), { trustTrialHours: true });
  if (profileSub) return { subscription: profileSub, trialUsed: true, source: 'profile' };
  const claimSub = normalizeServerSubscription(claim?.subscription, Date.now(), { trustTrialHours: true });
  if (claimSub) return { subscription: claimSub, trialUsed: true, source: 'trial_claim' };
  const syncSub = normalizeServerSubscription(sync?.subscription);
  if (syncSub && syncSub.planId === 'free_trial') {
    return { subscription: syncSub, trialUsed: true, source: 'legacy_sync_trial' };
  }
  // Profil/sync lama tanpa langganan tetapi akun sudah ada: trial belum
  // tercatat terpakai, klaim pertama tetap boleh lewat endpoint trial.
  return { subscription: null, trialUsed: Boolean(claim), source: null };
}

export type TrialClaimResult =
  | { ok: true; created: boolean; subscription: ServerSubscription }
  | { ok: false; code: 'trial_already_used' | 'subscription_active'; subscription: ServerSubscription | null };

// Klaim trial sekali per email. Idempoten untuk klaim yang sama:
// memanggil lagi saat trial server masih aktif mengembalikan trial yang
// sama (bukan 24 jam baru). Sesudah kedaluwarsa / pernah berlangganan,
// ditolak.
export async function claimTrialOnce(
  pool: any,
  email: string,
  identity?: { name?: string; city?: string },
): Promise<TrialClaimResult> {
  const now = new Date();
  const existing = await getAuthoritativeSubscription(pool, email);
  if (existing.subscription) {
    if (existing.subscription.planId === 'free_trial' && existing.subscription.status === 'active') {
      // Pastikan buku trial tercatat agar sync berikutnya konsisten,
      // tanpa memperpanjang masa berlaku.
      await insertRowOnce(pool, trialKey(email), {
        email,
        claimedAt: existing.subscription.startDate,
        subscription: existing.subscription,
        legacy: existing.source !== 'trial_claim',
      } satisfies TrialClaimRecord).catch(() => false);
      return { ok: true, created: false, subscription: existing.subscription };
    }
    return {
      ok: false,
      code: existing.subscription.status === 'active' ? 'subscription_active' : 'trial_already_used',
      subscription: existing.subscription,
    };
  }
  if (existing.trialUsed) {
    return { ok: false, code: 'trial_already_used', subscription: null };
  }

  const subscription: ServerSubscription = {
    planId: 'free_trial',
    planName: PLAN_NAMES.free_trial,
    price: 0,
    durationDays: 1,
    durationHours: TRIAL_HOURS,
    startDate: now.toISOString(),
    expiresAt: new Date(now.getTime() + TRIAL_HOURS * 60 * 60 * 1000).toISOString(),
    status: 'active',
    paymentMethod: 'Uji Coba Gratis (Rp0)',
    invoiceId: `TRIAL-${email.split('@')[0].replace(/[^a-z0-9]/gi, '').slice(0, 12).toUpperCase() || 'USER'}-${now.getTime().toString(36).toUpperCase()}`,
    source: 'trial_claim',
  };
  const won = await insertRowOnce(pool, trialKey(email), {
    email,
    claimedAt: now.toISOString(),
    subscription,
  } satisfies TrialClaimRecord);
  if (!won) {
    // Balapan klaim bersamaan: yang kalah membaca klaim pemenang.
    const winner = await getTrialClaim(pool, email);
    const winnerSub = normalizeServerSubscription(winner?.subscription, Date.now(), { trustTrialHours: true });
    if (winnerSub && winnerSub.status === 'active') {
      return { ok: true, created: false, subscription: winnerSub };
    }
    return { ok: false, code: 'trial_already_used', subscription: winnerSub };
  }

  // Tulis profil atomik: langganan aktif yang muncul bersamaan
  // (callback pembayaran) tidak boleh ditimpa trial. Merge jsonb di
  // SQL, subscription lama dipertahankan bila expiresAt masih > now.
  const identityName = cleanText(identity?.name, 100);
  const identityCity = cleanText(identity?.city, 100);
  const profilePatch = {
    email,
    name: identityName || email.split('@')[0],
    ...(identityCity ? { city: identityCity } : {}),
    createdAt: now.toISOString(),
    subscription,
  };
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET updated_at = NOW(), data =
       (app_state.data || ($2::jsonb - 'subscription' - 'name' - 'city' - 'createdAt'))
       || jsonb_build_object(
         'name', COALESCE(NULLIF(app_state.data->>'name',''), $2::jsonb->>'name'),
         'city', COALESCE(NULLIF(app_state.data->>'city',''), $2::jsonb->>'city'),
         'createdAt', COALESCE(app_state.data->>'createdAt', $2::jsonb->>'createdAt'),
         'subscription', CASE
           WHEN COALESCE(app_state.data->'subscription'->>'expiresAt','') > $3
             THEN app_state.data->'subscription'
           ELSE $2::jsonb->'subscription' END)`,
    [profileKey(email), JSON.stringify(profilePatch), now.toISOString()],
  );
  const after = await getAuthoritativeSubscription(pool, email);
  if (after.subscription && after.subscription.planId !== 'free_trial'
      && after.subscription.status === 'active') {
    return { ok: false, code: 'subscription_active', subscription: after.subscription };
  }
  return { ok: true, created: true, subscription };
}

// Untuk POST /api/sync: langganan kiriman client selalu diganti versi
// server. Trial kiriman client tanpa catatan server diklaimkan sekali
// lewat buku trial (jam server); paket berbayar kiriman client dibuang.
export async function enforceSyncSubscription(
  pool: any,
  email: string,
  incoming: any,
  existingSync: any,
): Promise<void> {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return;
  const authoritative = await getAuthoritativeSubscription(pool, email);
  if (authoritative.subscription) {
    incoming.subscription = authoritative.subscription;
    return;
  }
  const clientSub = incoming?.subscription;
  if (clientSub?.planId === 'free_trial') {
    const claim = await claimTrialOnce(pool, email, {
      name: incoming?.profile?.name || incoming?.name,
      city: incoming?.profile?.city || incoming?.city,
    });
    if (claim.ok) {
      incoming.subscription = claim.subscription;
      return;
    }
    if (claim.subscription) {
      incoming.subscription = claim.subscription;
      return;
    }
  }
  const existingTrial = normalizeServerSubscription(existingSync?.subscription);
  if (existingTrial && existingTrial.planId === 'free_trial') {
    incoming.subscription = existingTrial;
    return;
  }
  delete incoming.subscription;
}

// Kupon Rp0 sekali per email per kode, atomik seperti trial.
export async function claimCouponOnce(pool: any, email: string, code: string): Promise<boolean> {
  return insertRowOnce(pool, couponKey(email, code), {
    email,
    code: canonicalCouponCode(code),
    claimedAt: new Date().toISOString(),
  });
}

export async function couponAlreadyClaimed(pool: any, email: string, code: string): Promise<boolean> {
  return Boolean(await readRow(pool, couponKey(email, code)));
}

// Roll back a free-coupon claim whose activation never completed, so a
// failed reserve/save/activate does not burn the buyer's one claim.
export async function releaseCouponClaim(pool: any, email: string, code: string): Promise<void> {
  await pool.query('DELETE FROM app_state WHERE id = $1', [couponKey(email, code)]);
}
