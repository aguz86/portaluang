import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Megaphone } from 'lucide-react';
import { translateTextToEnglish, useLanguage } from '../i18n';
import { isValidInternalRoute } from '../utils/internalRoutes';

export type BannerColor = 'biru' | 'zamrud' | 'ungu' | 'kuning' | 'merah-muda' | 'toska' | 'slate';
export type BannerPlacement = 'both' | 'landing' | 'dashboard';

export interface HomeBanner {
  id: string;
  title: string;
  text: string;
  ctaLabel: string;
  titleEn?: string;
  textEn?: string;
  ctaLabelEn?: string;
  link: string;
  color: BannerColor;
  placement: BannerPlacement;
  active: boolean;
  order: number;
}

export const BANNER_COLOR_OPTIONS: { value: BannerColor; label: string; swatch: string }[] = [
  { value: 'biru', label: 'Biru', swatch: 'bg-blue-600' },
  { value: 'zamrud', label: 'Zamrud', swatch: 'bg-emerald-600' },
  { value: 'ungu', label: 'Ungu', swatch: 'bg-violet-600' },
  { value: 'kuning', label: 'Kuning Tua', swatch: 'bg-amber-600' },
  { value: 'merah-muda', label: 'Merah Muda', swatch: 'bg-pink-600' },
  { value: 'toska', label: 'Toska', swatch: 'bg-teal-600' },
  { value: 'slate', label: 'Hitam Slate', swatch: 'bg-slate-700' },
];

// Warna matching konsep clean: satu hue per banner, teks putih kontras,
// aksen lembut hanya dekorasi lingkaran CSS (tanpa gambar/hotlink).
const COLOR_CLASSES: Record<BannerColor, string> = {
  biru: 'from-blue-700 to-blue-500',
  zamrud: 'from-emerald-700 to-emerald-500',
  ungu: 'from-violet-700 to-violet-500',
  kuning: 'from-amber-700 to-amber-500',
  'merah-muda': 'from-pink-700 to-pink-500',
  toska: 'from-teal-700 to-teal-500',
  slate: 'from-slate-800 to-slate-600',
};

// Cadangan hanya bila server tidak terjangkau. Bila admin menonaktifkan
// semua banner, API mengembalikan daftar kosong dan slider disembunyikan.
const FALLBACK_BANNERS: HomeBanner[] = [
  {
    id: 'banner-afiliasi', title: 'Program Afiliasi Komisi Berulang 30%',
    text: 'Ajak teman menggunakan Portal Uang dan terima komisi setiap kali mereka memperpanjang langganan.',
    ctaLabel: 'Lihat Program', link: '/program-afiliasi', color: 'zamrud',
    placement: 'both', active: true, order: 1,
  },
  {
    id: 'banner-visi-misi', title: 'Uang Tenang, Keputusan Jelas',
    text: 'Kenali visi dan misi Portal Uang serta cara kami membantumu tetap berada dalam anggaran.',
    ctaLabel: 'Baca Visi dan Misi', link: '/visi-misi', color: 'biru',
    placement: 'both', active: true, order: 2,
  },
];

interface BannerSliderProps {
  placement: 'landing' | 'dashboard';
  /** Pratinjau admin: pakai daftar ini, tanpa mengambil dari server. */
  previewBanners?: HomeBanner[];
  className?: string;
}

