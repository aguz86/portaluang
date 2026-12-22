import type { Account, Investment } from '../types';

// Angka rusak (NaN/Infinity/boolean/array/hex/notasi ilmiah dari data lama)
// tidak boleh membuat seluruh kekayaan bersih tampil NaN atau nominal palsu;
// baris tidak sah dihitung 0. String nominal sah ("49.000", "Rp 349.000,00",
// "49,000", fullwidth) terbaca benar, bukan 49/NaN.
const foldDigits = (s: string): string =>
  s.replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (ch) => {
    const code = ch.codePointAt(0) || 48;
    const zero = code >= 0x0e50 ? 0x0e50 : code >= 0x09e6 ? 0x09e6 : code >= 0x0966 ? 0x0966 : code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - zero);
  });

const SUFFIX_MULTIPLIER: Record<string, number> = {
  rb: 1e3, ribu: 1e3, k: 1e3, jt: 1e6, juta: 1e6, miliar: 1e9, milyar: 1e9,
};

const finite = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  let s = foldDigits(value.normalize('NFKC'))
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, '').trim();
  s = s.replace(/^(?:rp\.?|idr)\s*/i, '').replace(/\s*rupiah\.?$/i, '').trim();
  if (!s) return 0;
  // Kurung akuntansi impor "(50.000)" adalah minus; sebelumnya terbaca 0.
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  // Singkatan nominal ("50rb", "1,5jt") data lama/impor dulu terbaca 0.
  const suffixed = s.match(/^([+-]?\d+(?:[.,]\d{1,3})?)\s*(rb|ribu|k|jt|juta|miliar|milyar)$/i);
  if (suffixed) {
    const n = Number(suffixed[1].replace(',', '.')) * SUFFIX_MULTIPLIER[suffixed[2].toLowerCase()];
    return Number.isFinite(n) ? (negative ? -Math.abs(n) : n) : 0;
  }
  // Grup ribuan spasi ("49 000") bentuk ekspor spreadsheet ikut terbaca.
  if (/^[+-]?\d{1,3}(?:[., ]\d{3})+(?:[.,]\d{1,2})?$/.test(s)) {
    const n = Number(s.replace(/[.,]\d{1,2}$/, '').replace(/[., ]/g, ''));
    return Number.isFinite(n) ? (negative ? -Math.abs(n) : n) : 0;
  }
  if (/^[+-]?\d+(?:[.,]\d+)?$/.test(s)) {
    const n = Number(s.replace(',', '.'));
    return Number.isFinite(n) ? (negative ? -Math.abs(n) : n) : 0;
  }
  return 0;
};

const normText = (value: unknown): string =>
  typeof value === 'string'
    ? value.normalize('NFKC').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, '').trim().toLowerCase().replace(/[\s-]+/g, '_')
    : '';

// Alias kategori data lama/impor: sebelumnya hanya 'asset'/'liability'/
// 'saham' persis yang dihitung, sisanya hilang diam-diam dari total.
const ACCOUNT_CATEGORY: Record<string, 'asset' | 'liability'> = {
  asset: 'asset', assets: 'asset', aset: 'asset', harta: 'asset',
  liability: 'liability', liabilities: 'liability', liabilitas: 'liability',
  utang: 'liability', hutang: 'liability', kewajiban: 'liability',
};
const SHARE_CATEGORIES = new Set(['saham', 'stock', 'stocks', 'equity', 'ekuitas']);

// Ticker impor sering ber-sufiks bursa ("BBCA.JK") sedangkan kunci harga
// pasar polos ("BBCA"); samakan keduanya agar harga pasar ketemu.
const normTicker = (value: unknown): string =>
  typeof value === 'string'
    ? value.normalize('NFKC').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\s]/g, '').trim().toUpperCase().replace(/\.(JK|IDX|JKSE)$/, '')
    : '';

export function computeNetWorth(accounts: Account[], investments: Investment[] = [], marketPrices: Record<string,{price:number;loading:boolean}> = {}) {
  const safeAccounts = Array.isArray(accounts) ? accounts : [];
  const safeInvestments = Array.isArray(investments) ? investments : [];
  const prices = marketPrices && typeof marketPrices === 'object' && !Array.isArray(marketPrices) ? marketPrices : {};
  const priceByTicker = new Map<string, number>();
  for (const [key, entry] of Object.entries(prices)) {
    const ticker = normTicker(key);
    if (!ticker) continue;
    // Entri harga bisa angka/string langsung dari cache lama, bukan
    // selalu objek {price}; kunci duplikat beda kapital: yang sah
    // pertama menang, entri rusak tidak menutupi harga sah berikutnya.
    const raw = entry && typeof entry === 'object' ? (entry as { price?: unknown }).price : entry;
    const price = finite(raw);
    if (price > 0 && !priceByTicker.has(ticker)) priceByTicker.set(ticker, price);
  }
  const investmentValue = safeInvestments.reduce((sum, inv) => {
    if (!inv || typeof inv !== 'object') return sum;
    const ticker = normTicker(inv.ticker);
    const market = ticker ? priceByTicker.get(ticker) || 0 : 0;
    const price = market > 0 ? market : Math.max(0, finite(inv.averageBuyPrice));
    const quantity = Math.max(0, finite(inv.quantity));
    const value = quantity * price * (SHARE_CATEGORIES.has(normText(inv.category)) ? 100 : 1);
    return Number.isFinite(value) && Number.isFinite(sum + value) ? sum + value : sum;
  }, 0);
  const sumCategory = (category: 'asset' | 'liability') =>
    safeAccounts
      .filter((a) => a && typeof a === 'object' && ACCOUNT_CATEGORY[normText(a.category)] === category)
      .reduce((s, a) => {
        const next = s + finite(a.balance);
        return Number.isFinite(next) ? next : s;
      }, 0);
  const assetSum = sumCategory('asset');
  // Penjumlahan dua total besar dulu bisa Infinity lalu netWorth ikut
  // Infinity/NaN; tahan di total aset yang masih finite.
  const totalAssets = Number.isFinite(assetSum + investmentValue) ? assetSum + investmentValue : assetSum;
  const totalLiabilities = sumCategory('liability');
  const netWorth = Number.isFinite(totalAssets - totalLiabilities) ? totalAssets - totalLiabilities : totalAssets;
  return { investmentValue, totalAssets, totalLiabilities, netWorth };
}
