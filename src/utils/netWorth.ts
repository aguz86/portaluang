import type { Account, Investment } from '../types';

// Angka rusak (NaN/Infinity/boolean/array/hex/notasi ilmiah dari data lama)
// tidak boleh membuat seluruh kekayaan bersih tampil NaN atau nominal palsu;
// baris tidak sah dihitung 0. String nominal sah ("49.000", "Rp 349.000,00",
// "49,000", fullwidth) terbaca benar, bukan 49/NaN.
const finite = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  let s = value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  s = s.replace(/^(?:rp\.?|idr)\s*/i, '').replace(/\s*rupiah\.?$/i, '').trim();
  if (!s) return 0;
  if (/^[+-]?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?$/.test(s)) {
    const n = Number(s.replace(/[.,]\d{1,2}$/, '').replace(/[.,]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }
  if (/^[+-]?\d+(?:[.,]\d+)?$/.test(s)) {
    const n = Number(s.replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
};

const normCategory = (value: unknown): string =>
  typeof value === 'string' ? value.normalize('NFKC').trim().toLowerCase() : '';

export function computeNetWorth(accounts: Account[], investments: Investment[] = [], marketPrices: Record<string,{price:number;loading:boolean}> = {}) {
  const safeAccounts = Array.isArray(accounts) ? accounts : [];
  const safeInvestments = Array.isArray(investments) ? investments : [];
  const prices = marketPrices && typeof marketPrices === 'object' && !Array.isArray(marketPrices) ? marketPrices : {};
  const priceByTicker = new Map<string, unknown>();
  for (const [key, entry] of Object.entries(prices)) {
    const upper = key.normalize('NFKC').trim().toUpperCase();
    if (upper && !priceByTicker.has(upper)) priceByTicker.set(upper, entry?.price);
  }
  const investmentValue = safeInvestments.reduce((sum, inv) => {
    if (!inv || typeof inv !== 'object') return sum;
    const ticker = typeof inv.ticker === 'string' ? inv.ticker.normalize('NFKC').trim().toUpperCase() : '';
    const market = ticker ? finite(priceByTicker.get(ticker)) : 0;
    const price = market > 0 ? market : Math.max(0, finite(inv.averageBuyPrice));
    const quantity = Math.max(0, finite(inv.quantity));
    const value = quantity * price * (normCategory(inv.category) === 'saham' ? 100 : 1);
    return Number.isFinite(value) && Number.isFinite(sum + value) ? sum + value : sum;
  }, 0);
  const sumCategory = (category: string) =>
    safeAccounts
      .filter((a) => a && typeof a === 'object' && normCategory(a.category) === category)
      .reduce((s, a) => {
        const next = s + finite(a.balance);
        return Number.isFinite(next) ? next : s;
      }, 0);
  const totalAssets = sumCategory('asset') + investmentValue;
  const totalLiabilities = sumCategory('liability');
  return { investmentValue, totalAssets, totalLiabilities, netWorth: totalAssets - totalLiabilities };
}
