import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { getCurrentAuthIdentity } from './utils/auth';

export type Language = 'id' | 'en';

/* Bahasa tersimpan PER USER (kunci localStorage membawa email user, dan ikut
   sync server per user lewat DashboardApp). Halaman publik/landing memakai
   scope sendiri, jadi pilihan user tidak mengubah landing dan sebaliknya.
   Tidak ada penulisan bahasa ke global_settings. */
const LANG_KEY = 'portaluang_language';
const LANG_EVENT = 'portaluang-language-change';

const FORMAT_CHARS = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;
function cleanToken(raw: unknown): string {
  return typeof raw === 'string' ? raw.normalize('NFKC').replace(FORMAT_CHARS, '').trim().toLowerCase() : '';
}

export function normalizeLanguage(raw?: string | null): Language {
  /* Nilai server lama bisa berbentuk locale penuh ("en-US"/"en_GB"),
     nama bahasa ("English"), atau salin-tempel fullwidth/zero-width
     ("ｅｎ") yang dulu jatuh ke ID walau pilihan user EN. */
  const value = cleanToken(raw);
  return /^(en|eng|english)($|[-_.])/.test(value) ? 'en' : 'id';
}

function currentUserEmail(): string | null {
  // Bahasa per user mengikuti identitas sesi kanonis, bukan profil basi
  // akun sebelumnya (alias Gmail se-inbox berbagi scope yang sama).
  const identity = getCurrentAuthIdentity();
  return identity.key || null;
}

function cleanPathname(pathname: unknown): string {
  if (typeof pathname !== 'string') return '/';
  let path = pathname.normalize('NFKC').replace(FORMAT_CHARS, '');
  try { path = decodeURIComponent(path); } catch { /* biarkan apa adanya */ }
  path = `/${path.replace(/^\/+/, '')}`.replace(/\/{2,}/g, '/');
  return path.toLowerCase();
}

export function languageScope(pathname: string): string {
  const host = typeof window !== 'undefined'
    ? window.location.hostname.toLowerCase().replace(/\.$/, '') : '';
  const path = cleanPathname(pathname);
  const inArea = (base: string) => path === base || path.startsWith(`${base}/`);
  /* Pathname kapital/ter-encode ("/APP", "/%61ffiliate") dulu jatuh scope
     landing sehingga bahasa per user bocor/berubah; host titik akar FQDN
     affiliate juga dulu tidak dikenali. */
  const userArea = host === 'affiliate.portaluang.id'
    || inArea('/app') || inArea('/affiliate') || inArea('/checkout');
  const email = userArea ? currentUserEmail() : null;
  return email ? `user:${email}` : 'landing';
}

export function getStoredLanguage(scope: string): Language {
  const safeScope = typeof scope === 'string' && scope ? scope : 'landing';
  try {
    const own = localStorage.getItem(`${LANG_KEY}:${safeScope}`);
    if (own) return normalizeLanguage(own);
    // Area user/afiliasi yang belum pernah memilih bahasa mengikuti pilihan
    // landing terakhir, supaya toggle EN tidak kembali Indonesia saat pindah
    // halaman. Pilihan eksplisit tetap tersimpan per user.
    if (safeScope !== 'landing') return normalizeLanguage(localStorage.getItem(`${LANG_KEY}:landing`));
    return 'id';
  } catch { return 'id'; }
}

