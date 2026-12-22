import { useEffect, useState } from 'react';
import { safeParseJson } from './safeFetch';
import { canonicalEmailKey, getCurrentAuthIdentity, stripInvisibleChars, userAuthHeaders } from './auth';
export { canonicalEmailKey } from './auth';

export type SubscriptionPlanId = string;

export interface SubscriptionPlan {
  id: SubscriptionPlanId;
  name: string;
  badge?: string;
  durationLabel: string;
  durationShort: string;
  durationDays: number;
  durationHours?: number; // 24 for trial
  price: number;
  originalPrice?: number;
  discountText?: string;
  popular?: boolean;
  tagline: string;
  features: string[];
  isActive?: boolean;
  quota?: number | null;
  soldCount?: number;
  reservedCount?: number;
  remainingQuota?: number | null;
  available?: boolean;
  sortOrder?: number;
  updatedAt?: string;
}

export interface UserSubscription {
  planId: SubscriptionPlanId;
  planName: string;
  price: number;
  durationDays: number;
  durationHours?: number;
  startDate: string; // ISO string
  expiresAt: string; // ISO string
  status: 'active' | 'expired';
  paymentMethod?: string;
  invoiceId?: string;
  // Pemilik subscription lokal (email terdaftar). Baris global tanpa
  // pemilik di browser bersama tidak boleh jadi basis stacking/
  // tampilan akun lain. Absen = baris legacy sebelum field ini ada.
  ownerEmail?: string;
}

export interface PaymentRecord {
  id: string;
  invoiceId: string;
  date: string;
  planId: SubscriptionPlanId;
  planName: string;
  amount: number;
  originalAmount: number;
  discount: number;
  method: string;
  status: 'paid' | 'pending' | 'free_trial' | 'compensation';
  isCompensation?: boolean;
  bonusDays?: number;
  reason?: string;
  userEmail: string;
  userName: string;
}

export interface UserProfile {
  name: string;
  email: string;
  job?: string;
  city?: string;
  lastLoginAt?: string;
  subscription: UserSubscription;
  createdAt: string;
}

export let pricingSummary: any = null;
export let pricingUpdatedAt = '';
let pricingPollingStarted = false;
// Single source of truth for plan prices: the admin/Supabase rows served by
// /api/pricing. Pricing, checkout, affiliate article and Pro landing
// all read SUBSCRIPTION_PLANS; the hardcoded values below are only a
// first-paint fallback until this sync resolves. Every price-bearing field
// is synced (not just `price`) so strikethrough/discount copy can never
// contradict the live price, and derived fields are recomputed from the
// synced monthly price when the admin row does not carry them.
let pricingSyncInFlight = false;
export const syncSubscriptionPlans = async () => {
  // Polling 10 detik + focus + visibilitychange bisa memicu sync bersamaan;
  // tanpa guard, respons lama yang datang belakangan menimpa harga baru
  // admin (pricing/checkout/artikel sesaat beda). Satu sync saja berjalan.
  if (pricingSyncInFlight) return;
  pricingSyncInFlight = true;
  try {
    const res = await fetch('/api/pricing', { cache: 'no-store' });
    const data = await safeParseJson(res);
    // Tolak payload rusak/parsial: baris tanpa id/harga/durasi sah tidak
    // boleh mengganti fallback jadi NaN di pricing/checkout.
    const rows = res.ok && data?.success && Array.isArray(data.data)
      ? data.data.filter((p: any) => p && typeof p.id === 'string' && p.id
          && Number.isFinite(Number(p.price)) && Number(p.price) >= 0
          && Number(p.durationDays) > 0)
      : [];
    // Respons basi (updatedAt lebih lama dari yang sudah tampil) diabaikan.
    const stale = data?.updatedAt && pricingUpdatedAt && data.updatedAt < pricingUpdatedAt;
    if (rows.length > 0 && !stale) {
      data.data = rows;
      pricingSummary = data.summary || null;
      pricingUpdatedAt = data.updatedAt || '';
      // Ganti isi array yang sama: harga/nama/fitur/kuota dari Supabase,
      // termasuk paket custom admin dan paket nonaktif/habis.
      SUBSCRIPTION_PLANS.length = 0;
      SUBSCRIPTION_PLANS.push(...data.data);
      // Recompute strikethrough + discount from the synced monthly price
      // when the admin row omits them, so e.g. an annual price change can
      // never keep showing the old "Hemat 30%" / old original price.
      const monthly = SUBSCRIPTION_PLANS.find((p) => p.id === 'monthly');
      if (monthly && monthly.price > 0) {
        SUBSCRIPTION_PLANS.forEach((p) => {
          if (p.id === 'free_trial' || p.id === 'monthly') return;
          const months = Math.max(1, Math.round(p.durationDays / 30));
          const full = monthly.price * months;
          if (!p.originalPrice && full > p.price) p.originalPrice = full;
          if (p.originalPrice && p.originalPrice > p.price) {
            // Always recompute: an admin price edit must not leave a stale
            // discount label from the previous price (minor-bug target60).
            p.discountText = `Hemat ${Math.round((1 - p.price / p.originalPrice) * 100)}%`;
            if (/^Hemat \d+%$/.test(p.badge || '')) p.badge = p.discountText;
          } else if (p.originalPrice && p.originalPrice <= p.price) {
            delete p.originalPrice;
            if (/^Hemat \d+%$/.test(p.discountText || '')) delete p.discountText;
            if (/^Hemat \d+%$/.test(p.badge || '')) p.badge = '';
          }
        });
      }
      RENEWAL_PLANS.length = 0;
      RENEWAL_PLANS.push(...SUBSCRIPTION_PLANS.filter(p => p.id !== 'free_trial'));
      window.dispatchEvent(new CustomEvent('plans-updated', { detail: data }));
    }
  } catch (err) {
    console.error('Failed to sync plans', err);
  } finally {
    pricingSyncInFlight = false;
  }
  // Realtime ringan: polling 10 detik saat tab terlihat + saat fokus.
  if (!pricingPollingStarted && typeof window !== 'undefined') {
    pricingPollingStarted = true;
    window.setInterval(() => { if (!document.hidden) void syncSubscriptionPlans(); }, 10000);
    window.addEventListener('focus', () => void syncSubscriptionPlans());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void syncSubscriptionPlans(); });
  }
};

