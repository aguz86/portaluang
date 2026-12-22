import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';

export type Language = 'id' | 'en';

/* Bahasa tersimpan PER USER (kunci localStorage membawa email user, dan ikut
   sync server per user lewat DashboardApp). Halaman publik/landing memakai
   scope sendiri, jadi pilihan user tidak mengubah landing dan sebaliknya.
   Tidak ada penulisan bahasa ke global_settings. */
const LANG_KEY = 'portaluang_language';
const LANG_EVENT = 'portaluang-language-change';

export function normalizeLanguage(raw?: string | null): Language {
  return raw === 'en' ? 'en' : 'id';
}

function currentUserEmail(): string | null {
  try {
    const profile = JSON.parse(localStorage.getItem('auraledger_user_profile') || '{}');
    return profile?.email ? String(profile.email).toLowerCase() : null;
  } catch { return null; }
}

export function languageScope(pathname: string): string {
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const userArea = host === 'affiliate.portaluang.id'
    || pathname.startsWith('/app') || pathname.startsWith('/affiliate') || pathname.startsWith('/checkout');
  const email = userArea ? currentUserEmail() : null;
  return email ? `user:${email}` : 'landing';
}

export function getStoredLanguage(scope: string): Language {
  try { return normalizeLanguage(localStorage.getItem(`${LANG_KEY}:${scope}`)); } catch { return 'id'; }
}

export function persistLanguage(lang: Language, scope: string) {
  try {
    localStorage.setItem(`${LANG_KEY}:${scope}`, lang);
    window.dispatchEvent(new CustomEvent(LANG_EVENT, { detail: { lang, scope } }));
  } catch { /* abaikan */ }
}

