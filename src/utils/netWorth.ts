import type { Account, Investment } from '../types';

// Angka rusak (NaN/Infinity/string dari data lama) tidak boleh membuat
// seluruh kekayaan bersih tampil NaN; baris tidak sah dihitung 0.
const finite = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

export function computeNetWorth(accounts: Account[], investments: Investment[] = [], marketPrices: Record<string,{price:number;loading:boolean}> = {}) {
  const safeAccounts = Array.isArray(accounts) ? accounts : [];
  const safeInvestments = Array.isArray(investments) ? investments : [];
  const prices = marketPrices && typeof marketPrices === 'object' ? marketPrices : {};
  const investmentValue = safeInvestments.reduce((sum, inv) => {
    if (!inv || typeof inv !== 'object') return sum;
    const ticker = typeof inv.ticker === 'string' ? inv.ticker.trim() : '';
    const market = ticker ? finite(prices[ticker]?.price ?? prices[ticker.toUpperCase()]?.price) : 0;
    const price = market > 0 ? market : Math.max(0, finite(inv.averageBuyPrice));
    const quantity = Math.max(0, finite(inv.quantity));
    return sum + quantity * price * (inv.category === 'saham' ? 100 : 1);
  }, 0);
  const totalAssets = safeAccounts.filter(a=>a?.category==='asset').reduce((s,a)=>s+finite(a.balance),0) + investmentValue;
  const totalLiabilities = safeAccounts.filter(a=>a?.category==='liability').reduce((s,a)=>s+finite(a.balance),0);
  return { investmentValue, totalAssets, totalLiabilities, netWorth: totalAssets - totalLiabilities };
}