// Re-render hook for any surface that displays plan prices. Without a
// listener, a page mounted before the boot sync resolves keeps showing the
// hardcoded fallback prices while checkout (which re-syncs) shows the live
// admin prices — the pricing/checkout divergence. Call in Pricing,
// Checkout, AffiliateArticle, ProLanding, renewal UI.
export const useSubscriptionPlansVersion = (): number => {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const onUpdate = () => setVersion((v) => v + 1);
    window.addEventListener('plans-updated', onUpdate);
    void syncSubscriptionPlans();
    return () => window.removeEventListener('plans-updated', onUpdate);
  }, []);
  return version;
};

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'free_trial',
    name: 'Uji Coba Gratis',
    badge: 'Uji Coba 24 Jam',
    durationLabel: 'Aktif 24 jam sejak email terdaftar',
    durationShort: '24 Jam',
    durationDays: 1,
    durationHours: 24,
    price: 0,
    tagline: 'Coba semua fitur gratis, tanpa komitmen dan tanpa kartu kredit.',
    features: [
      'Akses penuh ke semua fitur unggulan',
      'Aktif 24 jam sejak email terdaftar',
      'Anggaran terencana dan banyak dompet',
      'Asisten keuangan AI dan bot Telegram',
      'Gratis, tanpa biaya tersembunyi'
    ]
  },
  {
    id: 'monthly',
    name: 'Paket Bulanan',
    badge: 'Fleksibel',
    durationLabel: 'Aktif 30 Hari',
    durationShort: '30 Hari',
    durationDays: 30,
    price: 49000,
    tagline: 'Pilihan fleksibel per bulan untuk mengelola arus kas pribadi.',
    features: [
      'Akses penuh ke semua fitur selama 30 hari',
      'Konsultasi dengan penasihat keuangan AI',
      'Pencatatan cepat melalui bot Telegram',
      'Sinkronisasi di banyak perangkat',
      'Pembaruan otomatis dan bantuan prioritas'
    ]
  },
  {
    id: 'semi_annual',
    name: 'Paket 6 Bulan',
    badge: 'Hemat 32%',
    discountText: 'Hemat 32%',
    durationLabel: 'Aktif 180 Hari',
    durationShort: '180 Hari',
    durationDays: 180,
    price: 199000,
    originalPrice: 294000,
    tagline: 'Pilihan hemat selama 6 bulan untuk membangun disiplin keuangan.',
    features: [
      'Akses penuh ke semua fitur selama 180 hari',
      'Lebih hemat dibanding paket bulanan',
      'Pelacak investasi saham dan logam mulia',
      'Panduan melunasi utang dari saldo terkecil',
      'Unduh laporan keuangan dalam format Excel dan PDF'
    ]
  },
  {
    id: 'annual',
    name: 'Paket 1 Tahun',
    badge: 'Paling Populer',
    discountText: 'Hemat 41%',
    durationLabel: 'Aktif 365 Hari',
    durationShort: '365 Hari',
    durationDays: 365,
    price: 349000,
    originalPrice: 588000,
    popular: true,
    tagline: 'Nilai terbaik, sekitar Rp29.083 per bulan, untuk kendali keuangan penuh.',
    features: [
      'Akses penuh ke semua fitur selama 365 hari',
      'Setara sekitar Rp29.083 per bulan',
      'Akses prioritas ke fitur AI terbaru',
      'Penyimpanan cadangan cloud tanpa batas',
      'Konsultasi dan bantuan prioritas 24/7'
    ]
  }
];

export const SELECTED_PLAN_KEY = 'pu_selected_plan';

export const saveSelectedPlan = (planId: SubscriptionPlanId): void => {
  try { localStorage.setItem(SELECTED_PLAN_KEY, planId); } catch {}
};

export const getSavedSelectedPlan = (): SubscriptionPlanId | null => {
  try {
    const saved = localStorage.getItem(SELECTED_PLAN_KEY) as SubscriptionPlanId | null;
    return saved && SUBSCRIPTION_PLANS.some((plan) => plan.id === saved) ? saved : null;
  } catch { return null; }
};

export const calculateSubscriptionExpiration = (
  planId: SubscriptionPlanId, 
  fromDate: Date = new Date(),
  extendFromExisting?: string // ISO string if extending currently active subscription
): { expiresAt: Date; expiresAtISO: string } => {
  const plan = SUBSCRIPTION_PLANS.find(p => p.id === planId) || SUBSCRIPTION_PLANS[0];
  
  let baseTime = fromDate.getTime();
  if (extendFromExisting) {
    const existingTime = new Date(extendFromExisting).getTime();
    if (existingTime > baseTime) {
      baseTime = existingTime; // Akumulasi sisa hari aktif yang belum habis
    }
  }

  let endTime: number;
  if (plan.id === 'free_trial' || plan.durationHours) {
    endTime = baseTime + (plan.durationHours || 24) * 60 * 60 * 1000;
  } else {
    endTime = baseTime + plan.durationDays * 24 * 60 * 60 * 1000;
  }

  const expiresAt = new Date(endTime);
  return {
    expiresAt,
    expiresAtISO: expiresAt.toISOString()
  };
};

// canonicalEmailKey/stripInvisibleChars: satu sumber di utils/auth
// (identitas sesi, profil, state dashboard, bahasa tidak boleh drift).
// Kunci perbandingan invoice: fullwidth/zero-width/kapital-kecil dari
// tautan kembali adalah invoice yang sama, bukan aktivasi baru.
export const invoiceIdKey = (id: unknown): string =>
  stripInvisibleChars(typeof id === 'string' || typeof id === 'number' ? String(id) : '').trim().toUpperCase();

