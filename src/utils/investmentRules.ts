import type { InvestmentCategory } from '../types';

/**
 * Aturan input investasi Indonesia (edukasi + validasi form).
 *
 * Saham BEI (Peraturan BEI Nomor II-A tentang Perdagangan Efek Bersifat
 * Ekuitas): satuan perdagangan pasar reguler 1 lot = 100 lembar, pembelian
 * minimal 1 lot dan kelipatan 1 lot. Fraksi harga (tick size) mengikuti
 * rentang harga: <Rp200 fraksi Rp1, Rp200-<Rp500 fraksi Rp2,
 * Rp500-<Rp2.000 fraksi Rp5, Rp2.000-<Rp5.000 fraksi Rp10,
 * >=Rp5.000 fraksi Rp25.
 *
 * SBN ritel (ORI/SR/SBR/ST, Kementerian Keuangan/DJPPR): harga per unit
 * Rp1.000.000, minimal pembelian 1 unit dan kelipatannya.
 *
 * Reksa dana dan emas: minimum mengikuti produk/platform
 * berizin OJK; angka di sini batas umum yang dipakai form
 * (reksa dana mulai Rp10.000, emas tabungan mulai 0,01 gram),
 * bukan ketentuan tunggal untuk semua produk.
 */

export const SHARES_PER_LOT = 100;

export interface TickRule {
  minPrice: number;
  maxPrice: number | null;
  tick: number;
  label: string;
}

export const BEI_TICK_RULES: TickRule[] = [
  { minPrice: 1, maxPrice: 200, tick: 1, label: 'di bawah Rp200' },
  { minPrice: 200, maxPrice: 500, tick: 2, label: 'Rp200 sampai di bawah Rp500' },
  { minPrice: 500, maxPrice: 2000, tick: 5, label: 'Rp500 sampai di bawah Rp2.000' },
  { minPrice: 2000, maxPrice: 5000, tick: 10, label: 'Rp2.000 sampai di bawah Rp5.000' },
  { minPrice: 5000, maxPrice: null, tick: 25, label: 'Rp5.000 ke atas' },
];

export function beiTickSize(price: number): number {
  const rule = BEI_TICK_RULES.find(
    (r) => price >= r.minPrice && (r.maxPrice === null || price < r.maxPrice)
  );
  return rule ? rule.tick : 1;
}

export function isValidBeiPrice(price: number): boolean {
  return Number.isInteger(price) && price >= 1 && price % beiTickSize(price) === 0;
}

/** Harga sah terdekat dari harga yang diketik user. */
export function roundToBeiTick(price: number): number {
  if (!Number.isFinite(price) || price < 1) return 1;
  let candidate = Math.round(price / beiTickSize(price)) * beiTickSize(price);
  // Pembulatan bisa menyeberang rentang fraksi; ulangi sampai sah.
  for (let i = 0; i < 4 && !isValidBeiPrice(candidate); i++) {
    candidate = Math.round(candidate / beiTickSize(candidate)) * beiTickSize(candidate);
  }
  return Math.max(1, candidate);
}

export interface CategoryRule {
  unitLabel: string;
  quantityStep: string;
  quantityMin: number;
  minTotalBuy: number;
  education: string;
}

export const CATEGORY_RULES: Record<InvestmentCategory, CategoryRule> = {
  saham: {
    unitLabel: 'lot',
    quantityStep: '1',
    quantityMin: 1,
    minTotalBuy: 0,
    education:
      'Saham BEI: 1 lot = 100 lembar. Beli minimal 1 lot, kelipatan 1 lot. Harga per lembar harus kelipatan fraksi BEI: di bawah Rp200 kelipatan Rp1, Rp200–<Rp500 kelipatan Rp2, Rp500–<Rp2.000 kelipatan Rp5, Rp2.000–<Rp5.000 kelipatan Rp10, Rp5.000 ke atas kelipatan Rp25.',  },
  reksadana: {
    unitLabel: 'unit',
    quantityStep: '0.0001',
    quantityMin: 0.0001,
    minTotalBuy: 10000,
    education:
      'Reksa dana tidak memakai lot. Kamu membeli dalam unit penyertaan; banyak produk berizin OJK bisa mulai Rp10.000, tetapi minimum tiap produk bisa berbeda. Cek prospektus/fund fact sheet produkmu.',
  },
  obligasi: {
    unitLabel: 'unit',
    quantityStep: '1',
    quantityMin: 1,
    minTotalBuy: 1000000,
    education:
      'SBN ritel (ORI/SR/SBR/ST): 1 unit = Rp1.000.000, pembelian minimal 1 unit dan kelipatannya. Obligasi lain mengikuti ketentuan seri/produknya.',
  },
  logam_mulia: {
    unitLabel: 'gram',
    quantityStep: '0.01',
    quantityMin: 0.01,
    minTotalBuy: 0,
    education:
      'Emas tidak memakai lot. Tabungan emas umumnya bisa mulai 0,01 gram; emas fisik Antam tersedia dalam pecahan mulai 0,5 gram. Sesuaikan dengan tempat kamu membeli.',
  },
};

