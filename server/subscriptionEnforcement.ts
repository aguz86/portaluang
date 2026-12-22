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

export const PAID_PLAN_IDS = ['monthly', 'semi_annual', 'annual'] as const;
export const TRIAL_HOURS = 24;

const profileKey = (email: string) => `user_profile_${email}`;
// Alias email tidak boleh menggandakan trial/kupon gratis: buang +tag,
// dan untuk Gmail abaikan titik di local-part + samakan googlemail.
export function canonicalClaimEmail(email: string): string {
  const clean = String(email || '').trim().toLowerCase();
  const at = clean.lastIndexOf('@');
  if (at < 1) return clean;
  let local = clean.slice(0, at).split('+')[0];
  let domain = clean.slice(at + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.replace(/\./g, '');
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
}
const trialKey = (email: string) => `trial_claim_${canonicalClaimEmail(email)}`;
const legacyTrialKey = (email: string) => `trial_claim_${String(email || '').trim().toLowerCase()}`;
const couponKey = (email: string, code: string) => `coupon_claim_${canonicalClaimEmail(email)}_${code}`;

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

// Normalisasi langganan dari baris server. Status dihitung dari jam
// server, bukan status kiriman client. Trial dibatasi maks 24 jam dari
// startDate server; paket berbayar tidak diubah masa berlakunya.
export function normalizeServerSubscription(raw: any, nowMs = Date.now()): ServerSubscription | null {
  if (!raw || typeof raw !== 'object') return null;
  const planId = String(raw.planId || '').trim().toLowerCase();
  // Paket custom buatan admin (slug sah, bukan trial) juga langganan sah:
  // baris profil hanya ditulis server dari pembayaran/kupon terverifikasi,
  // dan sync legacy berbayar tetap tidak dipercaya di bawah.
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(planId)) return null;
  const startMs = Date.parse(raw.startDate || '');
  let expiresMs = Date.parse(raw.expiresAt || '');
  if (!Number.isFinite(expiresMs)) return null;
  // Trial bertanggal mulai masa depan (kiriman client legacy) tidak sah.
  if (planId === 'free_trial' && Number.isFinite(startMs) && startMs > nowMs + 5 * 60 * 1000) return null;
  if (planId === 'free_trial' && Number.isFinite(startMs)) {
    expiresMs = Math.min(expiresMs, startMs + TRIAL_HOURS * 60 * 60 * 1000);
  }
  return {
    planId,
    planName: String(raw.planName || PLAN_NAMES[planId] || 'Paket Langganan').slice(0, 120),
    price: planId === 'free_trial' ? 0 : Math.max(0, Math.round(Number(raw.price || 0))),
    durationDays: planId === 'free_trial' ? 1 : Math.max(0, Math.round(Number(raw.durationDays || 0))),
    ...(planId !== 'free_trial' && Number(raw.planDurationDays) > 0
      ? { planDurationDays: Math.min(3650, Math.round(Number(raw.planDurationDays))) } : {}),
    ...(planId !== 'free_trial' && Number(raw.bonusDays) > 0
      ? { bonusDays: Math.min(3650, Math.round(Number(raw.bonusDays))) } : {}),
    ...(planId === 'free_trial' ? { durationHours: TRIAL_HOURS } : {}),
    startDate: Number.isFinite(startMs) ? new Date(startMs).toISOString() : new Date(expiresMs).toISOString(),
    expiresAt: new Date(expiresMs).toISOString(),
    status: expiresMs > nowMs ? 'active' : 'expired',
    ...(raw.paymentMethod ? { paymentMethod: String(raw.paymentMethod).slice(0, 120) } : {}),
    ...(raw.invoiceId ? { invoiceId: String(raw.invoiceId).slice(0, 80) } : {}),
    ...(raw.source ? { source: String(raw.source).slice(0, 40) } : {}),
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
  return rec && rec.email ? rec : null;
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
  const profileSub = normalizeServerSubscription(profile?.subscription);
  if (profileSub) return { subscription: profileSub, trialUsed: true, source: 'profile' };
  const claimSub = normalizeServerSubscription(claim?.subscription);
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
    const winnerSub = normalizeServerSubscription(winner?.subscription);
    if (winnerSub && winnerSub.status === 'active') {
      return { ok: true, created: false, subscription: winnerSub };
    }
    return { ok: false, code: 'trial_already_used', subscription: winnerSub };
  }

  // Tulis profil atomik: langganan aktif yang muncul bersamaan
  // (callback pembayaran) tidak boleh ditimpa trial. Merge jsonb di
  // SQL, subscription lama dipertahankan bila expiresAt masih > now.
  const profilePatch = {
    email,
    name: identity?.name || email.split('@')[0],
    ...(identity?.city ? { city: identity.city } : {}),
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
    code,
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
