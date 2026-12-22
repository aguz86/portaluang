import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { adminConfirm } from '../../components/admin/AdminFeedback';
import {
  Layers, Plus, Save, Send, Eye, EyeOff, Trash2, History, RotateCcw,
  Search, CheckCircle2, AlertTriangle, Loader2, Database, FileText, Upload,
  HelpCircle, LayoutTemplate, GalleryHorizontal, Image as ImageIcon,
  ArrowUp, ArrowDown, Copy, Heading2, Quote, List, Minus, Type, Code2, GripVertical,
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
  { id: 'media', label: 'Media', hint: 'Unggah gambar PNG/JPEG/WebP/GIF, resize aman otomatis, atau pakai URL media', icon: <ImageIcon className="w-4 h-4" /> },
];

const blankEntry = (collection: Collection): CmsEntry => ({
  id: '', collection, title: '', slug: '', excerpt: '', content: '',
  category: collection === 'article' ? 'Edukasi Finansial' : '', order: 1,
  link: '', ctaLabel: '', color: 'biru', placement: 'both', mediaUrl: '',
  altText: '', seoTitle: '', seoDescription: '', status: 'draft',
  hasUnpublishedChanges: false, publishedSnapshot: null,
  updatedAt: new Date().toISOString(), publishedAt: null, version: 0, history: [],
});

// Editor blok sederhana: blok adalah tampilan edit saja. Sumber kebenaran
// tetap Markdown di field content, jadi pratinjau SafeMarkdown, validasi
// server, riwayat versi, dan publish tidak berubah formatnya.
type BlockType = 'paragraph' | 'heading' | 'subheading' | 'quote' | 'list' | 'image' | 'divider' | 'code';
interface CmsBlock { id: string; type: BlockType; text: string; alt?: string; url?: string }

const BLOCK_LABELS: Record<BlockType, string> = {
  paragraph: 'Paragraf', heading: 'Judul', subheading: 'Subjudul', quote: 'Kutipan',
  list: 'Daftar', image: 'Gambar', divider: 'Garis pemisah', code: 'Kode',
};
const newBlock = (type: BlockType = 'paragraph', text = ''): CmsBlock => ({
  id: `block-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
  type, text, alt: '', url: '',
});

function parseBlocks(content: string): CmsBlock[] {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: CmsBlock[] = [];
  let i = 0;
  const isSpecial = (line: string) => /^(#{1,3}\s|>\s?|[-*]\s|\d+[.)]\s|!\[|---+$|```)/.test(line.trim());
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { i += 1; continue; }
    if (trimmed.startsWith('```')) {
      const buf = [line]; i += 1;
      while (i < lines.length) { buf.push(lines[i]); if (lines[i].trim().startsWith('```')) { i += 1; break; } i += 1; }
      blocks.push(newBlock('code', buf.join('\n')));
      continue;
    }
    const heading = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (heading) { blocks.push(newBlock(heading[1].length <= 2 ? 'heading' : 'subheading', heading[2])); i += 1; continue; }
    if (/^---+$/.test(trimmed)) { blocks.push(newBlock('divider')); i += 1; continue; }
    const image = trimmed.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
    if (image) { blocks.push({ ...newBlock('image'), alt: image[1], url: image[2] }); i += 1; continue; }
    if (trimmed.startsWith('>')) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) { buf.push(lines[i].trim().replace(/^>\s?/, '')); i += 1; }
      blocks.push(newBlock('quote', buf.join('\n')));
      continue;
    }
    if (/^([-*]|\d+[.)])\s+/.test(trimmed)) {
      const buf: string[] = [];
      while (i < lines.length && /^([-*]|\d+[.)])\s+/.test(lines[i].trim())) { buf.push(lines[i].trim()); i += 1; }
      blocks.push(newBlock('list', buf.join('\n')));
      continue;
    }
    const buf = [line]; i += 1;
    while (i < lines.length && lines[i].trim() && !isSpecial(lines[i])) { buf.push(lines[i]); i += 1; }
    blocks.push(newBlock('paragraph', buf.join('\n')));
  }
  return blocks.length ? blocks : [newBlock('paragraph')];
}