// Baca registry invoice teraktivasi satu inbox, termasuk kunci ejaan
// alias lama se-inbox. Registry kanonis korup ditandai agar tidak
// ditimpa dari nol; registry alias korup dilewati (tidak terbaca,
// membekukan registry kanonis selamanya lebih buruk).
const readActivatedRegistry = (emailKey: string): { keys: Set<string>; canonicalCorrupt: boolean } => {
  const keys = new Set<string>();
  let canonicalCorrupt = false;
  if (!emailKey) return { keys, canonicalCorrupt };
  const registryKey = `auraledger_activated_invoices:${emailKey}`;
  const readOne = (key: string, freezeOnCorrupt: boolean) => {
    try {
      const rawReg = localStorage.getItem(key);
      if (!rawReg) return;
      const parsed = JSON.parse(rawReg);
      if (!Array.isArray(parsed)) { if (freezeOnCorrupt) canonicalCorrupt = true; return; }
      parsed.forEach((x: any) => {
        if (typeof x !== 'string' && typeof x !== 'number') return;
        const k = invoiceIdKey(x);
        if (k) keys.add(k);
      });
    } catch { if (freezeOnCorrupt) canonicalCorrupt = true; }
  };
  readOne(registryKey, true);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      if (k.startsWith('auraledger_activated_invoices:') && k !== registryKey &&
          canonicalEmailKey(k.slice('auraledger_activated_invoices:'.length)) === emailKey) {
        readOne(k, false);
      }
    }
  } catch { /* localStorage tidak bisa di-scan: kunci utama tetap dibaca */ }
  return { keys, canonicalCorrupt };
};

const writeActivatedRegistry = (emailKey: string, keys: Set<string>): void => {
  if (!emailKey) return;
  try {
    localStorage.setItem(
      `auraledger_activated_invoices:${emailKey}`,
      JSON.stringify([...keys].slice(0, 2000))
    );
  } catch { /* registry gagal tulis: riwayat tetap jadi bukti */ }
};

// Hanya record yang benar-benar mengaktifkan masa aktif yang memblokir
// aktivasi ulang. Record pending/expired/failed dari sync server untuk
// invoice yang sama tidak boleh membuat pembayaran sahnya tidak pernah
// aktif lokal. Status absen = record lama hasil aktivasi, tetap blokir.
const recordCountsAsActivated = (r: any): boolean => {
  const status = stripInvisibleChars(String(r?.status || '')).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!status) return true;
  return ['paid', 'success', 'successful', 'succeeded', 'free_trial', 'compensation', 'active'].includes(status);
};

// Status subscription/record yang membuktikan aktivasi pernah terjadi
// (termasuk sudah kedaluwarsa) vs terminal negatif/pending yang tidak
// boleh di-seed ke registry maupun ditulis sebagai masa aktif.
const normalizedStatus = (v: unknown): string =>
  stripInvisibleChars(String(v || '')).trim().toLowerCase().replace(/[\s-]+/g, '_');
