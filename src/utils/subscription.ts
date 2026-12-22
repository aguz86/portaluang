import { safeParseJson } from './safeFetch';
import { userAuthHeaders } from './auth';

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
export const syncSubscriptionPlans = async () => {
  try {
    const res = await fetch('/api/pricing', { cache: 'no-store' });
    const data = await safeParseJson(res);
    if (data?.success && Array.isArray(data.data) && data.data.length > 0) {
      pricingSummary = data.summary || null;
      pricingUpdatedAt = data.updatedAt || '';
      // Ganti isi array yang sama: harga/nama/fitur/kuota dari Supabase,
      // termasuk paket custom admin dan paket nonaktif/habis.
      SUBSCRIPTION_PLANS.length = 0;
      SUBSCRIPTION_PLANS.push(...data.data);
      RENEWAL_PLANS.length = 0;
      RENEWAL_PLANS.push(...SUBSCRIPTION_PLANS.filter(p => p.id !== 'free_trial'));
      window.dispatchEvent(new CustomEvent('plans-updated', { detail: data }));
    }
  } catch (err) {
    console.error('Failed to sync plans', err);
  }
  // Realtime ringan: polling 10 detik saat tab terlihat + saat fokus.
  if (!pricingPollingStarted && typeof window !== 'undefined') {
    pricingPollingStarted = true;
    window.setInterval(() => { if (!document.hidden) void syncSubscriptionPlans(); }, 10000);
    window.addEventListener('focus', () => void syncSubscriptionPlans());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void syncSubscriptionPlans(); });
  }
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

export const hasUserUsedTrial = (email?: string): boolean => {
  const targetEmail = (email || localStorage.getItem('auraledger_user_id') || '').trim().toLowerCase();
  if (!targetEmail) return false;

  try {
    const usedEmailsRaw = localStorage.getItem('auraledger_trial_used_emails');
    const usedEmails: string[] = usedEmailsRaw ? JSON.parse(usedEmailsRaw) : [];
    if (usedEmails.includes(targetEmail)) {
      return true;
    }
  } catch (e) {
    console.error('Error checking trial used emails', e);
  }

  // Also check if current subscription or profile was ever registered or initialized
  try {
    const rawSub = localStorage.getItem('auraledger_subscription');
    if (rawSub) {
      const sub: UserSubscription = JSON.parse(rawSub);
      if (sub.planId === 'free_trial' || sub.price === 0) {
        return true;
      }
    }
    const rawProfile = localStorage.getItem('auraledger_user_profile');
    if (rawProfile) {
      const prof: UserProfile = JSON.parse(rawProfile);
      if (prof.email?.toLowerCase() === targetEmail && prof.subscription) {
        if (prof.subscription.planId === 'free_trial' || prof.subscription.price === 0) {
          return true;
        }
      }
    }
  } catch (e) {
    console.error('Error checking trial in local storage', e);
  }

  return false;
};

export const markTrialAsUsed = (email: string): void => {
  const targetEmail = email.trim().toLowerCase();
  if (!targetEmail) return;

  try {
    const usedEmailsRaw = localStorage.getItem('auraledger_trial_used_emails');
    const usedEmails: string[] = usedEmailsRaw ? JSON.parse(usedEmailsRaw) : [];
    if (!usedEmails.includes(targetEmail)) {
      usedEmails.push(targetEmail);
      localStorage.setItem('auraledger_trial_used_emails', JSON.stringify(usedEmails));
    }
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
    status: 'expired'
  };

  const userProfile: UserProfile = {
    name,
    email,
    job: 'Pengguna Portal Uang',
    city,
    lastLoginAt: now.toISOString(),
    subscription,
    createdAt: now.toISOString()
  };

  localStorage.setItem('auraledger_user_id', email);
  localStorage.setItem('auraledger_user_profile', JSON.stringify(userProfile));
  localStorage.setItem('auraledger_subscription', JSON.stringify(subscription));
  
  // Track this user to backend so admin can see
  fetch('/api/admin/track-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(userProfile)
  }).catch(e => console.error('Failed to sync user to backend', e));

  return userProfile;
};