function serializeBlocks(blocks: CmsBlock[]): string {
  return blocks.map((block) => {
    const text = block.text.trim();
    switch (block.type) {
      case 'heading': return text ? `## ${text.replace(/\s*\n\s*/g, ' ')}` : '';
      case 'subheading': return text ? `### ${text.replace(/\s*\n\s*/g, ' ')}` : '';
      case 'quote': return text ? text.split('\n').map((line) => `> ${line}`).join('\n') : '';
      case 'list': return text ? text.split('\n').filter(Boolean).map((line) => (/^([-*]|\d+[.)])\s+/.test(line.trim()) ? line.trim() : `- ${line.trim()}`)).join('\n') : '';
      case 'image': {
        const url = String(block.url || '').trim().replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
        const alt = String(block.alt || '').replace(/[\[\]]/g, '').trim();
        return url ? `![${alt}](${url})` : '';
      }
      case 'divider': return '---';
      case 'code': return text ? (text.startsWith('```') ? text : `\`\`\`\n${text}\n\`\`\``) : '';
      default: return text;
    }
  }).filter(Boolean).join('\n\n');
}

const CMS_UPLOAD_MAX_SOURCE_BYTES = 15 * 1024 * 1024;
const CMS_UPLOAD_MAX_STORED_BYTES = 2 * 1024 * 1024;
const CMS_UPLOAD_TARGET_BYTES = Math.floor(1.8 * 1024 * 1024);
const CMS_UPLOAD_MAX_DIMENSION = 1920;

interface PreparedCmsImage { blob: Blob; mime: string; fileName: string; note: string }