const statusProvesActivation = (v: unknown): boolean => {
  const status = normalizedStatus(v);
  if (!status) return true; // record lama tanpa status
  return ['paid','success','successful','succeeded','free_trial','compensation','active','expired'].includes(status);
};
// Identitas akun yang sedang masuk TIDAK boleh diambil dari profil
// lokal semata: logout hanya membersihkan sesi/auth, lalu login akun B
// menulis user_id/sesi B tetapi profil lama A masih tertinggal. Profil
// A yang basi dulu membuat dashboard/checkout/sync tetap memakai nama,
// email, dan subscription A. Sesi auth yang belum kedaluwarsa adalah
// sumber identitas; tanpa sesi, user_id email adalah jalur legacy.
// Profil tanpa identitas auth dianggap sisa browser bersama, bukan
// akun yang sedang masuk.
const readRawProfile = (): any | null => {
  try {
    const raw = localStorage.getItem('auraledger_user_profile');
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
};
const currentIdentity = getCurrentAuthIdentity;
// Bukti subscription legacy tanpa ownerEmail memang milik inbox ini:
// profil se-inbox membawa salinan nested yang sama persis, atau
// riwayat pembayaran se-inbox memuat invoice yang sama. Tanpa bukti
// itu baris legacy di browser bersama bisa milik akun sebelumnya.
const legacySubscriptionProof = (sub: any, emailKey: string): boolean => {
  if (!emailKey || !sub || typeof sub !== 'object') return false;
  const sameInstant = (a: unknown, b: unknown): boolean => {
    const am = new Date(String(a || '')).getTime();
    const bm = new Date(String(b || '')).getTime();
    return Number.isFinite(am) && am === bm;
  };
  const profile = readRawProfile();
  const nested = profile?.subscription;
  if (profile && nested && typeof nested === 'object' &&
      canonicalEmailKey(profile.email) === emailKey &&
      nested.planId === sub.planId &&
      sameInstant(nested.expiresAt, sub.expiresAt)) {
    const nestedOwnerRaw = nested.ownerEmail;
    const nestedOwnerPresent = nestedOwnerRaw !== undefined && nestedOwnerRaw !== null &&
      !(typeof nestedOwnerRaw === 'string' && !stripInvisibleChars(nestedOwnerRaw).trim());
    if (!nestedOwnerPresent || canonicalEmailKey(nestedOwnerRaw) === emailKey) {
      const subInvoice = invoiceIdKey(sub.invoiceId);
      const nestedInvoice = invoiceIdKey(nested.invoiceId);
      if ((subInvoice || nestedInvoice)
        ? !!subInvoice && subInvoice === nestedInvoice
        : sameInstant(nested.startDate, sub.startDate)) return true;
    }
  }
  const subInvoice = invoiceIdKey(sub.invoiceId);
  if (!subInvoice) return false;
  try {
    const raw = localStorage.getItem('auraledger_payment_history');
    const history = raw ? JSON.parse(raw) : [];
    return Array.isArray(history) && history.some((r: any) =>
      invoiceIdKey(r?.invoiceId) === subInvoice &&
      canonicalEmailKey(r?.userEmail) === emailKey &&
      recordCountsAsActivated(r));
  } catch { return false; }
};

// Subscription global hanya milik akun ini bila ownerEmail kanonisnya
// sama, atau baris legacy tanpa owner terbukti milik inbox ini.
// ownerEmail yang hadir tetapi rusak BUKAN legacy: dulu canonical ''
// membuatnya dipercaya semua akun.
const subscriptionBelongsTo = (sub: any, emailKey: string, legacyProof = false): boolean => {
  if (!sub || typeof sub !== 'object' || Array.isArray(sub) || !emailKey) return false;
  const ownerRaw = sub.ownerEmail;
  const ownerPresent = ownerRaw !== undefined && ownerRaw !== null &&
    !(typeof ownerRaw === 'string' && !stripInvisibleChars(ownerRaw).trim());
  if (ownerPresent) return canonicalEmailKey(ownerRaw) === emailKey;
  return legacyProof;
};

export const hasUserUsedTrial = (email?: string): boolean => {
  const targetEmail = canonicalEmailKey(email || currentIdentity().email);
  if (!targetEmail) return false;

  try {
    const usedEmailsRaw = localStorage.getItem('auraledger_trial_used_emails');
    const usedEmails: string[] = usedEmailsRaw ? JSON.parse(usedEmailsRaw) : [];
    if (Array.isArray(usedEmails) && usedEmails.some((e: any) => canonicalEmailKey(e) === targetEmail)) {
      return true;
    }
  } catch (e) {
    console.error('Error checking trial used emails', e);
  }

  // Also check if current subscription or profile was ever registered or initialized
  try {
    // Hanya planId free_trial yang membuktikan trial terpakai: paket
    // berbayar hasil kupon Rp0 juga ber-price 0 dan tidak boleh
    // memblokir trial. Baris subscription lokal tidak membawa email,
    // jadi hanya dipercaya bila profil lokal memang milik email ini
    // (browser bersama: trial akun A tidak memblokir akun B; keputusan
    // akhir tetap server saat claim).
    const rawProfile = localStorage.getItem('auraledger_user_profile');
    const prof: UserProfile | null = rawProfile ? JSON.parse(rawProfile) : null;
    const profileIsTarget = !!prof && canonicalEmailKey(prof.email) === targetEmail;
    if (profileIsTarget && prof!.subscription?.planId === 'free_trial') {
      return true;
    }
    if (profileIsTarget) {
      const rawSub = localStorage.getItem('auraledger_subscription');
      if (rawSub) {
        const sub: UserSubscription = JSON.parse(rawSub);
        if (sub.planId === 'free_trial' && subscriptionBelongsTo(sub, targetEmail, legacySubscriptionProof(sub, targetEmail))) return true;
      }
    }
  } catch (e) {
    console.error('Error checking trial in local storage', e);
  }

  return false;
};

export const markTrialAsUsed = (email: string): void => {
  const targetEmail = canonicalEmailKey(email);
  if (!targetEmail) return;

  try {
    const usedEmailsRaw = localStorage.getItem('auraledger_trial_used_emails');
    const parsedUsed = usedEmailsRaw ? JSON.parse(usedEmailsRaw) : [];
    if (!Array.isArray(parsedUsed)) return; // korup: jangan timpa dari nol
    const usedEmails = [...new Set(parsedUsed.map((e: any) => canonicalEmailKey(e)).filter(Boolean))];
    if (!usedEmails.includes(targetEmail)) usedEmails.push(targetEmail);
    localStorage.setItem('auraledger_trial_used_emails', JSON.stringify(usedEmails.slice(-2000)));
  } catch (e) {
    console.error('Error saving trial used email', e);
  }
};

// Available plans for renewal/upgrade (strictly paid plans, no trial)
export const RENEWAL_PLANS: SubscriptionPlan[] = SUBSCRIPTION_PLANS.filter(p => p.id !== 'free_trial');

// Terapkan langganan versi server ke salinan lokal. Server yang
// menentukan plan, harga, dan masa berlaku; client hanya menampilkan.
export const applyServerSubscription = (serverSub: any): UserSubscription | null => {
  if (!serverSub || !SUBSCRIPTION_PLANS.some(p => p.id === serverSub.planId)) return null;
  const subscription: UserSubscription = {
    planId: serverSub.planId,
    planName: serverSub.planName || SUBSCRIPTION_PLANS.find(p => p.id === serverSub.planId)!.name,
    price: Number(serverSub.price || 0),
    durationDays: Number(serverSub.durationDays || 0),
    durationHours: serverSub.durationHours,
    startDate: serverSub.startDate,
    expiresAt: serverSub.expiresAt,
    status: new Date(serverSub.expiresAt).getTime() > Date.now() ? 'active' : 'expired',
    paymentMethod: serverSub.paymentMethod,
    invoiceId: serverSub.invoiceId,
  };
  localStorage.setItem('auraledger_subscription', JSON.stringify(subscription));
  try {
    const raw = localStorage.getItem('auraledger_user_profile');
    if (raw) {
      const profile = JSON.parse(raw);
      profile.subscription = subscription;
      localStorage.setItem('auraledger_user_profile', JSON.stringify(profile));
    }
  } catch { /* profil lokal belum ada */ }
  if (subscription.planId === 'free_trial') {
    const email = localStorage.getItem('auraledger_user_id') || '';
    if (email) markTrialAsUsed(email);
  }
  return subscription;
};

// Klaim trial 24 jam ke server: sekali per email, jam server.
export const claimTrialFromServer = async (
  email: string,
  name?: string,
  city?: string
): Promise<{ ok: boolean; subscription: UserSubscription | null; error?: string; code?: string }> => {
  try {
    const res = await fetch('/api/user/trial/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
      body: JSON.stringify({ email: email.trim().toLowerCase(), name, city }),
    });
    const data = await safeParseJson(res);
    const subscription = applyServerSubscription(data?.subscription);
    if (res.ok && data?.success && subscription) return { ok: true, subscription };
    return { ok: false, subscription, error: data?.error || 'Uji coba gratis belum bisa diaktifkan.', code: data?.code };
  } catch {
    return { ok: false, subscription: null, error: 'Gagal terhubung ke server untuk mengaktifkan uji coba gratis.' };
  }
};

