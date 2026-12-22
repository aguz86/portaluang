// Smoke pricing Portal Uang: node scripts/smoke-pricing.mjs [baseUrl]
// Gagal (exit 1) bila /api/pricing 404 / harga tidak satu sumber.
const base = (process.argv[2] || 'https://portaluang.id').replace(/\/$/, '');
const get = async (p) => { const r = await fetch(base + p, { headers: { accept: 'application/json' } }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = null; } return { status: r.status, j, t }; };
let fail = 0;
const check = (name, ok, extra='') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${extra}`); if (!ok) fail++; };
const health = await get('/api/health');
check('health', health.status === 200 && health.j?.status === 'ok', `HTTP ${health.status}`);
const pricing = await get('/api/pricing');
check('/api/pricing ada', pricing.status === 200, `HTTP ${pricing.status} ${pricing.j?.error || ''}`);
const plans = pricing.j?.data || pricing.j?.plans || [];
check('plans >=4', Array.isArray(plans) && plans.length >= 4, `n=${plans.length}`);
for (const [id, price] of [['free_trial',0],['monthly',49000],['semi_annual',199000],['annual',349000]]) {
  const p = plans.find(x => x.id === id || (id === 'semi_annual' && x.id === 'semiannual'));
  check(`harga ${id}`, Boolean(p) && p.price === price, p ? `=${p.price}` : 'paket tidak ditemukan');
}
const subs = await get('/api/subscriptions');
check('/api/subscriptions', subs.status === 200, `HTTP ${subs.status}`);
process.exit(fail ? 1 : 0);
