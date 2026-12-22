import { useGlobalSettings } from './hooks/useGlobalSettings';
import { jakartaTodayStr } from './utils/format';
import { FaWhatsapp, FaTiktok, FaThreads, FaInstagram, FaYoutube, FaFacebook } from 'react-icons/fa6';
import React, { Suspense, lazy, useState, useEffect } from 'react';
import { Routes, Route, useNavigate, useLocation, Navigate } from 'react-router-dom';
import { 
  Account, 
  ActiveTab, 
  Bill, 
  BudgetCategory, 
  BudgetGroup, 
  generateId, 
  NetWorthSnapshot, 
  PaydayConfig, 
  SinkingFund, 
  ThemeMode, 
  Transaction,
  formatRupiah,
  Investment,
  NotificationSettings
} from './types';

import { 
  INITIAL_ACCOUNTS, 
  INITIAL_BILLS, 
  INITIAL_BUDGET_CATEGORIES, 
  INITIAL_NET_WORTH_SNAPSHOTS, 
  INITIAL_PAYDAY_CONFIG, 
  INITIAL_SINKING_FUNDS, 
  INITIAL_TRANSACTIONS,
  INITIAL_INVESTMENTS,
  INITIAL_NOTIFICATION_SETTINGS
} from './data/initialData';


import { Navbar } from './components/Navbar';
import { getUserProfile, syncUserSubscriptionFromServer, UserSubscription, SUBSCRIPTION_PLANS, useSubscriptionPlansVersion } from './utils/subscription';
import { canonicalEmailKey, getCurrentAuthIdentity, userAuthHeaders } from './utils/auth';
import { CompensationNoticeBanner, MaintenanceConfig, UserCompensationNotice } from './components/MaintenanceGate';
import { DashboardView } from './components/DashboardView';

// Subhalaman dan modal berat dimuat saat pertama dibuka. Dashboard utama
// tetap eager agar halaman pertama tidak berkedip, sedangkan charts,
// markdown, investasi, pengaturan, dan cadangan tidak membebani muatan awal.
const ZeroBasedBudgetView = lazy(() => import('./components/ZeroBasedBudgetView').then((m) => ({ default: m.ZeroBasedBudgetView })));
const TransactionsView = lazy(() => import('./components/TransactionsView').then((m) => ({ default: m.TransactionsView })));
const BillsView = lazy(() => import('./components/BillsView').then((m) => ({ default: m.BillsView })));
const SinkingFundsView = lazy(() => import('./components/SinkingFundsView').then((m) => ({ default: m.SinkingFundsView })));
const AccountsAndDebtView = lazy(() => import('./components/AccountsAndDebtView').then((m) => ({ default: m.AccountsAndDebtView })));
const NetWorthView = lazy(() => import('./components/NetWorthView').then((m) => ({ default: m.NetWorthView })));
const IncomePaydayView = lazy(() => import('./components/IncomePaydayView').then((m) => ({ default: m.IncomePaydayView })));
const FinancialReportsView = lazy(() => import('./components/FinancialReportsView').then((m) => ({ default: m.FinancialReportsView })));
const ProfileView = lazy(() => import('./components/ProfileView').then((m) => ({ default: m.ProfileView })));
const GuideView = lazy(() => import('./components/GuideView').then((m) => ({ default: m.GuideView })));
const InvestmentsView = lazy(() => import('./components/InvestmentsView').then((m) => ({ default: m.InvestmentsView })));
const SettingsView = lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })));

import { QuickAddModal } from './components/QuickAddModal';
const AiAdvisorModal = lazy(() => import('./components/AiAdvisorModal').then((m) => ({ default: m.AiAdvisorModal })));
const BackupModal = lazy(() => import('./components/BackupModal').then((m) => ({ default: m.BackupModal })));
import { ConfirmModal } from './components/ConfirmModal';
import { InstallAppBanner } from './components/InstallAppBanner';
const InstallAppModal = lazy(() => import('./components/InstallAppModal').then((m) => ({ default: m.InstallAppModal })));

const DashboardRouteFallback = () => (
  <div className="flex min-h-[320px] items-center justify-center rounded-3xl border border-slate-200 bg-white p-8" role="status" aria-label="Memuat halaman">
    <div className="flex flex-col items-center gap-3 text-slate-500">
      <div className="h-9 w-9 animate-spin rounded-full border-2 border-slate-200 border-t-[#2563EB]" />
      <span className="text-sm font-medium">Memuat halaman...</span>
    </div>
  </div>
);
import { usePWAInstall } from './hooks/usePWAInstall';
import { safeParseJson } from './utils/safeFetch';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { accentCssVars, getStoredAccent, getStoredThemeMode, getThemeMeta, normalizeAccent, normalizeThemeMode, persistAccent, persistThemeMode } from './utils/theme';
import { normalizeLanguage, useLanguage } from './i18n';

const LEGACY_LOCAL_STORAGE_KEY = 'auraledger_state_v1';

// State keuangan lokal wajib per akun. Kunci global lama membuat data
// akun A tampil di dashboard B sesudah ganti akun, lalu tersimpan dan
// ter-sync cloud sebagai data B. Identitas dari sesi auth (bukan profil
// basi, bukan id acak baru); tanpa identitas tidak ada state/cloud sync.
const getUserId = () => getCurrentAuthIdentity().email;
const stateStorageKey = (emailKey: string) =>
  emailKey ? `${LEGACY_LOCAL_STORAGE_KEY}:${emailKey}` : '';
const legacyStateBelongsTo = (emailKey: string): boolean => {
  if (!emailKey) return false;
  // Tiap sumber bukti terpisah: profil JSON korup tidak membatalkan
  // bukti subscription ber-owner akun ini (dan sebaliknya).
  try {
    const profile = JSON.parse(localStorage.getItem('auraledger_user_profile') || 'null');
    if (profile && typeof profile === 'object' && !Array.isArray(profile) &&
        canonicalEmailKey(profile.email) === emailKey) return true;
  } catch { /* profil korup: lanjut cek subscription */ }
  try {
    const sub = JSON.parse(localStorage.getItem('auraledger_subscription') || 'null');
    return !!sub && typeof sub === 'object' && !Array.isArray(sub) &&
      canonicalEmailKey(sub.ownerEmail) === emailKey;
  } catch { return false; }
};


const ensureUniqueIds = <T extends { id: string }>(items: T[] | undefined, prefix: string): T[] => {
  if (!items || !Array.isArray(items)) return [];
  const seen = new Set<string>();
  return items.map((item, idx) => {
    if (!item.id || seen.has(item.id)) {
      const uniqueId = `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 7)}`;
      seen.add(uniqueId);
      return { ...item, id: uniqueId };
    }
    seen.add(item.id);
    return item;
  });
};


const BillingView = () => {
  useSubscriptionPlansVersion();
  const monthly = SUBSCRIPTION_PLANS.find((p) => p.id === 'monthly');
  const priceLabel = monthly ? 'Rp' + Math.round(monthly.price).toLocaleString('id-ID') : '';
  return (
  <div className="p-8 bg-white border border-slate-200/80 rounded-3xl shadow-sm flex flex-col items-center justify-center text-center">
    <h2 className="text-2xl font-bold text-slate-900 mb-2">Kelola Langganan</h2>
    <p className="text-slate-500 mb-6 text-sm">Lihat paket dan harga terbaru, lalu lanjut ke pembayaran resmi.</p>
    <button
      onClick={() => (window.location.href = '/pricing')}
      className="px-6 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-xl transition-all shadow-md shadow-blue-600/20"
    >
      Lihat Paket{priceLabel ? ` (mulai ${priceLabel}/bln)` : ''}
    </button>
  </div>
  );
};