const id = {
  'brand.tagline': 'Uang tenang, keputusan jelas',
  'nav.features': 'Fitur', 'nav.pricing': 'Harga', 'nav.blog': 'Blog', 'nav.about': 'Tentang Kami',
  'nav.vision': 'Visi Misi', 'nav.faq': 'Tanya Jawab', 'nav.login': 'Masuk', 'nav.trial': 'Coba 24 Jam',
  'nav.startTrial': 'Mulai Uji Coba', 'nav.logout': 'Keluar', 'nav.accountSettings': 'Pengaturan Akun',
  'nav.user': 'Pengguna', 'nav.freeTrial': 'Uji Coba Gratis', 'nav.language': 'Bahasa',
  'menu.main': 'Utama', 'menu.planning': 'Perencanaan', 'menu.analytics': 'Laporan & Sistem',
  'menu.home': 'Beranda', 'menu.transactions': 'Transaksi', 'menu.history': 'Riwayat',
  'menu.budget': 'Anggaran', 'menu.budgetZero': 'Anggaran Nol', 'menu.walletDebt': 'Dompet & Hutang',
  'menu.wallet': 'Dompet', 'menu.bills': 'Tagihan', 'menu.billsCalendar': 'Kalender Tagihan',
  'menu.savings': 'Tabungan', 'menu.savingsGoals': 'Pos Tabungan', 'menu.investments': 'Investasi',
  'menu.payday': 'Gajian', 'menu.paydayPlanner': 'Perencana Gajian', 'menu.netWorth': 'Kekayaan Bersih',
  'menu.netWorthShort': 'Kekayaan', 'menu.reports': 'Statistik', 'menu.reportsFull': 'Laporan Finansial',
  'menu.guide': 'Panduan', 'menu.settings': 'Pengaturan', 'menu.profile': 'Profil',
  'menu.more': 'Lainnya', 'menu.record': 'Catat', 'menu.ai': 'Tanya AI', 'menu.backup': 'Cadangkan Data',
  'page.dashboardSub': 'Ringkasan uang masuk, uang keluar, dan sisa uang kamu',
  'page.transactions': 'Riwayat Transaksi', 'page.transactionsSub': 'Catat dan pantau uang masuk dan keluar',
  'page.budget': 'Anggaran Berbasis Nol', 'page.budgetSub': 'Setiap rupiah punya tugas yang jelas',
  'page.accounts': 'Dompet, Rekening & Hutang', 'page.accountsSub': 'Kelola saldo dan rencana lunas hutang',
  'page.billsSub': 'Pantau tagihan rutin agar tidak kena denda',
  'page.goals': 'Target Tabungan', 'page.goalsSub': 'Tabungan khusus untuk rencana penting kamu',
  'page.investments': 'Portofolio Investasi', 'page.investmentsSub': 'Saham BEI, emas, reksa dana, dan obligasi',
  'page.paydaySub': 'Bagi penghasilan begitu gajian cair',
  'page.netWorthSub': 'Aset dikurangi hutang, dipantau dari waktu ke waktu',
  'page.reports': 'Statistik & Laporan', 'page.reportsSub': 'Perbandingan anggaran dan arus uang',
  'page.guide': 'Panduan Keuangan', 'page.guideSub': 'Cara sederhana mengelola uang pribadi',
  'page.settings': 'Pengaturan & Tema', 'page.settingsSub': 'Bahasa, warna, Bot Telegram & aplikasi HP',
  'page.profile': 'Profil & Langganan', 'page.profileSub': 'Akun, tagihan langganan, dan keamanan',
  'common.hello': 'Halo', 'common.loading': 'Memuat halaman...', 'common.save': 'Simpan',
  'common.cancel': 'Batal', 'common.delete': 'Hapus', 'common.edit': 'Ubah', 'common.add': 'Tambah',
  'common.search': 'Cari', 'common.close': 'Tutup', 'common.back': 'Kembali', 'common.next': 'Lanjut',
  'common.income': 'Pemasukan', 'common.expense': 'Pengeluaran', 'common.balance': 'Saldo',
  'common.total': 'Total', 'common.date': 'Tanggal', 'common.amount': 'Nominal', 'common.category': 'Kategori',
  'common.note': 'Catatan', 'common.name': 'Nama', 'common.empty': 'Belum ada data',
  'dash.netCashFlow': 'Arus Kas Bersih', 'dash.savingsRatio': 'Rasio Tabungan',
  'dash.totalAssets': 'Total Aset', 'dash.upgrade': 'Upgrade Paket', 'dash.trialLeft': 'Sisa waktu uji coba',
  'settings.language': 'Bahasa', 'settings.languageDesc': 'Pilih bahasa tampilan. Pilihan ini hanya untuk akun kamu.',
  'settings.indonesian': 'Bahasa Indonesia', 'settings.english': 'English',
  'checkout.title': 'Pembayaran Langganan', 'checkout.chooseMethod': 'Pilih Metode Pembayaran',
  'checkout.totalBill': 'Total Tagihan', 'checkout.invoiceNo': 'No. Invoice',
  'checkout.deadline': 'Batas Pembayaran', 'checkout.printInvoice': 'Cetak Invoice',
  'checkout.waiting': 'Menunggu Pembayaran', 'checkout.expired': 'Kedaluwarsa',
  'checkout.plan': 'Paket', 'checkout.free': 'Gratis', 'checkout.serviceFee': 'Biaya Transaksi & Layanan',
  'vision.title': 'Visi & Misi', 'vision.headline': 'Uang yang tenang, keputusan yang jelas',
  'guide.title': 'Panduan', 'affiliate.title': 'Program Afiliasi',
  'affiliate.commission': 'Komisi', 'affiliate.balance': 'Saldo Komisi', 'affiliate.payout': 'Pencairan',
  'affiliate.referralLink': 'Link Referral Kamu', 'affiliate.marketingKit': 'Materi Promosi',
  'affiliate.login': 'Masuk Afiliator', 'affiliate.available': 'Siap Dicairkan',
  'affiliate.pending': 'Masa Tahan', 'affiliate.paidOut': 'Sudah Cair',
} as const;

export type TranslationKey = keyof typeof id;

