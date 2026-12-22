import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { adminConfirm } from '../../components/admin/AdminFeedback';
import {
  Layers, Plus, Save, Send, Eye, EyeOff, Trash2, History, RotateCcw,
  Search, CheckCircle2, AlertTriangle, Loader2, Database, FileText, Upload,
  HelpCircle, LayoutTemplate, GalleryHorizontal, Image as ImageIcon,
} from 'lucide-react';
import { SafeMarkdown } from '../../components/SafeMarkdown';

// CMS self-hosted terintegrasi di dashboard admin Portal Uang.
// Payload CMS asli membutuhkan aplikasi Next.js dan runtime tersendiri,
// sehingga tidak ditempel sebagai proses kedua di Altare. Menu ini adalah
// pengganti yang benar-benar berfungsi di domain yang sama: artikel, FAQ,
// halaman, banner, dan media (unggahan gambar biner tervalidasi atau URL)
// dengan draf, terbit, pratinjau, versi, dan deteksi konflik antar-admin.

type Collection = 'article' | 'faq' | 'page' | 'banner' | 'media';

interface CmsVersion {
  id: string;
  savedAt: string;
  action: string;
  fields: Record<string, any>;
}

interface CmsEntry {
  id: string;
  collection: Collection;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category: string;
  order: number;
  link: string;
  ctaLabel: string;
  color: string;
  placement: string;
  mediaUrl: string;
  altText: string;
  seoTitle: string;
  seoDescription: string;
  status: 'draft' | 'published';
  hasUnpublishedChanges: boolean;
  publishedSnapshot: Record<string, any> | null;
  updatedAt: string;
  publishedAt: string | null;
  version: number;
  history: CmsVersion[];
}

const COLLECTIONS: Array<{ id: Collection; label: string; hint: string; icon: React.ReactNode }> = [
  { id: 'article', label: 'Artikel', hint: 'Tampil di blog Portal Uang', icon: <FileText className="w-4 h-4" /> },
  { id: 'faq', label: 'FAQ', hint: 'Tampil di halaman tanya jawab', icon: <HelpCircle className="w-4 h-4" /> },
  { id: 'page', label: 'Halaman', hint: 'Tentang, fitur, privasi, syarat, dan lainnya', icon: <LayoutTemplate className="w-4 h-4" /> },
  { id: 'banner', label: 'Banner', hint: 'Banner geser beranda dan dashboard', icon: <GalleryHorizontal className="w-4 h-4" /> },
  { id: 'media', label: 'Media', hint: 'Unggah gambar PNG/JPEG/WebP/GIF maks 2 MB, atau pakai URL media', icon: <ImageIcon className="w-4 h-4" /> },
];

const blankEntry = (collection: Collection): CmsEntry => ({
  id: '', collection, title: '', slug: '', excerpt: '', content: '',
  category: collection === 'article' ? 'Edukasi Finansial' : '', order: 1,
  link: '', ctaLabel: '', color: 'biru', placement: 'both', mediaUrl: '',
  altText: '', seoTitle: '', seoDescription: '', status: 'draft',
  hasUnpublishedChanges: false, publishedSnapshot: null,
  updatedAt: new Date().toISOString(), publishedAt: null, version: 0, history: [],
});

const inputCls = 'w-full bg-stone-950 border border-stone-800 rounded-xl px-3.5 py-2.5 text-sm text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-amber-500';
const labelCls = 'block text-xs font-bold uppercase tracking-wide text-stone-400 mb-1.5';