export function persistLanguage(lang: Language, scope: string) {
  const safeLang = normalizeLanguage(lang);
  const safeScope = typeof scope === 'string' && scope ? scope : 'landing';
  try { localStorage.setItem(`${LANG_KEY}:${safeScope}`, safeLang); } catch { /* kuota/privat */ }
  /* Event tetap dikirim walau penyimpanan gagal, agar tab ini konsisten. */
  try {
    window.dispatchEvent(new CustomEvent(LANG_EVENT, { detail: { lang: safeLang, scope: safeScope } }));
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
  'menu.budget': 'Anggaran', 'menu.budgetZero': 'Anggaran Nol', 'menu.walletDebt': 'Dompet dan Utang',
  'menu.wallet': 'Dompet', 'menu.bills': 'Tagihan', 'menu.billsCalendar': 'Kalender Tagihan',
  'menu.savings': 'Tabungan', 'menu.savingsGoals': 'Target Tabungan', 'menu.investments': 'Investasi',
  'menu.payday': 'Gajian', 'menu.paydayPlanner': 'Perencana Gajian', 'menu.netWorth': 'Kekayaan Bersih',
  'menu.netWorthShort': 'Kekayaan', 'menu.reports': 'Statistik', 'menu.reportsFull': 'Laporan Keuangan',
  'menu.guide': 'Panduan', 'menu.settings': 'Pengaturan', 'menu.profile': 'Profil',
  'menu.more': 'Lainnya', 'menu.record': 'Catat', 'menu.ai': 'Tanya AI', 'menu.backup': 'Cadangkan Data',
  'menu.landing': 'Landing Page', 'menu.allMenus': 'Semua Menu Portal Uang',
  'menu.remaining': 'Sisa', 'menu.closeMenu': 'Tutup Menu', 'menu.themeMode': 'Mode Warna Tampilan',
  'menu.installApp': 'Pasang App (PWA)', 'menu.aiAdvisor': 'Tanya Penasihat AI',
  'menu.mobileNav': 'Navigasi Mobile', 'menu.quickRecord': 'Catat Transaksi Cepat',
  'menu.moreMenu': 'Menu Lainnya', 'menu.dueBills': 'Ada tagihan jatuh tempo',
  'page.dashboardSub': 'Ringkasan uang masuk, uang keluar, dan sisa uang kamu',
  'page.transactions': 'Riwayat Transaksi', 'page.transactionsSub': 'Catat dan pantau uang masuk dan keluar',
  'page.budget': 'Anggaran Berbasis Nol', 'page.budgetSub': 'Setiap rupiah punya tugas yang jelas',
  'page.accounts': 'Dompet, Rekening & Utang', 'page.accountsSub': 'Kelola saldo dan rencana lunas utang',
  'page.billsSub': 'Pantau tagihan rutin agar tidak kena denda',
  'page.goals': 'Target Tabungan', 'page.goalsSub': 'Tabungan khusus untuk rencana penting kamu',
  'page.investments': 'Portofolio Investasi', 'page.investmentsSub': 'Saham BEI, emas, reksa dana, dan obligasi',
  'page.paydaySub': 'Bagi penghasilan begitu gajian cair',
  'page.netWorthSub': 'Aset dikurangi utang, dipantau dari waktu ke waktu',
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
  'dash.netCashFlow': 'Arus Uang Bersih', 'dash.savingsRatio': 'Rasio Tabungan',
  'dash.totalAssets': 'Total Aset', 'dash.upgrade': 'Naik Paket', 'dash.trialLeft': 'Sisa waktu uji coba',
  'dash.notifications': 'Notifikasi', 'dash.unread': 'belum dibaca', 'dash.unreadOne': 'Belum dibaca',
  'settings.language': 'Bahasa', 'settings.languageDesc': 'Pilih bahasa tampilan. Pilihan ini hanya untuk akun kamu.',
  'settings.indonesian': 'Bahasa Indonesia', 'settings.english': 'English',
  'settings.dangerZone': 'Zona Berbahaya', 'settings.dangerZoneDesc': 'Reset Data menghapus semua data keuanganmu dan mengembalikan aplikasi ke kondisi awal yang kosong. Tindakan ini tidak dapat dibatalkan. Cadangkan data dulu bila masih dibutuhkan.', 'settings.resetData': 'Reset Data',
  'checkout.title': 'Pembayaran Langganan', 'checkout.chooseMethod': 'Pilih Metode Pembayaran',
  'checkout.totalBill': 'Total Tagihan', 'checkout.invoiceNo': 'Nomor Tagihan',
  'checkout.deadline': 'Batas Pembayaran', 'checkout.printInvoice': 'Cetak Tagihan',
  'checkout.waiting': 'Menunggu Pembayaran', 'checkout.expired': 'Kedaluwarsa',
  'checkout.plan': 'Paket', 'checkout.free': 'Gratis', 'checkout.serviceFee': 'Biaya Transaksi & Layanan',
  'vision.title': 'Visi & Misi', 'vision.headline': 'Uang yang tenang, keputusan yang jelas',
  'guide.title': 'Panduan', 'affiliate.title': 'Program Afiliasi',
  'affiliate.commission': 'Komisi', 'affiliate.balance': 'Saldo Komisi', 'affiliate.payout': 'Pencairan',
  'affiliate.referralLink': 'Tautan Referralmu', 'affiliate.marketingKit': 'Materi promosi',
  'affiliate.login': 'Masuk Afiliator', 'affiliate.available': 'Siap Dicairkan',
  'affiliate.pending': 'Masa Tahan', 'affiliate.paidOut': 'Sudah Cair',
} as const;

export type TranslationKey = keyof typeof id;

const en: Record<TranslationKey, string> = {
  'brand.tagline': 'Calm money, clear decisions',
  'nav.features': 'Features', 'nav.pricing': 'Pricing', 'nav.blog': 'Blog', 'nav.about': 'About Us',
  'nav.vision': 'Vision & Mission', 'nav.faq': 'FAQ', 'nav.login': 'Log In', 'nav.trial': 'Try Free for 24 Hours',
  'nav.startTrial': 'Start Free Trial', 'nav.logout': 'Log Out', 'nav.accountSettings': 'Account Settings',
  'nav.user': 'User', 'nav.freeTrial': 'Free Trial', 'nav.language': 'Language',
  'menu.main': 'Main', 'menu.planning': 'Planning', 'menu.analytics': 'Reports & System',
  'menu.home': 'Home', 'menu.transactions': 'Transactions', 'menu.history': 'History',
  'menu.budget': 'Budget', 'menu.budgetZero': 'Planned Budget', 'menu.walletDebt': 'Wallets and Debt',
  'menu.wallet': 'Wallets', 'menu.bills': 'Bills', 'menu.billsCalendar': 'Bill Calendar',
  'menu.savings': 'Savings', 'menu.savingsGoals': 'Savings Goals', 'menu.investments': 'Investments',
  'menu.payday': 'Payday', 'menu.paydayPlanner': 'Payday Planner', 'menu.netWorth': 'Net Worth',
  'menu.netWorthShort': 'Net Worth', 'menu.reports': 'Statistics', 'menu.reportsFull': 'Financial Reports',
  'menu.guide': 'Guide', 'menu.settings': 'Settings', 'menu.profile': 'Profile',
  'menu.more': 'More', 'menu.record': 'Record', 'menu.ai': 'Ask AI', 'menu.backup': 'Back Up Data',
  'menu.landing': 'Landing Page', 'menu.allMenus': 'All Portal Uang Menus',
  'menu.remaining': 'Remaining', 'menu.closeMenu': 'Close Menu', 'menu.themeMode': 'Display Color Mode',
  'menu.installApp': 'Install App (PWA)', 'menu.aiAdvisor': 'Ask the AI Advisor',
  'menu.mobileNav': 'Mobile Navigation', 'menu.quickRecord': 'Quick Record Transaction',
  'menu.moreMenu': 'More Menu', 'menu.dueBills': 'Bills are due',
  'page.dashboardSub': 'See what comes in, what goes out, and what remains',
  'page.transactions': 'Transaction History', 'page.transactionsSub': 'Record and track money in and out',
  'page.budget': 'Planned Budget', 'page.budgetSub': 'Every rupiah has a clear job',
  'page.accounts': 'Wallets, Accounts, and Debt', 'page.accountsSub': 'Manage your balances and debt payoff plan',
  'page.billsSub': 'Track recurring bills and avoid late fees',
  'page.goals': 'Savings Goals', 'page.goalsSub': 'Dedicated savings for your important plans',
  'page.investments': 'Investment Portfolio', 'page.investmentsSub': 'IDX stocks, gold, mutual funds, and bonds',
  'page.paydaySub': 'Split your income as soon as payday arrives',
  'page.netWorthSub': 'Assets minus debt, tracked over time',
  'page.reports': 'Statistics & Reports', 'page.reportsSub': 'Compare your budget and cash flow',
  'page.guide': 'Money Guide', 'page.guideSub': 'Simple ways to manage your personal money',
  'page.settings': 'Settings & Theme', 'page.settingsSub': 'Language, colors, Telegram bot, and mobile app',
  'page.profile': 'Profile & Subscription', 'page.profileSub': 'Account, subscription bills, and security',
  'common.hello': 'Hello', 'common.loading': 'Loading page...', 'common.save': 'Save',
  'common.cancel': 'Cancel', 'common.delete': 'Delete', 'common.edit': 'Edit', 'common.add': 'Add',
  'common.search': 'Search', 'common.close': 'Close', 'common.back': 'Back', 'common.next': 'Next',
  'common.income': 'Income', 'common.expense': 'Expenses', 'common.balance': 'Balance',
  'common.total': 'Total', 'common.date': 'Date', 'common.amount': 'Amount', 'common.category': 'Category',
  'common.note': 'Note', 'common.name': 'Name', 'common.empty': 'No data yet',
  'dash.netCashFlow': 'Net Cash Flow', 'dash.savingsRatio': 'Savings Ratio',
  'dash.totalAssets': 'Total Assets', 'dash.upgrade': 'Upgrade Plan', 'dash.trialLeft': 'Trial time left',
  'dash.notifications': 'Notifications', 'dash.unread': 'unread', 'dash.unreadOne': 'Unread',
  'settings.language': 'Language', 'settings.languageDesc': 'Choose the display language. This choice applies only to your account.',
  'settings.indonesian': 'Bahasa Indonesia', 'settings.english': 'English',
  'settings.dangerZone': 'Danger Zone', 'settings.dangerZoneDesc': 'Reset Data deletes all your financial data and returns the app to its empty starting state. This cannot be undone. Back up your data first if you still need it.', 'settings.resetData': 'Reset Data',
  'checkout.title': 'Subscription Payment', 'checkout.chooseMethod': 'Choose a Payment Method',
  'checkout.totalBill': 'Total Due', 'checkout.invoiceNo': 'Bill Number',
  'checkout.deadline': 'Payment Deadline', 'checkout.printInvoice': 'Print Bill',
  'checkout.waiting': 'Awaiting Payment', 'checkout.expired': 'Expired',
  'checkout.plan': 'Plan', 'checkout.free': 'Free', 'checkout.serviceFee': 'Transaction and Service Fee',
  'vision.title': 'Vision & Mission', 'vision.headline': 'Calm money, clear decisions',
  'guide.title': 'Guide', 'affiliate.title': 'Affiliate Program',
  'affiliate.commission': 'Commission', 'affiliate.balance': 'Commission Balance', 'affiliate.payout': 'Payout',
  'affiliate.referralLink': 'Your Referral Link', 'affiliate.marketingKit': 'Marketing Materials',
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

function safeFormatNumber(value: number, locale: string): string {
  /* Runtime bisa menerima string tergrup ("49.000") dari payload server;
     dulu tampil 0. Boolean/hex/notasi ilmiah tetap 0. */
  const raw: unknown = value;
  let num = typeof raw === 'number' && Number.isFinite(raw) ? raw : Number.NaN;
  if (!Number.isFinite(num) && typeof raw === 'string') {
    const text = raw.normalize('NFKC').replace(FORMAT_CHARS, '').trim()
      .replace(/^(?:rp|idr)\s*/i, '').replace(/,-$/, '');
    if (/^-?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(text)) num = Number(text.replace(/\./g, '').replace(',', '.'));
    else if (/^-?\d+(?:[.,]\d+)?$/.test(text)) num = Number(text.replace(',', '.'));
  }
  return (Number.isFinite(num) ? num : 0).toLocaleString(locale);
}
function safeFormatDate(value: Date | string, locale: string, options?: Intl.DateTimeFormatOptions): string {
  /* Runtime bisa menerima epoch angka; opsi rusak (timeZone tidak sah)
     sebelumnya melempar RangeError dan menjatuhkan halaman pemanggil.
     Tanggal ISO mustahil ("2026-02-31") dulu di-rollover Date ke 3 Mar. */
  const raw: unknown = value;
  if (typeof raw === 'string') {
    const iso = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?=$|[T ])/);
    if (iso) {
      const [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
      const probe = new Date(Date.UTC(y, m - 1, d));
      if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return '';
    }
  }
  const date = raw instanceof Date ? raw
    : typeof raw === 'number' && Number.isFinite(raw) ? new Date(raw)
    : typeof raw === 'string' && raw.trim() ? new Date(raw)
    : new Date(Number.NaN);
  if (Number.isNaN(date.getTime())) return '';
  try { return date.toLocaleDateString(locale, options); }
  catch { try { return date.toLocaleDateString(locale); } catch { return ''; } }
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'id', scope: 'landing', setLanguage: () => {},
  t: (key) => id[key], locale: 'id-ID',
  formatNumber: (v) => safeFormatNumber(v, 'id-ID'),
  formatDate: (v, o) => safeFormatDate(v, 'id-ID', o),
});