/**
 * Validasi kuantitas + harga + total untuk satu transaksi.
 * Mengembalikan pesan error bahasa awam, atau null bila sah.
 */
const CATEGORY_ALIASES: Record<string, InvestmentCategory> = {
  saham: 'saham',
  reksadana: 'reksadana',
  reksa_dana: 'reksadana',
  obligasi: 'obligasi',
  sbn: 'obligasi',
  logam_mulia: 'logam_mulia',
  emas: 'logam_mulia',
};

export function validateInvestmentInput(
  category: InvestmentCategory,
  quantity: number,
  price: number,
  type: 'buy' | 'sell'
): string | null {
  // Kategori/tipe data lama berkapital/ber-spasi ("Saham", "logam mulia",
  // "Sell") sebelumnya ditolak tidak dikenal atau melewati minimum beli.
  const normCategory = typeof category === 'string'
    ? CATEGORY_ALIASES[category.normalize('NFKC').trim().toLowerCase().replace(/[\s-]+/g, '_')]
    : undefined;
  const normType = typeof type === 'string' ? type.trim().toLowerCase() : '';
  if (normCategory) category = normCategory;
  const rule = CATEGORY_RULES[category];
  // Kategori asing dari data lama sebelumnya membuat rule undefined lalu crash.
  if (!rule) {
    return 'Kategori investasi tidak dikenal. Pilih saham, reksa dana, obligasi, atau logam mulia.';
  }
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return `Kuantitas harus lebih dari 0 ${rule.unitLabel}.`;
  }
  if (quantity < rule.quantityMin) {
    return `Kuantitas minimal kategori ini ${String(rule.quantityMin).replace('.', ',')} ${rule.unitLabel}.`;
  }
  if (!Number.isFinite(price) || price <= 0) {
    return 'Harga harus lebih dari Rp0.';
  }
  if (!Number.isFinite(quantity * price)) {
    return 'Total transaksi terlalu besar. Periksa lagi kuantitas dan harganya.';
  }

  if (category === 'saham') {
    if (!Number.isInteger(quantity)) {
      return `Saham BEI dibeli per lot utuh: minimal 1 lot (100 lembar), kelipatan 1 lot. ${String(quantity).replace('.', ',')} lot tidak sah, bulatkan ke lot utuh.`;
    }
    if (!isValidBeiPrice(price)) {
      const tick = beiTickSize(price);
      const rounded = roundToBeiTick(price);
      return `Harga Rp${price.toLocaleString('id-ID')} tidak sesuai fraksi BEI. Untuk rentang harga ini kelipatannya Rp${tick}, harga sah terdekat Rp${rounded.toLocaleString('id-ID')} per lembar.`;
    }
    return null;
  }

  if (category === 'obligasi' && !Number.isInteger(quantity)) {
    return 'SBN ritel dibeli per unit utuh: 1 unit = Rp1.000.000, minimal 1 unit dan kelipatannya.';
  }

  if (category === 'reksadana') {
    const steps = Math.round(quantity * 10000);
    if (Math.abs(quantity * 10000 - steps) > Math.max(1e-6, quantity * 1e-9)) {
      return 'Reksa dana diisi dalam unit kelipatan 0,0001 unit.';
    }
  }

  if (category === 'logam_mulia') {
    const hundredths = Math.round(quantity * 100);
    if (Math.abs(quantity * 100 - hundredths) > Math.max(1e-9, quantity * 1e-12) || quantity < 0.01) {
      return 'Emas diisi dalam gram dengan kelipatan 0,01 gram (tabungan emas) atau pecahan fisik mulai 0,5 gram.';
    }
  }

  const total = quantity * price;
  if (normType === 'buy' && rule.minTotalBuy > 0 && total < rule.minTotalBuy) {
    return `Pembelian minimal kategori ini Rp${rule.minTotalBuy.toLocaleString('id-ID')}. Total kamu Rp${Math.round(total).toLocaleString('id-ID')}, tambah kuantitasnya ya.`;
  }
  return null;
}
