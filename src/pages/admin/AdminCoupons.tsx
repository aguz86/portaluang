import React, { useState, useEffect } from 'react';
import { adminConfirm, adminToast } from '../../components/admin/AdminFeedback';
import { Ticket, Plus, Edit2, Trash2, Save, X, Loader2, Check } from 'lucide-react';

interface Coupon {
  id: string;
  code: string;
  discountType: 'percentage' | 'fixed' | 'duration';
  discountValue: number;
  validUntil: string;
  maxUses: number;
  maxUsesPerEmail?: number;
  usedCount: number;
  reservedCount?: number;
  remaining?: number | null;
  available?: boolean;
  planIds?: string[];
  isActive: boolean;
}

export const AdminCoupons: React.FC = () => {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState<Coupon | null>(null);
  const [summary, setSummary] = useState<any>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  useEffect(() => {
    fetchCoupons();
    const id = window.setInterval(() => { if (!document.hidden) fetchCoupons(); }, 10000);
    const onFocus = () => { if (!document.hidden) fetchCoupons(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => { window.clearInterval(id); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
  }, []);

  const fetchCoupons = async () => {
    try {
      const res = await fetch('/api/admin/coupons', { cache: 'no-store',
        headers: { 'Authorization': `Bearer ${localStorage.getItem('adminToken') || localStorage.getItem('admin_token')}` }
      });
      const data = await res.json();
      if (data.success && data.data) {
        setCoupons(data.data);
        setSummary(data.summary || null);
        setUpdatedAt(data.updatedAt || new Date().toISOString());
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const token = () => localStorage.getItem('adminToken') || localStorage.getItem('admin_token');
  // Simpan kupon wajib terbukti (target60 v5): cek res.ok + success,
  // gagal jaringan/401/500 -> toast jelas dan form edit tidak tertutup
  // (UI tidak optimistis, jadi tidak ada kupon palsu yang tampil aktif).
  const saveItem = async (coupon: Coupon) => {
    try {
      const res = await fetch('/api/admin/coupons/item', {
        method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token()}` },
        body: JSON.stringify({ coupon }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) { adminToast(data.error || `Gagal menyimpan ke server (HTTP ${res.status}). Perubahan dibatalkan, cek sesi admin lalu coba lagi.`, 'error'); return false; }
      await fetchCoupons();
      return true;
    } catch {
      adminToast('Gagal menghubungi server. Kupon belum tersimpan, cek koneksi/sesi admin lalu coba lagi.', 'error');
      return false;
    }
  };

  const handleAdd = () => {
    setEditForm({
      id: Date.now().toString(),
      code: '',
      discountType: 'percentage',
      discountValue: 10,
      validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      maxUses: 100,
      maxUsesPerEmail: 0,
      planIds: [],
      usedCount: 0,
      isActive: true
    });
    setIsEditing(true);
  };

  const handleEdit = (coupon: Coupon) => {
    setEditForm({ ...coupon });
    setIsEditing(true);
  };

  const handleDelete = async (id: string) => {
    if (!(await adminConfirm('Hapus kupon ini?', { title: 'Hapus kupon', confirmLabel: 'Hapus kupon' }))) return;
    try {
      const res = await fetch(`/api/admin/coupons/${encodeURIComponent(id)}`, {
        method: 'DELETE', headers: { 'Authorization': `Bearer ${token()}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) adminToast(data.error || `Gagal menghapus kupon (HTTP ${res.status}).`, 'error');
    } catch {
      adminToast('Gagal menghubungi server. Kupon belum terhapus, coba lagi.', 'error');
    }
    await fetchCoupons();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editForm) return;
    
    // Normalize code to uppercase without spaces
    const normalizedForm = { ...editForm, code: editForm.code.toUpperCase().replace(/\s+/g, '') };

    if (await saveItem(normalizedForm)) {
      setIsEditing(false);
      setEditForm(null);
      adminToast('Kupon tersimpan di Supabase dan langsung berlaku realtime.', 'success');
    }
  };

  const toggleStatus = async (id: string) => {
    const coupon = coupons.find(c => c.id === id);
    if (coupon) await saveItem({ ...coupon, isActive: !coupon.isActive });
  };

  if (loading) {
    return <div className="flex justify-center p-12"><Loader2 className="w-8 h-8 animate-spin text-stone-500" /></div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-100">Manajemen Kupon</h1>
          <p className="text-sm text-stone-400 mt-1">Buat dan kelola kode promo atau kupon diskon.</p>
          <p className="text-xs text-stone-500 mt-1" aria-live="polite">
            Realtime Supabase{updatedAt ? ` · terakhir diperbarui ${new Date(updatedAt).toLocaleTimeString('id-ID')}` : ''}
            {summary ? ` · ${summary.activeCouponCount} kupon aktif · terpakai ${summary.couponUsedCount} · reservasi ${summary.couponReservedCount}${summary.couponRemainingCount === null ? ' · sisa stok tanpa batas' : ` · sisa stok ${summary.couponRemainingCount}`}` : ''}
          </p>
        </div>
        {!isEditing && (
          <button onClick={handleAdd} className="min-h-[44px] px-4 py-2 bg-rose-500 hover:bg-rose-400 text-stone-950 font-bold rounded-xl flex items-center justify-center gap-2 transition-colors">
            <Plus className="w-4 h-4" /> Kupon Baru
          </button>
        )}
      </div>

      {isEditing && editForm ? (
        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-xl font-bold text-stone-100">
              {coupons.find(c => c.id === editForm.id) ? 'Edit Kupon' : 'Buat Kupon Baru'}
            </h2>
            <button type="button" aria-label="Tutup editor kupon" onClick={() => setIsEditing(false)} className="flex min-h-[44px] min-w-[44px] items-center justify-center text-stone-400 hover:text-stone-100"><X className="w-5 h-5"/></button>
          </div>
          
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">Kode Kupon</label>
                <input 
                  type="text" 
                  value={editForm.code}
                  onChange={e => setEditForm({...editForm, code: e.target.value.toUpperCase()})}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200 focus:outline-none focus:border-rose-500 uppercase"
                  placeholder="Contoh: PROMO50"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">Tipe Kupon</label>
                <select 
                  value={editForm.discountType}
                  onChange={e => setEditForm({...editForm, discountType: e.target.value as any})}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200 focus:outline-none focus:border-rose-500"
                >
                  <option value="percentage">Diskon Persentase (%)</option>
                  <option value="fixed">Diskon Nominal (Rp)</option>
                  <option value="duration">Gratis Durasi (Hari)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">
                  {editForm.discountType === 'percentage' ? 'Persentase Diskon (%)' : 
                   editForm.discountType === 'fixed' ? 'Nominal Potongan (Rp)' : 'Durasi Gratis (Hari)'}
                </label>
                <input 
                  type="number" 
                  value={editForm.discountValue}
                  onChange={e => setEditForm({...editForm, discountValue: Number(e.target.value)})}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200 focus:outline-none focus:border-rose-500"
                  min="1"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">Stok / Kuota Kupon (0 = tanpa batas)</label>
                <input 
                  type="number" 
                  value={editForm.maxUses}
                  onChange={e => setEditForm({...editForm, maxUses: Number(e.target.value)})}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200 focus:outline-none focus:border-rose-500"
                  min="0"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">Maksimal per Email (0 = tanpa batas)</label>
                <input type="number" min="0" value={editForm.maxUsesPerEmail || 0} onChange={e => setEditForm({...editForm, maxUsesPerEmail: Number(e.target.value)})} className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200 focus:outline-none focus:border-rose-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">Berlaku untuk Paket (kosong = semua)</label>
                <input type="text" value={(editForm.planIds || []).join(", ")} onChange={e => setEditForm({...editForm, planIds: e.target.value.split(",").map(x => x.trim()).filter(Boolean)})} placeholder="monthly, annual" className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200 focus:outline-none focus:border-rose-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">Durasi Berlaku Sampai</label>
                <input 
                  type="date" 
                  value={editForm.validUntil.split('T')[0]}
                  onChange={e => setEditForm({...editForm, validUntil: e.target.value})}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200 focus:outline-none focus:border-rose-500"
                  required
                />
              </div>
              <div className="flex items-center gap-3 md:mt-8">
                <label className="relative inline-flex items-center cursor-pointer">
                  <input 
                    type="checkbox" 
                    className="sr-only peer" 
                    checked={editForm.isActive}
                    onChange={(e) => setEditForm({...editForm, isActive: e.target.checked})}
                  />
                  <div className="w-11 h-6 bg-stone-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
                  <span className="ml-3 text-sm font-medium text-stone-300">Status Aktif</span>
                </label>
              </div>
            </div>

            <div className="pt-4 flex justify-end gap-3 border-t border-stone-800 mt-6">
              <button type="button" onClick={() => setIsEditing(false)} className="min-h-[44px] px-6 py-2.5 rounded-xl border border-stone-700 text-stone-300 text-sm font-medium hover:bg-stone-800 transition-colors">
                Batal
              </button>
              <button type="submit" className="min-h-[44px] px-6 py-2.5 bg-rose-500 hover:bg-rose-400 text-stone-950 font-bold rounded-xl flex items-center gap-2 transition-colors">
                <Save className="w-4 h-4"/> Simpan Kupon
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {coupons.map((coupon) => (
            <div key={coupon.id} className="bg-stone-900 border border-stone-800 rounded-2xl p-6 relative group overflow-hidden">
               <div className="absolute top-0 right-0 z-10 flex gap-1 p-2 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100">
                 <button type="button" aria-label={`Ubah kupon ${coupon.code}`} onClick={() => handleEdit(coupon)} className="flex min-h-[44px] min-w-[44px] items-center justify-center bg-stone-800 hover:bg-stone-700 text-rose-400 rounded-xl"><Edit2 className="w-5 h-5" /></button>
                 <button type="button" aria-label={`Hapus kupon ${coupon.code}`} onClick={() => handleDelete(coupon.id)} className="flex min-h-[44px] min-w-[44px] items-center justify-center bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-xl"><Trash2 className="w-5 h-5" /></button>
               </div>
               
               <div className="flex items-center gap-3 mb-4">
                 <div className="w-12 h-12 rounded-xl bg-stone-800 flex items-center justify-center text-rose-500">
                   <Ticket className="w-6 h-6" />
                 </div>
                 <div>
                   <h3 className="text-xl font-black text-stone-100 tracking-wider">{coupon.code}</h3>
                   <div className="flex items-center gap-2 mt-1">
                     <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${coupon.isActive ? 'bg-emerald-500/20 text-emerald-400' : 'bg-stone-800 text-stone-400'}`}>
                       {coupon.isActive ? 'AKTIF' : 'TIDAK AKTIF'}
                     </span>
                   </div>
                 </div>
               </div>
               
               <div className="space-y-2 mt-4">
                 <div className="flex justify-between text-sm">
                   <span className="text-stone-500">Nilai Promo</span>
                   <span className="font-bold text-stone-200">
                     {coupon.discountType === 'percentage' && `${coupon.discountValue}%`}
                     {coupon.discountType === 'fixed' && `Rp ${coupon.discountValue.toLocaleString('id-ID')}`}
                     {coupon.discountType === 'duration' && `+${coupon.discountValue} Hari`}
                   </span>
                 </div>
                 <div className="flex justify-between text-sm">
                   <span className="text-stone-500">Masa Berlaku</span>
                   <span className="font-medium text-amber-400">
                     {new Date(coupon.validUntil).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                   </span>
                 </div>
                 <div className="flex justify-between text-sm">
                   <span className="text-stone-500">Stok kupon</span>
                   <span className="font-medium text-stone-300">
                     Terpakai {coupon.usedCount} · Reservasi {coupon.reservedCount || 0} · {coupon.remaining === null || coupon.remaining === undefined ? 'Sisa tanpa batas' : `Sisa ${coupon.remaining} dari ${coupon.maxUses}`}
                   </span>
                 </div>
               </div>
               
               <div className="mt-5 pt-4 border-t border-stone-800 flex justify-between items-center">
                  <span className="text-xs text-stone-500">Tipe: {coupon.discountType.toUpperCase()}</span>
                  <button 
                    onClick={() => toggleStatus(coupon.id)}
                    className={`text-xs font-semibold hover:underline ${coupon.isActive ? 'text-stone-400' : 'text-emerald-400'}`}
                  >
                    {coupon.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                  </button>
               </div>
            </div>
          ))}
          {coupons.length === 0 && (
            <div className="col-span-full py-12 flex flex-col items-center justify-center border-2 border-dashed border-stone-800 rounded-2xl">
              <Ticket className="w-12 h-12 text-stone-700 mb-3" />
              <p className="text-stone-400 font-medium">Belum ada kupon yang dibuat</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