/* ============================================================
   Terjemahan otomatis EN untuk seluruh UI yang tampil.
   Kamus frasa Indonesia -> English dikumpulkan per area
   (landing, dashboard, akun/checkout/afiliasi). Saat bahasa EN
   aktif, teks yang tampil (termasuk toast, banner dari server,
   placeholder, aria-label, judul tab) diganti memakai kamus
   frasa terpanjang dulu; teks asli disimpan dan dikembalikan
   persis saat kembali ke ID. Data user yang tidak cocok dengan
   frasa UI tidak diubah. Area admin tidak diterjemahkan.
   ============================================================ */
const MONTHS_ID_EN: Record<string, string> = {
  Januari: 'January', Februari: 'February', Maret: 'March', April: 'April',
  Mei: 'May', Juni: 'June', Juli: 'July', Agustus: 'August',
  September: 'September', Oktober: 'October', November: 'November', Desember: 'December',
  Jan: 'Jan', Feb: 'Feb', Mar: 'Mar', Apr: 'Apr', Jun: 'Jun', Jul: 'Jul',
  Agu: 'Aug', Agt: 'Aug', Sep: 'Sep', Okt: 'Oct', Nov: 'Nov', Des: 'Dec',
  Senin: 'Monday', Selasa: 'Tuesday', Rabu: 'Wednesday', Kamis: 'Thursday',
  Jumat: 'Friday', Sabtu: 'Saturday', Minggu: 'Sunday',
};