const en: Record<TranslationKey, string> = {
  'brand.tagline': 'Calm money, clear decisions',
  'nav.features': 'Features', 'nav.pricing': 'Pricing', 'nav.blog': 'Blog', 'nav.about': 'About Us',
  'nav.vision': 'Vision & Mission', 'nav.faq': 'FAQ', 'nav.login': 'Log In', 'nav.trial': 'Try 24 Hours',
  'nav.startTrial': 'Start Free Trial', 'nav.logout': 'Log Out', 'nav.accountSettings': 'Account Settings',
  'nav.user': 'User', 'nav.freeTrial': 'Free Trial', 'nav.language': 'Language',
  'menu.main': 'Main', 'menu.planning': 'Planning', 'menu.analytics': 'Reports & System',
  'menu.home': 'Home', 'menu.transactions': 'Transactions', 'menu.history': 'History',
  'menu.budget': 'Budget', 'menu.budgetZero': 'Zero-Based Budget', 'menu.walletDebt': 'Wallets & Debt',
  'menu.wallet': 'Wallets', 'menu.bills': 'Bills', 'menu.billsCalendar': 'Bill Calendar',
  'menu.savings': 'Savings', 'menu.savingsGoals': 'Savings Goals', 'menu.investments': 'Investments',
  'menu.payday': 'Payday', 'menu.paydayPlanner': 'Payday Planner', 'menu.netWorth': 'Net Worth',
  'menu.netWorthShort': 'Net Worth', 'menu.reports': 'Statistics', 'menu.reportsFull': 'Financial Reports',
  'menu.guide': 'Guide', 'menu.settings': 'Settings', 'menu.profile': 'Profile',
  'menu.more': 'More', 'menu.record': 'Record', 'menu.ai': 'Ask AI', 'menu.backup': 'Back Up Data',
  'page.dashboardSub': 'Your money in, money out, and what is left',
  'page.transactions': 'Transaction History', 'page.transactionsSub': 'Record and track money in and out',
  'page.budget': 'Zero-Based Budget', 'page.budgetSub': 'Every rupiah has a clear job',
  'page.accounts': 'Wallets, Accounts & Debt', 'page.accountsSub': 'Manage balances and your debt payoff plan',
  'page.billsSub': 'Track recurring bills and avoid late fees',
  'page.goals': 'Savings Goals', 'page.goalsSub': 'Dedicated savings for your important plans',
  'page.investments': 'Investment Portfolio', 'page.investmentsSub': 'IDX stocks, gold, mutual funds, and bonds',
  'page.paydaySub': 'Split your income as soon as payday arrives',
  'page.netWorthSub': 'Assets minus debt, tracked over time',
  'page.reports': 'Statistics & Reports', 'page.reportsSub': 'Budget and cash flow comparison',
  'page.guide': 'Money Guide', 'page.guideSub': 'Simple ways to manage your personal money',
  'page.settings': 'Settings & Theme', 'page.settingsSub': 'Language, colours, Telegram Bot & mobile app',
  'page.profile': 'Profile & Subscription', 'page.profileSub': 'Account, subscription invoices, and security',
  'common.hello': 'Hello', 'common.loading': 'Loading page...', 'common.save': 'Save',
  'common.cancel': 'Cancel', 'common.delete': 'Delete', 'common.edit': 'Edit', 'common.add': 'Add',
  'common.search': 'Search', 'common.close': 'Close', 'common.back': 'Back', 'common.next': 'Next',
  'common.income': 'Income', 'common.expense': 'Expenses', 'common.balance': 'Balance',
  'common.total': 'Total', 'common.date': 'Date', 'common.amount': 'Amount', 'common.category': 'Category',
  'common.note': 'Note', 'common.name': 'Name', 'common.empty': 'No data yet',
  'dash.netCashFlow': 'Net Cash Flow', 'dash.savingsRatio': 'Savings Ratio',
  'dash.totalAssets': 'Total Assets', 'dash.upgrade': 'Upgrade Plan', 'dash.trialLeft': 'Trial time left',
  'settings.language': 'Language', 'settings.languageDesc': 'Choose the display language. This choice is only for your account.',
  'settings.indonesian': 'Bahasa Indonesia', 'settings.english': 'English',
  'checkout.title': 'Subscription Payment', 'checkout.chooseMethod': 'Choose Payment Method',
  'checkout.totalBill': 'Total Bill', 'checkout.invoiceNo': 'Invoice No.',
  'checkout.deadline': 'Payment Deadline', 'checkout.printInvoice': 'Print Invoice',
  'checkout.waiting': 'Awaiting Payment', 'checkout.expired': 'Expired',
  'checkout.plan': 'Plan', 'checkout.free': 'Free', 'checkout.serviceFee': 'Transaction & Service Fee',
  'vision.title': 'Vision & Mission', 'vision.headline': 'Calm money, clear decisions',
  'guide.title': 'Guide', 'affiliate.title': 'Affiliate Program',
  'affiliate.commission': 'Commission', 'affiliate.balance': 'Commission Balance', 'affiliate.payout': 'Payout',
  'affiliate.referralLink': 'Your Referral Link', 'affiliate.marketingKit': 'Marketing Kit',
  'affiliate.login': 'Affiliate Login', 'affiliate.available': 'Ready to Withdraw',
  'affiliate.pending': 'Holding Period', 'affiliate.paidOut': 'Paid Out',
};