export const BannerSlider: React.FC<BannerSliderProps> = ({ placement, previewBanners, className = '' }) => {
  const { lang } = useLanguage();
  const location = useLocation();
  /* Banner dimuat async dari server; terjemahkan langsung saat render mode EN
     agar tidak bergantung pada MutationObserver. Pratinjau admin tetap ID. */
  const tr = (text: string) =>
    lang === 'en' && !location.pathname.startsWith('/admin') ? translateTextToEnglish(text) : text;
  /* Teks Inggris dari admin didahulukan; kosong = kamus otomatis. */
  const trField = (idText: string, enText?: string) =>
    lang === 'en' && !location.pathname.startsWith('/admin') && enText?.trim() ? enText : tr(idText);
  const [banners, setBanners] = useState<HomeBanner[]>(previewBanners ?? []);
  const [, setDictTick] = useState(0);
  useEffect(() => {
    const onDict = () => setDictTick((v) => v + 1);
    window.addEventListener('portaluang-dict-loaded', onDict);
    return () => window.removeEventListener('portaluang-dict-loaded', onDict);
  }, []);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchX = useRef<number | null>(null);

  const load = useCallback(async () => {
    if (previewBanners) return;
    try {
      const res = await fetch(`/api/banners?placement=${placement}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data?.success || !Array.isArray(data.banners)) throw new Error('banner');
      setBanners((prev) => JSON.stringify(prev) === JSON.stringify(data.banners) ? prev : data.banners);
    } catch {
      setBanners((prev) => (prev.length ? prev : FALLBACK_BANNERS));
    }
  }, [placement, previewBanners]);

  useEffect(() => {
    if (previewBanners) { setBanners(previewBanners); return; }
    load();
    // Realtime ringan 30 detik + fokus/tab aktif: perubahan admin tampil tanpa reload.
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000);
    const onFocus = () => load();
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onVisible); };
  }, [load, previewBanners]);

  const visible = banners
    .filter((b) => b.active && (b.placement === 'both' || b.placement === placement))
    .sort((a, b) => a.order - b.order);
  const count = visible.length;
  const safeIndex = count ? Math.min(index, count - 1) : 0;

  useEffect(() => { if (index !== safeIndex) setIndex(safeIndex); }, [index, safeIndex]);

  useEffect(() => {
    if (count < 2 || paused) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % count), 5000);
    return () => clearInterval(timer);
  }, [count, paused]);

  if (!count) return null;

  const go = (next: number) => setIndex(((next % count) + count) % count);

  return (
    <section
      aria-roledescription="carousel"
      aria-label={tr('Info Portal Uang')}
      className={`relative ${className}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={(e) => { touchX.current = e.touches[0]?.clientX ?? null; setPaused(true); }}
      onTouchEnd={(e) => {
        const start = touchX.current;
        const end = e.changedTouches[0]?.clientX;
        touchX.current = null;
        setPaused(false);
        if (start === null || end === undefined || Math.abs(end - start) < 40) return;
        go(safeIndex + (end < start ? 1 : -1));
      }}
    >
      <div className="overflow-hidden rounded-3xl shadow-[0_6px_24px_rgba(15,23,42,0.10)]">
        <div
          className="flex transition-transform duration-500 ease-out motion-reduce:transition-none"
          style={{ transform: `translateX(-${safeIndex * 100}%)` }}
        >
          {visible.map((banner, i) => {
            const isExternal = /^https:\/\//i.test(banner.link);
            // Link internal banner dari admin yang route-nya tidak ada
            // tidak ditampilkan, agar user tidak kena link rusak.
            const linkOk = isExternal || isValidInternalRoute(banner.link);
            const cta = banner.link && linkOk && banner.ctaLabel ? (
              <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-bold text-slate-900 shadow-sm">
                {trField(banner.ctaLabel, banner.ctaLabelEn)} <ArrowRight className="h-3.5 w-3.5" />
              </span>
            ) : null;
            const cardLink = banner.link && linkOk && !previewBanners && i === safeIndex ? (
              isExternal ? (
                <a
                  href={banner.link} target="_blank" rel="noopener noreferrer"
                  aria-label={`${trField(banner.title, banner.titleEn)}: ${trField(banner.ctaLabel || 'Buka', banner.ctaLabelEn)}`}
                  className="absolute inset-0 z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
                />
              ) : (
                <Link
                  to={banner.link}
                  aria-label={`${trField(banner.title, banner.titleEn)}: ${trField(banner.ctaLabel || 'Buka', banner.ctaLabelEn)}`}
                  className="absolute inset-0 z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
                />
              )
            ) : null;
            return (
              <article
                key={banner.id}
                aria-hidden={i !== safeIndex}
                className={`relative min-h-[112px] w-full shrink-0 overflow-hidden bg-gradient-to-br px-4 py-4 text-white sm:min-h-[120px] sm:px-6 ${COLOR_CLASSES[banner.color] || COLOR_CLASSES.biru}`}
              >
                {cardLink}
                <div aria-hidden className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/15" />
                <div aria-hidden className="pointer-events-none absolute -bottom-12 right-16 h-24 w-24 rounded-full bg-white/10" />
                <div className="relative flex items-center gap-3 sm:gap-4">
                  <div className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/20 min-[380px]:flex">
                    <Megaphone className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="break-words text-sm font-extrabold tracking-tight sm:text-base">{trField(banner.title, banner.titleEn)}</h2>
                    {banner.text && (
                      <p className="mt-0.5 break-words text-xs leading-relaxed text-white/90 sm:text-sm">{trField(banner.text, banner.textEn)}</p>
                    )}
                  </div>
                  {cta && <div className="shrink-0">{cta}</div>}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {count > 1 && (
        <>
          <div className="mt-1.5 flex items-center justify-center gap-1">
            {visible.map((banner, i) => (
              <button
                key={banner.id}
                type="button"
                aria-label={`Banner ${i + 1}: ${trField(banner.title, banner.titleEn)}`}
                aria-current={i === safeIndex}
                onClick={() => go(i)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center px-1"
              >
                <span className={`h-2 rounded-full transition-all ${i === safeIndex ? 'w-7 bg-[#1D4ED8]' : 'w-2 bg-slate-400'}`} />
              </button>
            ))}
          </div>
          <button
            type="button" aria-label={tr('Banner sebelumnya')} onClick={() => go(safeIndex - 1)}
            className="absolute left-2 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white shadow backdrop-blur transition hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button" aria-label={tr('Banner berikutnya')} onClick={() => go(safeIndex + 1)}
            className="absolute right-2 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white shadow backdrop-blur transition hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </>
      )}
    </section>
  );
};
