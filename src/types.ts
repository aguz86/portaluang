export type TransactionType = 'expense' | 'income' | 'transfer' | 'sinking_fund';
export type TransactionStatus = 'cleared' | 'pending';

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number;
  type: TransactionType;
  category: string;
  subcategory?: string;
  accountId: string;
  payee: string;
  notes?: string;
  status: TransactionStatus;
  tags?: string[];
  sinkingFundId?: string;
}

export type AccountCategory = 'asset' | 'liability';
export type AccountType = 'checking' | 'savings' | 'investment' | 'cash' | 'credit_card' | 'mortgage' | 'student_loan' | 'auto_loan' | 'personal_loan';

export interface Account {
  id: string;
  name: string;
  category: AccountCategory;
  type: AccountType;
  balance: number; // positif untuk aset, nilai positif untuk saldo utang
  institution?: string;
  apr?: number; // bunga untuk utang atau imbal hasil tabungan
  minPayment?: number; // cicilan minimum
  creditLimit?: number; // limit kartu kredit
  notes?: string;
  updatedAt: string;
}

export type BudgetGroup = 'Pemasukan' | 'Tagihan Tetap' | 'Pengeluaran Variabel' | 'Pos Sinking Fund' | 'Pelunasan Utang' | 'Tabungan & Investasi';

// Label tampil bahasa awam; nilai grup lama tetap disimpan agar data pengguna lama tidak rusak.
export const budgetGroupLabel = (group: BudgetGroup): string => {
  // Data lama/rusak dari database bisa membawa grup non-string atau kosong;
  // jangan render mentah (objek sebagai child React membuat halaman crash).
  if (typeof group !== 'string') return 'Lainnya';
  // Ejaan lain dari grup yang sama (kapital beda, spasi ganda/tepi, fullwidth,
  // zero-width/bidi dari salin-tempel impor) dulu lolos mentah sehingga label
  // bahasa awam tidak terpakai dan grup yang sama tampil dua nama.
  const clean = group
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || !/[\p{L}\p{N}]/u.test(clean)) return 'Lainnya';
  const key = clean.toLowerCase();
  if (key === 'pengeluaran variabel' || key === 'pengeluaran tidak tetap' || key === 'variable expenses') {
    return 'Pengeluaran Tidak Tetap';
  }
  if (key === 'pos sinking fund' || key === 'sinking fund' || key === 'tabungan tujuan') {
    return 'Tabungan Tujuan';
  }
  const known: Record<string, string> = {
    'pemasukan': 'Pemasukan',
    'tagihan tetap': 'Tagihan Tetap',
    'pelunasan utang': 'Pelunasan Utang',
    'tabungan & investasi': 'Tabungan & Investasi',
    'tabungan dan investasi': 'Tabungan & Investasi',
  };
  if (known[key]) return known[key];
  // Grup custom sah tampil apa adanya, tetapi dibatasi agar teks raksasa dari
  // data rusak tidak merusak kartu anggaran (cap per code point).
  return Array.from(clean).slice(0, 60).join('');
};

export interface BudgetCategory {
  id: string;
  group: BudgetGroup;
  name: string;
  planned: number;
  actual?: number;
  icon?: string;
}

export interface Bill {
  id: string;
  name: string;
  amount: number;
  dueDate: number; // Tanggal dalam bulan 1-31
  category: string;
  accountId: string;
  isPaid: boolean;
  autoPay: boolean;
  recurringFrequency: 'monthly' | 'weekly' | 'yearly';
  notes?: string;
  paidTransactionId?: string;
  paidAt?: string;
}

export interface SinkingFund {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  targetDate: string; // YYYY-MM-DD
  category: string;
  icon?: string;
  monthlyContrib: number;
  notes?: string;
}

export interface PaydayRule {
  categoryId: string;
  categoryName: string;
  type: 'percent' | 'fixed';
  value: number; // contoh: 10% atau Rp 500.000
}

export interface PaydayConfig {
  frequency: 'weekly' | 'biweekly' | 'semimonthly' | 'monthly';
  nextDate: string;
  expectedIncome: number;
  rules: PaydayRule[];
}

export interface NetWorthSnapshot {
  id: string;
  date: string; // YYYY-MM
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  notes?: string;
}

export interface NotificationSettings {
  telegramChatId: string;
  telegramUsername?: string;
  telegramFirstName?: string;
  telegramLinkedAt?: string;
  telegramEnabled: boolean;
  pushEnabled: boolean;
  dueReminderDays: number;
  dailyReminderNote?: string;
  dailyReminderTime?: string;
  dailyReminderEnabled?: boolean;
}

