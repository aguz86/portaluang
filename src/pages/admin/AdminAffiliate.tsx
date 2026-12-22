import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PaymentStatusBadge } from '../../components/PaymentStatusBadge';

const parseServerAmount = (v: any): number => {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return NaN;
  const t = v.trim().replace(/^(?:rp\.?|idr)\s*/i, '').replace(/\s*rupiah$/i, '').trim();
  if (!t) return NaN;
  if (/^[+-]?\d+$/.test(t)) return Number(t);
  if (/^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ''));
  if (/^[+-]?\d+[.,]\d+$/.test(t)) return Number(t.replace(',', '.'));
  return NaN;
};
const rp = (n: any) => {
  const v = parseServerAmount(n);
  const rounded = Number.isFinite(v) ? Math.round(v) : 0;
  return (rounded < 0 ? '-Rp' : 'Rp') + Math.abs(rounded).toLocaleString('id-ID');
};
const text = (v: any, fallback = '-') => typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : fallback;
const count = (v: any) => { const n = parseServerAmount(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
const normStatus = (v: any) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
const canonicalPuCode = (v: any) => {
  if (typeof v !== 'string') return '';
  const code = v.normalize('NFKC').replace(/[\u200b-\u200d\ufeff\s-]+/g, '').toUpperCase();
  return /^PU(?:\d{4}|[1-9]\d{4,9})$/.test(code) && Number(code.slice(2)) >= 1 ? code : '';
};
const safeId = (v: any) => (typeof v === 'string' && /^[A-Za-z0-9_-]+$/.test(v) ? v
  : typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? String(v) : '');
const proofOk = (v: any) => {
  if (typeof v !== 'string') return false;
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(v);
  if (!m || m[2].length < 100 || m[2].length % 4 === 1) return false;
  return m[1] === 'png' ? m[2].startsWith('iVBORw0KGgo') : m[1] === 'jpeg' ? m[2].startsWith('/9j/') : m[2].startsWith('UklGR');
};
const rows = (v: any) => (Array.isArray(v) ? v : []).filter((r: any) => r && typeof r === 'object' && !Array.isArray(r));
const wib = (iso?: any) => {
  const raw = typeof iso === 'string' ? iso.trim() : '';
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/.exec(raw);
  if (!m) return '-';
  const probe = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (probe.getUTCFullYear() !== +m[1] || probe.getUTCMonth() !== +m[2] - 1 || probe.getUTCDate() !== +m[3]) return '-';
  if (m[4] !== undefined && (+m[4] > 23 || +m[5] > 59 || +(m[6] || 0) > 59)) return '-';
  if (m[7] && m[7] !== 'Z') { const off = /^[+-](\d{2}):?(\d{2})$/.exec(m[7]); if (!off || +off[1] > 14 || +off[2] > 59 || (+off[1] === 14 && +off[2] !== 0)) return '-'; }
  if (+m[1] > 2100) return '-';
  const d = new Date(m[4] === undefined ? raw : raw.replace(' ', 'T') + (m[7] ? '' : 'Z'));
  if (!Number.isFinite(d.getTime()) || d.getUTCFullYear() < 2020) return '-';
  return d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' WIB';
};
const btn = 'min-h-11 px-3 py-2 rounded-lg text-white disabled:opacity-50 disabled:cursor-not-allowed';

export const AdminAffiliate: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [updatedAt, setUpdatedAt] = useState('');
  const [busy, setBusy] = useState('');
  const [confirmKey, setConfirmKey] = useState('');
  const [reference, setReference] = useState<Record<string, string>>({});
  const [pricing, setPricing] = useState<any[]>([]);
  const [simPlan, setSimPlan] = useState('annual');
  const [simDownline, setSimDownline] = useState('10');
  const [simPeriods, setSimPeriods] = useState('1');
  const [search, setSearch] = useState('');
  const loading = useRef(false);
  const hasData = useRef(false);

  const headers = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${localStorage.getItem('admin_token') || ''}`,
  });

  const load = useCallback(async (silent = false) => {
    if (loading.current) return;
    loading.current = true;
    try {
      // Harga paket realtime admin/Supabase untuk simulasi komisi (sumber sama
      // dengan halaman Harga/checkout/artikel afiliasi), ikut polling 15 detik.
      fetch('/api/pricing', { cache: 'no-store' })
        .then(async (pr) => (pr.ok ? pr.json().catch(() => ({})) : {}))
        .then((pd) => {
          const list = Array.isArray(pd.plans) ? pd.plans : Array.isArray(pd.data) ? pd.data : [];
          if (list.length) setPricing(list.filter((p: any) => p?.id !== 'free_trial' && Number(p?.price) > 0));
        })
        .catch(() => { /* simulasi memakai data harga terakhir */ });
      const r = await fetch('/api/admin/affiliate', { headers: headers(), cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.success) {
        setData(d);
        hasData.current = true;
        setUpdatedAt(new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour12: false }));
        if (!silent) setMsg('');
      } else if (!silent || !hasData.current) {
        setMsg(d.error || 'Gagal memuat afiliasi. Data terakhir yang tampil mungkin belum terbaru.');
      }
    } catch {
      if (!silent || !hasData.current) setMsg('Koneksi gagal. Data terakhir yang tampil mungkin belum terbaru.');
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  // Realtime: polling 15 detik tab terlihat + refresh saat fokus/kembali terlihat.
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') load(true); };
    const timer = setInterval(tick, 15000);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [load]);

  const act = async (key: string, url: string, rawBody: any, okMsg: string) => {
    const body = rawBody && typeof rawBody.reference === 'string' ? { ...rawBody, reference: rawBody.reference.trim() } : rawBody;
    if (busy) return;
    setBusy(key);
    setConfirmKey('');
    try {
      const r = await fetch(url, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      setMsg(r.ok && d.success ? okMsg : (d.error || 'Gagal menyimpan. Coba lagi.'));
      await load(true);
    } catch {
      setMsg('Koneksi gagal, perubahan belum tersimpan. Coba lagi.');
    } finally {
      setBusy('');
    }
  };

  // Konfirmasi dua langkah di tempat, tanpa prompt/confirm bawaan browser.
  const confirmBtn = (key: string, label: string, className: string, run: () => void) =>
    confirmKey === key ? (
      <span className="flex gap-2">
        <button type="button" className={`${btn} ${className}`} disabled={Boolean(busy)} onClick={run}>Ya, {label}</button>
        <button type="button" className={`${btn} bg-slate-600`} disabled={Boolean(busy)} onClick={() => setConfirmKey('')}>Batal</button>
      </span>
    ) : (
      <button type="button" className={`${btn} ${className}`} disabled={Boolean(busy)} onClick={() => setConfirmKey(key)}>{label}</button>
    );

  if (!data) return <div className="p-6">{msg || 'Memuat manajemen afiliasi...'}</div>;
  const s = data.stats && typeof data.stats === 'object' && !Array.isArray(data.stats) ? data.stats : {};
  const allPayouts = rows(data.payouts);
  const allAffiliates = rows(data.affiliates);
  const allCommissions = rows(data.commissions);
  const payoutRank = (p: any) => { const st = normStatus(p.status); const tr = normStatus(p.transferStatus);
    return st === 'pending' ? 0 : st === 'approved' && tr !== 'transferred' ? 1 : st === 'approved' ? 3 : 2; };
  const rankOf = (r: any, ranks: Record<string, number>, fallback: number) => ranks[normStatus(r?.status)] ?? fallback;
  const totalOf = (v: any, fallback: number) => Number.isFinite(parseServerAmount(v)) && parseServerAmount(v) >= fallback ? Math.floor(parseServerAmount(v)) : fallback;
  const payoutsTotal = totalOf(data.payoutsTotal, allPayouts.length);
  const affiliatesTotal = totalOf(data.affiliatesTotal, allAffiliates.length);
  const commissionsTotal = totalOf(data.commissionsTotal, allCommissions.length);
  const q = search.trim().toLowerCase();
  const matchQ = (...fields: any[]) => !q || fields.some((f) => String(f || '').toLowerCase().includes(q));
  const payouts = [...allPayouts]
    .filter((p: any) => matchQ(p.payoutId, p.affiliateEmail, p.status, p.transferStatus))
    .sort((a: any, b: any) => payoutRank(a) - payoutRank(b)).slice(0, 50);
  const affiliates = [...allAffiliates]
    .filter((a: any) => matchQ(a.email, a.code, a.status))
    .sort((a: any, b: any) => rankOf(a, { pending: 0, suspended: 1, active: 2 }, 3) - rankOf(b, { pending: 0, suspended: 1, active: 2 }, 3)).slice(0, 50);
  const commissions = [...allCommissions]
    .filter((c: any) => matchQ(c.affiliateEmail, c.buyerEmail, c.planId, c.status))
    .sort((a: any, b: any) => rankOf(a, { flagged: 0, pending: 1 }, 2) - rankOf(b, { flagged: 0, pending: 1 }, 2)).slice(0, 50);

  return (
    <div className="p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Manajemen &amp; Monitoring Afiliasi</h1>
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 px-2.5 py-1 text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            Realtime Supabase{updatedAt ? ` · diperbarui ${updatedAt} WIB` : ''}{typeof data.version === 'string' && data.version.trim() ? ` · versi data ${data.version.trim()}` : typeof data.version === 'number' && Number.isFinite(data.version) ? ` · versi data ${data.version}` : ''} · refresh otomatis 15 detik
          </span>
          <button className={`${btn} bg-slate-700`} onClick={() => load()}>Perbarui sekarang</button>
        </span>
      </div>
      <p className="text-sm text-stone-400">Privasi user dijaga: email ditampilkan tersamar, halaman ini hanya statistik agregat dan saldo komisi afiliator untuk pencairan. Saldo dompet member per user tidak ditampilkan.</p>
      <div className="rounded-2xl border-2 border-[#2563EB] bg-blue-50 p-4 text-sm text-slate-800" role="note">
        <p className="font-bold text-[#1D4ED8]">Penting: dua saldo berbeda — sampaikan ini ke user bila ditanya</p>
        <ul className="mt-1.5 space-y-1.5 list-disc pl-5">
          <li><strong>Saldo afiliator di halaman ini adalah uang sungguhan</strong> dari komisi, bisa dicairkan afiliator (minimal Rp20.000, masa tahan 14 hari, approval admin) hanya ke akun JargonPayment terverifikasi sejak awal daftar.</li>
          <li><strong>Saldo di dashboard member portaluang.id hanya pencatatan keuangan user sendiri</strong> (dompet, anggaran, tabungan, kekayaan bersih). Uangnya tidak disimpan Portal Uang dan <strong>tidak bisa dicairkan</strong> dari Portal Uang — jangan pernah menjanjikan pencairan saldo dashboard.</li>
        </ul>
      </div>
      {msg && <div className="bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-xl p-3 text-sm" role="status">{msg}</div>}
      <input className="min-h-11 w-full rounded-lg bg-stone-950 border border-stone-700 px-3 text-sm" placeholder="Cari email tersamar, kode ajakan, ID pencairan, paket, atau status..." value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Cari data afiliasi" />
      <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {[['Total user', count(s.totalUsers)], ['Total afiliator', count(s.totalAffiliates)], ['Total referral', count(s.totalReferrals)],
          ['Total komisi', rp(s.totalCommission)], ['Pencairan pending', count(s.pendingPayouts)], ['Nominal pending', rp(s.pendingPayoutAmount)],
          ['Menunggu transfer', count(s.awaitingTransferPayouts)], ['Nominal menunggu transfer', rp(s.awaitingTransferAmount ?? 0)], ['Komisi antre retry', count(s.commissionOutboxPending)]]
          .map(([label, v]: any) => (
            <div key={label} className="bg-stone-900 border border-stone-800 rounded-2xl p-4">
              <div className="text-[13px] text-stone-400">{label}</div><div className="font-bold tabular-nums">{v}</div>
            </div>))}
      </section>

      <section className="bg-stone-900 border border-stone-800 rounded-2xl p-4 space-y-3">
        <h2 className="font-semibold">Simulasi komisi dari harga realtime</h2>
        <p className="text-sm text-stone-400">Harga mengikuti Paket Langganan admin/Supabase dan diperbarui tiap 15 detik. Simulasi saja: tidak menulis database, tidak membuat komisi atau pencairan, komisi hanya level 1 (30%).</p>
        {pricing.length === 0 ? <p className="text-sm text-stone-400">Harga paket belum terbaca. Coba Perbarui sekarang.</p> : (<>
          <div className="flex flex-wrap gap-2 text-sm">
            {pricing.map((p: any) => (
              <span key={p.id} className="rounded-full border border-stone-700 px-3 py-1.5 tabular-nums">
                {p.name || p.id}: {rp(Number(p.price))} → komisi {rp(Math.floor(Number(p.price) * 0.3))}
                {p.available === false || p.isActive === false ? ' · tidak tersedia' : ''}
                {p.remainingQuota !== null && p.remainingQuota !== undefined ? ` · sisa kuota ${p.remainingQuota}` : ''}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <label className="space-y-1"><span className="block text-[13px] text-stone-400">Paket</span>
              <select className="min-h-11 rounded-lg bg-stone-950 border border-stone-700 px-3" value={simPlan} onChange={(e) => setSimPlan(e.target.value)}>
                {pricing.map((p: any) => <option key={p.id} value={p.id}>{p.name || p.id} — {rp(Number(p.price))}</option>)}
              </select></label>
            <label className="space-y-1"><span className="block text-[13px] text-stone-400">Orang langsung (level 1)</span>
              <input className="min-h-11 w-28 rounded-lg bg-stone-950 border border-stone-700 px-3 tabular-nums" inputMode="numeric" value={simDownline} onChange={(e) => setSimDownline(e.target.value.replace(/[^\d]/g, '').slice(0, 6))} /></label>
            <label className="space-y-1"><span className="block text-[13px] text-stone-400">Kali perpanjangan</span>
              <input className="min-h-11 w-28 rounded-lg bg-stone-950 border border-stone-700 px-3 tabular-nums" inputMode="numeric" value={simPeriods} onChange={(e) => setSimPeriods(e.target.value.replace(/[^\d]/g, '').slice(0, 3))} /></label>
            {(() => {
              const plan = pricing.find((p: any) => p.id === simPlan) || pricing[0];
              const perPayment = Math.floor(Number(plan?.price || 0) * 0.3);
              const people = Math.min(100000, Math.max(0, Math.floor(Number(simDownline) || 0)));
              const periods = Math.min(120, Math.max(1, Math.floor(Number(simPeriods) || 1)));
              const planUnavailable = plan?.available === false || plan?.isActive === false || plan?.remainingQuota === 0;
              return <p className="tabular-nums font-semibold text-emerald-300">
                Komisi {rp(perPayment)} per orang × {people} orang × {periods} perpanjangan = {rp(perPayment * people * periods)}
                {planUnavailable && <span className="block text-[13px] font-semibold text-amber-300">Paket ini sedang tidak tersedia/kuota habis, angka di atas hanya simulasi bila paket dibuka lagi.</span>}
                <span className="block text-[13px] font-normal text-stone-400">Level 2 dan seterusnya Rp0. Komisi asli masuk masa tahan 14 hari setelah pembayaran terverifikasi.</span>
              </p>;
            })()}
          </div>
        </>)}
      </section>

      <section className="bg-stone-900 border border-stone-800 rounded-2xl p-4">
        <h2 className="font-semibold mb-2">Monitoring transaksi pencairan / WD ({payouts.length}{payoutsTotal > payouts.length ? ` dari ${payoutsTotal}` : ''})</h2>
        {payouts.length === 0 ? <p className="text-sm text-stone-400">{q ? 'Tidak ada pencairan yang cocok dengan pencarian.' : 'Belum ada pencairan.'}</p> :
          payouts.map((p: any, i: number) => { const pid = safeId(p.id); const pStatus = normStatus(p.status); const pTransfer = normStatus(p.transferStatus); return (
            <div key={pid || `payout-${i}`} className="border-b border-stone-800 py-2 text-sm space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-2">
                  {text(p.payoutId)} · {text(p.affiliateEmail)} · {rp(p.amount)} · diajukan {wib(p.createdAt)}
                  <PaymentStatusBadge status={pTransfer === 'transferred' ? 'approved' : pStatus} label={pTransfer === 'transferred' ? 'Sudah Ditransfer' : pTransfer === 'awaiting_transfer' ? 'Disetujui, Menunggu Transfer' : pTransfer === 'transfer_failed' ? 'Transfer Gagal' : pStatus === 'rejected' ? 'Ditolak' : pStatus === 'pending' ? 'Menunggu Persetujuan' : undefined} />
                </span>
                {pStatus === 'pending' && pid && <span className="flex flex-wrap gap-2">
                  {confirmBtn(`approve-${pid}`, 'Approve', 'bg-emerald-600',
                    () => act(`approve-${pid}`, `/api/admin/affiliate/payout/${encodeURIComponent(pid)}/decision`, { decision: 'approved' }, 'Pencairan disetujui. Transfer saldo JargonPayment lalu tandai sudah ditransfer.'))}
                  {confirmBtn(`reject-${pid}`, 'Tolak', 'bg-red-600',
                    () => act(`reject-${pid}`, `/api/admin/affiliate/payout/${encodeURIComponent(pid)}/decision`, { decision: 'rejected' }, 'Pencairan ditolak, saldo komisi kembali tersedia.'))}
                </span>}
              </div>
              {pTransfer === 'transferred' && typeof p.transferReference === 'string' && p.transferReference && <p className="text-[13px] text-stone-400">Referensi transfer: {p.transferReference} · {wib(p.transferredAt)}</p>}
              {pTransfer === 'transfer_failed' && typeof p.transferNote === 'string' && p.transferNote && <p className="text-[13px] text-amber-300">Catatan gagal: {p.transferNote} · {wib(p.transferUpdatedAt)}</p>}
              {pStatus === 'approved' && pTransfer !== 'transferred' && pid && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className="min-h-11 flex-1 min-w-52 rounded-lg bg-stone-950 border border-stone-700 px-3 text-sm"
                    placeholder="Referensi/bukti transfer saldo JargonPayment"
                    value={reference[pid] || ''}
                    onKeyDown={(e) => { if (e.key === 'Enter' && String(reference[pid] || '').trim().length >= 3) setConfirmKey(`transfer-${pid}`); }} onChange={(e) => setReference((prev) => ({ ...prev, [pid]: e.target.value }))}
                    aria-label={`Referensi transfer ${text(p.payoutId, '')}`}
                  />
                  {confirmBtn(`transfer-${pid}`, 'Tandai Sudah Ditransfer', 'bg-emerald-600', () => {
                    const ref = (reference[pid] || '').trim();
                    if (ref.length < 3) { setMsg('Isi referensi/bukti transfer dulu sebelum menandai sudah ditransfer.'); return; }
                    act(`transfer-${pid}`, `/api/admin/affiliate/payout/${encodeURIComponent(pid)}/transfer`, { decision: 'transferred', reference: ref }, 'Pencairan ditandai sudah ditransfer.');
                  })}
                  {confirmBtn(`tfail-${pid}`, 'Transfer Gagal', 'bg-amber-600',
                    () => act(`tfail-${pid}`, `/api/admin/affiliate/payout/${encodeURIComponent(pid)}/transfer`, { decision: 'transfer_failed', reference: (reference[pid] || '').trim() }, 'Ditandai transfer gagal. Saldo tetap tertahan, coba transfer lagi.'))}
                </div>
              )}
            </div>); })}
      </section>

      <section className="bg-stone-900 border border-stone-800 rounded-2xl p-4">
        <h2 className="font-semibold mb-2">Afiliator ({affiliates.length}{affiliatesTotal > affiliates.length ? ` dari ${affiliatesTotal}` : ''})</h2>
        {affiliates.length === 0 ? <p className="text-sm text-stone-400">{q ? 'Tidak ada afiliator yang cocok dengan pencarian.' : 'Belum ada afiliator.'}</p> :
          affiliates.map((a: any, i: number) => { const code = canonicalPuCode(a.code); const aStatus = normStatus(a.status); return (
            <div key={code || `affiliate-${i}`} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 py-2 text-sm">
              <span>
                {text(a.email)} · ID afiliator {text(code || a.code)} · WD JargonPayment {text(a.jargonPaymentId)} {a.payoutLocked === true ? '🔒 terkunci' : '(pending)'} · referral level 1 {count(a.referrals)} · {aStatus === 'pending' ? 'menunggu persetujuan bukti' : text(aStatus || a.status)}
                <span className="block text-[13px] text-stone-400">{wib(a.proofAt) !== '-' ? `Bukti diajukan ${wib(a.proofAt)}` : wib(a.createdAt) !== '-' ? `Daftar ${wib(a.createdAt)}` : ''}{wib(a.verifiedAt) !== '-' ? ` · verifikasi ${wib(a.verifiedAt)}` : ''}</span>
                {aStatus === 'pending' && <span className="block text-[13px] text-amber-300">Menunggu persetujuan bukti JargonPayment — pastikan screenshot menampilkan nomor J {text(a.jargonPaymentId, '')} dan email yang sama sebelum menyetujui</span>}
                {aStatus === 'pending' && !proofOk(a.proofImage) && <span className="block text-[13px] font-semibold text-red-400" role="alert">Bukti belum ada — tidak bisa disetujui</span>}
                {aStatus === 'pending' && proofOk(a.proofImage) && <img src={a.proofImage} alt={`Bukti JargonPayment ${text(code, '')}`} className="block mt-2 max-h-40 max-w-full h-auto rounded-lg border border-stone-700" />}
                <span className="block text-[13px] text-stone-400">
                  Saldo komisi: tersedia {rp(a.balance?.available)} · masa tahan {rp(a.balance?.pending)} · menunggu transfer {rp(a.balance?.awaitingTransfer)} · sudah ditransfer {rp(a.balance?.paid)}
                  {parseServerAmount(a.balance?.deficit) > 0 ? ` · defisit ${rp(a.balance.deficit)}` : ''}
                </span>
              </span>
              {aStatus === 'pending' ? <span className="flex flex-wrap gap-2">
                  {proofOk(a.proofImage) && code && confirmBtn(`approve-proof-${code}`, 'Setujui bukti', 'bg-[#2563EB] hover:bg-[#1D4ED8]',
                    () => act(`approve-proof-${code}`, `/api/admin/affiliate/${encodeURIComponent(code)}/status`, { status: 'active' }, 'Bukti disetujui, afiliator aktif. Nomor J terkunci.'))}
                  {code && confirmBtn(`reject-proof-${code}`, 'Tolak', 'bg-red-600',
                    () => act(`reject-proof-${code}`, `/api/admin/affiliate/${encodeURIComponent(code)}/status`, { status: 'rejected' }, 'Pengajuan ditolak, nomor J bebas diklaim pemilik sah.'))}
                </span>
              : aStatus === 'active' && code
                ? confirmBtn(`suspend-${code}`, 'Tangguhkan', 'bg-slate-700',
                    () => act(`suspend-${code}`, `/api/admin/affiliate/${encodeURIComponent(code)}/status`, { status: 'suspended' }, 'Afiliator ditangguhkan.'))
                : aStatus === 'rejected'
                  ? <span className="text-[13px] text-stone-500">Ditolak — wajib bukti/approval ulang, bukan reaktivasi sekali klik</span>
                  : aStatus === 'suspended' && code
                    ? confirmBtn(`activate-${code}`, 'Aktifkan', 'bg-emerald-600',
                        () => act(`activate-${code}`, `/api/admin/affiliate/${encodeURIComponent(code)}/status`, { status: 'active' }, 'Afiliator diaktifkan lagi.'))
                    : null}
            </div>); })}
      </section>

      <section className="bg-stone-900 border border-stone-800 rounded-2xl p-4">
        <h2 className="font-semibold mb-2">Monitoring transaksi komisi &amp; anti-fraud ({commissions.length}{commissionsTotal > commissions.length ? ` dari ${commissionsTotal}` : ''})</h2>
        {commissions.length === 0 ? <p className="text-sm text-stone-400">{q ? 'Tidak ada komisi yang cocok dengan pencarian.' : 'Belum ada komisi.'}</p> :
          commissions.map((c: any, i: number) => { const cid = safeId(c.id); const cStatus = normStatus(c.status); return (
            <div key={cid || `commission-${i}`} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 py-2 text-sm">
              <span>{text(c.affiliateEmail)} dari {text(c.buyerEmail)} · {text(c.planId)} · {rp(c.commission)} · {text(cStatus || c.status)} · {wib(c.createdAt)}</span>
              {['flagged', 'pending'].includes(cStatus) && cid && <span className="flex flex-wrap gap-2">
                {cStatus === 'flagged' && confirmBtn(`release-${cid}`, 'Lepaskan', 'bg-emerald-600',
                  () => act(`release-${cid}`, `/api/admin/affiliate/commission/${encodeURIComponent(cid)}/decision`, { decision: 'release' }, 'Komisi dilepaskan ke masa tahan.'))}
                {confirmBtn(`cancel-${cid}`, 'Batalkan', 'bg-red-600',
                  () => act(`cancel-${cid}`, `/api/admin/affiliate/commission/${encodeURIComponent(cid)}/decision`, { decision: 'cancel' }, 'Komisi dibatalkan.'))}
              </span>}
            </div>); })}
      </section>

      {Array.isArray(data.audit) && data.audit.length > 0 && (
        <section className="bg-stone-900 border border-stone-800 rounded-2xl p-4">
          <h2 className="font-semibold mb-2">Catatan aktivitas terakhir</h2>
          {data.audit.slice(0, 15).map((a: any, i: number) => (
            <div key={i} className="border-b border-stone-800 py-1.5 text-[13px] text-stone-400">
              {wib(a.at)} · {text(a.action)} · {text(a.actor)} · {text(a.detail)}
            </div>))}
        </section>
      )}
    </div>
  );
};