const BillingCheckoutView = () => (
  <div className="p-8 bg-white border border-slate-200/80 rounded-3xl flex flex-col items-center justify-center text-center max-w-md mx-auto mt-12 shadow-lg shadow-slate-900/5">
    <h2 className="text-2xl font-bold text-slate-900 mb-2">Pembayaran Portal Uang Pro</h2>
    <p className="text-slate-500 text-sm mb-8">Kamu akan diarahkan ke sistem pembayaran.</p>
    <div className="bg-slate-50 p-4 rounded-2xl mb-6 w-full text-left border border-slate-200/80">
      <div className="flex justify-between text-slate-600 text-sm mb-2">
        <span>Portal Uang Pro (1 Bulan)</span>
        <span className="tabular-nums font-semibold">Rp 49.000</span>
      </div>
      <div className="border-t border-slate-200 my-2 pt-2 flex justify-between font-bold text-slate-900">
        <span>Total</span>
        <span className="tabular-nums">Rp 49.000</span>
      </div>
    </div>
    <button
      onClick={() => (window.location.href = '/app/billing/success')}
      className="w-full py-3.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-xl transition-all shadow-md shadow-blue-600/20"
    >
      Bayar Sekarang
    </button>
  </div>
);

const BillingSuccessView = () => (
  <div className="p-8 bg-white border border-emerald-200 rounded-3xl flex flex-col items-center justify-center text-center max-w-md mx-auto mt-12 shadow-sm">
    <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mb-6">
      <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
      </svg>
    </div>
    <h2 className="text-2xl font-bold text-slate-900 mb-2">Pembayaran Berhasil!</h2>
    <p className="text-slate-500 text-sm mb-8">Terima kasih telah berlangganan Portal Uang Pro. Semua fitur premium sekarang telah aktif.</p>
    <button
      onClick={() => (window.location.href = '/app/dashboard')}
      className="px-6 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-xl transition-colors"
    >
      Kembali ke Dashboard
    </button>
  </div>
);

