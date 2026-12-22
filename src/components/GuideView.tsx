import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { GUIDE_CHAPTERS, GuideTopic } from '../data/guideContent';
import { ActiveTab } from '../types';
import { SafeMarkdown } from './SafeMarkdown';
import { useLanguage } from '../i18n';
import { safeParseJson } from '../utils/safeFetch';
import {
  BookOpen,
  Search,
  Clock,
  CheckCircle,
  ArrowRight,
  Zap,
} from 'lucide-react';

interface CmsGuideTopic extends GuideTopic {
  markdownContent?: string;
  actionRoute?: string;
}

interface GuideViewProps {
  setActiveTab: (tab: ActiveTab) => void;
}

export const GuideView: React.FC<GuideViewProps> = () => {
  const navigate = useNavigate();
  const { t, lang } = useLanguage();
  const en = lang === 'en';
  const [chapters, setChapters] = useState<CmsGuideTopic[]>(GUIDE_CHAPTERS);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('SEMUA');
  const [selectedChapter, setSelectedChapter] = useState<CmsGuideTopic>(GUIDE_CHAPTERS[0]);

  const readerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch('/api/guides')
      .then(async (res) => {
        const data = await safeParseJson(res);
        return res.ok ? data : null;
      })
      .then((data) => {
        const rows = Array.isArray(data?.data)
          ? data.data.filter(
              (ch: any) =>
                ch && typeof ch.title === 'string' && ch.title.trim() &&
                typeof ch.summary === 'string'
            )
          : [];
        if (data?.success && rows.length > 0) {
          const sorted = [...rows].sort(
            (a: CmsGuideTopic, b: CmsGuideTopic) => Number(a.chapterNumber || 0) - Number(b.chapterNumber || 0)
          );
          setChapters(sorted);
          setSelectedChapter(sorted[0]);
        }
      })
      .catch(() => {
        // Fallback smoothly to GUIDE_CHAPTERS
      });
  }, []);

  const categories = useMemo(() => {
    const cats = new Set<string>(['SEMUA']);
    chapters.forEach((ch) => {
      if (ch.category) cats.add(ch.category);
    });
    return Array.from(cats);
  }, [chapters]);

  const filteredChapters = chapters.filter((ch) => {
    const q = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !q ||
      String(ch.title || '').toLowerCase().includes(q) ||
      String(ch.summary || '').toLowerCase().includes(q);

    const matchesCat = activeCategory === 'SEMUA' || ch.category === activeCategory || activeCategory === 'ALL';

    return matchesSearch && matchesCat;
  });

  const tabbableCategoryIndex = Math.max(0, categories.indexOf(activeCategory));
  const selectedChapterIndex = filteredChapters.findIndex((ch) => ch.id === selectedChapter.id);
  const tabbableChapterIndex = selectedChapterIndex >= 0 ? selectedChapterIndex : 0;

  const handleCategoryKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, categoryIndex: number) => {
    const last = categories.length - 1;
    const target = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? Math.min(last, categoryIndex + 1)
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(0, categoryIndex - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last : -1;
    if (target >= 0 && target !== categoryIndex) {
      e.preventDefault();
      document.querySelector<HTMLElement>(`[data-guide-category="${target}"]`)?.focus();
    }
  };

  const handleChapterClick = (ch: CmsGuideTopic) => {
    setSelectedChapter(ch);
    setTimeout(() => {
      readerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const getTargetRoute = (ch: CmsGuideTopic): string => {
    if (ch.actionRoute && /^\/(?![/\\])/.test(ch.actionRoute)) return ch.actionRoute;
    if (ch.chapterNumber === 2) return '/app/budget';
    if (ch.chapterNumber === 3) return '/app/goals';
    if (ch.chapterNumber === 4) return '/app/accounts';
    if (ch.chapterNumber === 5) return '/app/payday';
    if (ch.chapterNumber === 6) return '/app/bills';
    if (ch.chapterNumber === 7) return '/app/net-worth';
    if (ch.chapterNumber === 8) return '/app/settings';
    return '/app/dashboard';
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Top Banner */}
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <BookOpen className="w-5 h-5 text-[#2563EB]" />
            <h2 className="text-xl font-bold text-slate-900">{t('page.guide')}</h2>
          </div>
          <p className="text-xs text-slate-500 max-w-2xl">
            {en ? 'A complete guide to planned monthly budgeting, paying off debt, goal savings, and financial data security. Just starting? Read our vision and mission to understand why Portal Uang exists.' : 'Panduan lengkap tentang anggaran bulanan yang terencana, cara melunasi utang, tabungan untuk tujuanmu, dan keamanan data keuangan. Baru mulai? Baca juga visi dan misi kami untuk memahami alasan Portal Uang dibuat.'}
          </p>
        </div>
        <button type="button" onClick={() => navigate('/visi-misi')} className="min-h-[44px] px-4 py-2.5 bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200 transition-colors font-bold text-xs rounded-xl shrink-0">{t('nav.vision')}</button>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 4 Cols */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-slate-200/80 p-4 rounded-3xl space-y-3 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
              <label htmlFor="guide-search" className="sr-only">Cari topik panduan</label>
              <input
                id="guide-search"
                type="search"
                placeholder={en ? 'Search guide topics...' : 'Cari topik panduan...'}
                aria-label={en ? 'Search guide topics' : 'Cari topik panduan'}
                autoComplete="off"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape' && searchTerm) { e.preventDefault(); setSearchTerm(''); } }}
                className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2 text-base sm:text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              />
            </div>

            <div role="group" aria-label="Kategori panduan" className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-[11px]">
              {categories.map((cat, categoryIndex) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  onKeyDown={(e) => handleCategoryKeyDown(e, categoryIndex)}
                  tabIndex={categoryIndex === tabbableCategoryIndex ? 0 : -1}
                  data-guide-category={categoryIndex}
                  aria-pressed={activeCategory === cat}
                  className={`min-h-[44px] px-3 py-1.5 rounded-xl whitespace-nowrap transition-colors font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                    activeCategory === cat
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div role="group" aria-label="Daftar bab panduan" className="space-y-2 max-h-[600px] overflow-y-auto custom-scrollbar pr-1">
            {filteredChapters.map((ch, chapterIndex) => {
              const isSelected = selectedChapter.id === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  tabIndex={chapterIndex === tabbableChapterIndex ? 0 : -1}
                  aria-current={isSelected ? 'true' : undefined}
                  aria-pressed={isSelected}
                  aria-label={ch.title}
                  data-guide-chapter={chapterIndex}
                  onClick={() => handleChapterClick(ch)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleChapterClick(ch); return; }
                    const last = filteredChapters.length - 1;
                    const target = e.key === 'ArrowDown' ? Math.min(last, chapterIndex + 1)
                      : e.key === 'ArrowUp' ? Math.max(0, chapterIndex - 1)
                      : e.key === 'Home' ? 0
                      : e.key === 'End' ? last : -1;
                    if (target >= 0 && target !== chapterIndex) {
                      e.preventDefault();
                      document.querySelector<HTMLElement>(`[data-guide-chapter="${target}"]`)?.focus();
                    }
                  }}
                  className={`w-full text-left min-h-[44px] p-4 rounded-2xl border cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                    isSelected
                      ? 'bg-blue-50/70 border-[#2563EB] shadow-sm'
                      : 'bg-white border-slate-200/80 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono mb-1">
                    <span>
                      BAB {ch.chapterNumber} · {ch.category}
                    </span>
                    <span className="flex items-center gap-1 text-slate-400">
                      <Clock className="w-3 h-3" /> {ch.readTimeMinutes} mnt
                    </span>
                  </div>
                  <span className={`block font-bold text-xs ${isSelected ? 'text-[#2563EB]' : 'text-slate-900'}`}>
                    {ch.title}
                  </span>
                </button>
              );
            })}
            {filteredChapters.length === 0 && (
              <p role="status" className="p-4 rounded-2xl border border-slate-200 bg-white text-xs text-slate-600">
                {en ? 'No guide topic matches your search.' : 'Tidak ada topik panduan yang cocok dengan pencarian.'}
              </p>
            )}
          </div>
        </div>

        {/* Right 8 Cols Reader */}
        <div
          ref={readerRef}
          className="lg:col-span-8 bg-white border border-slate-200/80 p-6 sm:p-7 rounded-3xl space-y-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] scroll-mt-20"
        >
          <div className="border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2 text-xs text-[#2563EB] font-mono font-bold uppercase mb-1">
              <span>Bab {selectedChapter.chapterNumber}</span>
              <span>·</span>
              <span>{selectedChapter.category}</span>
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900">{selectedChapter.title}</h1>
            <p className="text-sm text-slate-600 mt-3 italic bg-slate-50 border border-slate-200/70 p-3.5 rounded-2xl">
              &quot;{selectedChapter.summary}&quot;
            </p>
          </div>

          {selectedChapter.markdownContent ? (
            <div className="prose prose-slate prose-blue max-w-none prose-sm text-slate-700 leading-relaxed">
              <SafeMarkdown theme="light">{selectedChapter.markdownContent}</SafeMarkdown>
            </div>
          ) : (
            <div className="space-y-4 text-slate-700 text-sm leading-relaxed">
              {(Array.isArray(selectedChapter.content) ? selectedChapter.content : []).map((p, idx) => (
                <p key={idx}>{p}</p>
              ))}
            </div>
          )}

          {selectedChapter.keyTakeaways && selectedChapter.keyTakeaways.length > 0 && (
            <div className="bg-blue-50/70 border border-blue-200 p-5 rounded-2xl space-y-3">
              <h4 className="text-xs font-bold uppercase text-[#2563EB] flex items-center gap-1.5">
                <Zap className="w-4 h-4" /> {en ? 'Key Points & Main Rules' : 'Poin Penting & Aturan Utama'}
              </h4>
              <ul className="space-y-2 text-xs text-slate-700">
                {selectedChapter.keyTakeaways.map((takeaway, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{takeaway}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="bg-slate-50 border border-slate-200/80 p-4 rounded-2xl flex items-center justify-between gap-4 flex-wrap">
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-500 block">{en ? 'Direct Action Step' : 'Langkah Aksi Langsung'}</span>
              <p className="text-xs text-slate-800 font-semibold mt-0.5">{selectedChapter.actionableStep}</p>
            </div>

            <button
              type="button"
              onClick={() => navigate(getTargetRoute(selectedChapter))}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shadow-sm shadow-blue-600/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <span>{en ? 'Open This Feature' : 'Buka Fitur Ini'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