// Kamus frasa besar dimuat dinamis hanya saat mode EN aktif, agar pengguna
// Bahasa Indonesia tidak mengunduh ratusan KB kamus di muatan awal.
const phraseDict: Record<string, string> = {
  ...MONTHS_ID_EN,
  /* Banner bawaan dari server (teks admin khusus hanya terjemah bila frasanya dikenal). */
  'Program Afiliasi Komisi Berulang 30%': 'Affiliate Program with Recurring 30% Commission',
  'Ajak teman menggunakan Portal Uang dan terima komisi setiap kali mereka memperpanjang langganan.': 'Invite friends to use Portal Uang and earn commission every time they renew.',
  'Lihat Program': 'View Program',
  'Uang Tenang, Keputusan Jelas': 'Calm Money, Clear Decisions',
  'Kenali visi dan misi Portal Uang serta cara kami membantumu tetap berada dalam anggaran.': 'Learn about Portal Uang’s vision and mission and how we help you stay within your budget.',
  'Baca Visi dan Misi': 'Read Vision & Mission',
  'Mulai dari Uji Coba Gratis': 'Start with a Free Trial',
  'Coba semua fitur selama 24 jam, lalu lanjutkan hanya jika terasa membantu.': 'Try every feature for 24 hours, then continue only if it truly helps.',
  'Lihat Paket': 'View Plans',
  /* Tema & warna aksen (src/utils/theme.ts) */
  'Tema utama: putih bersih, ruang lega, dan paling mudah dibaca': 'Main theme: clean white, plenty of space, and the easiest to read',
  'Tema berani: garis tepi tegas, tetap lega dan mudah dibaca': 'Bold theme: strong borders that remain spacious and readable',
  'Tema biru keabuan sangat muda yang tidak menyilaukan': 'A very light blue-gray theme that is easy on the eyes',
  'Tema krem hangat sangat muda yang nyaman di mata': 'A very light, warm cream theme that is easy on the eyes',
  'Tema biru tua gelap dengan kontras yang jelas': 'A dark navy theme with clear contrast',
  'Tema zamrud gelap yang tenang dan mudah dibaca': 'A calm, dark emerald theme that is easy to read',
  'Biru': 'Blue', 'Zamrud': 'Emerald', 'Ungu': 'Purple', 'Merah Muda': 'Rose',
  'Kuning Tua': 'Dark Yellow', 'Toska': 'Teal', 'Hitam Slate': 'Slate Black',
  /* Label grup tema/aksen + toast dinamis: frasa inti agar mode EN
     langsung benar sebelum kamus dinamis selesai dimuat. */
  'Pilihan tema': 'Theme choices', 'Pilihan warna aksen': 'Accent color choices',
  'Pilih mode warna': 'Choose a color mode', 'Ganti Mode Warna': 'Change Color Mode',
  'Buka Profil': 'Open Profile', 'Tema diubah ke': 'Theme changed to',
  'Warna aksen diubah ke': 'Accent color changed to',
  'Warna aksen': 'Accent color', 'Tema': 'Theme',
  'Tema & Warna Aksen': 'Theme & Accent Color',
  'Pilih tema total, lalu warna aksen. Rekomendasi kami Clean: paling bersih dan mudah dibaca.': 'Choose the overall theme, then the accent color. Our recommendation is Clean: the cleanest and easiest to read.',
  'Rekomendasi': 'Recommended', 'Warna Aksen': 'Accent Color',
  'Berlaku untuk tombol, menu aktif, dan kartu saldo. Semua pilihan kontrasnya aman dan tetap terbaca.': 'Applies to buttons, active menus, and balance cards. All options have safe contrast and stay readable.',
  'Tutup': 'Close',
  'BELUM DIATUR': 'NOT SET UP YET',
  'Ada tagihan jatuh tempo dalam': 'A bill is due within',
  'hari ke depan. Segera periksa aplikasimu.': 'days. Please check the app soon.',
  'dan melewati rencana pos': 'and exceeds the budget category plan',
  'Daftar Portal Uang terlebih dahulu hingga emailmu terdaftar.': 'Register with Portal Uang first so your email is on file.',
  'kamu menerima komisi dari pembayaran pertama': 'you earn commission on the first payment',
  'Aset dan akses tanpa koneksi': 'Assets and Offline Access',
  'Tanpa kartu kredit dan tanpa pembayaran di awal': 'No Credit Card & No Upfront Payment',
  'Isi nama dan email': 'Enter Name & Email',
  'Sudah Cair': 'Paid Out', 'Baru': 'New', '/hari': '/day', '/bln': '/mo', '/bulan': '/month',
  'selama downline masih perpanjang': 'whenever someone you invite renews',
  'Jenis Anggaran': 'Budget Category', 'Tambah Jenis Anggaran Baru': 'Add New Budget Category',
  /* Judul tab (index.html) + fragmen dinamis antar-angka yang tampil sebagai
     text node terpisah, mis. "Rp500.000 dari Rp5.000.000 terkumpul" dan
     "Terpakai 42% dari alokasi". */
  'Portal Uang - Pengatur Uang Pribadi': 'Portal Uang - Personal Money Manager',
  'Pengatur Uang Pribadi': 'Personal Money Manager',
  'Pengatur Uang': 'Money Manager',
  'dari': 'of', 'Dari': 'Of',
  'alokasi': 'allocation', 'Alokasi': 'Allocation',
  'terkumpul': 'saved', 'Terkumpul': 'Saved',
  /* Frasa inti hero/body/footer/afiliasi: selalu tersedia walau kamus
     dinamis belum selesai dimuat, jadi EN tidak parsial. */
  'Tinggalkan': 'Leave', 'spreadsheet rumit': 'complicated spreadsheets',
  'spreadsheet rumit,': 'complicated spreadsheets,', 'dan': 'and',
  'aplikasi berat penuh iklan,': 'heavy apps full of ads,',
  'aplikasi berat penuh iklan': 'heavy apps full of ads',
  'kuasai': 'take control of your', 'laporan keuanganmu': 'financial reports',
  'dengan': 'with',
  'Ulasan asli pengguna akan tampil di sini setelah ditinjau admin': 'Real user reviews will appear here after moderation',
  'pengguna terdaftar': 'registered users',
  'Cegah anggaran bocor dengan': 'Stop budget leaks with',
  'Anggaran Semua Uang Ada Tugasnya': 'Planned Budgeting',
  ', catat transaksi lewat': ', record transactions from',
  'Foto Struk Telegram': 'Telegram Receipt Photos',
  ', lalu pantau kekayaan bersihmu dari satu halaman yang ringan.': ', and track your net worth on one lightweight page.',
  'Mulai Uji Coba 24 Jam': 'Start Your 24-Hour Trial',
  'Simulasi Penghematan': 'Savings Simulator',
  'Siap dalam 60 detik': 'Ready in 60 seconds',
  'Uji coba gratis 24 jam': 'Free 24-hour trial',
  'Tanpa Kartu Kredit': 'No Credit Card Required',
  '100% Bebas Iklan': '100% Ad-Free', 'Privasi terenkripsi': 'Encrypted privacy',
  'Bot Telegram + Struk': 'Telegram Bot + Receipts',
  'Foto struk tercatat otomatis': 'Receipt photos recorded automatically',
  'Anggaran Terencana': 'Planned Budgeting', 'Alokasi terencana': 'Planned allocations',
  'Penasihat Keuangan AI': 'AI Financial Advisor',
  'Deteksi pengeluaran bocor': 'Leak detection',
  'Produk': 'Product', 'Perusahaan': 'Company', 'Legal': 'Legal',
  'Fitur': 'Features', 'Harga': 'Pricing', 'Tentang Kami': 'About Us',
  'Visi Misi': 'Vision & Mission', 'Program Afiliasi': 'Affiliate Program',
  'Kontak': 'Contact', 'Kebijakan Privasi': 'Privacy Policy',
  'Syarat & Ketentuan': 'Terms & Conditions',
  'Seluruh hak cipta dilindungi.': 'All Rights Reserved.',
  'Aplikasi keuangan pribadi untuk mengelola anggaran, tagihan, investasi, dan kekayaan bersih dengan rapi.': 'A personal finance app to manage budgets, bills, investments, and net worth neatly.',
  'Aplikasi keuangan pribadi yang membantumu mengelola anggaran, tagihan, investasi, dan kekayaan bersih dengan rapi.': 'A personal finance app that helps you manage budgets, bills, investments, and net worth neatly.',
  'Komisi berulang 30% hanya level 1 (langsung): kamu menerima komisi dari pembayaran pertama dan setiap perpanjangan langganan pengguna yang langsung kamu ajak, selama mereka tetap berlangganan. Tidak ada level 2 dan seterusnya. Saldo komisi ini terpisah dari saldo dompetmu.': 'Recurring 30% commission, level 1 only (direct): you earn commission on the first payment and every renewal from users you invite directly, for as long as they stay subscribed. There is no level 2 or beyond. This commission balance is separate from your wallet balance.',
  'Baca artikel program afiliasi dan skema komisinya': 'Read the affiliate program article and commission scheme',
  'Skema komisi afiliasi': 'Affiliate commission scheme',
  'Masuk dengan akun yang sama, tetapi lebih aman': 'Log in with the same account, more securely',
  'Kembali ke Beranda': 'Back to Home', 'Ke Dashboard': 'Go to Dashboard',
  'Info Portal Uang': 'Portal Uang Info',
  'Banner sebelumnya': 'Previous banner', 'Banner berikutnya': 'Next banner',
};

/* Indeks frasa menurut kata pertama agar pencarian cepat. Dibangun ulang
   setelah kamus dinamis selesai dimuat. */
const phrasesByFirstWord = new Map<string, Array<[string, string]>>();
function rebuildPhraseIndex() {
  phrasesByFirstWord.clear();
  for (const [idPhrase, enPhrase] of Object.entries(phraseDict)) {
    const key = idPhrase;
    if (!key.trim() || key === enPhrase) continue;
    /* Kata alfanumerik pertama: frasa berawalan simbol seperti
       "% dari alokasi" atau "· Siap Alokasi" tetap terindeks. */
    const first = key.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)[0];
    if (!first) continue;
    const list = phrasesByFirstWord.get(first) || [];
    list.push([key, enPhrase]);
    phrasesByFirstWord.set(first, list);
  }
  for (const list of phrasesByFirstWord.values()) list.sort((a, b) => b[0].length - a[0].length);
}
rebuildPhraseIndex();