export const saveUserRegistration = (
  name: string,
  email: string,
  planId: SubscriptionPlanId,
  city?: string,
  serverSubscription?: UserSubscription | null
): UserProfile => {
  const plan = SUBSCRIPTION_PLANS.find(p => p.id === planId) || SUBSCRIPTION_PLANS[0];
  const now = new Date();
  const cleanEmail = stripInvisibleChars(String(email || '')).trim().toLowerCase().replace(/\.+$/, '');

  // Pendaftaran tidak pernah mengaktifkan paket sendiri: trial aktif
  // hanya dari klaim server, paket berbayar hanya callback Duitku
  // terverifikasi. Tanpa langganan server, statusnya kedaluwarsa
  // sampai checkout/klaim selesai.
  const subscription: UserSubscription = serverSubscription || {
    planId: plan.id,
    planName: plan.name,
    price: plan.price,
    durationDays: plan.durationDays,
    durationHours: plan.durationHours,
    startDate: now.toISOString(),
    expiresAt: now.toISOString(),
    status: 'expired',
    ownerEmail: cleanEmail
  };

  const userProfile: UserProfile = {
    name,
    email: cleanEmail,
    job: 'Pengguna Portal Uang',
    city,
    lastLoginAt: now.toISOString(),
    subscription,
    createdAt: now.toISOString()
  };

  localStorage.setItem('auraledger_user_id', cleanEmail);
  localStorage.setItem('auraledger_user_profile', JSON.stringify(userProfile));
  localStorage.setItem('auraledger_subscription', JSON.stringify(subscription));
  
  // Track this user to backend so admin can see
  fetch('/api/admin/track-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
    body: JSON.stringify(userProfile)
  }).catch(e => console.error('Failed to sync user to backend', e));

  return userProfile;
};