export const AdminPayloadCMS: React.FC = () => {
  const [entries, setEntries] = useState<CmsEntry[]>([]);
  const [collection, setCollection] = useState<Collection>('article');
  const [selected, setSelected] = useState<CmsEntry | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [showPreview, setShowPreview] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [mediaUsage, setMediaUsage] = useState<any>(null);
  const [conflict, setConflict] = useState<CmsEntry | null>(null);
  const [previewSrc, setPreviewSrc] = useState('');

  const token = () => localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || '';
  const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` });

  const load = useCallback(async (keepId?: string) => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/cms/studio', { headers: headers() });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Gagal memuat CMS.');
      const list: CmsEntry[] = data.entries || [];
      setEntries(list);
      setMediaUsage(data.mediaUsage || null);
      if (keepId) {
        const found = list.find((e) => e.id === keepId);
        if (found) setSelected(found);
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Gagal memuat CMS terintegrasi.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => entries
    .filter((e) => e.collection === collection)
    .filter((e) => !search || `${e.title} ${e.slug} ${e.category}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => (a.order - b.order) || a.title.localeCompare(b.title)), [entries, collection, search]);

  const counts = useMemo(() => Object.fromEntries(COLLECTIONS.map((c) => [
    c.id,
    {
      total: entries.filter((e) => e.collection === c.id).length,
      published: entries.filter((e) => e.collection === c.id && e.publishedSnapshot).length,
    },
  ])), [entries]);

  const call = async (action: string, url: string, init: RequestInit, keepId?: string) => {
    setBusy(action);
    setMessage(null);
    try {
      const res = await fetch(url, { ...init, headers: headers() });
      const data = await res.json();
      if (res.status === 409 && data.entry) {
        setConflict(data.entry);
        throw new Error(data.error || 'Konten baru saja diubah admin lain.');
      }
      if (!data.success) throw new Error(data.error || 'Tindakan CMS gagal.');
      setConflict(null);
      setMessage({ type: 'success', text: data.message || 'Berhasil.' });
      if (data.entry) setSelected(data.entry);
      await load(data.entry?.id || keepId);
      return data;
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Terjadi kesalahan jaringan.' });
      return null;
    } finally {
      setBusy('');
    }
  };

  const saveDraft = async () => {
    if (!selected) return null;
    return call('save', '/api/admin/cms/studio/entry', {
      method: 'POST',
      body: JSON.stringify({ ...selected, expectedVersion: selected.id ? selected.version : undefined }),
    });
  };

  const publish = async () => {
    if (!selected) return;
    const saved = await saveDraft();
    const id = saved?.entry?.id || selected.id;
    if (!id) return;
    await call('publish', `/api/admin/cms/studio/entry/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      body: JSON.stringify({ expectedVersion: saved?.entry?.version }),
    }, id);
  };

  const update = (patch: Partial<CmsEntry>) => setSelected((prev) => (prev ? { ...prev, ...patch } : prev));

  const uploadImage = async (file: File | undefined) => {
    if (!file || !selected) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setMessage({ type: 'error', text: 'Format tidak didukung. Unggah gambar PNG, JPEG, WebP, atau GIF. SVG ditolak demi keamanan.' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setMessage({ type: 'error', text: 'Gambar maksimal 2 MB agar kuota Supabase gratis aman. Kecilkan/kompres gambar lalu unggah lagi.' });
      return;
    }
    setBusy('upload');
    setMessage(null);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/admin/cms/studio/media/upload', {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          fileName: file.name, mime: file.type, dataBase64,
          createEntry: collection === 'media' && !selected.id,
          title: selected.title, altText: selected.altText, content: selected.content,
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Gagal mengunggah gambar.');
      setMediaUsage((prev: any) => (prev ? { ...prev, ...(data.usage || {}) } : data.usage || null));
      if (data.entry) {
        setSelected(data.entry);
        await load(data.entry.id);
      } else {
        update({
          mediaUrl: data.media.url,
          title: selected.title || file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
          altText: selected.altText || selected.title || file.name,
        });
      }
      setMessage({ type: 'success', text: data.message || 'Gambar terunggah ke Supabase.' });
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Gagal mengunggah gambar.' });
    } finally {
      setBusy('');
    }
  };

  useEffect(() => {
    let objectUrl = '';
    const mediaUrl = selected?.mediaUrl || '';
    const blobMatch = mediaUrl.match(/^\/api\/cms\/media\/([0-9a-f-]{36})\/file$/i);
    if (!mediaUrl) { setPreviewSrc(''); return; }
    if (!blobMatch) { setPreviewSrc(mediaUrl); return; }
    fetch(`/api/admin/cms/studio/media/${blobMatch[1]}/file`, { headers: { Authorization: `Bearer ${token()}` } })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error('pratinjau gagal'))))
      .then((blob) => { objectUrl = URL.createObjectURL(blob); setPreviewSrc(objectUrl); })
      .catch(() => setPreviewSrc(''));
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [selected?.mediaUrl]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-100 flex items-center gap-2.5">
            <Layers className="w-6 h-6 text-amber-400" /> CMS Terintegrasi
          </h1>
          <p className="text-sm text-stone-400 mt-1 max-w-3xl leading-relaxed">
            Kelola artikel, FAQ, halaman, banner, dan media langsung dari dashboard admin. Gambar bisa diunggah biner ke Supabase (PNG/JPEG/WebP/GIF maks 2 MB) dan hanya tampil publik sesudah diterbitkan.
            Semua tersimpan di Supabase dan tampil di domain Portal Uang yang sama, tanpa domain tambahan.
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200 flex items-start gap-2.5 max-w-md">
          <Database className="w-5 h-5 shrink-0 mt-0.5" />
          <span><strong>Aktif dan self-hosted.</strong> Payload asli butuh runtime Next.js terpisah, jadi CMS ini dibangun menyatu agar ringan, Rp0, dan tidak merusak aplikasi.</span>
        </div>
      </div>

      {message && (
        <div className={`p-4 rounded-xl flex items-center gap-3 text-sm ${message.type === 'success'
          ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-300'
          : 'bg-rose-500/10 border border-rose-500/20 text-rose-300'}`}>
          {message.type === 'success' ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertTriangle className="w-5 h-5 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {conflict && (
        <div className="p-4 rounded-xl border border-yellow-500/40 bg-yellow-500/10 text-yellow-200 text-sm space-y-2">
          <p><strong>Konflik antar-admin:</strong> "{conflict.title}" sudah diubah admin lain menjadi versi {conflict.version}. Perubahanmu di formulir belum tersimpan dan tidak menimpa versi itu. Salin perubahanmu bila perlu, lalu muat versi terbaru.</p>
          <button type="button" onClick={() => { setSelected(conflict); setConflict(null); setMessage(null); load(conflict.id); }} className="px-3 py-2 rounded-xl bg-yellow-500 text-stone-950 text-xs font-black">
            Muat versi terbaru admin lain
          </button>
        </div>
      )}

      <div className="flex gap-2 overflow-x-auto pb-1">
        {COLLECTIONS.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => { setCollection(c.id); setSelected(null); setShowHistory(false); }}
            className={`shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors ${collection === c.id
              ? 'bg-amber-500 text-stone-950 border-amber-500'
              : 'bg-stone-900 text-stone-300 border-stone-800 hover:bg-stone-800'}`}
          >
            {c.icon} {c.label}
            <span className="text-xs opacity-80">{counts[c.id]?.published || 0}/{counts[c.id]?.total || 0} terbit</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[360px_1fr] gap-5 items-start">
        <section className="bg-stone-900 border border-stone-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-stone-100">{COLLECTIONS.find((c) => c.id === collection)?.label}</h2>
              <p className="text-xs text-stone-500">{COLLECTIONS.find((c) => c.id === collection)?.hint}</p>
            </div>
            <button
              type="button"
              onClick={() => { setSelected(blankEntry(collection)); setShowHistory(false); }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-black"
            >
              <Plus className="w-4 h-4" /> Baru
            </button>
          </div>
          <label className="relative block">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari judul atau slug" className={`${inputCls} pl-9`} />
          </label>
          {loading ? (
            <div className="py-10 text-center text-stone-400 text-sm"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />Memuat CMS...</div>
          ) : visible.length === 0 ? (
            <div className="py-10 text-center text-stone-500 text-sm">Belum ada konten. Klik Baru untuk membuat draf.</div>
          ) : (
            <div className="space-y-2 max-h-[640px] overflow-y-auto pr-1">
              {visible.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => { setSelected(entry); setShowHistory(false); }}
                  className={`w-full text-left rounded-xl border p-3.5 transition-colors ${selected?.id === entry.id
                    ? 'border-amber-500 bg-amber-500/10'
                    : 'border-stone-800 bg-stone-950 hover:bg-stone-800/70'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold text-sm text-stone-100 leading-snug">{entry.title || '(Tanpa judul)'}</span>
                    <span className={`shrink-0 text-[11px] font-black px-2 py-1 rounded-full ${entry.publishedSnapshot
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-yellow-500/15 text-yellow-300'}`}>
                      {entry.publishedSnapshot ? 'TERBIT' : 'DRAF'}
                    </span>
                  </div>
                  <div className="text-xs text-stone-500 mt-1 truncate">/{entry.slug} · versi {entry.version}</div>
                  {entry.hasUnpublishedChanges && <div className="text-xs text-amber-300 mt-1">Ada perubahan draf belum diterbitkan</div>}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="bg-stone-900 border border-stone-800 rounded-2xl p-5">
          {!selected ? (
            <div className="py-20 text-center text-stone-500">
              <Layers className="w-10 h-10 mx-auto mb-3 text-stone-700" />
              <p className="font-bold text-stone-300">Pilih konten atau buat baru</p>
              <p className="text-sm mt-1">Draf tidak tampil ke publik sampai kamu klik Terbitkan.</p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-stone-100">{selected.id ? 'Edit Konten' : 'Konten Baru'}</h2>
                  <p className="text-xs text-stone-500">
                    Status: {selected.publishedSnapshot ? 'Terbit' : 'Draf'}
                    {selected.hasUnpublishedChanges ? ' · perubahan belum diterbitkan' : ''}
                    {' · '}Versi {selected.version}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setShowPreview((v) => !v)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-700 text-stone-200 text-xs font-bold hover:bg-stone-800">
                    <Eye className="w-4 h-4" /> {showPreview ? 'Sembunyikan Pratinjau' : 'Pratinjau'}
                  </button>
                  <button type="button" onClick={() => setShowHistory((v) => !v)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-700 text-stone-200 text-xs font-bold hover:bg-stone-800">
                    <History className="w-4 h-4" /> Versi ({selected.history?.length || 0})
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className={labelCls}>{collection === 'faq' ? 'Pertanyaan' : 'Judul'}</label>
                  <input value={selected.title} onChange={(e) => update({ title: e.target.value })} className={inputCls} placeholder="Judul konten" />
                </div>
                <div>
                  <label className={labelCls}>Slug</label>
                  <input value={selected.slug} onChange={(e) => update({ slug: e.target.value })} className={inputCls} placeholder="contoh-judul-konten" />
                  {collection === 'page' && <p className="text-xs text-stone-500 mt-1">Halaman yang dikenal situs: about, features, blog, faq, privacy, terms.</p>}
                </div>
                <div>
                  <label className={labelCls}>Urutan</label>
                  <input type="number" min={1} value={selected.order} onChange={(e) => update({ order: Number(e.target.value) || 1 })} className={inputCls} />
                </div>
                {collection === 'article' && (
                  <div>
                    <label className={labelCls}>Kategori</label>
                    <input value={selected.category} onChange={(e) => update({ category: e.target.value })} className={inputCls} />
                  </div>
                )}
                {(collection === 'article' || collection === 'page' || collection === 'media') && (
                  <div>
                    <label className={labelCls}>{collection === 'media' ? 'Media (unggahan atau URL)' : 'Gambar Sampul (unggahan atau URL)'}</label>
                    <input value={selected.mediaUrl} onChange={(e) => update({ mediaUrl: e.target.value })} className={inputCls} placeholder="/assets/... atau https://..." />
                    <label className="mt-2 inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-stone-700 text-stone-200 text-xs font-bold hover:bg-stone-800 cursor-pointer">
                      {busy === 'upload' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                      Unggah gambar maks 2 MB
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" disabled={busy !== ''} onChange={(e) => { uploadImage(e.target.files?.[0]); e.target.value = ''; }} />
                    </label>
                    <p className="text-xs text-stone-500 mt-1.5 leading-relaxed">
                      PNG/JPEG/WebP/GIF tervalidasi isi berkasnya, metadata EXIF dibuang, tersimpan di Supabase.
                      {mediaUsage ? ` Terpakai ${mediaUsage.count}/${mediaUsage.maxFiles} berkas, ${(mediaUsage.totalBytes / 1024 / 1024).toFixed(1)}/${mediaUsage.maxTotalBytes / 1024 / 1024} MB.` : ''}
                    </p>
                    {previewSrc && <img src={previewSrc} alt={selected.altText || selected.title || 'Pratinjau media'} className="mt-2 max-h-44 w-auto rounded-xl border border-stone-800 object-contain bg-stone-950" />}
                  </div>
                )}
                {(collection === 'media' || collection === 'article' || collection === 'page') && (
                  <div>
                    <label className={labelCls}>Teks Alternatif Gambar</label>
                    <input value={selected.altText} onChange={(e) => update({ altText: e.target.value })} className={inputCls} placeholder="Deskripsi singkat media" />
                  </div>
                )}
                {collection === 'banner' && (
                  <>
                    <div>
                      <label className={labelCls}>Teks Tombol</label>
                      <input value={selected.ctaLabel} onChange={(e) => update({ ctaLabel: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>Tautan Tombol</label>
                      <input value={selected.link} onChange={(e) => update({ link: e.target.value })} className={inputCls} placeholder="/pricing" />
                    </div>
                    <div>
                      <label className={labelCls}>Warna</label>
                      <select value={selected.color} onChange={(e) => update({ color: e.target.value })} className={inputCls}>
                        {['biru', 'zamrud', 'ungu', 'kuning', 'merah-muda', 'toska', 'slate'].map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Penempatan</label>
                      <select value={selected.placement} onChange={(e) => update({ placement: e.target.value })} className={inputCls}>
                        <option value="both">Halaman depan dan dashboard</option>
                        <option value="landing">Halaman depan saja</option>
                        <option value="dashboard">Dashboard saja</option>
                      </select>
                    </div>
                  </>
                )}
                <div className="md:col-span-2">
                  <label className={labelCls}>Ringkasan</label>
                  <textarea value={selected.excerpt} onChange={(e) => update({ excerpt: e.target.value })} rows={2} className={inputCls} placeholder="Ringkasan singkat untuk daftar dan SEO" />
                </div>
                <div className="md:col-span-2">
                  <label className={labelCls}>{collection === 'faq' ? 'Jawaban' : collection === 'banner' ? 'Teks Banner' : collection === 'media' ? 'Keterangan Media' : 'Isi Konten (Markdown)'}</label>
                  <textarea value={selected.content} onChange={(e) => update({ content: e.target.value })} rows={14} className={`${inputCls} leading-relaxed`} placeholder="Tulis konten di sini..." />
                </div>
                {(collection === 'article' || collection === 'page') && (
                  <>
                    <div>
                      <label className={labelCls}>Judul SEO</label>
                      <input value={selected.seoTitle} onChange={(e) => update({ seoTitle: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>Deskripsi SEO</label>
                      <input value={selected.seoDescription} onChange={(e) => update({ seoDescription: e.target.value })} className={inputCls} />
                    </div>
                  </>
                )}
              </div>

              {showPreview && (
                <div className="rounded-2xl border border-stone-800 bg-stone-950 p-5">
                  <div className="text-xs font-black uppercase tracking-wide text-amber-400 mb-3">Pratinjau</div>
                  <h3 className="text-xl font-bold text-stone-100">{selected.title || '(Tanpa judul)'}</h3>
                  {selected.excerpt && <p className="text-sm text-stone-400 mt-2">{selected.excerpt}</p>}
                  {previewSrc && <img src={previewSrc} alt={selected.altText || selected.title || 'Pratinjau media'} className="mt-3 max-h-64 w-auto rounded-xl border border-stone-800 object-contain" />}
                  {selected.mediaUrl && <p className="text-xs text-stone-500 mt-2 break-all">Media: {selected.mediaUrl}{selected.altText ? ` · ${selected.altText}` : ''}</p>}
                  <SafeMarkdown className="prose prose-invert max-w-none mt-4 text-sm leading-relaxed">{selected.content || '_Belum ada isi._'}</SafeMarkdown>
                  {collection === 'banner' && selected.ctaLabel && (
                    <span className="inline-block mt-4 px-4 py-2 rounded-xl bg-amber-500 text-stone-950 text-sm font-black">{selected.ctaLabel}</span>
                  )}
                </div>
              )}

              {showHistory && (
                <div className="rounded-2xl border border-stone-800 bg-stone-950 p-4 space-y-2">
                  <h3 className="font-bold text-stone-100">Riwayat Versi</h3>
                  {(selected.history || []).length === 0 && <p className="text-sm text-stone-500">Belum ada versi tersimpan.</p>}
                  {(selected.history || []).map((v) => (
                    <div key={v.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-stone-800 p-3">
                      <div className="text-sm text-stone-300">
                        <strong>{v.action}</strong> · {new Date(v.savedAt).toLocaleString('id-ID')}
                        <div className="text-xs text-stone-500 truncate">{v.fields?.title || ''}</div>
                      </div>
                      <button
                        type="button"
                        disabled={!selected.id || busy !== ''}
                        onClick={() => call('restore', `/api/admin/cms/studio/entry/${encodeURIComponent(selected.id)}/restore`, {
                          method: 'POST', body: JSON.stringify({ versionId: v.id, expectedVersion: selected.version }),
                        }, selected.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-700 text-stone-200 text-xs font-bold hover:bg-stone-800 disabled:opacity-50"
                      >
                        <RotateCcw className="w-4 h-4" /> Pulihkan
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" disabled={busy !== ''} onClick={saveDraft} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-stone-700 text-stone-100 text-sm font-bold hover:bg-stone-800 disabled:opacity-50">
                  {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Simpan Draf
                </button>
                <button type="button" disabled={busy !== ''} onClick={publish} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 text-sm font-black disabled:opacity-50">
                  {busy === 'publish' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Terbitkan
                </button>
                {selected.id && selected.publishedSnapshot && (
                  <button type="button" disabled={busy !== ''} onClick={() => call('unpublish', `/api/admin/cms/studio/entry/${encodeURIComponent(selected.id)}/unpublish`, { method: 'POST', body: JSON.stringify({ expectedVersion: selected.version }) }, selected.id)} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-yellow-500/15 border border-yellow-500/30 text-yellow-200 text-sm font-bold disabled:opacity-50">
                    <EyeOff className="w-4 h-4" /> Tarik dari Publik
                  </button>
                )}
                {selected.id && (
                  <button
                    type="button"
                    disabled={busy !== ''}
                    onClick={async () => {
                      if (!(await adminConfirm(`Hapus "${selected.title}" dari CMS? Konten terbit juga ditarik dari situs.`, { title: 'Hapus konten CMS', confirmLabel: 'Hapus konten' }))) return;
                      call('delete', `/api/admin/cms/studio/entry/${encodeURIComponent(selected.id)}`, { method: 'DELETE', body: JSON.stringify({ expectedVersion: selected.version }) })
                        .then(() => setSelected(null));
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm font-bold disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" /> Hapus
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      <div className="rounded-2xl border border-stone-800 bg-stone-900 p-5 text-sm text-stone-400 leading-relaxed">
        <strong className="text-stone-200">Kenapa bukan Payload asli?</strong>{' '}
        Payload CMS adalah aplikasi Next.js tersendiri dengan runtime, login admin, skema database, dan media sendiri.
        Portal Uang berjalan sebagai satu aplikasi Express di Altare, jadi memasang Payload asli berarti proses kedua,
        reverse proxy, atau pindah framework. CMS terintegrasi ini memberi fungsi yang dibutuhkan Portal Uang di domain
        yang sama, tetap self-hosted di Supabase, dan tidak menambah biaya. Media gambar kini bisa diunggah biner
        tervalidasi (maks 2 MB per berkas, kuota total terbatas) dan edit bersamaan antar-admin dilindungi kunci
        serta deteksi konflik versi. Batasnya: belum editor blok visual, pemotongan gambar, atau penyimpanan objek
        seperti Payload.
      </div>
    </div>
  );
};