export default function DashboardApp() {
  const { settings } = useGlobalSettings();
  const navigate = useNavigate();
  const location = useLocation();
  const mainRef = React.useRef<HTMLElement>(null);
  const previousPathRef = React.useRef(location.pathname);
  const isBillingPaymentRoute = location.pathname.startsWith('/app/billing/');

  // Keyboard: pindah menu tidak memaksa pengguna Tab ulang melewati
  // sidebar/header. Fokus pindah ke konten utama hanya bila fokus lama
  // berada di navigasi/header atau hilang; fokus di form/modal tidak dicuri.
  useEffect(() => {
    if (previousPathRef.current === location.pathname) return;
    previousPathRef.current = location.pathname;
    const active = document.activeElement as HTMLElement | null;
    const focusInShell = !active || active === document.body || Boolean(active.closest('header, nav'));
    if (!focusInShell) return;
    const frame = requestAnimationFrame(() => {
      mainRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname]);
  const [socials, setSocials] = useState<any>({});
  const pwa = usePWAInstall();
  
  // Subscription Expiry Logic (synchronized with server on mount)
  const initialProfile = getUserProfile();
  const [liveSubscription, setLiveSubscription] = useState<UserSubscription | undefined>(initialProfile.subscription);
  const [maintenanceConfig, setMaintenanceConfig] = useState<MaintenanceConfig | null>(null);
  const [userCompensationNotice, setUserCompensationNotice] = useState<UserCompensationNotice | null>(null);

  const subStatus = liveSubscription?.status || 'active';
  const expiresAt = liveSubscription?.expiresAt ? new Date(liveSubscription.expiresAt).getTime() : Date.now();
  const isExpired = subStatus === 'expired' || Date.now() > expiresAt;
  const isTrial = liveSubscription?.planId === 'free_trial';
  const daysSinceExpiry = isExpired ? Math.floor((Date.now() - expiresAt) / (1000 * 60 * 60 * 24)) : -1;
  const inGracePeriod = isExpired && daysSinceExpiry >= 0 && daysSinceExpiry <= 7;
  const isBlocked = isExpired && daysSinceExpiry > 7;
  const canBackupWhenBlocked = isExpired && daysSinceExpiry >= 30;

  
  useEffect(() => {
    fetch('/api/public-settings')
      .then((res) => safeParseJson(res))
      .then(data => {
        if (data?.success) {
          if (data.socials) setSocials(data.socials);
          if (data.maintenanceConfig) setMaintenanceConfig(data.maintenanceConfig);
        }
      })
      .catch(console.error);

    syncUserSubscriptionFromServer().then((synced) => {
      if (synced?.subscription) {
        setLiveSubscription({
          ...synced.subscription,
          status: new Date(synced.subscription.expiresAt).getTime() < Date.now() ? 'expired' : 'active',
        });
      }
      if (synced?.compensationNotice) {
        setUserCompensationNotice(synced.compensationNotice);
      }
    });
  }, []);
  // Persistent state loader
  const identityKey = getCurrentAuthIdentity().key;
  const loadInitialState = () => {
    if (!identityKey) return null;
    try {
      const scoped = localStorage.getItem(stateStorageKey(identityKey));
      if (scoped) {
        const parsed = JSON.parse(scoped);
        // State ber-owner akun lain (salinan/korup) tidak ditampilkan.
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
            (!parsed.ownerEmail || canonicalEmailKey(parsed.ownerEmail) === identityKey)) return parsed;
        return null;
      }
      // Migrasi state global lama hanya bila terbukti milik akun ini
      // (profil se-inbox atau subscription ber-owner akun ini). State A
      // tanpa bukti untuk B tidak diklaim; cloud sync email B memulihkan
      // data B dari server.
      if (legacyStateBelongsTo(identityKey)) {
        const legacy = localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY);
        if (legacy) {
          const parsed = JSON.parse(legacy);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
              (!parsed.ownerEmail || canonicalEmailKey(parsed.ownerEmail) === identityKey)) {
            try {
              localStorage.setItem(stateStorageKey(identityKey), JSON.stringify({ ...parsed, ownerEmail: getUserId() }));
              // Kunci global dihapus sesudah migrasi terbukti: bukti
              // hanya profil/subscription saat ini, jadi state legacy
              // tanpa owner yang tertinggal akan diklaim ulang akun
              // berikutnya sesudah profil/subscription berganti miliknya.
              localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
            } catch { /* migrasi gagal: state lama tetap terbaca sesi ini */ }
            return parsed;
          }
        }
      }
    } catch (e) {
      console.warn('Failed to load state from localStorage:', e);
    }
    return null;
  };

  const savedState = loadInitialState();

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');

  const tabPathMap: Record<string, string> = {
    dashboard: '/app/dashboard',
    zero_based: '/app/budget',
    transactions: '/app/transactions',
    bills: '/app/bills',
    sinking_funds: '/app/goals',
    accounts_debt: '/app/accounts',
    investments: '/app/investments',
    net_worth: '/app/net-worth',
    payday: '/app/payday',
    reports: '/app/reports',
    guide: '/app/guide',
    settings: '/app/settings',
    profile: '/app/profile',
  };

  const handleSetActiveTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    const target = tabPathMap[tab] || `/app/${tab}`;
    navigate(target);
  };
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() =>
    getStoredThemeMode(identityKey)
  );
  const setThemeMode = React.useCallback((next: ThemeMode) => {
    const normalized = persistThemeMode(next, identityKey);
    setThemeModeState(normalized);
  }, [identityKey]);
  const activeThemeMeta = getThemeMeta(themeMode);
  const { lang: language, setLanguage } = useLanguage();
  const [accentColor, setAccentColorState] = useState<string>(() =>
    getStoredAccent(identityKey).id
  );
  const setAccentColor = React.useCallback((next: string) => {
    const accent = persistAccent(next, identityKey);
    setAccentColorState(accent.id);
  }, [identityKey]);
  const activeAccent = normalizeAccent(accentColor);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.userTheme = activeThemeMeta.id;
    root.dataset.themeDark = activeThemeMeta.isDark ? 'true' : 'false';
    if (activeThemeMeta.isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    return () => {
      root.classList.remove('dark');
      delete root.dataset.userTheme;
      delete root.dataset.themeDark;
    };
  }, [activeThemeMeta.id, activeThemeMeta.isDark]);

  const [accounts, setAccounts] = useState<Account[]>(() => ensureUniqueIds(savedState?.accounts || INITIAL_ACCOUNTS, 'acc'));
  const [budgetCategories, setBudgetCategories] = useState<BudgetCategory[]>(() => ensureUniqueIds(savedState?.budgetCategories || INITIAL_BUDGET_CATEGORIES, 'cat'));
  const [bills, setBills] = useState<Bill[]>(() => ensureUniqueIds(savedState?.bills || INITIAL_BILLS, 'bill'));
  const [sinkingFunds, setSinkingFunds] = useState<SinkingFund[]>(() => ensureUniqueIds(savedState?.sinkingFunds || INITIAL_SINKING_FUNDS, 'sf'));
  const [transactions, setTransactions] = useState<Transaction[]>(() => ensureUniqueIds(savedState?.transactions || INITIAL_TRANSACTIONS, 'tx'));
  const [paydayConfig, setPaydayConfig] = useState<PaydayConfig>(savedState?.paydayConfig || INITIAL_PAYDAY_CONFIG);
  const [netWorthSnapshots, setNetWorthSnapshots] = useState<NetWorthSnapshot[]>(() => ensureUniqueIds(savedState?.netWorthSnapshots || INITIAL_NET_WORTH_SNAPSHOTS, 'nw'));
  const [investments, setInvestments] = useState<Investment[]>(() => ensureUniqueIds(savedState?.investments || INITIAL_INVESTMENTS, 'inv'));
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>(savedState?.notificationSettings || INITIAL_NOTIFICATION_SETTINGS);
  const [marketPrices, setMarketPrices] = useState<Record<string, { price: number, loading: boolean }>>({});
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [cloudSynced, setCloudSynced] = useState(false);
  const userId = getUserId();
  // Ganti akun/logout di tab lain: dashboard tab ini masih memegang state
  // keuangan akun lama di memori. Muat ulang agar state itu tidak tetap
  // tampil atau teredit di bawah sesi akun baru.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key && !['auraledger_auth_session', 'auraledger_user_id', 'auraledger_auth_token'].includes(e.key)) return;
      if (getCurrentAuthIdentity().key !== identityKey) window.location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [identityKey]);
  const lastServerUpdatedAtRef = React.useRef<string | null>(null);
  const lastLocalMutationAtRef = React.useRef<number>(0);
  const skipNextCloudPushRef = React.useRef<boolean>(false);

  const applyServerStateSnapshot = React.useCallback((s: any, updatedAt?: string): boolean => {
    // Snapshot cloud ber-owner akun lain (respons tertukar/racun) tidak
    // boleh menimpa state akun yang sedang masuk.
    if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
    if (s.ownerEmail && canonicalEmailKey(s.ownerEmail) !== identityKey) return false;
    skipNextCloudPushRef.current = true;
    const syncedTheme = normalizeThemeMode(s.themeMode);
    persistThemeMode(syncedTheme, identityKey);
    setThemeModeState(syncedTheme);
    if (s.accentColor) setAccentColorState(normalizeAccent(s.accentColor).id);
    if (s.language) setLanguage(normalizeLanguage(s.language));
    setAccounts(ensureUniqueIds(s.accounts || INITIAL_ACCOUNTS, "acc"));
    setBudgetCategories(ensureUniqueIds(s.budgetCategories || INITIAL_BUDGET_CATEGORIES, "cat"));
    setBills(ensureUniqueIds(s.bills || INITIAL_BILLS, "bill"));
    setSinkingFunds(ensureUniqueIds(s.sinkingFunds || INITIAL_SINKING_FUNDS, "sf"));
    setTransactions(ensureUniqueIds(s.transactions || INITIAL_TRANSACTIONS, "tx"));
    setPaydayConfig(s.paydayConfig || INITIAL_PAYDAY_CONFIG);
    setNetWorthSnapshots(ensureUniqueIds(s.netWorthSnapshots || INITIAL_NET_WORTH_SNAPSHOTS, "nw"));
    setInvestments(ensureUniqueIds(s.investments || INITIAL_INVESTMENTS, "inv"));
    setNotificationSettings(s.notificationSettings || INITIAL_NOTIFICATION_SETTINGS);
    if (updatedAt) {
      lastServerUpdatedAtRef.current = updatedAt;
    }
    return true;
  }, [identityKey, setLanguage]);

  // Fetch from Cloud SQL on mount & refresh silently on tab focus / 20s interval
  useEffect(() => {
    let cancelled = false;
    const fetchCloud = async (quiet: boolean = false) => {
      if (!quiet) setIsCloudSyncing(true);
      try {
        if (!userId || getCurrentAuthIdentity().key !== identityKey) return;
        const since = quiet && lastServerUpdatedAtRef.current ? `?since=${encodeURIComponent(lastServerUpdatedAtRef.current)}` : '';
        const res = await fetch(`/api/sync/${encodeURIComponent(userId)}${since}`, { cache: 'no-store', headers: { 'x-user-id': userId, ...userAuthHeaders() } });
        const result = await safeParseJson(res);
        if (cancelled || getCurrentAuthIdentity().key !== identityKey) return;
        if (result?.success && result.unchanged) {
          if (result.updatedAt) lastServerUpdatedAtRef.current = String(result.updatedAt);
        } else if (result?.success && result.data) {
          const serverUpdatedAt = result.updatedAt ? String(result.updatedAt) : null;
          const isInitial = !quiet;
          const hasNewerServerData =
            serverUpdatedAt &&
            lastServerUpdatedAtRef.current &&
            new Date(serverUpdatedAt).getTime() > new Date(lastServerUpdatedAtRef.current).getTime() &&
            Date.now() - lastLocalMutationAtRef.current > 2500;

          if (isInitial || hasNewerServerData) {
            applyServerStateSnapshot(result.data, serverUpdatedAt || undefined);
          } else if (serverUpdatedAt && !lastServerUpdatedAtRef.current) {
            lastServerUpdatedAtRef.current = serverUpdatedAt;
          }
        }
      } catch (e) {
        if (!quiet) console.error("Failed to load from cloud:", e);
      } finally {
        if (!cancelled && !quiet) {
          setIsCloudSyncing(false);
          setCloudSynced(true);
        }
      }
    };

    fetchCloud(false);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        fetchCloud(true);
      }
    };
    // No fixed-interval polling: refetch on focus/visible only. Local changes
    // are pushed immediately by the save effect below.
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [userId, applyServerStateSnapshot]);

  useEffect(() => {
    const fetchMarketPrice = async (t: string) => {
      if (!t) return;
      setMarketPrices(prev => ({ ...prev, [t]: { ...prev[t], loading: true } }));
      try {
        const res = await fetch(`/api/market-price?ticker=${encodeURIComponent(t)}`);
        const data = await safeParseJson(res);
        if (data?.success && data.price) {
          setMarketPrices(prev => ({ ...prev, [t]: { price: data.price, loading: false } }));
        } else {
          setMarketPrices(prev => ({ ...prev, [t]: { price: prev[t]?.price || 0, loading: false } }));
        }
      } catch (err) {
        console.error(err);
        setMarketPrices(prev => ({ ...prev, [t]: { price: prev[t]?.price || 0, loading: false } }));
      }
    };

    investments.forEach(inv => {
      if (inv.ticker && !marketPrices[inv.ticker]) {
        fetchMarketPrice(inv.ticker);
      }
    });
  }, [investments]);

  // Modals state
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);

  useEffect(() => {
    // /app/transactions/new dan shortcut PWA ?action=new membuka Catat Cepat.
    const wantsNew = location.pathname === "/app/transactions/new"
      || new URLSearchParams(location.search).get("action") === "new";
    setIsQuickAddOpen(wantsNew);
  }, [location.pathname, location.search]);

  const handleQuickAddClose = () => {
    setIsQuickAddOpen(false);
    if (location.pathname === "/app/transactions/new"
      || new URLSearchParams(location.search).get("action") === "new") {
      navigate("/app/transactions");
    }
  };

  const [isAiAdvisorOpen, setIsAiAdvisorOpen] = useState(false);
  const [isBackupOpen, setIsBackupOpen] = useState(false);

  // Sync to localStorage & Cloud on change.
  // Skala: perubahan beruntun digabung 700ms, hanya payload terbaru yang
  // dikirim, tanpa dua POST bersamaan yang saling menimpa urutan.
  // Payload sama persis tidak dikirim ulang.
  const cloudPushTimerRef = React.useRef<number | null>(null);
  const cloudPushInFlightRef = React.useRef<boolean>(false);
  const cloudPushQueuedRef = React.useRef<string | null>(null);
  const lastPushedPayloadRef = React.useRef<string>('');

  const flushCloudPush = React.useCallback(async () => {
    if (cloudPushInFlightRef.current) return;
    const body = cloudPushQueuedRef.current;
    if (!body || !userId) return;
    cloudPushQueuedRef.current = null;
    cloudPushInFlightRef.current = true;
    try {
      const res = await fetch(`/api/sync/${encodeURIComponent(userId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-user-id": userId, ...userAuthHeaders() },
        body,
        keepalive: body.length < 60000,
      });
      const result = await safeParseJson(res).catch(() => null);
      if (result?.updatedAt) lastServerUpdatedAtRef.current = String(result.updatedAt);
      if (res.ok) lastPushedPayloadRef.current = body;
    } catch (e) {
      console.error("Failed to sync to cloud:", e);
      if (!cloudPushQueuedRef.current) cloudPushQueuedRef.current = body;
    } finally {
      cloudPushInFlightRef.current = false;
      if (cloudPushQueuedRef.current && cloudPushQueuedRef.current !== lastPushedPayloadRef.current) {
        void flushCloudPush();
      }
    }
  }, [userId]);

  useEffect(() => {
    const fullState = {
      ownerEmail: userId,
      themeMode,
      accentColor,
      language,
      accounts,
      budgetCategories,
      bills,
      sinkingFunds,
      transactions,
      paydayConfig,
      netWorthSnapshots,
      investments,
      notificationSettings,
    };
    try {
      if (!identityKey || getCurrentAuthIdentity().key !== identityKey) return;
      const body = JSON.stringify(fullState);
      localStorage.setItem(stateStorageKey(identityKey), body);
      if (skipNextCloudPushRef.current) {
        skipNextCloudPushRef.current = false;
        lastPushedPayloadRef.current = body;
        return;
      }
      if (cloudSynced && userId && body !== lastPushedPayloadRef.current) {
        lastLocalMutationAtRef.current = Date.now();
        cloudPushQueuedRef.current = body;
        if (cloudPushTimerRef.current) window.clearTimeout(cloudPushTimerRef.current);
        cloudPushTimerRef.current = window.setTimeout(() => { if (getCurrentAuthIdentity().key === identityKey) void flushCloudPush(); }, 700);
      }
    } catch (e) {
      console.error('Failed to save state to localStorage:', e);
    }
  }, [themeMode, accentColor, language, accounts, budgetCategories, bills, sinkingFunds, transactions, paydayConfig, netWorthSnapshots, investments, notificationSettings, cloudSynced, userId, flushCloudPush]);

  // Tab disembunyikan/ditutup: kirim antrean terakhir sekarang juga.
  useEffect(() => {
    const flushNow = () => {
      if (document.visibilityState === 'hidden' && cloudPushQueuedRef.current) void flushCloudPush();
    };
    document.addEventListener('visibilitychange', flushNow);
    window.addEventListener('pagehide', flushNow);
    return () => {
      document.removeEventListener('visibilitychange', flushNow);
      window.removeEventListener('pagehide', flushNow);
    };
  }, [flushCloudPush]);

  // Zero-Based Unassigned Pool calculation
  const totalPlannedIncome = budgetCategories
    .filter((c) => c.group === 'Pemasukan')
    .reduce((sum, c) => sum + c.planned, 0);

  const totalPlannedAllocations = budgetCategories
    .filter((c) => c.group !== 'Pemasukan')
    .reduce((sum, c) => sum + c.planned, 0);

  const unassignedCash = totalPlannedIncome - totalPlannedAllocations;

  // Due Bills Calculation (Unpaid and due within 3 days)
  const currentDayOfMonth = new Date().getDate();
  const hasDueBills = bills.some(bill => {
    if (bill.isPaid) return false;
    let daysUntilDue = bill.dueDate - currentDayOfMonth;
    if (daysUntilDue < 0) daysUntilDue += 30; // Approximation for next month
    return daysUntilDue <= 3;
  });

  // Automated Notification Sender
  useEffect(() => {
    if (!hasDueBills) return;

    const todayDateStr = jakartaTodayStr();
    const notifKey = identityKey ? `auraledger_last_notif_date:${identityKey}` : '';
    const lastSent = notifKey ? localStorage.getItem(notifKey) : todayDateStr;
    if (lastSent === todayDateStr) return; // Already sent today

    const sendNotifications = async () => {
      let sentAny = false;
      
      if (notificationSettings.pushEnabled && 'Notification' in window && Notification.permission === 'granted') {
        new Notification('Portal Uang: Tagihan Jatuh Tempo', {
          body: `Ada tagihan yang harus dibayar dalam ${notificationSettings.dueReminderDays || 3} hari ke depan. Cek tab Kalender Tagihan kamu.`
        });
        sentAny = true;
      }

      if (notificationSettings.telegramEnabled && notificationSettings.telegramChatId &&
          identityKey && getCurrentAuthIdentity().key === identityKey) {
        try {
          await fetch('/api/telegram/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
            body: JSON.stringify({
              chatId: notificationSettings.telegramChatId,
              message: `⚠️ Portal Uang Reminder:\n\nAda tagihan jatuh tempo dalam ${notificationSettings.dueReminderDays || 3} hari ke depan. Segera periksa aplikasimu.`
            })
          });
        } catch (e) {
          console.error("Failed to send telegram notification", e);
        }
      }

      if (sentAny) {
        if (notifKey) localStorage.setItem(notifKey, todayDateStr);
      }
    };

    // Small delay so it doesn't interrupt immediate load
    const timeout = setTimeout(() => sendNotifications(), 3000);
    return () => clearTimeout(timeout);
  }, [hasDueBills, notificationSettings]);

  // --- Handlers ---
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const requestConfirm = (title: string, message: string, onConfirm: () => void) => {
    setConfirmDialog({
      isOpen: true,
      title,
      message,
      onConfirm,
    });
  };

  const showToast = (message: string) => {
    setToastMessage(message);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Handlers for Categories
  const handleBulkUpdateCategories = (updates: { id: string, planned: number }[]) => {
    setBudgetCategories((prev) => {
      let newState = [...prev];
      for (const update of updates) {
        newState = newState.map(c => c.id === update.id ? { ...c, planned: update.planned } : c);
      }
      return newState;
    });
  };

  const handleUpdateCategory = (id: string, planned: number) => {
    const cat = budgetCategories.find((c) => c.id === id);
    if (!cat) return;
    
    if (cat.group !== 'Pemasukan') {
      const diff = planned - cat.planned;
      if (diff > 0 && unassignedCash < diff) {
        showToast(`Gagal mengubah: Saldo belum dialokasikan kurang Rp ${formatRupiah(diff - unassignedCash)}, naikkan rencana pemasukanmu atau kurangi nominal anggaran ini.`);
        return;
      }
    } else {
      const diff = planned - cat.planned;
      if (diff < 0 && unassignedCash + diff < 0) {
        showToast(`Gagal mengubah: Total dialokasikan tidak boleh melebihi rencana pemasukan.`);
        return;
      }
    }
    
    setBudgetCategories((prev) =>
      prev.map((c) => (c.id === id ? { ...c, planned } : c))
    );
  };

  const handleEditCategoryDetail = (id: string, group: BudgetGroup, name: string, planned: number) => {
    const cat = budgetCategories.find((c) => c.id === id);
    if (!cat) return;
    
    if (group !== 'Pemasukan') {
      const isOriginallyPemasukan = cat.group === 'Pemasukan';
      const diff = isOriginallyPemasukan ? planned : (planned - cat.planned);
      if (diff > 0 && unassignedCash < diff) {
        showToast(`Gagal mengubah: Saldo belum dialokasikan kurang Rp ${formatRupiah(diff - unassignedCash)}, naikkan rencana pemasukanmu atau kurangi nominal anggaran ini.`);
        return;
      }
    }

    setBudgetCategories((prev) =>
      prev.map((c) => (c.id === id ? { ...c, group, name, planned } : c))
    );

    if (cat.name !== name) {
      setTransactions((prev) =>
        prev.map((t) => (t.category === cat.name ? { ...t, category: name } : t))
      );
    }
  };

  const handleAddCategory = (group: BudgetGroup, name: string, planned: number) => {
    if (group !== 'Pemasukan' && unassignedCash < planned) {
      showToast(`Gagal menambah: saldo yang belum dialokasikan kurang Rp ${formatRupiah(planned - unassignedCash)}, naikkan rencana pemasukanmu atau kurangi nominal anggaran ini.`);
      return;
    }

    const newCat: BudgetCategory = {
      id: generateId('cat-user'),
      group,
      name,
      planned,
    };
    setBudgetCategories((prev) => [...prev, newCat]);
  };

  const handleDeleteCategory = (id: string) => {
    const cat = budgetCategories.find((c) => c.id === id);
    if (!cat) return;
    if (cat.group === 'Pemasukan' && unassignedCash - cat.planned < 0) {
      showToast("Gagal menghapus: Total dialokasikan tidak boleh melebihi rencana pemasukan.");
      return;
    }

    requestConfirm(
      "Hapus Jenis Anggaran",
      "Apakah kamu yakin ingin menghapus jenis anggaran ini? Tindakan ini tidak dapat dibatalkan.",
      () => {
        setBudgetCategories((prev) => prev.filter((c) => c.id !== id));
        showToast("Pos anggaran berhasil dihapus");
      }
    );
  };

  // Handlers for Transactions
  const handleAddTransaction = (tx: Omit<Transaction, 'id'>) => {
    const newTx: Transaction = {
      ...tx,
      id: generateId('tx'),
    };
    setTransactions((prev) => [newTx, ...prev]);

    // Update corresponding account balance if expense/income
    setAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id === tx.accountId) {
          if (tx.type === 'expense') {
            return { ...acc, balance: acc.category === 'asset' ? acc.balance - tx.amount : acc.balance + tx.amount };
          } else if (tx.type === 'income') {
            return { ...acc, balance: acc.category === 'asset' ? acc.balance + tx.amount : acc.balance - tx.amount };
          }
        }
        return acc;
      })
    );
    showToast("Transaksi berhasil disimpan!");
  };

  const handleDeleteTransaction = (id: string) => {
    requestConfirm(
      "Hapus Transaksi",
      "Apakah kamu yakin ingin menghapus transaksi ini? Saldo rekening tidak akan dikembalikan secara otomatis.",
      () => {
        setTransactions((prev) => prev.filter((t) => t.id !== id));
        showToast("Transaksi berhasil dihapus");
      }
    );
  };

  const handleToggleTransactionStatus = (id: string) => {
    setTransactions((prev) =>
      prev.map((t) => (t.id === id ? { ...t, status: t.status === 'cleared' ? 'pending' : 'cleared' } : t))
    );
  };

  // Handlers for Bills
  const handleToggleBillPaid = (billId: string) => {
    const targetBill = bills.find((b) => b.id === billId);
    if (!targetBill) return;

    if (!targetBill.isPaid) {
      // Auto log transaction for bill and deduct account balance
      const txId = generateId('tx');
      const newTx: Transaction = {
        id: txId,
        date: jakartaTodayStr(),
        amount: targetBill.amount,
        type: 'expense',
        category: targetBill.category,
        accountId: targetBill.accountId,
        payee: targetBill.name,
        notes: `Pembayaran tagihan rutin: ${targetBill.name}`,
        status: 'cleared',
      };

      setTransactions((prev) => [newTx, ...prev]);

      // Deduct balance from the source account
      setAccounts((prev) =>
        prev.map((acc) => {
          if (acc.id === targetBill.accountId) {
            return {
              ...acc,
              balance: acc.category === 'asset' ? acc.balance - targetBill.amount : acc.balance + targetBill.amount,
              updatedAt: new Date().toISOString(),
            };
          }
          return acc;
        })
      );

      setBills((prev) =>
        prev.map((b) =>
          b.id === billId
            ? { ...b, isPaid: true, paidTransactionId: txId, paidAt: new Date().toISOString() }
            : b
        )
      );

      const sourceAcc = accounts.find((a) => a.id === targetBill.accountId);
      showToast(`Tagihan "${targetBill.name}" ditandai lunas! Saldo ${sourceAcc?.name || 'rekening'} berhasil terpotong Rp ${formatRupiah(targetBill.amount)}.`);
    }
  };

  const handleRefundBillPaid = (billId: string) => {
    const targetBill = bills.find((b) => b.id === billId);
    if (!targetBill || !targetBill.isPaid) return;

    const sourceAcc = accounts.find((a) => a.id === targetBill.accountId);
    const sourceAccName = sourceAcc?.name || 'Rekening Sumber';

    requestConfirm(
      "Batalkan (Refund) Pembayaran Tagihan",
      `Apakah kamu yakin ingin membatalkan status lunas tagihan "${targetBill.name}"? Dana sebesar Rp ${formatRupiah(targetBill.amount)} akan dikembalikan ke ${sourceAccName} dan catatan transaksi terkait akan dihapus.`,
      () => {
        // 1. Kembalikan saldo ke rekening sumber sesuai nominalnya
        setAccounts((prev) =>
          prev.map((acc) => {
            if (acc.id === targetBill.accountId) {
              return {
                ...acc,
                balance: acc.category === 'asset' ? acc.balance + targetBill.amount : acc.balance - targetBill.amount,
                updatedAt: new Date().toISOString(),
              };
            }
            return acc;
          })
        );

        // 2. Hapus catatan transaksi yang dibuat saat lunas
        if (targetBill.paidTransactionId) {
          setTransactions((prev) => prev.filter((t) => t.id !== targetBill.paidTransactionId));
        } else {
          setTransactions((prev) => {
            const idx = prev.findIndex(
              (t) => t.payee === targetBill.name && t.amount === targetBill.amount && t.type === 'expense'
            );
            if (idx !== -1) {
              return prev.filter((_, i) => i !== idx);
            }
            return prev;
          });
        }

        // 3. Kembalikan status tagihan menjadi belum lunas
        setBills((prev) =>
          prev.map((b) =>
            b.id === billId
              ? { ...b, isPaid: false, paidTransactionId: undefined, paidAt: undefined }
              : b
          )
        );

        showToast(`Pembayaran tagihan "${targetBill.name}" dibatalkan! Dana Rp ${formatRupiah(targetBill.amount)} berhasil dikembalikan ke ${sourceAccName}.`);
      }
    );
  };

  const handleAddBill = (bill: Omit<Bill, 'id'>) => {
    const newBill: Bill = {
      ...bill,
      id: generateId('bill'),
    };
    setBills((prev) => [...prev, newBill]);
  };

  const handleDeleteBill = (id: string) => {
    requestConfirm(
      "Hapus Tagihan",
      "Apakah kamu yakin ingin menghapus tagihan ini?",
      () => {
        setBills((prev) => prev.filter((b) => b.id !== id));
        showToast("Tagihan berhasil dihapus");
      }
    );
  };

  // Handlers for Sinking Funds
  const handleAddSinkingFund = (fund: Omit<SinkingFund, 'id'>) => {
    const newFund: SinkingFund = {
      ...fund,
      id: generateId('sf'),
    };
    setSinkingFunds((prev) => [...prev, newFund]);
  };

  const handleDepositSinkingFund = (id: string, amount: number, accountId: string) => {
    setSinkingFunds((prev) =>
      prev.map((f) => (f.id === id ? { ...f, currentAmount: f.currentAmount + amount } : f))
    );
    // Decrease account balance
    setAccounts((prev) => 
      prev.map(a => a.id === accountId ? { ...a, balance: a.balance - amount } : a)
    );
    const targetFund = sinkingFunds.find((f) => f.id === id);
    if (targetFund) {
      handleAddTransaction({
        date: jakartaTodayStr(),
        amount,
        type: 'sinking_fund',
        category: targetFund.category,
        accountId: accountId,
        payee: `Sinking Deposit: ${targetFund.name}`,
        notes: `Deposited into ${targetFund.name}`,
        status: 'cleared',
      });
    }
  };

  const handleWithdrawSinkingFund = (id: string, amount: number, accountId: string) => {
    setSinkingFunds((prev) =>
      prev.map((f) => (f.id === id ? { ...f, currentAmount: Math.max(0, f.currentAmount - amount) } : f))
    );
    // Increase account balance
    setAccounts((prev) => 
      prev.map(a => a.id === accountId ? { ...a, balance: a.balance + amount } : a)
    );
  };

  const handleDeleteSinkingFund = (id: string) => {
    requestConfirm(
      "Hapus Pos Target",
      "Apakah kamu yakin ingin menghapus pos target ini?",
      () => {
        setSinkingFunds((prev) => prev.filter((f) => f.id !== id));
        showToast("Pos target berhasil dihapus");
      }
    );
  };

  // Handlers for Accounts
  const handleAddAccount = (acc: Omit<Account, 'id' | 'updatedAt'>) => {
    const newAcc: Account = {
      ...acc,
      id: generateId('acc'),
      updatedAt: jakartaTodayStr(),
    };
    setAccounts((prev) => [...prev, newAcc]);
  };

  const handleUpdateAccountBalance = (id: string, newBalance: number) => {
    setAccounts((prev) =>
      prev.map((a) => (a.id === id ? { ...a, balance: newBalance, updatedAt: jakartaTodayStr() } : a))
    );
    showToast("Saldo rekening berhasil disimpan");
  };

  const handleDeleteAccount = (id: string) => {
    const acc = accounts.find(a => a.id === id);
    if (!acc) return;
    
    const isLiability = acc.category === 'liability';
    const title = isLiability ? "Hapus Pinjaman/Kewajiban" : "Hapus Rekening";
    const message = isLiability 
      ? "Apakah kamu yakin ingin menghapus pinjaman/kewajiban ini? Transaksi yang terkait tidak akan ikut terhapus."
      : "Apakah kamu yakin ingin menghapus rekening ini? Transaksi yang terkait tidak akan ikut terhapus.";

    requestConfirm(
      title,
      message,
      () => {
        setAccounts((prev) => prev.filter((a) => a.id !== id));
        showToast(isLiability ? "Pinjaman berhasil dihapus" : "Rekening berhasil dihapus");
      }
    );
  };

  // Handlers for Net Worth Snapshots
  const handleAddNetWorthSnapshot = (snapshot: Omit<NetWorthSnapshot, 'id'>) => {
    const newSnapshot: NetWorthSnapshot = {
      ...snapshot,
      id: generateId('nw'),
    };
    setNetWorthSnapshots((prev) => [...prev, newSnapshot]);
  };

  const handleDeleteSnapshot = (id: string) => {
    requestConfirm(
      "Hapus Catatan Kekayaan",
      "Apakah kamu yakin ingin menghapus riwayat kekayaan bersih ini?",
      () => {
        setNetWorthSnapshots((prev) => prev.filter((s) => s.id !== id));
        showToast("Catatan kekayaan berhasil dihapus");
      }
    );
  };

  // Payday Execution
  const handleExecutePayday = (totalIncome: number) => {
    const today = jakartaTodayStr();
    // Log income deposit
    handleAddTransaction({
      date: today,
      amount: totalIncome,
      type: 'income',
      category: 'Primary Salary',
      accountId: accounts[0]?.id || 'acc-1',
      payee: 'Gajian Masuk',
      notes: 'Automated payday distribution execution',
      status: 'cleared',
    });

    // Execute rules
    paydayConfig.rules.forEach((rule) => {
      const ruleAmt = rule.type === 'fixed' ? rule.value : totalIncome * (rule.value / 100);
      handleAddTransaction({
        date: today,
        amount: ruleAmt,
        type: 'transfer',
        category: rule.categoryName,
        accountId: accounts[0]?.id || 'acc-1',
        payee: `Pembagian Gajian: ${rule.categoryName}`,
        notes: `Pembagian gaji otomatis`,
        status: 'cleared',
      });
    });
  };

  // Import / Reset
  const handleImportData = (importedData: any): boolean => {
    // Cadangan ber-owner akun lain tidak diimpor diam-diam ke akun ini
    // (cadangan lama tanpa owner tetap bisa diimpor manual oleh user).
    // Owner hadir tetapi rusak/kosong bukan cadangan lama: ditolak.
    // Identitas dicek ulang saat impor benar-benar diterapkan (file
    // dibaca async; akun bisa berganti di tengah), dan hasil ditolak
    // dikembalikan agar modal tidak menampilkan sukses palsu.
    const freshKey = getCurrentAuthIdentity().key;
    if (!freshKey || freshKey !== identityKey) {
      showToast('Akun berubah, impor dibatalkan. Ulangi dari akun yang sedang masuk.');
      return false;
    }
    if (importedData && 'ownerEmail' in importedData &&
        canonicalEmailKey(importedData.ownerEmail) !== identityKey) {
      showToast('Cadangan ini milik akun lain, tidak diimpor ke akun ini.');
      return false;
    }
    if (importedData.accounts) setAccounts(ensureUniqueIds(importedData.accounts, 'acc'));
    if (importedData.budgetCategories) setBudgetCategories(ensureUniqueIds(importedData.budgetCategories, 'cat'));
    if (importedData.bills) setBills(ensureUniqueIds(importedData.bills, 'bill'));
    if (importedData.sinkingFunds) setSinkingFunds(ensureUniqueIds(importedData.sinkingFunds, 'sf'));
    if (importedData.transactions) setTransactions(ensureUniqueIds(importedData.transactions, 'tx'));
    if (importedData.paydayConfig) setPaydayConfig(importedData.paydayConfig);
    if (importedData.netWorthSnapshots) setNetWorthSnapshots(ensureUniqueIds(importedData.netWorthSnapshots, 'nw'));
    if (Array.isArray(importedData.investments)) setInvestments(ensureUniqueIds(importedData.investments, 'inv'));
    return true;
  };

  const handleResetData = () => {
    requestConfirm(
      "Reset Semua Data",
      "Apakah kamu yakin ingin menghapus semua data dan mengembalikan aplikasi ke kondisi awal yang kosong? Tindakan ini tidak dapat dibatalkan.",
      () => {
        if (identityKey) {
          localStorage.removeItem(stateStorageKey(identityKey));
          localStorage.removeItem(`auraledger_last_notif_date:${identityKey}`);
          // State global lama milik akun ini ikut dihapus agar tidak
          // termigrasi balik sesudah reset; milik akun lain tidak disentuh.
          try {
            const legacy = JSON.parse(localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY) || 'null');
            if (legacy && typeof legacy === 'object' &&
                ((legacy.ownerEmail && canonicalEmailKey(legacy.ownerEmail) === identityKey) ||
                 (!legacy.ownerEmail && legacyStateBelongsTo(identityKey)))) {
              localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
            }
          } catch { /* state lama korup: biarkan, tidak termigrasi */ }
        }
        setAccounts(INITIAL_ACCOUNTS);
        setBudgetCategories(INITIAL_BUDGET_CATEGORIES);
        setBills(INITIAL_BILLS);
        setSinkingFunds(INITIAL_SINKING_FUNDS);
        setTransactions(INITIAL_TRANSACTIONS);
        setPaydayConfig(INITIAL_PAYDAY_CONFIG);
        setNetWorthSnapshots(INITIAL_NET_WORTH_SNAPSHOTS);
        setInvestments(INITIAL_INVESTMENTS);
        showToast("Semua data berhasil dihapus dan direset");
      }
    );
  };


  return (
    <div
      data-user-theme={activeThemeMeta.id}
      data-theme-dark={activeThemeMeta.isDark ? 'true' : 'false'}
      data-accent={activeAccent.id}
      style={accentCssVars(activeAccent)}
      className="min-h-screen user-theme-scope member-portal-shell bg-[#F4F7FC] text-slate-900 font-sans selection:bg-[#2563EB] selection:text-white flex flex-col antialiased transition-colors duration-200"
    >
      <a
        href="#main-app-container"
        onClick={(event) => {
          event.preventDefault();
          mainRef.current?.focus({ preventScroll: false });
          mainRef.current?.scrollIntoView({ block: 'start' });
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-xl focus:bg-[#2563EB] focus:px-4 focus:py-3 focus:text-sm focus:font-bold focus:text-white focus:shadow-xl"
      >
        Lewati ke konten utama
      </a>
      {/* Navigation Shell */}
      <Navbar
        isCloudSyncing={isCloudSyncing}
        themeMode={themeMode}
        setThemeMode={setThemeMode}
        onOpenQuickAdd={() => setIsQuickAddOpen(true)}
        onOpenAiAdvisor={() => setIsAiAdvisorOpen(true)}
        onOpenBackupModal={() => setIsBackupOpen(true)}
        onResetData={handleResetData}
        unassignedCash={unassignedCash}
        hasDueBills={hasDueBills}
        bills={bills}
        transactions={transactions}
        budgetCategories={budgetCategories}
        notificationSettings={notificationSettings}
        onOpenInstallModal={() => pwa.promptInstall()}
        isStandalone={pwa.isStandalone}
      />

      <div className="lg:pl-64 flex-1 flex flex-col min-w-0">
        <CompensationNoticeBanner
          maintenanceConfig={maintenanceConfig}
          userCompensationNotice={userCompensationNotice}
          onViewProfile={() => navigate('/app/profile')}
        />

        {inGracePeriod && !isBlocked && (
          <div className="bg-rose-50 border-b border-rose-200 px-4 py-3 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5 sm:mt-0" />
              <div className="text-sm">
                <span className="font-bold text-rose-700">
                  {isTrial ? "Masa Uji Coba Habis." : "Masa Berlangganan Habis."}
                </span>{' '}
                <span className="text-slate-700">
                  Kamu sedang dalam masa tenggang ({7 - daysSinceExpiry} hari tersisa). Mohon perpanjang langganan kamu untuk menghindari penutupan akses.
                </span>
              </div>
            </div>
            <button
              onClick={() => navigate('/checkout')}
              className="whitespace-nowrap px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-xl transition-colors shadow-sm"
            >
              Perpanjang Sekarang
            </button>
          </div>
        )}

        {/* Main Container */}
        <main ref={mainRef} id="main-app-container" tabIndex={-1} aria-label="Konten utama" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 pb-24 lg:pb-10 space-y-6 relative scroll-mt-24 focus:outline-none">
          {isBlocked ? (
            <div className="absolute inset-0 z-40 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="bg-white border border-slate-200 p-8 rounded-3xl max-w-md w-full shadow-2xl text-center space-y-6 animate-fadeIn">
                <div className="w-16 h-16 bg-rose-50 rounded-full flex items-center justify-center mx-auto">
                  <AlertTriangle className="w-8 h-8 text-rose-600" />
                </div>
                <div>
                  <h2 className="text-2xl font-extrabold text-slate-900 mb-2">Akses Terkunci</h2>
                  <p className="text-sm text-slate-500 leading-relaxed">
                    Masa tenggang kamu telah habis. Silakan perpanjang langganan untuk kembali mengakses data dan seluruh fitur canggih Portal Uang.
                  </p>
                </div>
                <div className="space-y-3 pt-2">
                  <button
                    onClick={() => navigate('/checkout')}
                    className="w-full py-3.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-xl transition-colors shadow-md shadow-blue-600/20"
                  >
                    Perpanjang Langganan
                  </button>
                  {canBackupWhenBlocked && (
                    <button
                      onClick={() => setIsBackupOpen(true)}
                      className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition-colors"
                    >
                      Backup Data kamu
                    </button>
                  )}
                </div>
                {canBackupWhenBlocked && (
                  <p className="text-[11px] text-slate-400 leading-tight">
                    Kamu tidak memperpanjang langganan lebih dari 30 hari, sehingga kami membuka akses cadangan jika kamu ingin mengamankan data kamu.
                  </p>
                )}
              </div>
            </div>
          ) : null}

          <div className={isBlocked ? "pointer-events-none blur-[2px] opacity-40 select-none" : ""}>
            <Suspense fallback={<DashboardRouteFallback />}>
            <Routes>


        <Route path="dashboard" element={
          <DashboardView
            accounts={accounts}
            investments={investments}
            marketPrices={marketPrices}
            transactions={transactions}
            budgetCategories={budgetCategories}
            bills={bills}
            sinkingFunds={sinkingFunds}
            unassignedCash={unassignedCash}
            setActiveTab={handleSetActiveTab}
            onOpenQuickAdd={() => setIsQuickAddOpen(true)}
            onOpenAiAdvisor={() => setIsAiAdvisorOpen(true)}
          />
        } />

        <Route path="budget" element={
          <ZeroBasedBudgetView
            budgetCategories={budgetCategories}
            transactions={transactions}
            onUpdateCategory={handleUpdateCategory}
            onEditCategoryDetail={handleEditCategoryDetail}
            onBulkUpdateCategories={handleBulkUpdateCategories}
            onAddCategory={handleAddCategory}
            onDeleteCategory={handleDeleteCategory}
            unassignedCash={unassignedCash}
            onRestoreBudget={(cats, txs) => {
              setBudgetCategories(ensureUniqueIds(cats, 'cat'));
              setTransactions(ensureUniqueIds(txs, 'tx'));
            }}
          />
        } />

        <Route path="transactions" element={
          <TransactionsView
            transactions={transactions}
            accounts={accounts}
            onAddTransaction={handleAddTransaction}
            onDeleteTransaction={handleDeleteTransaction}
            onToggleStatus={handleToggleTransactionStatus}
            onOpenQuickAdd={() => setIsQuickAddOpen(true)}
          />
        } />

        {/* Alias link Catat Cepat: route ini membuka QuickAdd (useEffect
            di atas), sebelumnya jatuh ke redirect dashboard. */}
        <Route path="transactions/new" element={
          <TransactionsView
            transactions={transactions}
            accounts={accounts}
            onAddTransaction={handleAddTransaction}
            onDeleteTransaction={handleDeleteTransaction}
            onToggleStatus={handleToggleTransactionStatus}
            onOpenQuickAdd={() => setIsQuickAddOpen(true)}
          />
        } />

        <Route path="bills" element={
          <BillsView
            bills={bills}
            accounts={accounts}
            onTogglePaid={handleToggleBillPaid}
            onRefundPaid={handleRefundBillPaid}
            onAddBill={handleAddBill}
            onDeleteBill={handleDeleteBill}
          />
        } />

        <Route path="goals" element={
          <SinkingFundsView
            sinkingFunds={sinkingFunds}
            accounts={accounts}
            onAddSinkingFund={handleAddSinkingFund}
            onDeposit={handleDepositSinkingFund}
            onWithdraw={handleWithdrawSinkingFund}
            onDeleteSinkingFund={handleDeleteSinkingFund}
          />
        } />

        <Route path="investments" element={
          <InvestmentsView 
            investments={investments} 
            setInvestments={setInvestments}
            accounts={accounts}
            setAccounts={setAccounts}
            marketPrices={marketPrices}
            setMarketPrices={setMarketPrices}
            onAddTransaction={handleAddTransaction}
            showToast={showToast}
          />
        } />

        <Route path="accounts" element={
          <AccountsAndDebtView
            accounts={accounts}
            transactions={transactions}
            onAddAccount={handleAddAccount}
            onUpdateAccountBalance={handleUpdateAccountBalance}
            onDeleteAccount={handleDeleteAccount}
            onAddTransaction={handleAddTransaction}
          />
        } />

        <Route path="net-worth" element={
          <NetWorthView
            accounts={accounts}
            investments={investments}
            marketPrices={marketPrices}
            snapshots={netWorthSnapshots}
            onAddSnapshot={handleAddNetWorthSnapshot}
            onDeleteSnapshot={handleDeleteSnapshot}
          />
        } />

        <Route path="payday" element={
          <IncomePaydayView
            paydayConfig={paydayConfig}
            onUpdatePaydayConfig={setPaydayConfig}
            onExecutePayday={handleExecutePayday}
          />
        } />

        <Route path="profile" element={<ProfileView showToast={showToast} />} />
        <Route path="reports" element={
          <FinancialReportsView
            budgetCategories={budgetCategories}
            transactions={transactions}
            investments={investments}
            marketPrices={marketPrices}
          />
        } />

        <Route path="settings" element={
          <SettingsView
            settings={notificationSettings}
            setSettings={setNotificationSettings}
            showToast={showToast}
            userId={userId}
            onOpenInstallModal={() => pwa.promptInstall()}
            isStandalone={pwa.isStandalone}
            themeMode={themeMode}
            setThemeMode={setThemeMode}
            accentColor={accentColor}
            setAccentColor={setAccentColor}
          />
        } />

        <Route path="guide" element={
          <GuideView setActiveTab={handleSetActiveTab} />
        } />
      
        <Route path="settings/telegram" element={<SettingsView settings={notificationSettings} setSettings={setNotificationSettings} showToast={showToast} userId={userId} onOpenInstallModal={() => pwa.promptInstall()} isStandalone={pwa.isStandalone} themeMode={themeMode} setThemeMode={setThemeMode} accentColor={accentColor} setAccentColor={setAccentColor} />} />
        <Route path="billing/checkout" element={<Navigate to="/checkout?plan=monthly" replace />} />
        <Route path="billing/success" element={<Navigate to="/app/dashboard" replace />} />
        <Route path="*" element={<Navigate to="dashboard" replace />} />

          </Routes>
            </Suspense>
          </div>
        </main>

        {/* Footer — omitted entirely on dashboard billing/payment routes. */}
        {!isBillingPaymentRoute && (
        <footer className="border-t border-slate-200/80 bg-white/80 py-6 text-center text-xs text-slate-500 no-print mb-16 lg:mb-0">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col items-center gap-4">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 w-full">
              <div>
                <span className="font-bold text-slate-700">{settings.appName}</span> • Personal Wealth &amp; Budget Engine
              </div>
              <div className="flex items-center gap-4">
                {socials.whatsapp && (
                  <a href={socials.whatsapp} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-[#25D366] transition-colors" aria-label="WhatsApp">
                    <FaWhatsapp className="w-4 h-4" />
                  </a>
                )}
                {socials.tiktok && (
                  <a href={socials.tiktok} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-slate-900 transition-colors" aria-label="TikTok">
                    <FaTiktok className="w-4 h-4" />
                  </a>
                )}
                {socials.threads && (
                  <a href={socials.threads} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-slate-900 transition-colors" aria-label="Threads">
                    <FaThreads className="w-4 h-4" />
                  </a>
                )}
                {socials.instagram && (
                  <a href={socials.instagram} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-[#E1306C] transition-colors" aria-label="Instagram">
                    <FaInstagram className="w-4 h-4" />
                  </a>
                )}
                {socials.youtube && (
                  <a href={socials.youtube} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-[#FF0000] transition-colors" aria-label="YouTube">
                    <FaYoutube className="w-4 h-4" />
                  </a>
                )}
                {socials.facebook && (
                  <a href={socials.facebook} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-[#1877F2] transition-colors" aria-label="Facebook">
                    <FaFacebook className="w-4 h-4" />
                  </a>
                )}
              </div>
            </div>
            <div className="w-full h-px bg-slate-200/70"></div>
            <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400">
              <div>&copy; {new Date().getFullYear()} {settings.appName || 'Portal Uang'}. All rights reserved.</div>
              <div>Privasi Terjaga • Penyimpanan Online Aman</div>
            </div>
          </div>
        </footer>
        )}
      </div>

      {/* Global Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-20 lg:bottom-6 inset-x-0 mx-auto w-fit max-w-[90vw] z-50 animate-fadeIn">
          <div className={`px-5 py-3 rounded-full shadow-lg flex items-center gap-2.5 border ${
            toastMessage.includes('Gagal')
              ? 'bg-rose-600 border-rose-500 text-white'
              : 'bg-slate-900 border-slate-800 text-white'
          }`}>
            {toastMessage.includes('Gagal') ? (
              <AlertTriangle className="w-4 h-4 text-rose-200 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span className="font-medium text-xs sm:text-sm">{toastMessage}</span>
          </div>
        </div>
      )}

      {/* Dialog Modals */}
      <QuickAddModal
        isOpen={isQuickAddOpen}
        onClose={handleQuickAddClose}
        accounts={accounts}
        budgetCategories={budgetCategories}
        onAddTransaction={handleAddTransaction}
      />

      {isAiAdvisorOpen && (
        <Suspense fallback={null}>
      <AiAdvisorModal
        isOpen={isAiAdvisorOpen}
        onClose={() => setIsAiAdvisorOpen(false)}
        accounts={accounts}
        budgetCategories={budgetCategories}
        transactions={transactions}
        unassignedCash={unassignedCash}
      />
        </Suspense>
      )}

      {isBackupOpen && (
        <Suspense fallback={null}>
      <BackupModal
        isOpen={isBackupOpen}
        onClose={() => setIsBackupOpen(false)}
        fullData={{
          ownerEmail: userId,
          accounts,
          budgetCategories,
          bills,
          sinkingFunds,
          transactions,
          paydayConfig,
          netWorthSnapshots,
          investments,
        }}
        onImportData={handleImportData}
        onResetData={handleResetData}
      />
        </Suspense>
      )}

      <ConfirmModal
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        onConfirm={confirmDialog.onConfirm}
        onCancel={() => setConfirmDialog((prev) => ({ ...prev, isOpen: false }))}
      />

      {/* PWA Floating Installation Banner */}
      <InstallAppBanner pwa={pwa} />

      {/* PWA Installation Guide Modal (iOS/Android/Desktop) */}
      {pwa.showModal && (
        <Suspense fallback={null}>
          <InstallAppModal pwa={pwa} onClose={() => pwa.setShowModal(false)} />
        </Suspense>
      )}
    </div>
  );
}