export const activateUserPlan = (
  planId: SubscriptionPlanId,
  paymentMethod: string = 'QRIS',
  customAmount?: number,
  invoiceId?: string,
  options?: { expiresAt?: string; bonusDays?: number; planDurationDays?: number }
): { profile: UserProfile; subscription: UserSubscription; paymentRecord: PaymentRecord } => {
  const plan = SUBSCRIPTION_PLANS.find(p => p.id === planId) || SUBSCRIPTION_PLANS[0];
  const now = new Date();
  const currentProfile = getUserProfile();
  const rawCurrentSub = getUserSubscription();
  // Subscription akun lain di browser bersama bukan basis stacking,
  // guard trial, maupun bukti alreadyActivated akun ini.
  const currentSub: UserSubscription = subscriptionBelongsTo(rawCurrentSub, canonicalEmailKey(currentProfile.email), true)
    ? rawCurrentSub
    : { planId: 'free_trial', planName: 'Uji Coba Gratis (24 Jam)', price: 0,
        durationDays: 1, durationHours: 24, startDate: now.toISOString(),
        expiresAt: now.toISOString(), status: 'expired' };
  const currentExpiryMs = new Date(currentSub.expiresAt).getTime();
  const isCurrentlyActive = Number.isFinite(currentExpiryMs) && currentExpiryMs > now.getTime();
  const emailKey = canonicalEmailKey(currentProfile.email);

  // Bonus/durasi snapshot wajib bilangan bulat persis dalam rentang:
  // floor/cap lama menyamarkan nilai korup (30,9 -> 30, 9999 -> 3650)
  // menjadi masa aktif yang tidak pernah dibayar/dijanjikan server.
  const strictDays = (v: unknown, min: number): number | null =>
    typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= 3650 ? v : null;
  const bonusDays = strictDays(options?.bonusDays, 0) ?? 0;
  const snapshotDurationDays = plan.id === 'free_trial'
    ? null
    : strictDays(options?.planDurationDays, 1);
  const serverExpiryMs = options?.expiresAt ? new Date(options.expiresAt).getTime() : NaN;

  // InvoiceId dinormalkan; tanpa invoiceId tetapi ada expiry server,
  // id deterministik dari paket+expiry agar retry aktivasi (respons
  // sukses hilang di jaringan) idempoten, bukan invoice acak baru yang
  // menumpuk masa aktif/riwayat lagi.
  const normalizedInvoiceId = stripInvisibleChars(String(invoiceId || '')).trim();
  const invId = normalizedInvoiceId ||
    (Number.isFinite(serverExpiryMs) && serverExpiryMs > 0
      ? `SRV-${plan.id}-${emailKey}-${serverExpiryMs}`
      : `INV-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`);

  // Registry invoice yang sudah pernah diaktivasi lokal untuk email ini.
  // Guard lama hanya membandingkan subscription aktif saat ini: tautan
  // kembali invoice lama yang dibuka sesudah masa aktif habis, atau
  // sesudah user membeli paket lain (invoiceId subscription tertimpa),
  // mengaktifkan durasi+bonus penuh lagi dari satu pembayaran yang sama.
  // Riwayat pembayaran saja tidak cukup (terpotong 20-50 baris).
  const invKey = invoiceIdKey(invId);
  const { keys: registryKeys, canonicalCorrupt: registryCorrupt } = readActivatedRegistry(emailKey);
  let history: PaymentRecord[] = [];
  let historyCorrupt = false;
  try {
    const raw = localStorage.getItem('auraledger_payment_history');
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) history = parsed; else historyCorrupt = true;
  } catch { historyCorrupt = true; /* riwayat korup: jangan tulis ulang dari nol */ }
  const existingRecord = history.find(r =>
    invoiceIdKey(r?.invoiceId) === invKey &&
    recordCountsAsActivated(r) &&
    (!r?.userEmail || canonicalEmailKey(r.userEmail) === emailKey));
  const genericTrialId = invKey === 'UJI-COBA-GRATIS';
  const alreadyActivated =
    registryKeys.has(invKey) ||
    !!existingRecord ||
    (invoiceIdKey(currentSub.invoiceId) === invKey &&
      (isCurrentlyActive || (plan.id !== 'free_trial' && !genericTrialId)));

  const returnCurrent = (): { profile: UserProfile; subscription: UserSubscription; paymentRecord: PaymentRecord } => ({
    profile: currentProfile,
    subscription: currentSub,
    paymentRecord: existingRecord || {
      id: 'pay_existing', invoiceId: invId, date: now.toISOString(),
      planId: currentSub.planId, planName: currentSub.planName,
      amount: currentSub.price, originalAmount: currentSub.price,
      discount: 0, method: currentSub.paymentMethod || paymentMethod,
      status: currentSub.planId === 'free_trial' ? 'free_trial' : 'paid',
      userEmail: currentProfile.email, userName: currentProfile.name,
    },
  });

  // Tanpa email pemilik yang sah tidak ada aktivasi lokal sama sekali:
  // registry email kosong/identitas rusak membuka restack invoice lama
  // sesudah login. Checkout sudah menjaga jalur berbayar; trial/kupon
  // Rp0 yang memanggil langsung ikut tertutup di sini.
  if (!emailKey) return returnCurrent();

  if (alreadyActivated) {
    if (plan.id === 'free_trial') markTrialAsUsed(currentProfile.email);
    return returnCurrent();
  }

  // Trial tidak boleh menimpa paket berbayar yang masih aktif (downgrade
  // masa aktif tahunan jadi 24 jam). Subscription bawaan phantom tanpa
  // invoiceId bukan paket berbayar sungguhan.
  if (plan.id === 'free_trial' && isCurrentlyActive &&
      currentSub.planId !== 'free_trial' && currentSub.invoiceId) {
    markTrialAsUsed(currentProfile.email);
    return returnCurrent();
  }

  // Stacking hanya di atas subscription sungguhan (ber-invoiceId):
  // fallback bawaan getUserSubscription adalah trial phantom 24 jam,
  // menumpuk di atasnya memberi hari gratis yang tidak dibayar.
  const extendFrom = (isCurrentlyActive && plan.id !== 'free_trial' && currentSub.invoiceId)
    ? currentSub.expiresAt : undefined;
  const baseExpiry = snapshotDurationDays !== null
    ? new Date(Math.max(now.getTime(), extendFrom ? currentExpiryMs : 0) +
        snapshotDurationDays * 24 * 60 * 60 * 1000)
    : calculateSubscriptionExpiration(planId, now, extendFrom).expiresAt;
  // Expiry server menang, tetapi nilai korup jauh masa depan (tahun
  // 9999) tidak dipercaya: batas absolut ~21 tahun dari sekarang
  // (stacking sah maksimum durasi+bonus 3650+3650 hari + sisa lama).
  const serverExpirySane = Number.isFinite(serverExpiryMs) && serverExpiryMs > 0 &&
    serverExpiryMs <= now.getTime() + 8000 * 24 * 60 * 60 * 1000;
  const expiresAtISO = serverExpirySane
    ? new Date(serverExpiryMs).toISOString()
    : new Date(baseExpiry.getTime() + bonusDays * 24 * 60 * 60 * 1000).toISOString();
  // Nominal korup (NaN/negatif/string dari transaksi) tidak masuk
  // subscription/riwayat; jatuh ke harga paket tersync.
  const actualAmount = typeof customAmount === 'number' && Number.isFinite(customAmount) && customAmount >= 0
    ? Math.round(customAmount)
    : plan.price;

  if (plan.id === 'free_trial') {
    markTrialAsUsed(currentProfile.email);
  }

  const subscription: UserSubscription = {
    planId: plan.id,
    planName: plan.name,
    price: actualAmount,
    durationDays: (snapshotDurationDays ?? plan.durationDays ?? 0) + bonusDays,
    durationHours: plan.durationHours,
    startDate: now.toISOString(),
    expiresAt: expiresAtISO,
    status: 'active',
    paymentMethod,
    invoiceId: invId,
    ownerEmail: currentProfile.email
  };

  const userProfile: UserProfile = {
    ...currentProfile,
    subscription
  };

  localStorage.setItem('auraledger_subscription', JSON.stringify(subscription));
  localStorage.setItem('auraledger_user_profile', JSON.stringify(userProfile));
  try {
    // Registry korup tidak ditimpa dari nol (semua invoice lama akan
    // bisa mengaktifkan lagi); riwayat tetap jadi bukti aktivasi ini.
    if (!registryCorrupt) {
      writeActivatedRegistry(emailKey, new Set([invKey, ...registryKeys]));
    }
  } catch { /* registry gagal tulis: riwayat tetap jadi bukti */ }

  const originalAmount = Math.max(plan.originalPrice || plan.price, actualAmount);
  const paymentRecord: PaymentRecord = {
    id: 'pay_' + invId,
    invoiceId: invId,
    date: new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(now),
    planId: plan.id,
    planName: plan.name,
    amount: actualAmount,
    originalAmount,
    discount: Math.max(0, originalAmount - actualAmount),
    method: paymentMethod,
    status: plan.id === 'free_trial' ? 'free_trial' : 'paid',
    userEmail: currentProfile.email,
    userName: currentProfile.name
  };

  try {
    if (historyCorrupt) throw new Error('payment history corrupt');
    const nextHistory = [paymentRecord, ...history.filter(r =>
      !(invoiceIdKey(r?.invoiceId) === invKey &&
        (!r?.userEmail || canonicalEmailKey(r.userEmail) === emailKey)))];
    localStorage.setItem('auraledger_payment_history', JSON.stringify(nextHistory.slice(0, 20)));
  } catch (e) {
    console.error('Failed to update payment history', e);
  }

  return { profile: userProfile, subscription, paymentRecord };
};

