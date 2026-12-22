import React, { useState } from 'react';
import { Star, Check, X, Loader2 } from 'lucide-react';
import { RatingDistribution, RatingDistributionData } from '../../components/RatingDistribution';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';

type Review = { id: string; name: string; rating: number; text: string; status: string; createdAt: string };
const token = () => localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || '';

export const AdminReviews: React.FC = () => {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [distribution, setDistribution] = useState<RatingDistributionData>({});
  const [approvedCount, setApprovedCount] = useState(0);
  const [average, setAverage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');
  const load = async () => {
    setLoading(true); setError('');
    try {
      const res = await fetch('/api/admin/reviews', { headers: { Authorization: `Bearer ${token()}` } });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Gagal memuat review');
      setReviews(data.reviews || []);
      setDistribution(data.distribution || {});
      setApprovedCount(Number(data.approvedCount || 0));
      setAverage(Number(data.average || 0));
    } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  };
  const realtime = useAdminRealtime(load);
  const moderate = async (id: string, status: string) => {
    if (busyId) return;
    setBusyId(id); setError(''); setNotice('');
    try {
      const res = await fetch(`/api/admin/reviews/${id}/moderate`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` }, body: JSON.stringify({ status }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || 'Gagal memoderasi ulasan. Coba lagi.');
      setNotice(status === 'approved' ? 'Ulasan disetujui dan tampil di halaman depan.' : 'Ulasan ditolak.');
      await load();
    } catch (e: any) { setError(e.message || 'Gagal memoderasi ulasan. Coba lagi.'); }
    finally { setBusyId(''); }
  };
  const statusLabel = (st: string) => st === 'approved' ? 'Disetujui' : st === 'rejected' ? 'Ditolak' : 'Menunggu';
  const fmtDate = (v: string) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }); };
  return (
    <div className="space-y-4">
      <AdminRealtimeBadge lastUpdated={realtime.lastUpdated} refreshing={realtime.refreshing} onRefresh={realtime.refreshNow} intervalSeconds={realtime.intervalSeconds} />
      <div><h1 className="text-xl sm:text-2xl font-extrabold text-white">Ulasan Pengguna</h1>
      <p className="text-sm text-stone-400">Ulasan asli dari pengguna terdaftar. Hanya yang disetujui tampil langsung di halaman depan.</p></div>
      {error && <div role="alert" className="p-3 rounded-xl bg-rose-500/10 text-rose-300 text-sm flex flex-wrap items-center gap-3"><span>{error}</span><button onClick={load} className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold">Coba Lagi</button></div>}
      {notice && <div role="status" className="p-3 rounded-xl bg-[#2563EB]/15 text-blue-200 text-sm">{notice}</div>}
      {!loading && <RatingDistribution distribution={distribution} count={approvedCount} average={average} dark />}
      {loading ? <div role="status" aria-busy="true" aria-label="Memuat ulasan"><Loader2 className="w-6 h-6 animate-spin text-stone-400" /></div> : reviews.length === 0 ? (
        <div className="p-6 rounded-2xl border border-stone-800 text-stone-400 text-sm">Belum ada ulasan masuk.</div>
      ) : reviews.map((r) => (
        <div key={r.id} className="p-4 rounded-2xl border border-stone-800 bg-stone-900/60 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-white text-sm">{r.name}</div>
            <span className="text-[11px] font-bold uppercase px-2 py-1 rounded-full bg-stone-800 text-stone-300">{statusLabel(r.status)}</span>
          </div>
          <div className="flex gap-0.5 text-amber-400" role="img" aria-label={`Rating ${r.rating} dari 5`}>{[...Array(5)].map((_, i) => <Star key={i} className={`w-4 h-4 ${i < r.rating ? 'fill-amber-400' : 'opacity-30'}`} />)}</div>
          <p className="text-sm text-stone-300 leading-relaxed break-words">{r.text}</p>
          <div className="text-[11px] text-stone-500">{fmtDate(r.createdAt)} WIB</div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button disabled={!!busyId} aria-busy={busyId === r.id} aria-label={`Setujui ulasan ${r.name}`} onClick={() => moderate(r.id, 'approved')} className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-1.5"><Check className="w-4 h-4" /> Setujui</button>
            <button disabled={!!busyId} aria-label={`Tolak ulasan ${r.name}`} onClick={() => moderate(r.id, 'rejected')} className="min-h-[44px] px-4 rounded-xl bg-stone-800 text-stone-200 disabled:opacity-50 text-sm font-bold inline-flex items-center gap-1.5"><X className="w-4 h-4" /> Tolak</button>
          </div>
        </div>
      ))}
    </div>
  );
};