const dictionaries: Record<Language, Record<TranslationKey, string>> = { id, en };

interface LanguageContextValue {
  lang: Language;
  scope: string;
  setLanguage: (next: Language) => void;
  t: (key: TranslationKey) => string;
  locale: string;
  formatNumber: (value: number) => string;
  formatDate: (value: Date | string, options?: Intl.DateTimeFormatOptions) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'id', scope: 'landing', setLanguage: () => {},
  t: (key) => id[key], locale: 'id-ID',
  formatNumber: (v) => v.toLocaleString('id-ID'),
  formatDate: (v, o) => new Date(v).toLocaleDateString('id-ID', o),
});

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const scope = languageScope(location.pathname);
  const [lang, setLang] = useState<Language>(() => getStoredLanguage(scope));

  useEffect(() => { setLang(getStoredLanguage(scope)); }, [scope]);
  useEffect(() => { document.documentElement.lang = lang === 'en' ? 'en' : 'id'; }, [lang]);

  useEffect(() => {
    const onEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ lang: Language; scope: string }>).detail;
      if (detail?.scope === scope) setLang(normalizeLanguage(detail.lang));
    };
    window.addEventListener(LANG_EVENT, onEvent);
    return () => window.removeEventListener(LANG_EVENT, onEvent);
  }, [scope]);

  const setLanguage = useCallback((next: Language) => {
    persistLanguage(next, scope);
    setLang(next);
  }, [scope]);

  const value = useMemo<LanguageContextValue>(() => {
    const locale = lang === 'en' ? 'en-US' : 'id-ID';
    return {
      lang, scope, setLanguage, locale,
      t: (key) => dictionaries[lang][key] || id[key] || key,
      /* Rupiah tetap IDR, hanya pemisah angka mengikuti bahasa. */
      formatNumber: (v) => v.toLocaleString(locale),
      formatDate: (v, o) => new Date(v).toLocaleDateString(locale, o || { day: 'numeric', month: 'long', year: 'numeric' }),
    };
  }, [lang, scope, setLanguage]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useLanguage() { return useContext(LanguageContext); }

export const LanguageToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { lang, setLanguage, t } = useLanguage();
  return (
    <div className={`inline-flex items-center rounded-full border border-slate-300 bg-white p-0.5 text-xs font-bold ${className}`} role="group" aria-label={t('nav.language')}>
      {(['id', 'en'] as Language[]).map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setLanguage(code)}
          aria-pressed={lang === code}
          className={`min-h-[36px] min-w-[44px] rounded-full px-2.5 transition ${lang === code ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
};
