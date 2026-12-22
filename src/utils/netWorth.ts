import type { Account, Investment } from '../types';
export function computeNetWorth(accounts: Account[], investments: Investment[] = [], marketPrices: Record<string,{price:number;loading:boolean}> = {}) {
  const investmentValue = investments.reduce((sum, inv) => {
    const price = inv.ticker && marketPrices[inv.ticker]?.price ? marketPrices[inv.ticker].price : inv.averageBuyPrice;
    return sum + inv.quantity * price * (inv.category === 'saham' ? 100 : 1);
  }, 0);
  const totalAssets = accounts.filter(a=>a.category==='asset').reduce((s,a)=>s+a.balance,0) + investmentValue;
  const totalLiabilities = accounts.filter(a=>a.category==='liability').reduce((s,a)=>s+a.balance,0);
  return { investmentValue, totalAssets, totalLiabilities, netWorth: totalAssets - totalLiabilities };
}
