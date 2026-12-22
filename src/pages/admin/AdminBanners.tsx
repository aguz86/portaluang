import React, { useEffect, useMemo, useState } from 'react';
import { adminConfirm } from '../../components/admin/AdminFeedback';
import {
  ArrowDown, ArrowUp, Check, Eye, EyeOff, Loader2, Megaphone, Plus, Save, Trash2,
} from 'lucide-react';
import {
  BANNER_COLOR_OPTIONS, BannerSlider, type BannerColor, type BannerPlacement, type HomeBanner,
} from '../../components/BannerSlider';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';

const token = () => localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || '';
const MAX_BANNERS = 12;

const newBanner = (order: number): HomeBanner => ({
  id: `banner-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
  title: 'Judul banner baru',
  text: 'Tulis info singkat untuk pengguna di sini.',
  ctaLabel: 'Lihat Detail',
  link: '/',
  color: 'biru',
  placement: 'both',
  active: true,
  order,
});

export const AdminBanners: React.FC = () => {
  const [banners, setBanners] = useState<HomeBanner[]>([]);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const dirty = useMemo(() => JSON.stringify(banners) !== savedSnapshot, [banners, savedSnapshot]);
  const activeCount = banners.filter((b) => b.active).length;

  const load = async (silent = false) => {
    if (!silent) { setLoading(true); setError(''); }
    try {
      const res = await fetch('/api/admin/banners', { headers: { Authorization: `Bearer ${token()}` } });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Gagal memuat banner');
      const list: HomeBanner[] = data.banners || [];
      setBanners(list);
      setSavedSnapshot(JSON.stringify(list));
    } catch (e: any) {
      setError(e.message || 'Gagal memuat banner');
    } finally { setLoading(false); }
  };

  const { lastUpdated, refreshing, refreshNow } = useAdminRealtime(async () => { if (dirty) return false; await load(true); });

  const update = (id: string, patch: Partial<HomeBanner>) =>
    setBanners((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  const move = (index: number, direction: -1 | 1) => {
    setBanners((prev) => {
      const next = [...prev];
      const target = index + direction;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next.map((b, i) => ({ ...b, order: i + 1 }));
    });
  };

  const remove = async (banner: HomeBanner) => {
    if (!(await adminConfirm(`Hapus banner "${banner.title}"? Perubahan berlaku setelah disimpan.`, { title: 'Hapus banner', confirmLabel: 'Hapus banner' }))) return;
    setBanners((prev) => prev.filter((b) => b.id !== banner.id).map((b, i) => ({ ...b, order: i + 1 })));
  };

  const add = () => {
    if (banners.length >= MAX_BANNERS) { setError(`Maksimal ${MAX_BANNERS} banner.`); return; }
    setError('');
    setBanners((prev) => [...prev, newBanner(prev.length + 1)]);
  };

  const save = async () => {
    setSaving(true); setError(''); setMessage('');
    try {
      const payload = banners.map((b, i) => ({ ...b, order: i + 1 }));
      const res = await fetch('/api/admin/banners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body: JSON.stringify({ banners: payload }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Gagal menyimpan banner');
      setBanners(data.banners);
      setSavedSnapshot(JSON.stringify(data.banners));
      setMessage(data.message || 'Banner tersimpan dan langsung tampil di beranda.');
    } catch (e: any) {
      setError(e.message || 'Gagal menyimpan banner');
    } finally { setSaving(false); }
  };

  const inputClass = 'w-full min-h-[44px] rounded-xl border border-stone-700 bg-stone-950 px-3 text-sm text-stone-100 outline-none focus:border-rose-400';
  const labelClass = 'mb-1 block text-xs font-bold text-stone-400';

  return (
    <div className="space-y-5">
      <AdminRealtimeBadge lastUpdated={lastUpdated} refreshing={refreshing} onRefresh={refreshNow} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-white sm:text-2xl">
            <Megaphone className="h-6 w-6 text-rose-400" /> Banner Beranda
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-stone-400">
            Box slider kecil di beranda pengguna dan halaman depan. Tambah, ubah, urutkan, aktif/nonaktifkan,
            lalu simpan — perubahan langsung tampil ke pengguna tanpa reload. Menu ini tidak menampilkan saldo pengguna mana pun.
          </p>
        </div>
        <button
          type="button" onClick={save} disabled={saving || loading || !dirty}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-rose-500 px-4 text-sm font-bold text-stone-950 transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Simpan &amp; Tampilkan
        </button>
      </div>

      {error && <div className="rounded-xl bg-rose-500/10 p-3 text-sm text-rose-300">{error}</div>}
      {message && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-300">
          <Check className="h-4 w-4" /> {message}
        </div>
      )}
      {dirty && !message && (
        <div className="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-300">
          Ada perubahan belum disimpan. Pengguna masih melihat banner versi sebelumnya.
        </div>
      )}

      <section className="rounded-2xl border border-stone-800 bg-stone-900/60 p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-white">Pratinjau Slider</h2>
          <span className="text-xs text-stone-400">{activeCount} aktif dari {banners.length} banner</span>
        </div>
        {activeCount > 0 ? (
          <BannerSlider placement="dashboard" previewBanners={banners} />
        ) : (
          <p className="rounded-xl border border-dashed border-stone-700 p-4 text-center text-sm text-stone-400">
            Semua banner nonaktif, slider tidak tampil di beranda.
          </p>
        )}
      </section>

      {loading ? (
        <Loader2 className="h-6 w-6 animate-spin text-stone-400" />
      ) : (
        <div className="space-y-4">
          {banners.map((banner, index) => (
            <article key={banner.id} className={`rounded-2xl border p-4 ${banner.active ? 'border-stone-800 bg-stone-900/60' : 'border-stone-800/60 bg-stone-900/30 opacity-75'}`}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-stone-800 text-xs font-extrabold text-white">{index + 1}</span>
                  <div>
                    <div className="max-w-[220px] truncate text-sm font-bold text-white sm:max-w-md">{banner.title || 'Tanpa judul'}</div>
                    <div className="text-[11px] text-stone-500">
                      {banner.placement === 'both' ? 'Beranda pengguna + halaman depan' : banner.placement === 'dashboard' ? 'Beranda pengguna saja' : 'Halaman depan saja'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button type="button" aria-label="Naikkan urutan" disabled={index === 0} onClick={() => move(index, -1)} className="flex h-10 w-10 items-center justify-center rounded-xl bg-stone-800 text-stone-200 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" aria-label="Turunkan urutan" disabled={index === banners.length - 1} onClick={() => move(index, 1)} className="flex h-10 w-10 items-center justify-center rounded-xl bg-stone-800 text-stone-200 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                  <button
                    type="button" onClick={() => update(banner.id, { active: !banner.active })}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold ${banner.active ? 'bg-emerald-600 text-white' : 'bg-stone-800 text-stone-300'}`}
                  >
                    {banner.active ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    {banner.active ? 'Aktif' : 'Nonaktif'}
                  </button>
                  <button type="button" aria-label="Hapus banner" onClick={() => remove(banner)} className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelClass} htmlFor={`${banner.id}-title`}>Judul (maks 80 karakter)</label>
                  <input id={`${banner.id}-title`} className={inputClass} maxLength={80} value={banner.title} onChange={(e) => update(banner.id, { title: e.target.value })} />
                </div>
                <div>
                  <label className={labelClass} htmlFor={`${banner.id}-placement`}>Tampil di</label>
                  <select id={`${banner.id}-placement`} className={inputClass} value={banner.placement} onChange={(e) => update(banner.id, { placement: e.target.value as BannerPlacement })}>
                    <option value="both">Beranda pengguna + halaman depan</option>
                    <option value="dashboard">Beranda pengguna saja</option>
                    <option value="landing">Halaman depan saja</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className={labelClass} htmlFor={`${banner.id}-text`}>Teks singkat (maks 180 karakter)</label>
                  <textarea id={`${banner.id}-text`} className={`${inputClass} py-2.5`} rows={2} maxLength={180} value={banner.text} onChange={(e) => update(banner.id, { text: e.target.value })} />
                </div>
                <div>
                  <label className={labelClass} htmlFor={`${banner.id}-cta`}>Teks tombol</label>
                  <input id={`${banner.id}-cta`} className={inputClass} maxLength={32} value={banner.ctaLabel} onChange={(e) => update(banner.id, { ctaLabel: e.target.value })} placeholder="Contoh: Lihat Program" />
                </div>
                <div>
                  <label className={labelClass} htmlFor={`${banner.id}-link`}>Tautan tujuan</label>
                  <input id={`${banner.id}-link`} className={inputClass} value={banner.link} onChange={(e) => update(banner.id, { link: e.target.value })} placeholder="/program-afiliasi atau https://…" />
                  <p className="mt-1 text-[11px] text-stone-500">Kosongkan bila tanpa tombol. Tautan luar wajib https.</p>
                </div>
                <div>
                  <label className={labelClass} htmlFor={`${banner.id}-title-en`}>Judul Inggris (opsional)</label>
                  <input id={`${banner.id}-title-en`} className={inputClass} maxLength={80} value={banner.titleEn || ''} onChange={(e) => update(banner.id, { titleEn: e.target.value })} placeholder="Kosong = terjemahan otomatis" />
                </div>
                <div>
                  <label className={labelClass} htmlFor={`${banner.id}-cta-en`}>Teks tombol Inggris (opsional)</label>
                  <input id={`${banner.id}-cta-en`} className={inputClass} maxLength={32} value={banner.ctaLabelEn || ''} onChange={(e) => update(banner.id, { ctaLabelEn: e.target.value })} placeholder="Example: View Program" />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelClass} htmlFor={`${banner.id}-text-en`}>Teks singkat Inggris (opsional, maks 180 karakter)</label>
                  <textarea id={`${banner.id}-text-en`} className={`${inputClass} py-2.5`} rows={2} maxLength={180} value={banner.textEn || ''} onChange={(e) => update(banner.id, { textEn: e.target.value })} placeholder="Kosong = terjemahan otomatis dari teks Indonesia." />
                </div>
                <div className="sm:col-span-2">
                  <span className={labelClass}>Warna banner</span>
                  <div className="flex flex-wrap gap-2">
                    {BANNER_COLOR_OPTIONS.map((option) => (
                      <button
                        key={option.value} type="button" onClick={() => update(banner.id, { color: option.value as BannerColor })}
                        aria-pressed={banner.color === option.value}
                        className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3 text-xs font-bold ${banner.color === option.value ? 'border-white bg-stone-800 text-white' : 'border-stone-700 text-stone-300'}`}
                      >
                        <span className={`h-3.5 w-3.5 rounded-full ${option.swatch}`} /> {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </article>
          ))}

          <button
            type="button" onClick={add} disabled={banners.length >= MAX_BANNERS}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-stone-700 text-sm font-bold text-stone-200 transition hover:border-rose-400 hover:text-white disabled:opacity-40"
          >
            <Plus className="h-4 w-4" /> Tambah Banner ({banners.length}/{MAX_BANNERS})
          </button>

          <button
            type="button" onClick={save} disabled={saving || !dirty}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-rose-500 px-4 text-sm font-bold text-stone-950 transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Simpan &amp; Tampilkan ke Pengguna
          </button>
        </div>
      )}
    </div>
  );
};