export type ActiveTab = 
  | 'dashboard' 
  | 'zero_based' 
  | 'transactions' 
  | 'bills' 
  | 'sinking_funds' 
  | 'accounts_debt' 
  | 'net_worth' 
  | 'payday' 
  | 'reports' 
  | 'guide'
  | 'investments'
  | 'settings'
  | 'profile';

export type InvestmentCategory = 'logam_mulia' | 'saham' | 'reksadana' | 'obligasi';

export interface Investment {
  id: string;
  category: InvestmentCategory;
  name: string;
  ticker?: string; // e.g. BBCA.JK, BMRI.JK
  quantity: number; // units/grams/lots
  averageBuyPrice: number;
  currentPrice?: number; // Fetched from API
  lastUpdated?: string;
}


export type ThemeMode = 
  | 'clean'
  | 'neobrutalism'
  | 'fintech_light'
  | 'fintech_dark'
  | 'amber_dark'
  | 'wordpress_blue'
  | 'aurora_finance'
  | 'wealth_elite'
  | 'cyber_matrix'
  | 'mono_matrix'
  | 'retro_pixel';

let generateIdCounter = 0;
export const generateId = (prefix: string = 'id'): string => {
  // Prefix dibersihkan agar ID tidak pernah berisi "[object Object]"/spasi,
  // dan penghitung mencegah tabrakan ID saat banyak data dibuat dalam
  // milidetik yang sama (mis. impor/cadangan puluhan baris sekaligus).
  // Prefix fullwidth (mis. "ＣＡＴ" dari salin-tempel) dilipat dulu agar
  // tidak jatuh jadi "id"; karakter format dibuang sebelum dibersihkan.
  const safePrefix = (typeof prefix === 'string' ? prefix : 'id')
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '')
    .toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'id';
  generateIdCounter = (generateIdCounter + 1) % 1000000;
  // Segmen acak dipad tetap 7 karakter: Math.random() kecil (mis. 0) dulu
  // menghasilkan segmen kosong/pendek sehingga ID lebih mudah bertabrakan
  // sesudah penghitung membungkus di milidetik yang sama.
  const randomPart = Math.random().toString(36).substring(2, 9).padEnd(7, '0');
  return `${safePrefix}-${Date.now()}-${generateIdCounter.toString(36)}${randomPart}`;
};

const foldDigits = (value: string): string =>
  value.normalize('NFKC').replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (ch) => {
    const code = ch.codePointAt(0) || 48;
    const base = code >= 0x0e50 ? 0x0e50 : code >= 0x09e6 ? 0x09e6 : code >= 0x0966 ? 0x0966 : code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - base);
  });

export const formatRupiah = (amount: number): string => {
  // Nominal rusak (NaN/Infinity/non-angka dari data lama) sebelumnya tampil
  // "RpNaN"/"Rp∞" di kartu dan toast; tampilkan Rp0 yang jujur. Nominal
  // string dari data lama/impor ("50000", "Rp50.000", "50,000.00", fullwidth,
  // kurung akuntansi "(50.000)") dulu ikut jadi Rp0 padahal sah; sekarang
  // dibaca, sedangkan boolean/hex/teks bebas tetap Rp0.
  let safe = 0;
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    safe = amount;
  } else if (typeof amount === 'string') {
    let text = foldDigits(amount)
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '')
      .trim()
      .replace(/^(?:rp|idr)\s*/i, '')
      .replace(/\s*(?:rp|idr)$/i, '')
      .trim();
    let negative = false;
    if (/^\(.*\)$/.test(text)) {
      negative = true;
      text = text.slice(1, -1).trim();
    }
    if (/^[+-]/.test(text)) {
      negative = text[0] === '-';
      text = text.slice(1).trim();
    }
    // Grup ribuan Indonesia (50.000 / 50.000,00) dan Inggris (50,000 / 50,000.00);
    // desimal polos (49.5 / 49,5) tetap pecahan.
    if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(text)) {
      text = text.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(text)) {
      text = text.replace(/,/g, '');
    } else if (/^\d+,\d{1,2}$/.test(text)) {
      text = text.replace(',', '.');
    }
    if (/^\d+(?:\.\d+)?$/.test(text)) {
      const parsed = Number(text);
      if (Number.isFinite(parsed)) safe = negative ? -parsed : parsed;
    }
  }
  if (Object.is(safe, -0)) safe = 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(safe);
};