// Resize aman di browser sebelum unggah: gambar besar dikecilkan ke maks
// 1920px dan target <=1,8 MB, metadata ikut hilang karena digambar ulang ke
// canvas. Server tetap memvalidasi magic byte/dimensi dan membuang metadata,
// jadi resize klien tidak menggantikan pemeriksaan server. GIF dibiarkan
// apa adanya agar animasi tidak hilang, dengan batas simpan 2 MB.
async function prepareCmsImage(file: File): Promise<PreparedCmsImage> {
  if (file.type === 'image/gif') {
    if (file.size > CMS_UPLOAD_MAX_STORED_BYTES) {
      throw new Error('GIF maksimal 2 MB karena tidak di-resize agar animasinya tetap jalan. Kecilkan GIF lalu unggah lagi.');
    }
    return { blob: file, mime: file.type, fileName: file.name, note: '' };
  }
  if (file.size > CMS_UPLOAD_MAX_SOURCE_BYTES) {
    throw new Error('Gambar asal maksimal 15 MB untuk di-resize aman di browser. Kecilkan berkasnya lalu unggah lagi.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Gambar tidak bisa dibaca browser. Unggah PNG, JPEG, atau WebP yang sah.'));
      img.src = objectUrl;
    });
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!width || !height || width > 12000 || height > 12000 || width * height > 60_000_000) {
      throw new Error('Dimensi gambar terlalu besar untuk di-resize aman (maks 12000x12000 dan 60 megapiksel). Kecilkan gambar lalu unggah lagi.');
    }
    if (file.size <= CMS_UPLOAD_MAX_STORED_BYTES && Math.max(width, height) <= CMS_UPLOAD_MAX_DIMENSION) {
      return { blob: file, mime: file.type, fileName: file.name, note: '' };
    }
    const dimensionSteps = [1920, 1600, 1280, 1024].filter((step, index, arr) => step < Math.max(width, height) || index === 0 || arr[index - 1] > Math.max(width, height));
    let best: Blob | null = null;
    let bestWidth = width;
    let bestHeight = height;
    for (const maxDimension of dimensionSteps) {
      const scale = Math.min(1, maxDimension / Math.max(width, height));
      const targetWidth = Math.max(1, Math.round(width * scale));
      const targetHeight = Math.max(1, Math.round(height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Browser tidak mendukung resize gambar. Kecilkan gambar manual lalu unggah lagi.');
      context.drawImage(image, 0, 0, targetWidth, targetHeight);
      for (const quality of [0.86, 0.78, 0.7, 0.62]) {
        let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
        if (!blob || blob.type !== 'image/webp') {
          context.fillStyle = '#ffffff';
          context.globalCompositeOperation = 'destination-over';
          context.fillRect(0, 0, targetWidth, targetHeight);
          context.globalCompositeOperation = 'source-over';
          blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
        }
        if (!blob) continue;
        if (!best || blob.size < best.size) { best = blob; bestWidth = targetWidth; bestHeight = targetHeight; }
        if (blob.size <= CMS_UPLOAD_TARGET_BYTES) break;
      }
      if (best && best.size <= CMS_UPLOAD_TARGET_BYTES) break;
    }
    if (!best || best.size > CMS_UPLOAD_MAX_STORED_BYTES) {
      throw new Error('Gambar masih lebih dari 2 MB sesudah resize aman. Kecilkan/kompres gambar lalu unggah lagi.');
    }
    const ext = best.type === 'image/webp' ? 'webp' : 'jpg';
    const fileName = `${file.name.replace(/\.[^.]+$/, '') || 'media'}.${ext}`;
    const note = ` Di-resize aman dari ${width}x${height} (${(file.size / 1024 / 1024).toFixed(1)} MB) menjadi ${bestWidth}x${bestHeight} (${(best.size / 1024 / 1024).toFixed(1)} MB).`;
    return { blob: best, mime: best.type, fileName, note };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const inputCls = 'w-full bg-stone-950 border border-stone-800 rounded-xl px-3.5 py-2.5 text-sm text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-amber-500';
const labelCls = 'block text-xs font-bold uppercase tracking-wide text-stone-400 mb-1.5';

// Pratinjau blok gambar: berkas unggahan draf tidak bisa dibuka publik,
// jadi diambil lewat rute admin terautentikasi seperti pratinjau sampul.
const BlockImagePreview: React.FC<{ url: string; alt: string }> = ({ url, alt }) => {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let objectUrl = '';
    const blobMatch = String(url || '').match(/^\/api\/cms\/media\/([0-9a-f-]{36})\/file$/i);
    if (!url) { setSrc(''); return; }
    if (!blobMatch) { setSrc(url); return; }
    const authToken = localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || '';
    fetch(`/api/admin/cms/studio/media/${blobMatch[1]}/file`, { headers: { Authorization: `Bearer ${authToken}` } })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error('pratinjau gagal'))))
      .then((blob) => { objectUrl = URL.createObjectURL(blob); setSrc(objectUrl); })
      .catch(() => setSrc(''));
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [url]);
  if (!src) return null;
  return <img src={src} alt={alt || 'Pratinjau blok gambar'} className="md:col-span-2 max-h-52 w-auto rounded-xl border border-stone-800 object-contain bg-stone-900" />;
};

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
  const [editorMode, setEditorMode] = useState<'blocks' | 'markdown'>('blocks');
  const [blocks, setBlocks] = useState<CmsBlock[]>([newBlock('paragraph')]);
  const [dragBlockId, setDragBlockId] = useState('');
  const [dropHint, setDropHint] = useState<{ id: string; position: 'before' | 'after' } | null>(null);
  const [fileDropBlockId, setFileDropBlockId] = useState('');
  const [editorFileDrag, setEditorFileDrag] = useState(false);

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

  useEffect(() => {
    if (selected) setBlocks(parseBlocks(selected.content));
    // Sinkron hanya saat entri/versi berganti, bukan tiap ketikan blok.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, selected?.version, selected?.updatedAt]);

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

  const updateBlocks = (next: CmsBlock[]) => {
    setBlocks(next);
    update({ content: serializeBlocks(next) });
  };
  const patchBlock = (id: string, patch: Partial<CmsBlock>) => updateBlocks(blocks.map((block) => (block.id === id ? { ...block, ...patch } : block)));
  const moveBlock = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    updateBlocks(next);
  };

  const reorderBlock = (sourceId: string, targetId: string, position: 'before' | 'after') => {
    if (!sourceId || sourceId === targetId) return;
    const sourceIndex = blocks.findIndex((block) => block.id === sourceId);
    const targetIndex = blocks.findIndex((block) => block.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;
    const next = [...blocks];
    const [moved] = next.splice(sourceIndex, 1);
    let insertAt = next.findIndex((block) => block.id === targetId);
    if (position === 'after') insertAt += 1;
    next.splice(insertAt, 0, moved);
    updateBlocks(next);
  };

  const isImageFile = (file: File) => ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type);

  // Unggah satu gambar ke Supabase lewat endpoint yang sama dengan kolom
  // media/sampul. Mengembalikan URL blok; pemanggil yang menaruhnya.
  const uploadImageFile = async (file: File) => {
    if (!isImageFile(file)) {
      throw new Error('Format tidak didukung. Unggah gambar PNG, JPEG, WebP, atau GIF. SVG ditolak demi keamanan.');
    }
    const prepared = await prepareCmsImage(file);
    const dataBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
      reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
      reader.readAsDataURL(prepared.blob);
    });
    const res = await fetch('/api/admin/cms/studio/media/upload', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ fileName: prepared.fileName, mime: prepared.mime, dataBase64 }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Gagal mengunggah gambar.');
    setMediaUsage((prev: any) => (prev ? { ...prev, ...(data.usage || {}) } : data.usage || null));
    return {
      url: String(data.media?.url || ''),
      fileName: prepared.fileName,
      note: prepared.note,
      message: String(data.message || 'Gambar terunggah ke Supabase.'),
    };
  };

  const altFromFileName = (fileName: string) => fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();

  // Unggah langsung dari blok gambar: URL hasil unggah masuk ke blok itu,
  // tidak perlu salin URL dari kolom media di atas.
  const uploadBlockImage = async (blockId: string, file: File | undefined) => {
    if (!file) return;
    setBusy(`upload-block-${blockId}`);
    setMessage(null);
    try {
      const uploaded = await uploadImageFile(file);
      setBlocks((prev) => {
        const next = prev.map((block) => (block.id === blockId
          ? { ...block, type: 'image' as BlockType, url: uploaded.url, alt: block.alt || altFromFileName(uploaded.fileName) }
          : block));
        update({ content: serializeBlocks(next) });
        return next;
      });
      setMessage({ type: 'success', text: `${uploaded.message}${uploaded.note} Gambar langsung masuk ke blok. Simpan draf untuk menyimpannya.` });
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Gagal mengunggah gambar ke blok.' });
    } finally {
      setBusy('');
    }
  };

  // Jatuhkan/unggah beberapa gambar sekaligus: tiap gambar jadi blok gambar
  // baru sesudah blok tujuan (atau di akhir editor bila tanpa tujuan).
  const insertImageBlocks = async (files: File[], afterBlockId?: string) => {
    const images = files.filter(isImageFile);
    if (!images.length) {
      setMessage({ type: 'error', text: 'Tidak ada gambar yang didukung. Jatuhkan PNG, JPEG, WebP, atau GIF. SVG ditolak demi keamanan.' });
      return;
    }
    setBusy('upload-blocks');
    setMessage(null);
    try {
      const created: CmsBlock[] = [];
      for (const file of images) {
        const uploaded = await uploadImageFile(file);
        created.push({ ...newBlock('image'), url: uploaded.url, alt: altFromFileName(uploaded.fileName) });
      }
      setBlocks((prev) => {
        const at = afterBlockId ? prev.findIndex((block) => block.id === afterBlockId) : -1;
        const next = at >= 0
          ? [...prev.slice(0, at + 1), ...created, ...prev.slice(at + 1)]
          : [...prev, ...created];
        update({ content: serializeBlocks(next) });
        return next;
      });
      setMessage({ type: 'success', text: `${created.length} gambar terunggah dan jadi blok gambar. Seret blok untuk mengatur urutan, lalu simpan draf.` });
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Gagal mengunggah gambar ke blok.' });
    } finally {
      setBusy('');
    }
  };

  const uploadImage = async (file: File | undefined) => {
    if (!file || !selected) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setMessage({ type: 'error', text: 'Format tidak didukung. Unggah gambar PNG, JPEG, WebP, atau GIF. SVG ditolak demi keamanan.' });
      return;
    }
    setBusy('upload');
    setMessage(null);
    try {
      const prepared = await prepareCmsImage(file);
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
        reader.readAsDataURL(prepared.blob);
      });
      const res = await fetch('/api/admin/cms/studio/media/upload', {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          fileName: prepared.fileName, mime: prepared.mime, dataBase64,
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
          title: selected.title || prepared.fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
          altText: selected.altText || selected.title || prepared.fileName,
        });
      }
      setMessage({ type: 'success', text: `${data.message || 'Gambar terunggah ke Supabase.'}${prepared.note}` });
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
                      Unggah gambar, resize aman otomatis
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" disabled={busy !== ''} onChange={(e) => { uploadImage(e.target.files?.[0]); e.target.value = ''; }} />
                    </label>
                    <p className="text-xs text-stone-500 mt-1.5 leading-relaxed">
                      PNG/JPEG/WebP asal maks 15 MB di-resize di browser ke maks 1920px dan target 1,8 MB; GIF maks 2 MB agar animasi tetap jalan. Isi berkas divalidasi server, metadata EXIF dibuang, tersimpan di Supabase.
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
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className={`${labelCls} mb-0`}>{collection === 'faq' ? 'Jawaban' : collection === 'banner' ? 'Teks Banner' : collection === 'media' ? 'Keterangan Media' : 'Isi Konten'}</label>
                    {collection !== 'banner' && (
                      <div className="inline-flex rounded-xl border border-stone-800 overflow-hidden text-xs font-bold">
                        <button type="button" onClick={() => { setBlocks(parseBlocks(selected.content)); setEditorMode('blocks'); }} className={`px-3 py-2 ${editorMode === 'blocks' ? 'bg-amber-500 text-stone-950' : 'bg-stone-950 text-stone-300'}`}>Editor Blok</button>
                        <button type="button" onClick={() => setEditorMode('markdown')} className={`px-3 py-2 ${editorMode === 'markdown' ? 'bg-amber-500 text-stone-950' : 'bg-stone-950 text-stone-300'}`}>Markdown</button>
                      </div>
                    )}
                  </div>
                  {collection === 'banner' || editorMode === 'markdown' ? (
                    <textarea value={selected.content} onChange={(e) => update({ content: e.target.value })} rows={14} className={`${inputCls} leading-relaxed`} placeholder="Tulis konten di sini..." />
                  ) : (
                    <div
                      className={`space-y-3 rounded-2xl ${editorFileDrag ? 'outline outline-2 outline-dashed outline-amber-400 outline-offset-4' : ''}`}
                      onDragOver={(e) => {
                        if (Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); setEditorFileDrag(true); }
                      }}
                      onDragLeave={() => setEditorFileDrag(false)}
                      onDrop={(e) => {
                        setEditorFileDrag(false);
                        if (e.dataTransfer.files.length) {
                          e.preventDefault();
                          insertImageBlocks(Array.from(e.dataTransfer.files));
                        }
                      }}
                    >
                      <p className="text-xs text-stone-500 leading-relaxed">Susun konten per blok. Seret pegangan <GripVertical className="inline w-3.5 h-3.5 align-text-bottom" /> untuk memindah urutan blok, atau jatuhkan berkas gambar ke editor/blok untuk langsung jadi blok gambar. Hasilnya tetap Markdown aman yang sama untuk pratinjau dan publish.</p>
                      {blocks.map((block, index) => (
                        <div
                          key={block.id}
                          onDragOver={(e) => {
                            const types = Array.from(e.dataTransfer.types);
                            if (types.includes('Files')) {
                              e.preventDefault();
                              e.stopPropagation();
                              setFileDropBlockId(block.id);
                              return;
                            }
                            if (!dragBlockId || dragBlockId === block.id) return;
                            e.preventDefault();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setDropHint({ id: block.id, position: e.clientY < rect.top + rect.height / 2 ? 'before' : 'after' });
                          }}
                          onDragLeave={() => {
                            if (fileDropBlockId === block.id) setFileDropBlockId('');
                            if (dropHint?.id === block.id) setDropHint(null);
                          }}
                          onDrop={(e) => {
                            const files = Array.from(e.dataTransfer.files);
                            setFileDropBlockId('');
                            setEditorFileDrag(false);
                            if (files.length) {
                              e.preventDefault();
                              e.stopPropagation();
                              if (block.type === 'image' && files.length === 1) uploadBlockImage(block.id, files[0]);
                              else insertImageBlocks(files, block.id);
                              return;
                            }
                            const sourceId = e.dataTransfer.getData('application/x-cms-block') || dragBlockId;
                            if (sourceId) {
                              e.preventDefault();
                              const rect = e.currentTarget.getBoundingClientRect();
                              reorderBlock(sourceId, block.id, dropHint?.id === block.id ? dropHint.position : (e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'));
                            }
                            setDragBlockId('');
                            setDropHint(null);
                          }}
                          className={`relative rounded-2xl border bg-stone-950 p-3 space-y-2 transition ${dragBlockId === block.id ? 'opacity-50 border-amber-500/60' : fileDropBlockId === block.id ? 'border-amber-400' : 'border-stone-800'} ${dropHint?.id === block.id && dropHint.position === 'before' ? 'shadow-[0_-3px_0_0_#f59e0b]' : ''} ${dropHint?.id === block.id && dropHint.position === 'after' ? 'shadow-[0_3px_0_0_#f59e0b]' : ''}`}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              draggable
                              role="button"
                              aria-label={`Seret untuk memindah blok ${index + 1}`}
                              title="Seret untuk memindah urutan blok"
                              onDragStart={(e) => {
                                setDragBlockId(block.id);
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('application/x-cms-block', block.id);
                                e.dataTransfer.setData('text/plain', block.id);
                              }}
                              onDragEnd={() => { setDragBlockId(''); setDropHint(null); }}
                              className="inline-flex items-center justify-center p-2 rounded-lg border border-stone-800 text-stone-400 cursor-grab active:cursor-grabbing hover:text-amber-300 hover:border-amber-500/40 touch-none"
                            >
                              <GripVertical className="w-4 h-4" />
                            </span>
                            <select value={block.type} onChange={(e) => patchBlock(block.id, { type: e.target.value as BlockType })} className="bg-stone-900 border border-stone-800 rounded-lg px-2.5 py-2 text-xs font-bold text-stone-200">
                              {(Object.keys(BLOCK_LABELS) as BlockType[]).map((type) => <option key={type} value={type}>{BLOCK_LABELS[type]}</option>)}
                            </select>
                            <span className="text-xs text-stone-600">Blok {index + 1}</span>
                            <div className="ml-auto flex gap-1">
                              <button type="button" title="Naikkan blok" disabled={index === 0} onClick={() => moveBlock(index, -1)} className="p-2 rounded-lg border border-stone-800 text-stone-300 disabled:opacity-40"><ArrowUp className="w-4 h-4" /></button>
                              <button type="button" title="Turunkan blok" disabled={index === blocks.length - 1} onClick={() => moveBlock(index, 1)} className="p-2 rounded-lg border border-stone-800 text-stone-300 disabled:opacity-40"><ArrowDown className="w-4 h-4" /></button>
                              <button type="button" title="Duplikat blok" onClick={() => updateBlocks([...blocks.slice(0, index + 1), { ...block, id: newBlock(block.type).id }, ...blocks.slice(index + 1)])} className="p-2 rounded-lg border border-stone-800 text-stone-300"><Copy className="w-4 h-4" /></button>
                              <button type="button" title="Hapus blok" onClick={() => updateBlocks(blocks.length > 1 ? blocks.filter((item) => item.id !== block.id) : [newBlock('paragraph')])} className="p-2 rounded-lg border border-rose-500/30 text-rose-300"><Trash2 className="w-4 h-4" /></button>
                            </div>
                          </div>
                          {block.type === 'divider' ? (
                            <div className="py-3"><div className="border-t border-stone-700" /></div>
                          ) : block.type === 'image' ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              <label className={`md:col-span-2 flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-5 text-center cursor-pointer transition ${fileDropBlockId === block.id ? 'border-amber-400 bg-amber-500/10' : 'border-stone-700 hover:border-amber-500/50 hover:bg-stone-900'}`}>
                                {busy === `upload-block-${block.id}` ? <Loader2 className="w-5 h-5 animate-spin text-amber-300" /> : <Upload className="w-5 h-5 text-amber-300" />}
                                <span className="text-sm font-bold text-stone-200">{busy === `upload-block-${block.id}` ? 'Mengunggah gambar ke blok...' : 'Unggah gambar langsung ke blok ini'}</span>
                                <span className="text-xs text-stone-500">Klik untuk memilih, atau jatuhkan berkas gambar ke blok ini. PNG/JPEG/WebP asal maks 15 MB di-resize aman; GIF maks 2 MB.</span>
                                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" disabled={busy !== ''} onChange={(e) => { uploadBlockImage(block.id, e.target.files?.[0]); e.target.value = ''; }} />
                              </label>
                              <input value={block.url || ''} onChange={(e) => patchBlock(block.id, { url: e.target.value })} className={inputCls} placeholder="URL gambar /api/cms/media/... atau https://..." />
                              <input value={block.alt || ''} onChange={(e) => patchBlock(block.id, { alt: e.target.value })} className={inputCls} placeholder="Teks alternatif gambar" />
                              {block.url ? <BlockImagePreview url={block.url} alt={block.alt || ''} /> : null}
                              <p className="md:col-span-2 text-xs text-stone-500">Gambar unggahan tersimpan di Supabase dan hanya tampil publik sesudah konten diterbitkan. URL manual hanya tautan internal atau https yang tampil aman.</p>
                            </div>
                          ) : block.type === 'heading' || block.type === 'subheading' ? (
                            <input value={block.text} onChange={(e) => patchBlock(block.id, { text: e.target.value })} className={`${inputCls} font-bold`} placeholder={block.type === 'heading' ? 'Judul bagian' : 'Subjudul bagian'} />
                          ) : (
                            <textarea
                              value={block.text}
                              onChange={(e) => patchBlock(block.id, { text: e.target.value })}
                              rows={block.type === 'paragraph' ? 4 : Math.max(3, Math.min(10, block.text.split('\n').length + 1))}
                              className={`${inputCls} leading-relaxed ${block.type === 'code' ? 'font-mono text-xs' : ''}`}
                              placeholder={block.type === 'list' ? '- Poin pertama\n- Poin kedua' : block.type === 'quote' ? 'Tulis kutipan...' : block.type === 'code' ? 'Tulis kode...' : 'Tulis paragraf...'}
                            />
                          )}
                        </div>
                      ))}
                      <div className="flex flex-wrap gap-2">
                        {([
                          ['paragraph', Type, 'Paragraf'], ['heading', Heading2, 'Judul'], ['subheading', Heading2, 'Subjudul'],
                          ['quote', Quote, 'Kutipan'], ['list', List, 'Daftar'], ['image', ImageIcon, 'Gambar'],
                          ['divider', Minus, 'Garis'], ['code', Code2, 'Kode'],
                        ] as Array<[BlockType, any, string]>).map(([type, Icon, label]) => (
                          <button key={type} type="button" onClick={() => updateBlocks([...blocks, newBlock(type, type === 'list' ? '- ' : '')])} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-700 text-stone-200 text-xs font-bold hover:bg-stone-800">
                            <Plus className="w-3.5 h-3.5" /><Icon className="w-3.5 h-3.5" />{label}
                          </button>
                        ))}
                        <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-500/40 text-amber-200 text-xs font-bold hover:bg-amber-500/10 cursor-pointer">
                          {busy === 'upload-blocks' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                          Unggah Gambar ke Blok
                          <input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" disabled={busy !== ''} onChange={(e) => { insertImageBlocks(Array.from(e.target.files || [])); e.target.value = ''; }} />
                        </label>
                      </div>
                    </div>
                  )}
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
        yang sama, tetap self-hosted di Supabase, dan tidak menambah biaya. Media gambar bisa diunggah dengan
        resize aman, konten disusun lewat editor blok sederhana, dan edit bersamaan antar-admin dilindungi kunci
        serta deteksi konflik versi. Blok bisa diseret untuk mengatur urutan dan gambar bisa diunggah langsung dari blok gambar. Batasnya: belum pemotongan gambar atau
        penyimpanan objek seperti Payload.
      </div>
    </div>
  );
};
