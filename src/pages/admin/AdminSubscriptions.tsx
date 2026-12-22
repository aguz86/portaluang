import React, { useState, useEffect } from 'react';
import { adminConfirm, adminToast } from '../../components/admin/AdminFeedback';
import { Package, Plus, Edit2, Trash2, Save, X, Check, Loader2 } from 'lucide-react';
import { SUBSCRIPTION_PLANS, syncSubscriptionPlans } from '../../utils/subscription';

interface Plan {
  id: string;
  name: string;
  price: number;
  originalPrice?: number;
  durationDays?: number;
  durationHours?: number;
  durationLabel?: string;
  durationShort?: string;
  badge?: string;
  tagline?: string;
  popular?: boolean;
  isActive?: boolean;
  quota?: number | null;
  soldCount?: number;
  reservedCount?: number;
  remainingQuota?: number | null;
  available?: boolean;
  sortOrder?: number;
  users: number;
  features: string[];
}

export const AdminSubscriptions: React.FC = () => {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState<Plan | null>(null);
  const [summary, setSummary] = useState<any>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  useEffect(() => {
    fetchPlans();
    const id = window.setInterval(() => { if (!document.hidden) fetchPlans(); }, 10000);
    const onFocus = () => { if (!document.hidden) fetchPlans(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => { window.clearInterval(id); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
  }, []);

  const fetchPlans = async () => {
    try {
      const res = await fetch('/api/subscriptions', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        // Muat gagal: pertahankan daftar terakhir, jangan tampilkan paket bawaan
        // yang bisa tersimpan menimpa paket asli.
        console.error('Gagal memuat paket langganan');
        return;
      }
      if (data.data && data.data.length > 0) {
        setPlans(data.data);
        setSummary(data.summary || null);
        setUpdatedAt(data.updatedAt || new Date().toISOString());
      } else {
        // Default initial data if none, mapping from actual app plans
        const defaultPlans = SUBSCRIPTION_PLANS.map(p => ({
          id: p.id,
          name: p.name,
          price: p.price,
          users: 0,
          features: p.features
        }));
        setPlans(defaultPlans);
      }
      // Overlay real subscriber counts (never demo numbers)
      try {
        const token = localStorage.getItem('admin_token') || localStorage.getItem('adminToken');
        const uRes = await fetch('/api/admin/users', { headers: { Authorization: `Bearer ${token}` } });
        const uData = await uRes.json().catch(() => ({}));
        const users: any[] = Array.isArray(uData?.users) ? uData.users : [];
        setPlans((prev) => prev.map((p) => ({
          ...p,
          users: users.filter((u) => (u.subscription?.planId || u.planId) === p.id).length,
        })));
      } catch { /* keep 0 rather than inventing numbers */ }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const token = () => localStorage.getItem('adminToken') || localStorage.getItem('admin_token');
  const saveItem = async (plan: Plan) => {
    const res = await fetch('/api/admin/subscriptions/item', {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token()}` },
      body: JSON.stringify({ plan }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) { adminToast(data.error || 'Gagal menyimpan ke server.', 'error'); return false; }
    await syncSubscriptionPlans();
    await fetchPlans();
    return true;
  };

  const handleAdd = () => {
    setEditForm({
      id: `paket-${Date.now().toString(36)}`,
      name: '',
      price: 0,
      durationDays: 30,
      durationLabel: 'Aktif 30 Hari',
      durationShort: '30 Hari',
      isActive: true,
      quota: null,
      users: 0,
      features: ['']
    });
    setIsEditing(true);
  };

  const handleEdit = (plan: Plan) => {
    setEditForm({ ...plan, features: [...plan.features] });
    setIsEditing(true);
  };

  const handleDelete = async (id: string) => {
    if (!(await adminConfirm('Hapus paket ini?', { title: 'Hapus paket', confirmLabel: 'Hapus paket' }))) return;
    const res = await fetch(`/api/admin/subscriptions/${encodeURIComponent(id)}`, {
      method: 'DELETE', headers: { 'Authorization': `Bearer ${token()}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) adminToast(data.error || 'Gagal menghapus paket.', 'error');
    await syncSubscriptionPlans();
    await fetchPlans();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editForm) return;

    // Filter out empty features
    const cleanedFitur = editForm.features.filter(f => f.trim() !== '');
    const planToSave = { ...editForm, features: cleanedFitur };

    if (await saveItem(planToSave)) {
      setIsEditing(false);
      setEditForm(null);
      adminToast('Paket tersimpan di Supabase dan langsung berlaku realtime.', 'success');
    }
  };

  const updateFeature = (index: number, value: string) => {
    if (!editForm) return;
    const newFitur = [...editForm.features];
    newFitur[index] = value;
    setEditForm({ ...editForm, features: newFitur });
  };

  const addFeatureRow = () => {
    if (!editForm) return;
    setEditForm({ ...editForm, features: [...editForm.features, ''] });
  };

  const removeFeatureRow = (index: number) => {
    if (!editForm) return;
    const newFitur = editForm.features.filter((_, i) => i !== index);
    setEditForm({ ...editForm, features: newFitur });
  };

  if (loading) {
    return <div className="flex justify-center p-12"><Loader2 className="w-8 h-8 animate-spin text-stone-500" /></div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-100">Paket Langganan</h1>
          <p className="text-sm text-stone-400 mt-1">Harga, kuota, dan status paket dari Supabase, diperbarui realtime.</p>
        </div>
        {!isEditing && (
          <button onClick={handleAdd} className="px-4 py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white min-h-[44px] font-bold rounded-xl flex items-center justify-center gap-2 transition-colors">
            <Plus className="w-4 h-4" /> Tambah Paket
          </button>
        )}
      </div>

      <p className="text-xs text-stone-400" aria-live="polite">
        Realtime Supabase{updatedAt ? ` · terakhir diperbarui ${new Date(updatedAt).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' })}` : ''}
        {summary ? ` · ${summary.activePlanCount} paket aktif · terjual ${summary.totalSold} · reservasi ${summary.totalPlanReserved} · ${summary.activeCouponCount} kupon aktif` : ''}
      </p>

      {isEditing && editForm ? (
        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-xl font-bold text-stone-100">
              {plans.find(p => p.id === editForm.id) ? 'Ubah Paket' : 'Tambah Paket Baru'}
            </h2>
            <button onClick={() => setIsEditing(false)} className="p-2 text-stone-400 hover:text-stone-100"><X className="w-5 h-5"/></button>
          </div>
          
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">Nama Paket</label>
                <input 
                  type="text" 
                  value={editForm.name}
                  onChange={e => setEditForm({...editForm, name: e.target.value})}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200 focus:outline-none focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">Harga (Rp)</label>
                <input 
                  type="number" 
                  value={editForm.price}
                  onChange={e => setEditForm({...editForm, price: Number(e.target.value)})}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200 focus:outline-none focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">ID Paket</label>
                <input type="text" value={editForm.id} disabled={plans.some(p => p.id === editForm.id)}
                  onChange={e => setEditForm({...editForm, id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-')})}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200 disabled:opacity-60" required />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">Durasi (hari)</label>
                <input type="number" min="1" value={editForm.durationDays || 30}
                  onChange={e => { const d = Number(e.target.value); setEditForm({...editForm, durationDays: d, durationLabel: `Aktif ${d} Hari`, durationShort: `${d} Hari`}); }}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200" required />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">Kuota Paket (0 = tanpa batas)</label>
                <input type="number" min="0" value={editForm.quota || 0}
                  onChange={e => setEditForm({...editForm, quota: Number(e.target.value) > 0 ? Number(e.target.value) : null})}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200" />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-300 mb-1">Harga Coret (Rp, opsional)</label>
                <input type="number" min="0" value={editForm.originalPrice || 0}
                  onChange={e => setEditForm({...editForm, originalPrice: Number(e.target.value) || undefined})}
                  className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200" />
              </div>
              <div className="flex items-center gap-3 md:mt-8">
                <input type="checkbox" checked={editForm.isActive !== false}
                  onChange={e => setEditForm({...editForm, isActive: e.target.checked})} className="w-5 h-5" />
                <span className="text-sm font-medium text-stone-300">Paket aktif dan tampil di pricing</span>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-300 mb-2">Fitur</label>
              <div className="space-y-2">
                {editForm.features.map((feature, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input 
                      type="text"
                      value={feature}
                      onChange={e => updateFeature(idx, e.target.value)}
                      className="flex-1 bg-stone-950 border border-stone-800 rounded-xl px-4 py-2 text-sm text-stone-200 focus:outline-none focus:border-[#2563EB]"
                      placeholder="Deskripsi fitur"
                    />
                    <button type="button" onClick={() => removeFeatureRow(idx)} className="p-2 text-stone-500 hover:text-rose-500 bg-stone-950 border border-stone-800 rounded-xl">
                      <X className="w-4 h-4"/>
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" onClick={addFeatureRow} className="mt-3 text-sm text-[#2563EB] hover:text-[#1D4ED8] min-h-[44px] font-medium flex items-center gap-1">
                <Plus className="w-4 h-4"/> Tambah Fitur
              </button>
            </div>

            <div className="pt-4 flex justify-end gap-3">
              <button type="button" onClick={() => setIsEditing(false)} className="px-6 py-2.5 rounded-xl border border-stone-700 text-stone-300 text-sm font-medium hover:bg-stone-800 transition-colors">
                Batal
              </button>
              <button type="submit" className="px-6 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white min-h-[44px] font-bold rounded-xl flex items-center gap-2 transition-colors">
                <Save className="w-4 h-4"/> Simpan Paket
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {plans.map((plan) => (
            <div key={plan.id} className="bg-stone-900 border border-stone-800 rounded-2xl p-6 relative group overflow-hidden">
               <div className="absolute top-0 right-0 p-4 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                 <button onClick={() => handleEdit(plan)} aria-label={`Ubah paket ${plan.name}`} className="flex min-h-[44px] min-w-[44px] items-center justify-center bg-stone-800 hover:bg-stone-700 text-[#93C5FD] rounded-lg"><Edit2 className="w-4 h-4" /></button>
                 <button onClick={() => handleDelete(plan.id)} aria-label={`Hapus paket ${plan.name}`} className="flex min-h-[44px] min-w-[44px] items-center justify-center bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 rounded-lg"><Trash2 className="w-4 h-4" /></button>
               </div>
               
               <div className="w-12 h-12 rounded-xl bg-stone-800 flex items-center justify-center text-[#93C5FD] mb-4">
                 <Package className="w-6 h-6" />
               </div>
               
               <h3 className="text-xl font-bold text-stone-100">{plan.name}</h3>
               
               <div className="mt-2 flex items-baseline gap-1">
                 <span className="text-2xl font-extrabold text-stone-100">Rp {plan.price.toLocaleString('id-ID')}</span>
                 <span className="text-stone-500 text-sm">/ {plan.durationShort || `${plan.durationDays || 30} Hari`}</span>
               </div>
               
               <p className="mt-4 text-sm font-medium text-emerald-400">{plan.users} pelanggan aktif</p>
               <p className="mt-1 text-xs text-stone-400">
                 {plan.isActive === false ? 'Nonaktif · ' : 'Aktif · '}
                 Terjual {plan.soldCount || 0} · Reservasi {plan.reservedCount || 0} ·{' '}
                 {plan.remainingQuota === null || plan.remainingQuota === undefined ? 'Kuota tanpa batas' : `Sisa kuota ${plan.remainingQuota} dari ${plan.quota}`}
               </p>
               
               <ul className="mt-6 space-y-2">
                 {plan.features.map((feature, idx) => (
                   <li key={idx} className="text-sm text-stone-400 flex items-center gap-2">
                     <div className="w-1.5 h-1.5 rounded-full bg-[#2563EB]" />
                     {feature}
                   </li>
                 ))}
               </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