export const getPaymentHistory = (): PaymentRecord[] => {
  try {
    const existingRaw = localStorage.getItem('auraledger_payment_history');
    if (existingRaw) {
      const parsed = JSON.parse(existingRaw);
      // Riwayat korup/bukan array tidak mengarang record paid phantom.
      if (!Array.isArray(parsed)) return [];
      // Browser bersama: riwayat akun lain tetap tersimpan (bukti
      // registry) tetapi tidak tampil sebagai riwayat akun ini.
      // Tanpa identitas auth tidak ada riwayat yang boleh tampil;
      // record tanpa email juga tidak diklaim akun yang sedang masuk.
      const profileKey = currentIdentity().key;
      if (!profileKey) return [];
      return parsed.filter((r: any) =>
        canonicalEmailKey(r?.userEmail) === profileKey);
    }
  } catch (e) {
    console.error('Failed to read payment history', e);
    return [];
  }

  // Fallback initial record hanya dari subscription yang terbukti
  // milik identitas saat ini. Subscription phantom/anonim tidak
  // mengarang riwayat trial/paid.
  const identity = currentIdentity();
  if (!identity.key) return [];
  const sub = getUserSubscription();
  const profile = getUserProfile();
  if (sub.status === 'expired' && !sub.invoiceId) return [];
  return [
    {
      id: 'pay_init',
      invoiceId: sub.invoiceId || `INV-${new Date().getFullYear()}01-0001`,
      date: new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(sub.startDate)),
      planId: sub.planId,
      planName: sub.planName,
      amount: sub.price,
      originalAmount: sub.price,
      discount: 0,
      method: sub.paymentMethod || (sub.price === 0 ? 'Uji Coba Gratis' : 'QRIS'),
      status: sub.price === 0 ? 'free_trial' : 'paid',
      userEmail: identity.email,
      userName: profile.name
    }
  ];
};

export const getUserSubscription = (): UserSubscription => {
  const phantomExpired = (): UserSubscription => ({ planId: 'free_trial', planName: 'Uji Coba Gratis (24 Jam)', price: 0,
    durationDays: 1, durationHours: 24, startDate: new Date().toISOString(),
    expiresAt: new Date().toISOString(), status: 'expired' });
  const identity = currentIdentity();
  if (!identity.key) return phantomExpired();
  try {
    const raw = localStorage.getItem('auraledger_subscription');
    if (raw) {
      const sub: UserSubscription = JSON.parse(raw);
      // Milik akun lain / legacy tanpa bukti / owner rusak di browser
      // bersama: jangan tampil/terpakai sebagai masa aktif akun ini.
      if (!subscriptionBelongsTo(sub, identity.key, legacySubscriptionProof(sub, identity.key))) {
        return phantomExpired();
      }
      const expiryMs = new Date(sub.expiresAt).getTime();
      const isExpired = !Number.isFinite(expiryMs) || expiryMs < Date.now();
      return {
        ...sub,
        status: isExpired ? 'expired' : 'active'
      };
    }
  } catch (e) {
    console.error('Failed to read subscription from localStorage', e);
  }

  // Tidak ada baris subscription: jangan karang trial aktif. Trial
  // hanya aktif sesudah claim server/registrasi menulis barisnya.
  return phantomExpired();
};

export const getUserProfile = (): UserProfile => {
  const identity = currentIdentity();
  const sub = getUserSubscription();
  const profile = readRawProfile();
  // Profil lokal hanya dipakai bila emailnya se-inbox dengan identitas
  // auth. Profil akun sebelumnya di browser bersama tidak boleh
  // menampilkan nama/email/subscription-nya untuk akun yang baru masuk.
  if (identity.key && profile && canonicalEmailKey(profile.email) === identity.key) {
    return {
      ...profile,
      name: typeof profile.name === 'string' && profile.name ? profile.name : identity.email.split('@')[0],
      email: profile.email,
      subscription: sub,
      createdAt: typeof profile.createdAt === 'string' && profile.createdAt
        ? profile.createdAt
        : new Date().toISOString(),
    } as UserProfile;
  }
  return {
    name: identity.email ? identity.email.split('@')[0] : 'Pengguna',
    email: identity.email,
    job: 'Pengguna Portal Uang',
    subscription: sub,
    createdAt: new Date().toISOString()
  };
};

export const getRemainingTimeDisplay = (expiresAtISO: string): { 
  text: string; 
  isExpired: boolean; 
  isUrgent: boolean;
  formattedExpiry: string;
} => {
  const now = Date.now();
  const expireDate = new Date(expiresAtISO);
  const expireTime = expireDate.getTime();
  const diffMs = expireTime - now;

  const formattedExpiry = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(expireDate);

  if (diffMs <= 0) {
    return {
      text: 'Masa aktif telah berakhir',
      isExpired: true,
      isUrgent: true,
      formattedExpiry
    };
  }

  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays >= 1) {
    return {
      text: `${diffDays} hari lagi`,
      isExpired: false,
      isUrgent: diffDays <= 2,
      formattedExpiry
    };
  } else {
    return {
      text: `${diffHours} jam ${diffMins} menit lagi`,
      isExpired: false,
      isUrgent: true,
      formattedExpiry
    };
  }
};

export interface ServerSubscriptionSyncResult {
  subscription: UserSubscription | null;
  invoices: PaymentRecord[];
  compensationNotice: {
    id: string;
    bonusDays: number;
    reason: string;
    newExpiresAt: string;
    createdAt: string;
  } | null;
}