let phraseDictPromise: Promise<void> | null = null;
let phraseDictLoaded = false;
function loadPhraseDictionaries(): Promise<boolean> {
  if (phraseDictLoaded) return Promise.resolve(true);
  if (!phraseDictPromise) {
    phraseDictPromise = Promise.all([
      import('./i18nDictLanding'),
      import('./i18nDictDashboard'),
      import('./i18nDictAccount'),
    ]).then(([landing, dashboard, account]) => {
      Object.assign(phraseDict, landing.landingDict, dashboard.dashboardDict, account.accountDict);
      rebuildPhraseIndex();
      phraseDictLoaded = true;
      try { window.dispatchEvent(new Event('portaluang-dict-loaded')); } catch {}
      return true;
    }).catch(() => {
      // Gagal memuat kamus tidak boleh memblokir aplikasi; frasa inti
      // yang sudah ada tetap dipakai dan pemuatan bisa dicoba lagi.
      phraseDictPromise = null;
      return false;
    });
  }
  return phraseDictPromise;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* Angka Rupiah: pemisah ribuan mengikuti locale EN (1.000.000 -> 1,000,000),
   mata uang tetap Rp/IDR. Hanya pola berawalan Rp/IDR yang diubah. */
function localizeAmounts(text: string): string {
  /* Ekor ",-" khas Indonesia ikut dibuang di EN ("Rp49.000,-" dulu jadi
     "Rp 49,000,-"). */
  return text.replace(/\b(Rp|IDR)\s?(-?\d{1,3}(?:\.\d{3})+(?:,\d+)?|-?\d+,\d+)(?:,-)?(?!\d)/g, (_m, cur, num) => {
    const normalized = String(num).replace(/\./g, ',').replace(/,(\d{1,2})$/, '.$1');
    return `${cur} ${normalized}`;
  });
}

export function translateTextToEnglish(raw: string): string {
  if (!raw || !/[A-Za-z]/.test(raw)) return raw;
  const leading = raw.match(/^\s*/)?.[0] || '';
  const trailing = raw.match(/\s*$/)?.[0] || '';
  let core = raw.trim();
  if (!core) return raw;
  /* Hanya kunci milik sendiri: teks persis "toString"/"constructor"/
     "__proto__" sebelumnya mengambil fungsi Object.prototype lalu crash. */
  const exact = Object.prototype.hasOwnProperty.call(phraseDict, core) ? phraseDict[core] : undefined;
  if (typeof exact === 'string' && exact) return leading + localizeAmounts(exact) + trailing;
  /* Penanda brand dipilih yang belum ada di teks, agar karakter private-use
     milik pengguna tidak berubah menjadi nama brand. */
  let mark = 0xE000;
  while (core.includes(String.fromCharCode(mark)) || core.includes(String.fromCharCode(mark + 1))) mark += 2;
  const brandMark = String.fromCharCode(mark);
  const payMark = String.fromCharCode(mark + 1);
  core = core.replace(/Portal Uang/g, brandMark).replace(/JargonPayment/g, payMark);
  const words = new Set(core.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  const candidates: Array<[string, string]> = [];
  for (const word of words) {
    const list = phrasesByFirstWord.get(word);
    if (list) candidates.push(...list);
  }
  candidates.sort((a, b) => b[0].length - a[0].length);
  for (const [idPhrase, enPhrase] of candidates) {
    if (idPhrase.length < 3) continue;
    const spaced = idPhrase !== idPhrase.trim();
    /* Fungsi pengganti: pola "$&"/"$'" di nilai kamus harus tampil apa
       adanya, bukan ditafsirkan String.replace. */
    const swap = (text: string, from: string, to: string) => text.replace(
      spaced ? new RegExp(escapeRegExp(from), 'g')
        : new RegExp(`(?<![A-Za-z])${escapeRegExp(from)}(?![A-Za-z])`, 'g'),
      () => to,
    );
    core = swap(core, idPhrase, enPhrase);
    if (!spaced) {
      const capId = idPhrase.charAt(0).toUpperCase() + idPhrase.slice(1);
      if (capId !== idPhrase) {
        core = swap(core, capId, enPhrase.charAt(0).toUpperCase() + enPhrase.slice(1));
      }
      /* Label status huruf besar semua dari server ("LUNAS", "SIMPAN")
         sebelumnya tidak pernah terjemah. */
      const upperId = idPhrase.toUpperCase();
      if (idPhrase.length >= 4 && upperId !== idPhrase && /[a-z]/.test(idPhrase)) {
        core = swap(core, upperId, enPhrase.toUpperCase());
      }
    }
  }
  core = core.split(brandMark).join('Portal Uang').split(payMark).join('JargonPayment');
  return leading + localizeAmounts(core) + trailing;
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA', 'NOSCRIPT']);
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];

interface Tracked { original: string; translated: string }
const trackedText = new Map<Text, Tracked>();
const trackedAttrs = new Map<Element, Map<string, Tracked>>();
let originalTitle = '';

function shouldSkip(node: Node): boolean {
  let el: Element | null = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  while (el) {
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.hasAttribute('data-no-translate')) return true;
    if ((el as HTMLElement).isContentEditable) return true;
    el = el.parentElement;
  }
  return false;
}

function translateTextNode(node: Text) {
  if (shouldSkip(node)) return;
  const current = node.nodeValue || '';
  const tracked = trackedText.get(node);
  // Terjemahkan ulang dari teks asli: terjemahan sebagian sebelum kamus
  // lengkap termuat (banner/simulasi/tabel/review/pricing) harus dilengkapi.
  const source = tracked && (current === tracked.translated || current === tracked.original)
    ? tracked.original : current;
  const translated = translateTextToEnglish(source);
  if (translated !== current) {
    trackedText.set(node, { original: source, translated });
    node.nodeValue = translated;
  } else if (tracked && current !== tracked.original && current !== tracked.translated) {
    trackedText.delete(node);
  }
}

function translateElementAttrs(el: Element) {
  if (shouldSkip(el)) return;
  for (const attr of ATTRS) {
    const current = el.getAttribute(attr);
    if (!current) continue;
    let perEl = trackedAttrs.get(el);
    const tracked = perEl?.get(attr);
    const source = tracked && (current === tracked.translated || current === tracked.original)
      ? tracked.original : current;
    const translated = translateTextToEnglish(source);
    if (translated !== current) {
      if (!perEl) { perEl = new Map(); trackedAttrs.set(el, perEl); }
      perEl.set(attr, { original: source, translated });
      el.setAttribute(attr, translated);
    }
  }
}

function translateTree(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) { translateTextNode(root as Text); return; }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node: Node | null = walker.currentNode;
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) translateTextNode(node as Text);
    else if (node.nodeType === Node.ELEMENT_NODE) translateElementAttrs(node as Element);
    node = walker.nextNode();
  }
}

function restoreOriginals() {
  for (const [node, tracked] of trackedText) {
    if (node.isConnected && node.nodeValue === tracked.translated) node.nodeValue = tracked.original;
  }
  trackedText.clear();
  for (const [el, perEl] of trackedAttrs) {
    for (const [attr, tracked] of perEl) {
      if (el.isConnected && el.getAttribute(attr) === tracked.translated) el.setAttribute(attr, tracked.original);
    }
  }
  trackedAttrs.clear();
  if (originalTitle && document.title !== originalTitle) document.title = originalTitle;
  originalTitle = '';
}

/* Aktif hanya saat EN dan bukan area admin. Mengembalikan fungsi berhenti
   yang sekaligus mengembalikan teks Indonesia asli. */
