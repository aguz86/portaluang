import React, { useEffect, useState } from 'react';
import { PaymentStatusBadge } from '../../components/PaymentStatusBadge';

const rp = (n: number) => 'Rp' + Math.round(n || 0).toLocaleString('id-ID');

export const AdminAffiliate: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const token = localStorage.getItem('admin_token');
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const load = async () => {
    const r = await fetch('/api/admin/affiliate', { headers });
    const d = await r.json();
    if (d.success) setData(d); else setMsg(d.error || 'Gagal memuat afiliasi.');
  };
  useEffect(() => { load(); }, []);
  // Realtime: pencairan/komisi baru tampil tanpa muat ulang manual.
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') load(); };
    const timer = setInterval(tick, 15000);
    window.addEventListener('focus', tick);
    return () => { clearInterval(timer); window.removeEventListener('focus', tick); };
  }, []);
  const act = async (url: string, body: any) => {
    const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    const d = await r.json();
    setMsg(d.success ? 'Berhasil disimpan.' : d.error);
    if (d.success) load();
  };
  if (!data) return <div className="p-6">{msg || 'Memuat manajemen afiliasi...'}</div>;
  const s = data.stats;
  return (
    <div className="p-4 sm:p-6 space-y-4">
      <h1 className="text-2xl font-bold">Manajemen & Monitoring Afiliasi</h1>
      <p className="text-sm text-stone-400">Privasi user dijaga: halaman ini hanya statistik agregat dan saldo komisi afiliator untuk pencairan. Saldo dompet member per user tidak ditampilkan.</p>
      {msg && <div className="bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-xl p-3 text-sm">{msg}</div>}
      <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {[['Total user', s.totalUsers], ['Total afiliator', s.totalAffiliates], ['Total referral', s.totalReferrals],
          ['Total komisi', rp(s.totalCommission)], ['Pencairan pending', s.pendingPayouts], ['Nominal pending', rp(s.pendingPayoutAmount)],
          ['Menunggu transfer', s.awaitingTransferPayouts ?? 0], ['Nominal menunggu transfer', rp(s.awaitingTransferAmount ?? 0)], ['Komisi antre retry', s.commissionOutboxPending ?? 0]]
          .map(([label, v]: any) => (
            <div key={label} className="bg-stone-900 border border-stone-800 rounded-2xl p-4">
              <div className="text-xs text-stone-400">{label}</div><div className="font-bold tabular-nums">{v}</div>
            </div>))}
      </section>

      <section className="bg-stone-900 border border-stone-800 rounded-2xl p-4">
        <h2 className="font-semibold mb-2">Approval pencairan</h2>
        {data.payouts.length === 0 ? <p className="text-sm text-stone-400">Belum ada pencairan.</p> :
          data.payouts.map((p: any) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 py-2 text-sm">
              <span className="flex flex-wrap items-center gap-2">{p.payoutId} · {p.affiliateEmail} · {rp(p.amount)} <PaymentStatusBadge status={p.transferStatus === 'transferred' ? 'approved' : p.status} label={p.transferStatus === 'transferred' ? 'Sudah Ditransfer' : p.transferStatus === 'awaiting_transfer' ? 'Disetujui, Menunggu Transfer' : p.transferStatus === 'transfer_failed' ? 'Transfer Gagal' : p.status === 'rejected' ? 'Ditolak' : p.status === 'pending' ? 'Menunggu Persetujuan' : undefined} /></span>
              {p.status === 'pending' && <span className="flex gap-2">
                <button className="px-3 py-2 rounded-lg bg-emerald-600 text-white" onClick={() => act(`/api/admin/affiliate/payout/${p.id}/decision`, { decision: 'approved' })}>Approve</button>
                <button className="px-3 py-2 rounded-lg bg-red-600 text-white" onClick={() => act(`/api/admin/affiliate/payout/${p.id}/decision`, { decision: 'rejected' })}>Tolak</button>
              </span>}
              {p.status === 'approved' && p.transferStatus !== 'transferred' && <span className="flex gap-2">
                <button className="px-3 py-2 rounded-lg bg-emerald-600 text-white" onClick={() => { const reference = window.prompt('Referensi/bukti transfer saldo JargonPayment:'); if (reference && reference.trim().length >= 3) act(`/api/admin/affiliate/payout/${p.id}/transfer`, { decision: 'transferred', reference: reference.trim() }); else if (reference !== null) setMsg('Referensi transfer wajib diisi.'); }}>Tandai Sudah Ditransfer</button>
                <button className="px-3 py-2 rounded-lg bg-amber-600 text-white" onClick={() => act(`/api/admin/affiliate/payout/${p.id}/transfer`, { decision: 'transfer_failed' })}>Transfer Gagal</button>
              </span>}
            </div>))}
      </section>

      <section className="bg-stone-900 border border-stone-800 rounded-2xl p-4">
        <h2 className="font-semibold mb-2">Afiliator</h2>
        {data.affiliates.map((a: any) => (
          <div key={a.code} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 py-2 text-sm">
            <span>{a.email} · kode referral/ID JargonPayment {a.code} {a.codeLocked ? '🔒 terkunci' : '(belum terkunci)'} · referral level 1 {a.referrals} · komisi tersedia {rp(a.balance.available)} · {a.status}</span>
            <button className="px-3 py-2 rounded-lg bg-slate-900 text-white"
              onClick={() => act(`/api/admin/affiliate/${a.code}/status`, { status: a.status === 'active' ? 'suspended' : 'active' })}>
              {a.status === 'active' ? 'Tangguhkan' : 'Aktifkan'}</button>
          </div>))}
      </section>

      <section className="bg-stone-900 border border-stone-800 rounded-2xl p-4">
        <h2 className="font-semibold mb-2">Komisi & anti-fraud</h2>
        {data.commissions.map((c: any) => (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 py-2 text-sm">
            <span>{c.affiliateEmail} dari {c.buyerEmail} · {c.planId} · {rp(c.commission)} · {c.status}</span>
            {['flagged', 'pending'].includes(c.status) && <span className="flex gap-2">
              {c.status === 'flagged' && <button className="px-3 py-2 rounded-lg bg-emerald-600 text-white" onClick={() => act(`/api/admin/affiliate/commission/${c.id}/decision`, { decision: 'release' })}>Lepaskan</button>}
              <button className="px-3 py-2 rounded-lg bg-red-600 text-white" onClick={() => act(`/api/admin/affiliate/commission/${c.id}/decision`, { decision: 'cancel' })}>Batalkan</button>
            </span>}
          </div>))}
      </section>
    </div>
  );
};
