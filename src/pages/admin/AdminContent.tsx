import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';
import { adminPrompt } from '../../components/admin/AdminFeedback';
import {
  Save,
  FileEdit,
  LayoutTemplate,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Bold,
  Italic,
  Link as LinkIcon,
  Image as ImageIcon,
  Code,
  List,
  ListOrdered,
  Heading2,
  Heading3,
  Quote,
  Table,
  History,
  RotateCcw,
  Maximize2,
  Minimize2,
  BookOpen,
  Plus,
  Trash2,
  Layers,
  Clock,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { SafeMarkdown } from '../../components/SafeMarkdown';
import { checkMaliciousContent, isSafeUrl } from '../../utils/security';
import { GUIDE_CHAPTERS, GuideTopic } from '../../data/guideContent';

const PAGES = [
  { id: 'about', label: 'Tentang Kami' },
  { id: 'features', label: 'Halaman Fitur' },
  { id: 'blog', label: 'Header Blog' },
  { id: 'faq', label: 'Header FAQ' },
  { id: 'privacy', label: 'Kebijakan Privasi' },
  { id: 'terms', label: 'Syarat Ketentuan' },
];

interface RevisionItem {
  id: string;
  savedAt: string;
  title: string;
  content: string;
  summary?: string;
}

interface EditableGuide extends GuideTopic {
  markdownContent?: string;
  actionRoute?: string;
  source?: 'local' | 'payload';
}

export const AdminContent: React.FC = () => {
  const [sectionTab, setSectionTab] = useState<'pages' | 'guides'>('pages');

  // --- Static / Long-form Pages State ---
  const [activePage, setActivePage] = useState(PAGES[0].id);
  const [content, setContent] = useState('');
  const [title, setTitle] = useState('');
  const [pageSource, setPageSource] = useState<'local' | 'payload'>('local');
  const [revisions, setRevisions] = useState<RevisionItem[]>([]);
  const [showRevisions, setShowRevisions] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [lastAutosaved, setLastAutosaved] = useState<string | null>(null);
  const [recoverableDraft, setRecoverableDraft] = useState<{ title: string; content: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // --- Long-form Guides State ---
  const [guides, setGuides] = useState<EditableGuide[]>([]);
  const [selectedGuideIdx, setSelectedGuideIdx] = useState<number>(0);
  const [loadingGuides, setLoadingGuides] = useState(false);
  const [savingGuides, setSavingGuides] = useState(false);
  // Realtime aman editor: baseline = versi server terakhir yang diketahui.
  const [serverChanged, setServerChanged] = useState(false);
  const baselineRef = useRef<{ title: string; content: string }>({ title: '', content: '' });
  const guidesBaselineRef = useRef('');
  const pendingServerRef = useRef<{ title: string; content: string } | { guides: EditableGuide[] } | null>(null);
  const stateRef = useRef({ sectionTab, activePage, title, content, guides, loading, loadingGuides, saving, savingGuides });
  stateRef.current = { sectionTab, activePage, title, content, guides, loading, loadingGuides, saving, savingGuides };
  const pageDirty = title !== baselineRef.current.title || content !== baselineRef.current.content;
  const guidesDirty = guidesBaselineRef.current !== '' && JSON.stringify(guides) !== guidesBaselineRef.current;

  const getToken = () => localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || '';

  useEffect(() => {
    if (sectionTab === 'pages') {
      fetchContent(activePage);
    } else {
      fetchGuides();
    }
  }, [activePage, sectionTab]);

  // Autosave local draft for active page
  useEffect(() => {
    if (sectionTab !== 'pages' || loading || pageSource === 'payload') return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(`pu_draft_page_${activePage}`, JSON.stringify({ title, content }));
        setLastAutosaved(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      } catch {
        // ignore
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, [sectionTab, activePage, title, content, loading, pageSource]);

  const wordCount = useMemo(() => {
    const t = content.trim();
    return t ? t.split(/\s+/).filter(Boolean).length : 0;
  }, [content]);

  const fetchContent = async (pageId: string) => {
    setLoading(true);
    setMessage(null);
    setRecoverableDraft(null);
    setLastAutosaved(null);
    try {
      const [contentRes, revRes] = await Promise.all([
        fetch(`/api/content/${pageId}`),
        fetch(`/api/admin/content/${pageId}/revisions`, {
          headers: { Authorization: `Bearer ${getToken()}` },
        }),
      ]);
      const data = await contentRes.json().catch(() => null);
      if (!contentRes.ok || !data?.success) throw new Error(data?.error || 'Gagal mengambil konten halaman.');
      const loadedTitle = data.success && data.data ? data.data.title || '' : '';
      const loadedContent = data.success && data.data ? data.data.content || '' : '';
      baselineRef.current = { title: loadedTitle, content: loadedContent };
      setServerChanged(false);
      pendingServerRef.current = null;
      setTitle(loadedTitle);
      setContent(loadedContent);
      setPageSource(data.source === 'payload' ? 'payload' : 'local');

      if (revRes.ok) {
        const revData = await revRes.json();
        setRevisions(revData.success && Array.isArray(revData.data) ? revData.data : []);
      }

      try {
        const localRaw = localStorage.getItem(`pu_draft_page_${pageId}`);
        if (localRaw) {
          const parsed = JSON.parse(localRaw);
          if ((parsed.content && parsed.content !== loadedContent) || (parsed.title && parsed.title !== loadedTitle)) {
            setRecoverableDraft(parsed);
          }
        }
      } catch {
        // ignore
      }
    } catch (err) {
      console.error(err);
      setMessage({ type: 'error', text: 'Gagal mengambil konten halaman.' });
    } finally {
      setLoading(false);
    }
  };

  const applyGuides = (list: EditableGuide[], keepSelection = false) => {
    guidesBaselineRef.current = JSON.stringify(list);
    setServerChanged(false);
    pendingServerRef.current = null;
    setGuides(list);
    if (keepSelection) setSelectedGuideIdx((i) => Math.min(i, Math.max(0, list.length - 1)));
  };

  const fetchGuides = async () => {
    setLoadingGuides(true);
    try {
      const res = await fetch('/api/guides');
      const data = await res.json();
      if (data.success && Array.isArray(data.data) && data.data.length > 0) {
        applyGuides(
          data.data.map((g: any) => ({
            ...g,
            markdownContent: g.markdownContent || (Array.isArray(g.content) ? g.content.join('\n\n') : ''),
          }))
        );
      } else {
        applyGuides(
          GUIDE_CHAPTERS.map((ch) => ({
            ...ch,
            markdownContent: ch.content.join('\n\n'),
            source: 'local',
          }))
        );
      }
      setSelectedGuideIdx(0);
    } catch {
      setMessage({ type: 'error', text: 'Gagal memuat panduan dari server, menampilkan bab bawaan lokal. Jangan simpan sebelum server pulih.' });
      applyGuides(
        GUIDE_CHAPTERS.map((ch) => ({
          ...ch,
          markdownContent: ch.content.join('\n\n'),
          source: 'local',
        }))
      );
    } finally {
      setLoadingGuides(false);
    }
  };

  const handleSave = async () => {
    const checkTitle = checkMaliciousContent(title);
    if (checkTitle.isMalicious) {
      setMessage({ type: 'error', text: `Keamanan: ${checkTitle.reason}` });
      return;
    }
    const checkBody = checkMaliciousContent(content);
    if (checkBody.isMalicious) {
      setMessage({ type: 'error', text: `Keamanan: ${checkBody.reason}` });
      return;
    }

    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/content/${activePage}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({ title, content }),
      });
      const data = await res.json();
      if (data.success) {
        try {
          localStorage.removeItem(`pu_draft_page_${activePage}`);
        } catch {
          // ignore
        }
        setRecoverableDraft(null);
        setMessage({ type: 'success', text: 'Konten berhasil disimpan beserta snapshot riwayat revisi.' });
        fetchContent(activePage);
      } else {
        setMessage({ type: 'error', text: data.error || 'Gagal menyimpan konten' });
      }
    } catch {
      setMessage({ type: 'error', text: 'Terjadi kesalahan jaringan' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveGuides = async () => {
    const localGuides = guides
      .filter((g) => g.source !== 'payload')
      .map((g) => ({
        ...g,
        content: (g.markdownContent || '').split(/\n{2,}/).filter(Boolean),
      }));

    const check = checkMaliciousContent(JSON.stringify(localGuides));
    if (check.isMalicious) {
      setMessage({ type: 'error', text: `Keamanan: ${check.reason}` });
      return;
    }

    setSavingGuides(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/guides', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify(localGuides),
      });
      const data = await res.json();
      if (data.success) {
        setMessage({ type: 'success', text: 'Seluruh bab Panduan Panjang berhasil disimpan ke Supabase.' });
        fetchGuides();
      } else {
        setMessage({ type: 'error', text: data.error || 'Gagal menyimpan panduan.' });
      }
    } catch {
      setMessage({ type: 'error', text: 'Gagal menghubungi server.' });
    } finally {
      setSavingGuides(false);
    }
  };

  // Polling realtime: versi server baru dimuat otomatis hanya bila editor
  // bersih; bila admin sedang mengedit, tampilkan banner pilihan agar
  // ketikan tidak pernah tertimpa diam-diam.
  const checkServerChanges = useCallback(async () => {
    const st = stateRef.current;
    if (st.loading || st.loadingGuides || st.saving || st.savingGuides) return false;
    try {
      if (st.sectionTab === 'pages') {
        const [contentRes, revRes] = await Promise.all([
          fetch(`/api/content/${st.activePage}`, { cache: 'no-store' }),
          fetch(`/api/admin/content/${st.activePage}/revisions`, {
            headers: { Authorization: `Bearer ${getToken()}` },
            cache: 'no-store',
          }),
        ]);
        const data = await contentRes.json();
        const serverTitle = data.success && data.data ? data.data.title || '' : '';
        const serverContent = data.success && data.data ? data.data.content || '' : '';
        if (revRes.ok) {
          const revData = await revRes.json();
          if (revData.success && Array.isArray(revData.data)) setRevisions(revData.data);
        }
        if (serverTitle === baselineRef.current.title && serverContent === baselineRef.current.content) return true;
        const dirty = st.title !== baselineRef.current.title || st.content !== baselineRef.current.content;
        if (dirty) { pendingServerRef.current = { title: serverTitle, content: serverContent }; setServerChanged(true); return true; }
        baselineRef.current = { title: serverTitle, content: serverContent };
        setTitle(serverTitle);
        setContent(serverContent);
        setPageSource(data.source === 'payload' ? 'payload' : 'local');
        return true;
      }
      const res = await fetch('/api/guides', { cache: 'no-store' });
      const data = await res.json();
      if (!data.success || !Array.isArray(data.data) || data.data.length === 0) return true;
      const serverGuides: EditableGuide[] = data.data.map((g: any) => ({
        ...g,
        markdownContent: g.markdownContent || (Array.isArray(g.content) ? g.content.join('\n\n') : ''),
      }));
      const serverJson = JSON.stringify(serverGuides);
      if (serverJson === guidesBaselineRef.current) return true;
      const dirty = guidesBaselineRef.current !== '' && JSON.stringify(st.guides) !== guidesBaselineRef.current;
      if (dirty) { pendingServerRef.current = { guides: serverGuides }; setServerChanged(true); return true; }
      applyGuides(serverGuides, true);
      return true;
    } catch {
      return false;
    }
  }, []);

  const { lastUpdated, refreshing, refreshNow, intervalSeconds } = useAdminRealtime(checkServerChanges, 20000);

  const loadServerVersion = () => {
    const pending = pendingServerRef.current;
    setServerChanged(false);
    pendingServerRef.current = null;
    if (pending && 'guides' in pending) { applyGuides(pending.guides, true); return; }
    if (pending) {
      baselineRef.current = pending;
      setTitle(pending.title);
      setContent(pending.content);
      return;
    }
    if (sectionTab === 'pages') void fetchContent(activePage);
    else void fetchGuides();
  };

  const insertText = (before: string, after: string = '') => {
    const textarea = document.getElementById('content-textarea') as HTMLTextAreaElement;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = content;
    const selectedText = text.substring(start, end);

    const newText = text.substring(0, start) + before + selectedText + after + text.substring(end);
    setContent(newText);

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + before.length, end + before.length);
    }, 0);
  };

  const insertImagePrompt = async () => {
    const url = await adminPrompt('Masukkan URL gambar yang aman.', { title: 'Sisipkan gambar', placeholder: 'https://...', confirmLabel: 'Lanjut' });
    if (url && isSafeUrl(url)) {
      const alt = (await adminPrompt('Tulis deskripsi singkat gambar untuk pembaca layar.', { title: 'Deskripsi gambar', placeholder: 'Contoh: Grafik arus uang', confirmLabel: 'Sisipkan gambar' })) || 'Gambar';
      insertText(`\n![${alt}](${url})\n`);
    } else if (url) {
      setMessage({ type: 'error', text: 'URL gambar tidak valid.' });
    }
  };

  const activeGuide = guides[selectedGuideIdx];

  return (
    <div className={focusMode && sectionTab === 'pages' ? 'fixed inset-0 z-50 bg-stone-950 overflow-y-auto p-4 sm:p-6' : 'space-y-6'}>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-100 flex items-center gap-2">
            <FileEdit className="w-6 h-6 text-[#2563EB]" />
            Manajemen Halaman & Panduan Panjang
          </h1>
          <p className="text-stone-400 text-sm mt-1">
            Kelola halaman Tentang Kami, Privasi, S&amp;K, serta Bab Panduan Finansial panjang dengan riwayat revisi &amp; autosave.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSectionTab('pages')}
            className={`px-4 py-2 min-h-[44px] rounded-xl text-xs font-bold transition-colors ${
              sectionTab === 'pages' ? 'bg-[#2563EB] text-white' : 'bg-stone-900 border border-stone-800 text-stone-300'
            }`}
          >
            Halaman Publik
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('guides')}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold transition-colors inline-flex items-center gap-1.5 ${
              sectionTab === 'guides' ? 'bg-amber-500 text-stone-950' : 'bg-stone-900 border border-stone-800 text-stone-300'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Panduan Panjang (/app/guide)
          </button>
          <Link
            to="/admin/cms"
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-900 border border-stone-800 hover:bg-stone-800 text-stone-200 text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Layers className="w-3.5 h-3.5 text-amber-400" />
            Payload CMS
          </Link>
        </div>
      </div>

      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`p-4 rounded-xl flex items-center gap-3 ${
            message.type === 'success'
              ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
              : 'bg-rose-500/10 border border-rose-500/20 text-rose-400'
          }`}
        >
          {message.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
          <p className="text-sm font-medium">{message.text}</p>
        </div>
      )}

      <AdminRealtimeBadge lastUpdated={lastUpdated} refreshing={refreshing} onRefresh={() => void refreshNow(true)} intervalSeconds={intervalSeconds} />

      {(pageDirty || guidesDirty) && (
        <p className="text-xs font-bold text-amber-300">Ada perubahan belum tersimpan ke server — polling realtime tidak akan menimpa ketikanmu.</p>
      )}

      {serverChanged && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-sm flex flex-wrap items-center justify-between gap-3" role="alert">
          <span>Ada perubahan baru di server untuk {sectionTab === 'pages' ? 'halaman ini' : 'panduan ini'}. Drafmu tetap aman.</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={loadServerVersion} className="min-h-[44px] px-3 py-1.5 rounded-lg bg-amber-500 text-stone-950 font-bold">Muat versi server</button>
            <button type="button" onClick={() => setServerChanged(false)} className="min-h-[44px] px-3 py-1.5 rounded-lg bg-stone-900 text-stone-200 font-bold">Tetap edit drafku</button>
          </div>
        </div>
      )}

      {sectionTab === 'pages' ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {PAGES.map((page) => (
                <button
                  key={page.id}
                  onClick={() => setActivePage(page.id)}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                    activePage === page.id
                      ? 'bg-[#2563EB] text-white shadow-md'
                      : 'bg-stone-900 border border-stone-800 text-stone-300 hover:bg-stone-800'
                  }`}
                >
                  {page.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRevisions(!showRevisions)}
                className="px-3 py-2 min-h-[44px] rounded-lg bg-stone-900 border border-stone-800 hover:bg-stone-800 text-stone-300 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <History className="w-3.5 h-3.5 text-amber-400" />
                Riwayat Revisi ({revisions.length})
              </button>
              <button
                type="button"
                onClick={() => setFocusMode(!focusMode)}
                className="px-3 py-2 min-h-[44px] rounded-lg bg-stone-900 border border-stone-800 hover:bg-stone-800 text-stone-300 text-xs font-bold inline-flex items-center gap-1.5"
              >
                {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                {focusMode ? 'Keluar Fokus' : 'Mode Fokus'}
              </button>
            </div>
          </div>

          {pageSource === 'payload' && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-center justify-between gap-3">
              <span>
                Halaman ini sedang menggunakan konten yang tersimpan otomatis dari <strong>Payload CMS</strong>. Edit di Payload CMS lalu jalankan simpan otomatis untuk memperbarui versi publik, atau ubah prioritas CMS ke Mode Lokal di menu Payload CMS.
              </span>
              <Link to="/admin/cms" className="font-bold underline shrink-0">
                Pengaturan Payload CMS
              </Link>
            </div>
          )}

          {recoverableDraft && (
            <div className="p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-200 text-xs flex flex-wrap items-center justify-between gap-3">
              <span>Tersedia draft lokal yang belum tersimpan ke server untuk halaman ini.</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTitle(recoverableDraft.title);
                    setContent(recoverableDraft.content);
                    setRecoverableDraft(null);
                  }}
                  className="px-3 py-1.5 min-h-[44px] rounded-lg bg-cyan-500 text-stone-950 font-bold inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Pulihkan Draft
                </button>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem(`pu_draft_page_${activePage}`);
                    setRecoverableDraft(null);
                  }}
                  className="px-2.5 py-1.5 min-h-[44px] rounded-lg bg-stone-900 text-stone-300"
                >
                  Abaikan
                </button>
              </div>
            </div>
          )}

          {showRevisions && revisions.length > 0 && (
            <div className="bg-stone-900 border border-stone-800 rounded-xl p-4 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-400">
                10 Versi Revisi Sebelumnya (Klik Pulihkan untuk mengembalikan ke editor)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
                {revisions.map((rev) => (
                  <div
                    key={rev.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-stone-950 border border-stone-800 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-stone-200 truncate">{rev.title || '(Tanpa Judul)'}</div>
                      <div className="text-xs text-stone-500">
                        {new Date(rev.savedAt).toLocaleString('id-ID')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTitle(rev.title);
                        setContent(rev.content);
                        setShowRevisions(false);
                        setMessage({ type: 'success', text: 'Revisi dipulihkan ke editor. Klik Simpan Perubahan untuk mempublikasikan.' });
                      }}
                      className="px-3 py-1.5 min-h-[44px] rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 font-bold shrink-0"
                    >
                      Pulihkan
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {loading ? (
            <div className="flex justify-center items-center h-64">
              <Loader2 className="w-8 h-8 text-stone-600 animate-spin" />
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-4">
                <div className="bg-stone-900 border border-stone-800 p-4 rounded-xl">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-stone-400 uppercase tracking-wider">
                      Judul Halaman
                    </label>
                    <div className="flex items-center gap-2 text-xs text-stone-400">
                      <Clock className="w-3 h-3 text-amber-400" />
                      <span>{wordCount} kata</span>
                      {lastAutosaved && <span className="text-emerald-400">• Autosave {lastAutosaved}</span>}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Misal: Tentang Portal Uang"
                    className="w-full bg-stone-950 border border-stone-800 rounded-lg px-4 py-2.5 min-h-[44px] text-stone-200 focus:outline-none focus:border-[#2563EB] transition-colors mb-4"
                  />

                  <label className="block text-xs font-medium text-stone-400 uppercase tracking-wider mb-1.5">
                    Konten Halaman (Markdown + Tabel GFM)
                  </label>
                  <div className="flex flex-wrap gap-1 mb-2 bg-stone-950 border border-stone-800 p-1.5 rounded-lg">
                    <button type="button" onClick={() => insertText('\n## ')} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-stone-400 hover:text-white hover:bg-stone-800 rounded" aria-label="Judul besar" title="Judul besar"><Heading2 className="w-4 h-4" /></button>
                    <button type="button" onClick={() => insertText('\n### ')} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-stone-400 hover:text-white hover:bg-stone-800 rounded" aria-label="Subjudul" title="Subjudul"><Heading3 className="w-4 h-4" /></button>
                    <button type="button" onClick={() => insertText('**', '**')} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-stone-400 hover:text-white hover:bg-stone-800 rounded" aria-label="Tebal" title="Tebal"><Bold className="w-4 h-4" /></button>
                    <button type="button" onClick={() => insertText('_', '_')} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-stone-400 hover:text-white hover:bg-stone-800 rounded" aria-label="Miring" title="Miring"><Italic className="w-4 h-4" /></button>
                    <button type="button" onClick={() => insertText('\n> ')} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-stone-400 hover:text-white hover:bg-stone-800 rounded" aria-label="Kutipan" title="Kutipan"><Quote className="w-4 h-4" /></button>
                    <div className="w-px h-6 bg-stone-800 mx-1 self-center" />
                    <button type="button" onClick={() => insertText('[', '](https://)')} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-stone-400 hover:text-white hover:bg-stone-800 rounded" aria-label="Sisipkan tautan" title="Sisipkan tautan"><LinkIcon className="w-4 h-4" /></button>
                    <button type="button" onClick={insertImagePrompt} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-stone-400 hover:text-white hover:bg-stone-800 rounded" aria-label="Sisipkan gambar" title="Sisipkan gambar"><ImageIcon className="w-4 h-4" /></button>
                    <div className="w-px h-6 bg-stone-800 mx-1 self-center" />
                    <button type="button" onClick={() => insertText('\n- ')} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-stone-400 hover:text-white hover:bg-stone-800 rounded" aria-label="Daftar poin" title="Daftar poin"><List className="w-4 h-4" /></button>
                    <button type="button" onClick={() => insertText('\n1. ')} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-stone-400 hover:text-white hover:bg-stone-800 rounded" aria-label="Daftar bernomor" title="Daftar bernomor"><ListOrdered className="w-4 h-4" /></button>
                    <button type="button" onClick={() => insertText('\n| Kolom 1 | Kolom 2 |\n| --- | --- |\n| Isi 1 | Isi 2 |\n')} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-stone-400 hover:text-white hover:bg-stone-800 rounded" aria-label="Sisipkan tabel" title="Sisipkan tabel"><Table className="w-4 h-4" /></button>
                    <button type="button" onClick={() => insertText('`', '`')} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-stone-400 hover:text-white hover:bg-stone-800 rounded" aria-label="Kode" title="Kode"><Code className="w-4 h-4" /></button>
                  </div>
                  <textarea
                    id="content-textarea"
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="## Subjudul&#10;Tulis konten halaman panjang Anda di sini..."
                    className="w-full h-[500px] bg-stone-950 border border-stone-800 rounded-lg px-4 py-3 min-h-[44px] text-stone-200 focus:outline-none focus:border-[#2563EB] transition-colors font-mono text-sm resize-y custom-scrollbar leading-relaxed"
                  />

                  <div className="mt-4 flex justify-end">
                    <button
                      onClick={handleSave}
                      disabled={saving}
                      className="flex items-center gap-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold px-6 py-2.5 min-h-[44px] rounded-xl transition-all disabled:opacity-50"
                    >
                      {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
                      Simpan Perubahan
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-stone-900 border border-stone-800 p-6 rounded-xl hidden lg:block overflow-y-auto max-h-[720px] custom-scrollbar">
                <div className="flex items-center gap-2 mb-6 pb-4 border-b border-stone-800 text-stone-400">
                  <LayoutTemplate className="w-5 h-5" />
                  <h3 className="font-medium">Pratinjau Hasil</h3>
                </div>

                <div className="prose prose-invert prose-blue max-w-none">
                  {title && <h1>{title}</h1>}
                  <SafeMarkdown>{content || '*Pratinjau akan muncul di sini...*'}</SafeMarkdown>
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        /* TAB 2: LONG-FORM GUIDES STUDIO (/app/guide) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 bg-stone-900 border border-stone-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-stone-100">Daftar Bab Panduan</h3>
              <button
                type="button"
                onClick={() => {
                  const nextNum = guides.length + 1;
                  const newGuide: EditableGuide = {
                    id: `ch-${Date.now()}`,
                    chapterNumber: nextNum,
                    title: `Bab ${nextNum}: Panduan Baru`,
                    category: 'Dasar Finansial',
                    readTimeMinutes: 5,
                    summary: 'Ringkasan panduan...',
                    content: [],
                    markdownContent: '## Pendahuluan\n\nTulis panduan lengkap di sini...',
                    keyTakeaways: ['Poin penting pertama'],
                    actionableStep: 'Buka menu terkait di Dashboard.',
                    actionRoute: '/app/dashboard',
                    source: 'local',
                  };
                  setGuides([...guides, newGuide]);
                  setSelectedGuideIdx(guides.length);
                }}
                className="px-2.5 py-1.5 min-h-[44px] rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-bold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Bab Baru
              </button>
            </div>

            {loadingGuides ? (
              <div className="py-10 flex justify-center">
                <Loader2 className="w-6 h-6 text-stone-500 animate-spin" />
              </div>
            ) : (
              <div className="space-y-2 max-h-[580px] overflow-y-auto pr-1">
                {guides.map((g, idx) => (
                  <div
                    key={g.id}
                    onClick={() => setSelectedGuideIdx(idx)}
                    className={`p-3 rounded-xl border cursor-pointer transition-colors ${
                      selectedGuideIdx === idx
                        ? 'bg-amber-500/10 border-amber-500/50 text-white'
                        : 'bg-stone-950 border-stone-800 text-stone-300 hover:border-stone-700'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs text-stone-400 font-mono mb-1">
                      <span>BAB {g.chapterNumber} • {g.category}</span>
                      {g.source === 'payload' && <span className="text-amber-400 font-bold">PAYLOAD</span>}
                    </div>
                    <div className="text-xs font-bold">{g.title}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-8 bg-stone-900 border border-stone-800 rounded-2xl p-6 space-y-4">
            {activeGuide ? (
              <>
                <div className="flex items-center justify-between border-b border-stone-800 pb-3">
                  <h3 className="text-base font-bold text-white">Edit Bab {activeGuide.chapterNumber}</h3>
                  {activeGuide.source !== 'payload' && (
                    <button
                      type="button"
                      onClick={() => {
                        const filtered = guides.filter((_, i) => i !== selectedGuideIdx);
                        setGuides(filtered);
                        setSelectedGuideIdx(Math.max(0, selectedGuideIdx - 1));
                      }}
                      className="text-xs text-rose-400 hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Hapus Bab
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-stone-400 uppercase mb-1">Judul Panduan</label>
                    <input
                      type="text"
                      value={activeGuide.title}
                      onChange={(e) => {
                        const next = [...guides];
                        next[selectedGuideIdx] = { ...activeGuide, title: e.target.value };
                        setGuides(next);
                      }}
                      className="w-full bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 min-h-[44px] text-sm text-stone-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-stone-400 uppercase mb-1">Kategori</label>
                    <input
                      type="text"
                      value={activeGuide.category}
                      onChange={(e) => {
                        const next = [...guides];
                        next[selectedGuideIdx] = { ...activeGuide, category: e.target.value as any };
                        setGuides(next);
                      }}
                      className="w-full bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 min-h-[44px] text-sm text-stone-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-400 uppercase mb-1">Ringkasan Singkat</label>
                  <input
                    type="text"
                    value={activeGuide.summary}
                    onChange={(e) => {
                      const next = [...guides];
                      next[selectedGuideIdx] = { ...activeGuide, summary: e.target.value };
                      setGuides(next);
                    }}
                    className="w-full bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 min-h-[44px] text-sm text-stone-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-400 uppercase mb-1">Isi Panduan Panjang (Markdown)</label>
                  <textarea
                    rows={12}
                    value={activeGuide.markdownContent || ''}
                    onChange={(e) => {
                      const next = [...guides];
                      next[selectedGuideIdx] = { ...activeGuide, markdownContent: e.target.value };
                      setGuides(next);
                    }}
                    className="w-full bg-stone-950 border border-stone-800 rounded-xl px-4 py-3 min-h-[44px] text-sm font-mono text-stone-100 leading-relaxed"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-stone-400 uppercase mb-1">Poin Penting (1 baris per poin)</label>
                    <textarea
                      rows={4}
                      value={(activeGuide.keyTakeaways || []).join('\n')}
                      onChange={(e) => {
                        const next = [...guides];
                        next[selectedGuideIdx] = {
                          ...activeGuide,
                          keyTakeaways: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                        };
                        setGuides(next);
                      }}
                      className="w-full bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 min-h-[44px] text-xs text-stone-100"
                    />
                  </div>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-stone-400 uppercase mb-1">Langkah Aksi</label>
                      <input
                        type="text"
                        value={activeGuide.actionableStep}
                        onChange={(e) => {
                          const next = [...guides];
                          next[selectedGuideIdx] = { ...activeGuide, actionableStep: e.target.value };
                          setGuides(next);
                        }}
                        className="w-full bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 min-h-[44px] text-xs text-stone-100"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-bold text-stone-400 uppercase mb-1">No. Bab</label>
                        <input
                          type="number"
                          min={1}
                          value={activeGuide.chapterNumber}
                          onChange={(e) => {
                            const next = [...guides];
                            next[selectedGuideIdx] = { ...activeGuide, chapterNumber: Number(e.target.value) || 1 };
                            setGuides(next);
                          }}
                          className="w-full bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 min-h-[44px] text-xs text-stone-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-stone-400 uppercase mb-1">Menit Baca</label>
                        <input
                          type="number"
                          min={1}
                          value={activeGuide.readTimeMinutes}
                          onChange={(e) => {
                            const next = [...guides];
                            next[selectedGuideIdx] = { ...activeGuide, readTimeMinutes: Number(e.target.value) || 1 };
                            setGuides(next);
                          }}
                          className="w-full bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 min-h-[44px] text-xs text-stone-100"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-3 border-t border-stone-800">
                  <button
                    type="button"
                    onClick={handleSaveGuides}
                    disabled={savingGuides}
                    className="inline-flex items-center gap-2 px-6 py-2.5 min-h-[44px] bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 font-black text-xs rounded-xl"
                  >
                    {savingGuides ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    Simpan Semua Bab Panduan
                  </button>
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-sm text-stone-500">Pilih atau tambah bab panduan di sebelah kiri.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