export const syncUserSubscriptionFromServer = async (email?: string): Promise<ServerSubscriptionSyncResult | null> => {
  try {
    const identity = currentIdentity();
    const profile = getUserProfile();
    const targetEmail = (email || identity.email || profile.email || '').trim().toLowerCase();
    const targetKey = canonicalEmailKey(targetEmail);
    // Sync hanya untuk identitas auth yang sedang masuk. Email eksplisit
    // akun lain / sync anonim tidak boleh menarik subscription+riwayat
    // akun itu ke browser bersama atau menimpa akun saat ini.
    if (!targetKey || !identity.key || identity.key !== targetKey) return null;

    const res = await fetch(`/api/user/subscription-status?email=${encodeURIComponent(targetEmail)}`, { headers: userAuthHeaders() });
    const data = await safeParseJson(res);
    if (!data?.success) return null;
    // Akun bisa berganti selama fetch berjalan: hasil sync akun lama
    // tidak boleh menimpa profil/subscription/riwayat akun baru.
    const profileAfter = getUserProfile();
    const identityAfter = currentIdentity();
    if (!identityAfter.key || identityAfter.key !== targetKey ||
        canonicalEmailKey(profileAfter.email) !== targetKey) return null;

    // Subscription server divalidasi sebelum ditulis/di-seed: planId
    // tak dikenal, expiry korup/9999, atau status terminal negatif
    // (refund/cancel/pending) bukan masa aktif dan bukan bukti
    // aktivasi. Expiry lampau yang sah tetap ditulis sebagai expired.
    const rawServerSub = data.subscription;
    const serverExpiryMs = rawServerSub ? new Date(rawServerSub.expiresAt).getTime() : NaN;
    const serverSubValid = !!rawServerSub &&
      SUBSCRIPTION_PLANS.some((pl) => pl.id === rawServerSub.planId) &&
      Number.isFinite(serverExpiryMs) && serverExpiryMs > 0 &&
      serverExpiryMs <= Date.now() + 8000 * 24 * 60 * 60 * 1000 &&
      statusProvesActivation(rawServerSub.status);
    const validServerSub: UserSubscription | null = serverSubValid ? {
      ...rawServerSub,
      price: typeof rawServerSub.price === 'number' && Number.isFinite(rawServerSub.price) && rawServerSub.price >= 0
        ? rawServerSub.price
        : (SUBSCRIPTION_PLANS.find((pl) => pl.id === rawServerSub.planId)?.price ?? 0),
      ownerEmail: profileAfter.email || targetEmail,
      status: serverExpiryMs < Date.now() ? 'expired' : 'active',
    } : null;

    if (validServerSub) {
      const serverSub: UserSubscription = validServerSub;
      localStorage.setItem('auraledger_subscription', JSON.stringify(serverSub));
      const updatedProfile: UserProfile = {
        ...profileAfter,
        // Ejaan profil yang terdaftar dipertahankan; alias target tidak
        // mengganti identitas tampilan akun.
        email: profileAfter.email || targetEmail,
        subscription: serverSub,
      };
      localStorage.setItem('auraledger_user_profile', JSON.stringify(updatedProfile));
    }

    // Invoice lunas dari server (mis. dibayar di perangkat lain) ikut
    // masuk registry lokal: riwayat terpotong 50 baris tidak boleh jadi
    // satu-satunya bukti sehingga tautan kembali invoice lama yang
    // sudah kedaluwarsa menumpuk masa aktif lagi. Record pending tidak
    // di-seed. Subscription server ber-invoiceId juga bukti aktivasi.
    const { keys: registryKeys, canonicalCorrupt } = readActivatedRegistry(targetKey);
    // Seed server di depan: writeActivatedRegistry memotong cap 2000
    // dari ekor, seed yang ditambah di akhir akan terbuang persis saat
    // registry penuh dan invoice lunas perangkat lain bisa restack.
    const seedKeys: string[] = [];
    const seedRegistry = (invoiceId: unknown) => {
      const k = invoiceIdKey(invoiceId);
      if (k && !seedKeys.includes(k)) seedKeys.push(k);
    };
    if (validServerSub?.invoiceId) seedRegistry(validServerSub.invoiceId);
    const serverInvoicesRaw: any[] = Array.isArray(data.invoices) ? data.invoices : [];
    serverInvoicesRaw.forEach((inv: any) => {
      if (recordCountsAsActivated(inv) &&
          (!inv?.userEmail || canonicalEmailKey(inv.userEmail) === targetKey)) {
        seedRegistry(inv?.invoiceId || inv?.id);
      }
    });
    const registryChanged = seedKeys.some((k) => !registryKeys.has(k));
    if (registryChanged && !canonicalCorrupt) {
      writeActivatedRegistry(targetKey, new Set([...seedKeys, ...registryKeys]));
    }

    if (Array.isArray(data.invoices) && data.invoices.length > 0) {
      // Riwayat korup tidak ditimpa dari nol oleh hasil sync.
      let existingHistory: PaymentRecord[] = [];
      let historyCorrupt = false;
      try {
        const raw = localStorage.getItem('auraledger_payment_history');
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) existingHistory = parsed; else historyCorrupt = true;
      } catch { historyCorrupt = true; }
      if (!historyCorrupt) {
        // Invoice server milik email lain tidak masuk riwayat akun ini.
        const serverInvoices: PaymentRecord[] = serverInvoicesRaw
          .filter((inv: any) => !inv?.userEmail || canonicalEmailKey(inv.userEmail) === targetKey)
          .map((inv: any) => ({ ...inv, userEmail: inv?.userEmail || targetEmail }));
        const mergedMap = new Map<string, PaymentRecord>();
        // Dedupe per invoice kanonis + inbox pemilik: ejaan fullwidth/
        // kapital invoice yang sama tidak dobel, record akun lain di
        // browser bersama tidak tertimpa record server akun ini.
        // Record yang membuktikan aktivasi (paid) tidak diturunkan
        // jadi pending oleh salinan basi dari sumber lain.
        const mergeKey = (item: any) =>
          `${invoiceIdKey(item?.invoiceId || item?.id)}|${canonicalEmailKey(item?.userEmail) || 'legacy-tanpa-email'}`;
        const mergePut = (item: PaymentRecord) => {
          const key = mergeKey(item);
          const prev = mergedMap.get(key);
          if (!prev || (!recordCountsAsActivated(prev) && recordCountsAsActivated(item))) {
            mergedMap.set(key, item);
          }
        };
        serverInvoices.forEach(mergePut);
        existingHistory.forEach(mergePut);
        const mergedList = Array.from(mergedMap.values());
        localStorage.setItem('auraledger_payment_history', JSON.stringify(mergedList.slice(0, 50)));
      }
    }

    return {
      subscription: validServerSub,
      invoices: serverInvoicesRaw.filter((inv: any) =>
        !inv?.userEmail || canonicalEmailKey(inv.userEmail) === targetKey),
      compensationNotice: data.compensationNotice || null,
    };
  } catch (err) {
    console.error('Failed to sync subscription from server', err);
    return null;
  }
};