function startAutoTranslate(): () => void {
  if (typeof document === 'undefined') return () => {};
  const path = cleanPathname(window.location.pathname);
  if (path === '/admin' || path.startsWith('/admin/')) return () => {};
  originalTitle = document.title;
  const applyTitle = () => {
    const translated = translateTextToEnglish(originalTitle || document.title);
    if (document.title !== translated) document.title = translated;
  };
  applyTitle();
  translateTree(document.body);
  if (!phraseDictLoaded) {
    let retries = 0;
    const loadAndApply = () => {
      loadPhraseDictionaries().then((ok) => {
        if (ok) { translateTree(document.body); applyTitle(); }
        else if (retries++ < 2) window.setTimeout(loadAndApply, 1000);
      });
    };
    loadAndApply();
  }
  let scheduled = false;
  /* Antrean mutasi diakumulasi, tidak dibuang: banner/slider yang dimuat
     async bersamaan mutasi lain dalam frame yang sama tetap diterjemahkan. */
  const pending: MutationRecord[] = [];
  let needsFullScan = false;
  let stopped = false;
  let frameId = 0;
  const observer = new MutationObserver((mutations) => {
    /* Tab latar: rAF tertahan, antrean jangan tumbuh tanpa batas —
       mutasi berlebih diganti satu pemindaian penuh saat frame jalan. */
    if (pending.length > 5000) { pending.splice(0, pending.length); needsFullScan = true; }
    else pending.push(...mutations);
    if (scheduled || stopped) return;
    scheduled = true;
    frameId = requestAnimationFrame(() => {
      scheduled = false;
      /* Frame bisa jalan sesudah cleanup (toggle kembali ke ID):
         jangan terjemahkan lagi teks yang sudah dipulihkan. */
      if (stopped) return;
      const batch = pending.splice(0, pending.length);
      if (needsFullScan) { needsFullScan = false; translateTree(document.body); }
      for (const m of batch) {
        if (m.type === 'characterData') translateTextNode(m.target as Text);
        else if (m.type === 'attributes') translateElementAttrs(m.target as Element);
        else m.addedNodes.forEach((n) => translateTree(n));
      }
      applyTitle();
    });
  });
  observer.observe(document.body, {
    childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ATTRS,
  });
  return () => {
    stopped = true;
    if (frameId) cancelAnimationFrame(frameId);
    observer.disconnect();
    restoreOriginals();
  };
}

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const scope = languageScope(location.pathname);
  const [state, setState] = useState<{ scope: string; lang: Language }>(
    () => ({ scope, lang: getStoredLanguage(scope) }),
  );
  /* Scope berganti (landing <-> user): bahasa scope lama tidak boleh
     tampil sesaat sebelum effect jalan (flash + auto-translate salah). */
  const lang = state.scope === scope ? state.lang : getStoredLanguage(scope);
  const setLang = useCallback((next: Language) => {
    setState({ scope, lang: normalizeLanguage(next) });
  }, [scope]);

  useEffect(() => { setState({ scope, lang: getStoredLanguage(scope) }); }, [scope]);
  useEffect(() => { document.documentElement.lang = lang === 'en' ? 'en' : 'id'; }, [lang]);
  useEffect(() => {
    if (lang !== 'en') return undefined;
    // Mulai sekarang dengan frasa inti; kamus lengkap menyusul dan
    // startAutoTranslate menerjemahkan ulang setelah kamus termuat.
    return startAutoTranslate();
  }, [lang, location.pathname]);

  useEffect(() => {
    const onEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ lang: Language; scope: string }>).detail;
      if (detail?.scope === scope) setLang(normalizeLanguage(detail.lang));
    };
    window.addEventListener(LANG_EVENT, onEvent);
    /* Tab lain mengubah bahasa scope yang sama: ikut berubah tanpa reload.
       Scope user lain/landing tidak ikut, jadi bahasa tidak bocor. */
    const onStorage = (e: StorageEvent) => {
      /* clear() di tab lain: e.key null, bahasa lama jangan menetap. */
      if (e.key === null) setLang(getStoredLanguage(scope));
      else if (e.key === `${LANG_KEY}:${scope}`) setLang(normalizeLanguage(e.newValue));
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(LANG_EVENT, onEvent);
      window.removeEventListener('storage', onStorage);
    };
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
      formatNumber: (v) => safeFormatNumber(v, locale),
      formatDate: (v, o) => safeFormatDate(v, locale, o || { day: 'numeric', month: 'long', year: 'numeric' }),
    };
  }, [lang, scope, setLanguage]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useLanguage() { return useContext(LanguageContext); }

// Pola radio standar ID/EN: satu Tab-stop (bahasa aktif), panah/Home/End
// memilih sekaligus memindahkan fokus (melingkar).

const normalizeRadioTypeAhead = (s: string) => s.normalize('NFKC').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe')
  .replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ł/g, 'l')
  .replace(/þ/g, 'th').replace(/ð/g, 'd').replace(/[^a-z0-9]/g, '');
const isRadioImeComposing = (e: React.KeyboardEvent<HTMLButtonElement>) =>
  e.nativeEvent.isComposing || e.key === 'Process' || e.nativeEvent.keyCode === 229;
// Safari bisa mengirim compositionend sebelum keydown Enter/Escape
// konfirmasi kandidat, sehingga isComposing sudah false. Aktivasi
// dalam 50ms sesudah compositionend masih bagian konfirmasi IME.
// Timestamp compositionend dibagi lewat <html>: fokus bisa pindah elemen
// (klik/panah) di antara compositionend Safari dan keydown Enter/Escape
// konfirmasi kandidat, dan handler ini terduplikasi di 3 file — cap
// per-elemen saja lolos di elemen/file tujuan. Umur negatif (jam sistem
// mundur) tidak boleh mengunci aktivasi selamanya.
const radioCompositionJustEnded = (el: HTMLButtonElement) => {
  const endedAt = Math.max(
    Number(el.dataset.compositionEndedAt || 0),
    Number(document.documentElement.dataset.radioCompositionEndedAt || 0),
  );
  const age = Date.now() - endedAt;
  return age >= 0 && age < 50;
};
const handleRadioCompositionEnd = (e: React.CompositionEvent<HTMLButtonElement>) => {
  const now = String(Date.now());
  e.currentTarget.dataset.compositionEndedAt = now;
  document.documentElement.dataset.radioCompositionEndedAt = now;
  delete e.currentTarget.dataset.spaceKeyDownAt;
};
const handleRadioCompositionStart = (e: React.CompositionEvent<HTMLButtonElement>) => {
  // Komposisi mulai di tengah chord Space/buffer type-ahead: Space yang
  // dilepas sesudah compositionend (>50ms) tidak boleh mengklik, dan
  // huruf sesudah kandidat tidak boleh menyambung buffer sebelum IME.
  delete e.currentTarget.dataset.spaceKeyDownAt;
  const g = e.currentTarget.closest('[role="radiogroup"]') as HTMLElement | null;
  if (g) { delete g.dataset.typeAheadBuffer; delete g.dataset.typeAheadAt; delete g.dataset.typeAheadTarget; delete g.dataset.typeAheadTargetKey; }
};
const handleRadioBlur = (e: React.FocusEvent<HTMLButtonElement>) => {
  delete e.currentTarget.dataset.spaceKeyDownAt;
};
const handleRadioPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
  delete e.currentTarget.dataset.spaceKeyDownAt;
};

const handleLanguageRadioKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
  const altGraph = typeof e.getModifierState === 'function' && e.getModifierState('AltGraph');
  const key = ({ Spacebar: ' ', Esc: 'Escape', Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown' } as Record<string, string>)[e.key] || e.key;
  const activation = key === 'Enter' || key === ' ';
  // Komposisi IME tidak boleh dibajak. Enter/Space konfirmasi kandidat,
  // pintasan Ctrl/Alt/Meta+Enter/Space, dan aktivasi sesaat sesudah
  // compositionend (urutan Safari) tidak boleh mengklik tombol native.
  // Enter/Space ditahan juga tidak mengklik berulang; tanda Space awal
  // tetap disimpan agar satu aktivasi keyup yang sah tetap terjadi.
  const composing = isRadioImeComposing(e);
  const blockedActivation = activation && (composing || e.ctrlKey || e.altKey || e.metaKey || radioCompositionJustEnded(e.currentTarget));
  if (composing || blockedActivation || (activation && e.repeat)) {
    if (activation) e.preventDefault();
    if (blockedActivation) delete e.currentTarget.dataset.spaceKeyDownAt;
    return;
  }
  if (key === ' ') e.currentTarget.dataset.spaceKeyDownAt = String(Date.now());
  else delete e.currentTarget.dataset.spaceKeyDownAt;
  // Huruf satu code point (termasuk astral) dan rangkaian huruf+combining
  // mark (mis. e + aksen) adalah type-ahead; nama tombol seperti Dead
  // bukan. Tahan huruf tetap satu lompatan, bukan siklus berkedip.
  const printableKey = [...key].length === 1 || (/^[\p{L}\p{M}]+$/u.test(key) && /\p{M}/u.test(key));
  const typedKey = printableKey ? normalizeRadioTypeAhead(key) : '';
  const typeAhead = !!typedKey && !e.repeat && (altGraph || (!e.altKey && !e.ctrlKey && !e.metaKey));
  if (!keys.includes(key) && !typeAhead) {
    // Aktivasi/keluar grup/Backspace membatalkan buffer: buka lagi popover tema
    // lalu ketik huruf tidak boleh menyambung buffer sebelum Enter.
    if (key === 'Enter' || key === ' ' || key === 'Escape' || key === 'Tab' || key === 'Backspace' || key === 'Delete') {
      const g = e.currentTarget.closest('[role="radiogroup"]') as HTMLElement | null;
      if (g) { delete g.dataset.typeAheadBuffer; delete g.dataset.typeAheadAt; delete g.dataset.typeAheadTarget; delete g.dataset.typeAheadTargetKey; }
    }
    return;
  }
  // Jangan bajak pintasan browser/OS: modifier+panah/Home/End bukan
  // navigasi radio (Shift+huruf tetap type-ahead huruf kapital;
  // AltGr yang menghasilkan huruf tercetak juga type-ahead, bukan pintasan).
  if (((e.altKey || e.ctrlKey || e.metaKey) && !(altGraph && typeAhead)) || (e.shiftKey && !typeAhead)) return;
  const group = e.currentTarget.closest('[role="radiogroup"]');
  if (!group) return;
  // Lewati opsi nonaktif/tersembunyi: fokus tidak boleh mendarat di
  // tombol yang tidak terlihat (mis. varian responsif yang disembunyikan).
  const items = Array.from(group.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
    .filter((item) => item.closest('[role="radiogroup"]') === group && !item.disabled
      && item.getClientRects().length > 0 && !item.closest('[hidden],[aria-hidden="true"],[inert]')
      && getComputedStyle(item).visibility !== 'hidden'
      // Opsi opacity:0/content-visibility:hidden masih punya rect dan
      // visibility visible: fokus keyboard tidak boleh mendarat di
      // pilihan yang tidak terlihat user.
      && (typeof item.checkVisibility !== 'function'
        || item.checkVisibility({ opacityProperty: true, visibilityProperty: true })));
  const idx = items.indexOf(e.currentTarget);
  if (idx < 0 || items.length === 0) return;
  // Grid sadar baris + posisi visual: Atas/Bawah pindah ke baris
  // atas/bawah pada kolom yang pusat X-nya paling dekat (aksen
  // flex-wrap lebarnya beda-beda, indeks kolom saja bisa miring),
  // Kiri/Kanan urutan melingkar, Home/End ujung.
  const rectOf = new Map(items.map((item) => [item, item.getBoundingClientRect()]));
  const rows: HTMLButtonElement[][] = [];
  for (const item of items) {
    const r = rectOf.get(item)!;
    // Satu baris visual = rentang vertikal bertumpang-tindih >50% tinggi
    // terkecil (toleransi top saja pecah bila tinggi/align antar opsi beda).
    const row = rows.find((rw) => {
      const a = rectOf.get(rw[0])!;
      const overlap = Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top);
      return overlap > Math.min(a.height, r.height) / 2;
    });
    if (row) row.push(item); else rows.push([item]);
  }
  rows.sort((a, b) => rectOf.get(a[0])!.top - rectOf.get(b[0])!.top);
  let target: number;
  if (typeAhead) {
    // Buffer multi-huruf 800ms: "wa" -> Warm Sand, "em" -> Emerald.
    // Huruf sama berulang ("m","m") melingkar antar opsi berawalan m.
    const g = group as HTMLElement;
    const now = Date.now();
    // Normalisasi: huruf beraksen jadi huruf dasar, spasi/tanda baca
    // dibuang — nama dua kata bisa diketik tanpa spasi ("warmsand",
    // "darkyellow", "slateblack") karena Space adalah aktivasi tombol.
    const typed = typedKey;
    // Buffer hanya sah bila fokus masih di opsi tujuan ketikan terakhir.
    // Pindah fokus via panah/klik mouse lalu ketik huruf = ketikan baru,
    // bukan sambungan buffer lama ("e" Emerald, klik Clean, "m" harus
    // ke Midnight, bukan tetap "em" di Emerald).
    // Awalan label ID+EN dibuang: mode EN aria-label Pengaturan menjadi
    // "Theme Clean..."/"Accent color Blue", tanpa ini semua opsi cocok
    // huruf t/a dan type-ahead EN selalu lompat ke opsi berikutnya.
    // Deskripsi sesudah titik pertama tidak ikut dicocokkan. Alias
    // data-typeahead-names (dipisah |) membuat nama EN/ID sama-sama
    // bisa diketik di mode bahasa mana pun (Pink/Rose, Indonesia).
    const namesOf = (item: HTMLButtonElement) => {
      const label = (item.getAttribute('aria-label') || item.textContent || '')
        .replace(/^[^:]*:\s*/, '').replace(/^(Tema|Theme|Warna aksen|Accent color)\s+/i, '').split('.')[0];
      // Kata kedua ikut bisa diketik: "sand"/"navy"/"mist"/"yellow"/
      // "black"/"muda" harus ketemu, bukan hanya awalan nama utuh
      // ("Warm Sand" hanya cocok "warm..." sebelum ini).
      const full = [label, ...(item.dataset.typeaheadNames || '').split('|')];
      return [...full, ...full.flatMap((n) => n.split(/\s+/))]
        .map(normalizeRadioTypeAhead).filter(Boolean);
    };
    // Indeks saja tidak cukup: opsi terlihat bisa berubah karena resize/
    // breakpoint <800ms, indeks sama lalu menunjuk opsi lain. Buffer hanya
    // sah bila identitas nama opsi saat ini sama dengan tujuan terakhir.
    const bufferAge = now - Number(g.dataset.typeAheadAt || 0);
    const prev = bufferAge >= 0 && bufferAge < 800
      && Number(g.dataset.typeAheadTarget) === idx
      && (!g.dataset.typeAheadTargetKey || namesOf(e.currentTarget).includes(g.dataset.typeAheadTargetKey))
      ? (g.dataset.typeAheadBuffer || '') : '';
    let buffer = prev + typed;
    const findTarget = (needle: string, start: number) => {
      for (let step = start; step < start + items.length; step++) {
        const cand = (idx + step) % items.length;
        if (namesOf(items[cand]).some((n) => n.startsWith(needle))) return cand;
      }
      return -1;
    };
    const repeated = buffer.split('').every((c) => c === buffer[0]);
    // Multi-huruf mulai dari opsi saat ini (tetap di Warm saat "wa"
    // selesai diketik), satu huruf/repeat mulai dari opsi berikutnya.
    target = findTarget(repeated ? buffer[0] : buffer, repeated ? 1 : 0);
    if (target < 0 && buffer.length > 1 && !repeated) {
      // Salah ketik / awalan basi tidak boleh meracuni buffer: "x" lalu
      // "w" harus tetap sampai Warm, bukan buntu di "xw" sampai timeout.
      // Coba ulang sebagai ketikan baru dari huruf terakhir saja.
      target = findTarget(typed, 1);
      if (target >= 0) buffer = typed;
    }
    if (target < 0) {
      // Huruf tanpa padanan: buffer dibersihkan dan jangan
      // preventDefault, biar pintasan browser (quick-find) tetap jalan.
      delete g.dataset.typeAheadBuffer;
      delete g.dataset.typeAheadAt;
      delete g.dataset.typeAheadTarget;
      delete g.dataset.typeAheadTargetKey;
      return;
    }
    g.dataset.typeAheadBuffer = buffer;
    g.dataset.typeAheadAt = String(now);
    g.dataset.typeAheadTarget = String(target);
    g.dataset.typeAheadTargetKey = namesOf(items[target])[0] || '';
  } else if ((key === 'ArrowDown' || key === 'ArrowUp') && rows.length > 1) {
    const rowIdx = rows.findIndex((r) => r.includes(e.currentTarget));
    const src = rectOf.get(e.currentTarget)!;
    const centerX = src.left + src.width / 2;
    const nextRow = rows[(rowIdx + (key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length];
    // Target paling lurus di bawah/atas: celah horizontal antar rentang
    // opsi dulu (0 bila bertumpang-tindih), pusat X hanya penentu seri —
    // kartu lebar tidak kalah dari tombol sempit yang pusatnya kebetulan dekat.
    const score = (item: HTMLButtonElement) => {
      const r = rectOf.get(item)!;
      const gap = Math.max(0, Math.max(src.left, r.left) - Math.min(src.right, r.right));
      return gap * 10000 + Math.abs(r.left + r.width / 2 - centerX);
    };
    const nearest = nextRow.reduce((best, item) => (score(item) < score(best) ? item : best), nextRow[0]);
    target = items.indexOf(nearest);
  } else {
    const rtl = getComputedStyle(group as HTMLElement).direction === 'rtl';
    const forward = key === 'ArrowDown' || (rtl ? key === 'ArrowLeft' : key === 'ArrowRight');
    target = key === 'Home' ? 0
      : key === 'End' ? items.length - 1
      : forward
        ? (idx + 1) % items.length
        : (idx - 1 + items.length) % items.length;
  }
  if (!typeAhead) {
    // Navigasi panah/Home/End membatalkan buffer: panah pergi lalu
    // kembali ke opsi sama <800ms tidak boleh menyambung buffer lama.
    const g = group as HTMLElement;
    delete g.dataset.typeAheadBuffer;
    delete g.dataset.typeAheadAt;
    delete g.dataset.typeAheadTarget;
    delete g.dataset.typeAheadTargetKey;
  }
  items.forEach((item) => delete item.dataset.spaceKeyDownAt);
  e.preventDefault();
  items[target].focus({ preventScroll: true });
  items[target].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' as ScrollBehavior });
  // Opsi tujuan sudah terpilih (multi-huruf tetap di tempat/Home di
  // opsi aktif): fokus saja, jangan klik ulang yang memicu persist/
  // sync/event yang sama berulang kali.
  if (items[target].getAttribute('aria-checked') !== 'true') items[target].click();
};

// Space mengaktifkan tombol native di keyup: bila komposisi IME masih
// berjalan saat Space dilepas, cegah klik tema/bahasa yang tidak disengaja.
const handleLanguageRadioKeyUp = (e: React.KeyboardEvent<HTMLButtonElement>) => {
  if (e.key === 'Process') { e.preventDefault(); delete e.currentTarget.dataset.spaceKeyDownAt; return; }
  const key = e.key === 'Spacebar' ? ' ' : e.key;
  if (key !== ' ') return;
  const startedHere = Number(e.currentTarget.dataset.spaceKeyDownAt || 0);
  const group = e.currentTarget.closest('[role="radiogroup"]');
  if (group) group.querySelectorAll<HTMLButtonElement>('[role="radio"]').forEach((item) => delete item.dataset.spaceKeyDownAt);
  delete e.currentTarget.dataset.spaceKeyDownAt;
  // Space hanya mengaktifkan bila keydown-nya mulai di opsi ini dan
  // dilepas tanpa komposisi IME/modifier pintasan. Ini menutup chord
  // tahan Space lalu panah/klik pindah fokus: keyup di opsi baru
  // tidak boleh ikut memilih/menutup popover.
  if (!startedHere || isRadioImeComposing(e) || e.ctrlKey || e.altKey || e.metaKey || radioCompositionJustEnded(e.currentTarget)) e.preventDefault();
};

export const LanguageToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { lang, setLanguage, t } = useLanguage();
  return (
    <div data-no-translate className={`inline-flex shrink-0 items-center rounded-full border border-slate-300 bg-white p-0.5 text-[11px] sm:text-xs font-bold ${className}`} role="radiogroup" aria-orientation="horizontal" aria-label={t('nav.language')}>
      {(['id', 'en'] as Language[]).map((code, langIdx) => (
        <button
          key={code}
          type="button"
          onClick={() => setLanguage(code)}
          role="radio"
          aria-checked={lang === code} aria-posinset={langIdx + 1} aria-setsize={2}
          aria-label={code === 'id' ? 'Bahasa Indonesia' : 'English'}
          data-typeahead-names={code === 'id' ? 'Indonesia|ID|Indo|Indonesian|Bahasa|Language' : 'EN|Inggris|Bahasa|Language'}
          lang={code}
          tabIndex={lang === code ? 0 : -1}
          onKeyDown={handleLanguageRadioKeyDown} onCompositionStart={handleRadioCompositionStart} onCompositionEnd={handleRadioCompositionEnd} onBlur={handleRadioBlur} onPointerDown={handleRadioPointerDown} onKeyUp={handleLanguageRadioKeyUp}
          className={`min-h-[44px] min-w-[44px] rounded-full px-1.5 sm:px-2.5 transition motion-reduce:transition-none outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1 ${lang === code ? 'bg-[#2563EB] text-white' : 'text-slate-600 hover:text-[#1D4ED8]'}`}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
};