export const activateUserPlan = (
  planId: SubscriptionPlanId,
  paymentMethod: string = 'QRIS',
  customAmount?: number,
  invoiceId?: string
): { profile: UserProfile; subscription: UserSubscription; paymentRecord: PaymentRecord } => {
  const plan = SUBSCRIPTION_PLANS.find(p => p.id === planId) || SUBSCRIPTION_PLANS[0];
  const now = new Date();
  const currentProfile = getUserProfile();
  const currentSub = getUserSubscription();

  // If extending an active paid subscription, add duration on top of current expiresAt
  const isCurrentlyActive = new Date(currentSub.expiresAt).getTime() > now.getTime();
  const extendFrom = (isCurrentlyActive && plan.id !== 'free_trial') ? currentSub.expiresAt : undefined;

  const { expiresAtISO } = calculateSubscriptionExpiration(planId, now, extendFrom);
  const actualAmount = customAmount !== undefined ? customAmount : plan.price;
  const invId = invoiceId || `INV-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`;

  // If free trial was chosen, mark trial as used
  if (plan.id === 'free_trial') {
    markTrialAsUsed(currentProfile.email);
  }

  const subscription: UserSubscription = {
    planId: plan.id,
    planName: plan.name,
    price: actualAmount,
    durationDays: plan.durationDays,
    durationHours: plan.durationHours,
    startDate: now.toISOString(),
    expiresAt: expiresAtISO,
    status: 'active',
    paymentMethod,
    invoiceId: invId
  };

  const userProfile: UserProfile = {
    ...currentProfile,
    subscription
  };

  localStorage.setItem('auraledger_subscription', JSON.stringify(subscription));
  localStorage.setItem('auraledger_user_profile', JSON.stringify(userProfile));

  const paymentRecord: PaymentRecord = {
    id: 'pay_' + Date.now(),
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
    originalAmount: plan.originalPrice || plan.price,
    discount: (plan.originalPrice ? plan.originalPrice - actualAmount : (plan.price - actualAmount)),
    method: paymentMethod,
    status: plan.price === 0 ? 'free_trial' : 'paid',
    userEmail: currentProfile.email,
    userName: currentProfile.name
  };

  try {
    const existingRaw = localStorage.getItem('auraledger_payment_history');
    const history: PaymentRecord[] = existingRaw ? JSON.parse(existingRaw) : [];
    history.unshift(paymentRecord);
    localStorage.setItem('auraledger_payment_history', JSON.stringify(history.slice(0, 20)));
  } catch (e) {
    console.error('Failed to update payment history', e);
  }

  return { profile: userProfile, subscription, paymentRecord };
};

export const getPaymentHistory = (): PaymentRecord[] => {
  try {
    const existingRaw = localStorage.getItem('auraledger_payment_history');
    if (existingRaw) {
      return JSON.parse(existingRaw);
    }
  } catch (e) {
    console.error('Failed to read payment history', e);
  }

  // Fallback initial record
  const sub = getUserSubscription();
  const profile = getUserProfile();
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
      userEmail: profile.email,
      userName: profile.name
    }
  ];
};

export const getUserSubscription = (): UserSubscription => {
  try {
    const raw = localStorage.getItem('auraledger_subscription');
    if (raw) {
      const sub: UserSubscription = JSON.parse(raw);
      const isExpired = new Date(sub.expiresAt).getTime() < Date.now();
      return {
        ...sub,
        status: isExpired ? 'expired' : 'active'
      };
    }
  } catch (e) {
    console.error('Failed to read subscription from localStorage', e);
  }

  // Default fallback if not registered yet (24h free trial)
  const defaultExp = calculateSubscriptionExpiration('free_trial');
  return {
    planId: 'free_trial',
    planName: 'Uji Coba Gratis (24 Jam)',
    price: 0,
    durationDays: 1,
    durationHours: 24,
    startDate: new Date().toISOString(),
    expiresAt: defaultExp.expiresAtISO,
    status: 'active'
  };
};

export const getUserProfile = (): UserProfile => {
  try {
    const raw = localStorage.getItem('auraledger_user_profile');
    if (raw) {
      const profile: UserProfile = JSON.parse(raw);
      profile.subscription = getUserSubscription();
      return profile;
    }
  } catch (e) {
    console.error('Failed to read profile from localStorage', e);
  }

  const sub = getUserSubscription();
  const email = localStorage.getItem('auraledger_user_id') || 'caksuga86@gmail.com';
  return {
    name: email.split('@')[0] || 'Caksuga',
    email,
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
    const profile = getUserProfile();
    const targetEmail = (email || profile.email || localStorage.getItem('auraledger_user_id') || '').trim().toLowerCase();
    if (!targetEmail || !targetEmail.includes('@')) return null;

    const res = await fetch(`/api/user/subscription-status?email=${encodeURIComponent(targetEmail)}`, { headers: userAuthHeaders() });
    const data = await safeParseJson(res);
    if (!data?.success) return null;

    if (data.subscription) {
      const serverSub: UserSubscription = {
        ...data.subscription,
        status: new Date(data.subscription.expiresAt).getTime() < Date.now() ? 'expired' : 'active',
      };
      localStorage.setItem('auraledger_subscription', JSON.stringify(serverSub));
      const updatedProfile: UserProfile = {
        ...profile,
        email: targetEmail,
        subscription: serverSub,
      };
      localStorage.setItem('auraledger_user_profile', JSON.stringify(updatedProfile));
    }

    if (Array.isArray(data.invoices) && data.invoices.length > 0) {
      const existingHistory = getPaymentHistory();
      const serverInvoices: PaymentRecord[] = data.invoices;
      const mergedMap = new Map<string, PaymentRecord>();

      serverInvoices.forEach((inv) => {
        mergedMap.set(inv.invoiceId || inv.id, inv);
      });
      existingHistory.forEach((item) => {
        const key = item.invoiceId || item.id;
        if (!mergedMap.has(key)) {
          mergedMap.set(key, item);
        }
      });

      const mergedList = Array.from(mergedMap.values());
      localStorage.setItem('auraledger_payment_history', JSON.stringify(mergedList.slice(0, 50)));
    }

    return {
      subscription: data.subscription || null,
      invoices: data.invoices || [],
      compensationNotice: data.compensationNotice || null,
    };
  } catch (err) {
    console.error('Failed to sync subscription from server', err);
    return null;
  }
};

