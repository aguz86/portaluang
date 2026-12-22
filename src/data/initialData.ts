import { Account, Bill, BudgetCategory, NetWorthSnapshot, PaydayConfig, SinkingFund, Transaction, Investment, NotificationSettings } from '../types';

/**
 * Tanggal hari ini zona Asia/Jakarta (YYYY-MM-DD).
 * `toISOString()` memakai UTC: jam 00.00–06.59 WIB tanggalnya masih
 * kemarin, sehingga konfigurasi gajian pengguna baru/reset bisa
 * langsung tampil lewat sehari.
 */
export function jakartaToday(now: Date = new Date()): string {
  // Date tidak valid / bukan Date (data pemanggil rusak) dulu melempar
  // RangeError dua kali: Intl.format melempar, lalu catch memanggil
  // toISOString() pada Date invalid yang ikut melempar. Jatuh ke hari ini.
  const valid = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  try {
    // Susun dari parts: urutan format en-CA tidak dijamin YYYY-MM-DD di
    // semua engine/locale (bisa MM/DD/YYYY), selaras jakartaTodayStr.
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(valid);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const year = get('year').padStart(4, '0');
    const month = get('month').padStart(2, '0');
    const day = get('day').padStart(2, '0');
    if (/^\d{4}$/.test(year) && /^\d{2}$/.test(month) && /^\d{2}$/.test(day)) {
      return `${year}-${month}-${day}`;
    }
  } catch { /* lanjut fallback UTC di bawah */ }
  return valid.toISOString().slice(0, 10);
}

/**
 * Pengaturan notifikasi awal segar. Konstanta INITIAL_* adalah objek/array
 * bersama: state yang menunjuknya langsung bisa ikut berubah bila ada jalur
 * yang mengubah objeknya di tempat, lalu reset berikutnya tidak lagi kosong
 * (mis. Chat ID Telegram lama hidup lagi). Jalur reset/inisialisasi sebaiknya
 * memanggil factory ini agar selalu dapat salinan baru.
 */
export function createInitialNotificationSettings(): NotificationSettings {
  return {
    telegramChatId: '',
    telegramUsername: '',
    telegramFirstName: '',
    telegramLinkedAt: '',
    telegramEnabled: false,
    pushEnabled: false,
    dueReminderDays: 3,
  };
}

export const INITIAL_NOTIFICATION_SETTINGS: NotificationSettings = createInitialNotificationSettings();

export const INITIAL_INVESTMENTS: Investment[] = [];
export const INITIAL_ACCOUNTS: Account[] = [];

/** Kategori anggaran awal segar (objek baru tiap panggilan, lihat catatan di atas). */
export function createInitialBudgetCategories(): BudgetCategory[] {
  return [
    { id: 'cat-inc-1', group: 'Pemasukan', name: 'Gaji Utama', planned: 0, icon: 'Briefcase' },
    { id: 'cat-fb-1', group: 'Tagihan Tetap', name: 'Sewa Kontrakan / Tempat Tinggal', planned: 0, icon: 'Home' },
    { id: 'cat-fb-2', group: 'Tagihan Tetap', name: 'Listrik & Air', planned: 0, icon: 'Zap' },
    { id: 'cat-ve-1', group: 'Pengeluaran Variabel', name: 'Belanja Bulanan', planned: 0, icon: 'ShoppingCart' },
    { id: 'cat-sf-1', group: 'Pos Sinking Fund', name: 'Dana Darurat', planned: 0, icon: 'Shield' },
    { id: 'cat-dp-1', group: 'Pelunasan Utang', name: 'Cicilan Kendaraan', planned: 0, icon: 'Car' }
  ];
}

export const INITIAL_BUDGET_CATEGORIES: BudgetCategory[] = createInitialBudgetCategories();

export const INITIAL_BILLS: Bill[] = [];
export const INITIAL_SINKING_FUNDS: SinkingFund[] = [];
export const INITIAL_TRANSACTIONS: Transaction[] = [];

/**
 * Konfigurasi gajian awal segar. Konstanta INITIAL_PAYDAY_CONFIG
 * dihitung sekali saat modul dimuat; tab yang dibuka sebelum tengah
 * malam lalu reset keesokan harinya akan memakai tanggal basi.
 * Jalur reset sebaiknya memanggil factory ini.
 */
export function createInitialPaydayConfig(): PaydayConfig {
  return {
    frequency: 'monthly',
    nextDate: jakartaToday(),
    expectedIncome: 0,
    rules: [],
  };
}

export const INITIAL_PAYDAY_CONFIG: PaydayConfig = createInitialPaydayConfig();

export const INITIAL_NET_WORTH_SNAPSHOTS: NetWorthSnapshot[] = [];
