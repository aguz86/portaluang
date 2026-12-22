import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PaymentStatusBadge } from '../../components/PaymentStatusBadge';

const rp = (n: number) => 'Rp' + Math.round(n || 0).toLocaleString('id-ID');
const wib = (iso?: string) => iso
  ? new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' WIB'
  : '-';
const btn = 'min-h-11 px-3 py-2 rounded-lg text-white disabled:opacity-50 disabled:cursor-not-allowed';

export const AdminAffiliate: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [updatedAt, setUpdatedAt] = useState('');
  const [busy, setBusy] = useState('');
  const [confirmKey, setConfirmKey] = useState('');
  const [reference, setReference] = useState<Record<string, string>>({});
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

  const act = async (key: string, url: string, body: any, okMsg: string) => {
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
        <button className={`${btn} ${className}`} disabled={Boolean(busy)} onClick={run}>Ya, {label}</button>
        <button className={`${btn} bg-slate-600`} disabled={Boolean(busy)} onClick={() => setConfirmKey('')}>Batal</button>
      </span>
    ) : (
      <button className={`${btn} ${className}`} disabled={Boolean(busy)} onClick={() => setConfirmKey(key)}>{label}</button>
    );

  if (!data) return <div className="p-6">{msg || 'Memuat manajemen afiliasi...'}</div>;
  const s = data.stats;
  const payoutRank = (p: any) =>
    p.status === 'pending' ? 0 : p.transferStatus === 'awaiting_transfer' ? 1 : p.transferStatus === 'transfer_failed' ? 2 : 3;
  const payouts = [...data.payouts].sort((a: any, b: any) => payoutRank(a) - payoutRank(b));

  return (
    <div className="p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Manajemen &amp; Monitoring Afiliasi</h1>
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 px-2.5 py-1 text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            Realtime Supabase{updatedAt ? ` · diperbarui ${updatedAt} WIB` : ''}
          </span>
          <button className={`${btn} bg-slate-700`} onClick={() => load()}>Perbarui sekarang</button>
        </span>
      </div>
      <p className="text-sm text-stone-400">Privasi user dijaga: email ditampilkan tersamar, halaman ini hanya statistik agregat dan saldo komisi afiliator untuk pencairan. Saldo dompet member per user tidak ditampilkan.</p>
      {msg && <div className="bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-xl p-3 text-sm" role="status">{msg}</div>}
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
        {payouts.length === 0 ? <p className="text-sm text-stone-400">Belum ada pencairan.</p> :
          payouts.map((p: any) => (
            <div key={p.id} className="border-b border-stone-800 py-2 text-sm space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-2">
                  {p.payoutId} · {p.affiliateEmail} · {rp(p.amount)} · diajukan {wib(p.createdAt)}
                  <PaymentStatusBadge status={p.transferStatus === 'transferred' ? 'approved' : p.status} label={p.transferStatus === 'transferred' ? 'Sudah Ditransfer' : p.transferStatus === 'awaiting_transfer' ? 'Disetujui, Menunggu Transfer' : p.transferStatus === 'transfer_failed' ? 'Transfer Gagal' : p.status === 'rejected' ? 'Ditolak' : p.status === 'pending' ? 'Menunggu Persetujuan' : undefined} />
                </span>
                {p.status === 'pending' && <span className="flex flex-wrap gap-2">
                  <button className={`${btn} bg-emerald-600`} disabled={Boolean(busy)}
                    onClick={() => act(`approve-${p.id}`, `/api/admin/affiliate/payout/${p.id}/decision`, { decision: 'approved' }, 'Pencairan disetujui. Transfer saldo JargonPayment lalu tandai sudah ditransfer.')}>Approve</button>
                  {confirmBtn(`reject-${p.id}`, 'Tolak', 'bg-red-600',
                    () => act(`reject-${p.id}`, `/api/admin/affiliate/payout/${p.id}/decision`, { decision: 'rejected' }, 'Pencairan ditolak, saldo komisi kembali tersedia.'))}
                </span>}
              </div>
              {p.transferReference && <p className="text-xs text-stone-400">Referensi transfer: {p.transferReference} · {wib(p.transferredAt)}</p>}
              {p.transferStatus === 'transfer_failed' && p.transferNote && <p className="text-xs text-amber-300">Catatan gagal: {p.transferNote} · {wib(p.transferUpdatedAt)}</p>}
              {p.status === 'approved' && p.transferStatus !== 'transferred' && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className="min-h-11 flex-1 min-w-52 rounded-lg bg-stone-950 border border-stone-700 px-3 text-sm"
                    placeholder="Referensi/bukti transfer saldo JargonPayment"
                    value={reference[p.id] || ''}
                    onChange={(e) => setReference((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    aria-label={`Referensi transfer ${p.payoutId}`}
                  />
                  <button className={`${btn} bg-emerald-600`} disabled={Boolean(busy)}
                    onClick={() => {
                      const ref = (reference[p.id] || '').trim();
                      if (ref.length < 3) { setMsg('Isi referensi/bukti transfer dulu sebelum menandai sudah ditransfer.'); return; }
                      act(`transfer-${p.id}`, `/api/admin/affiliate/payout/${p.id}/transfer`, { decision: 'transferred', reference: ref }, 'Pencairan ditandai sudah ditransfer.');
                    }}>Tandai Sudah Ditransfer</button>
                  {confirmBtn(`tfail-${p.id}`, 'Transfer Gagal', 'bg-amber-600',
                    () => act(`tfail-${p.id}`, `/api/admin/affiliate/payout/${p.id}/transfer`, { decision: 'transfer_failed', reference: (reference[p.id] || '').trim() }, 'Ditandai transfer gagal. Saldo tetap tertahan, coba transfer lagi.'))}
                </div>
              )}
            </div>))}
      </section>

      <section className="bg-stone-900 border border-stone-800 rounded-2xl p-4">
        <h2 className="font-semibold mb-2">Afiliator</h2>
        {data.affiliates.length === 0 ? <p className="text-sm text-stone-400">Belum ada afiliator.</p> :
          data.affiliates.map((a: any) => (
            <div key={a.code} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 py-2 text-sm">
              <span>
                {a.email} · kode ajakan/ID JargonPayment {a.code} {a.codeLocked ? '🔒 terkunci' : '(belum terkunci)'} · referral level 1 {a.referrals} · {a.status}
                <span className="block text-xs text-stone-400">
                  Saldo komisi: tersedia {rp(a.balance.available)} · masa tahan {rp(a.balance.pending)} · menunggu transfer {rp(a.balance.awaitingTransfer)} · sudah ditransfer {rp(a.balance.paid)}
                  {a.balance.deficit > 0 ? ` · defisit ${rp(a.balance.deficit)}` : ''}
                </span>
              </span>
              {a.status === 'active'
                ? confirmBtn(`suspend-${a.code}`, 'Tangguhkan', 'bg-slate-700',
                    () => act(`suspend-${a.code}`, `/api/admin/affiliate/${a.code}/status`, { status: 'suspended' }, 'Afiliator ditangguhkan.'))
                : <button className={`${btn} bg-emerald-600`} disabled={Boolean(busy)}
                    onClick={() => act(`activate-${a.code}`, `/api/admin/affiliate/${a.code}/status`, { status: 'active' }, 'Afiliator diaktifkan lagi.')}>Aktifkan</button>}
            </div>))}
      </section>

      <section className="bg-stone-900 border border-stone-800 rounded-2xl p-4">
        <h2 className="font-semibold mb-2">Komisi &amp; anti-fraud</h2>
        {data.commissions.length === 0 ? <p className="text-sm text-stone-400">Belum ada komisi.</p> :
          data.commissions.map((c: any) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 py-2 text-sm">
              <span>{c.affiliateEmail} dari {c.buyerEmail} · {c.planId} · {rp(c.commission)} · {c.status} · {wib(c.createdAt)}</span>
              {['flagged', 'pending'].includes(c.status) && <span className="flex flex-wrap gap-2">
                {c.status === 'flagged' && <button className={`${btn} bg-emerald-600`} disabled={Boolean(busy)}
                  onClick={() => act(`release-${c.id}`, `/api/admin/affiliate/commission/${c.id}/decision`, { decision: 'release' }, 'Komisi dilepaskan ke masa tahan.')}>Lepaskan</button>}
                {confirmBtn(`cancel-${c.id}`, 'Batalkan', 'bg-red-600',
                  () => act(`cancel-${c.id}`, `/api/admin/affiliate/commission/${c.id}/decision`, { decision: 'cancel' }, 'Komisi dibatalkan.'))}
              </span>}
            </div>))}
      </section>

      {Array.isArray(data.audit) && data.audit.length > 0 && (
        <section className="bg-stone-900 border border-stone-800 rounded-2xl p-4">
          <h2 className="font-semibold mb-2">Catatan aktivitas terakhir</h2>
          {data.audit.slice(0, 15).map((a: any, i: number) => (
            <div key={i} className="border-b border-stone-800 py-1.5 text-xs text-stone-400">
              {wib(a.at)} · {a.action} · {a.actor} · {a.detail}
            </div>))}
        </section>
      )}
    </div>
  );
};
