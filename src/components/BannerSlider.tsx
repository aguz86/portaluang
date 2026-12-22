import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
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

/** Bolehkan slider menangani tombol ini? Modifier/Shift (seleksi teks) dan
 *  komposisi IME tidak boleh dibajak. */
export function sliderKeyAllowed(e: {
  altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean;
  isComposing?: boolean; keyCode?: number; defaultPrevented?: boolean;
}): boolean {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  if (e.isComposing || e.keyCode === 229) return false;
  return true;
}

/** Keputusan swipe sentuh: +1 slide berikut, -1 sebelumnya, 0 bukan swipe.
 *  Geser dominan vertikal = scroll halaman. Flick pendek cepat (≥24px
 *  dalam ≤280ms) tetap ganti slide seperti e-wallet; geser lambat wajib
 *  ≥40px agar sentuhan ragu tidak mengganti slide. Banner tunggal tidak
 *  pernah swipe (klik link sesudahnya tidak boleh ditelan). */
export function sliderSwipeDecision(
  dx: number, dy: number, durationMs: number, count: number, releaseVelocityX = 0,
): number {
  if (count < 2) return 0;
  if (Math.abs(dy) >= Math.abs(dx)) return 0;
  /* User menyeret lalu menjentik balik berlawanan arah sebelum lepas
     (berubah pikiran): slide harus snap-back, bukan tetap maju hanya
     karena total geseran masih melewati ambang. */
  if (dx !== 0 && Math.sign(releaseVelocityX) === -Math.sign(dx) && Math.abs(releaseVelocityX) >= 0.4) return 0;
  const flick = Math.abs(dx) >= 24 && durationMs <= 280;
  /* Seret lambat lalu jentik di akhir: kecepatan lepas searah yang
     menentukan, walau total durasi sentuhan >280ms. */
  const endFlick = Math.abs(dx) >= 16 && Math.sign(releaseVelocityX) === Math.sign(dx)
    && Math.abs(releaseVelocityX) >= 0.5;
  if (Math.abs(dx) < 40 && !flick && !endFlick) return 0;
  return dx < 0 ? 1 : -1;
}

/** Click sesudah sentuhan harus ditelan bila user benar-benar menyeret,
 *  bukan mengetuk. Yang menentukan bukan hanya posisi lepas: seret ragu
 *  jauh lalu kembali ke dekat titik awal (berubah pikiran) posisi lepasnya
 *  kecil, tapi itu bukan tap — link/dot di bawah jari tidak boleh terbuka.
 *  Karena itu puncak geseran selama sentuhan (peak) ikut menentukan. */
export function sliderShouldSuppressClick(
  step: number, dx: number, dy: number, peakDx: number, peakDy: number,
  pathLength = 0, peakDistance = 0,
): boolean {
  /* Goyangan bolak-balik kecil (puncak tiap sumbu ≤16px, lepas dekat
     titik awal) tetap seretan, bukan tap: yang membuktikan adalah total
     panjang lintasan jari. Tap sungguhan lintasannya belasan px; ambang
     64px jauh di atas jitter/tremor tahan baca. Drag diagonal 12+12px
     juga seretan walau tiap sumbu ≤16px: jarak puncak Euclidean ikut
     menentukan. */
  return step !== 0 || Math.abs(dx) > 16 || Math.abs(dy) > 16
    || Math.abs(peakDx) > 16 || Math.abs(peakDy) > 16
    || peakDistance > 16 || pathLength > 64;
}

/** Penelan click basi: click sintetis sesudah touchend bisa tiba jauh
 *  lebih lambat dari 600ms (main thread sibuk, tap delay perangkat
 *  lama, momentum scroll), dan jendela 600ms kedaluwarsa duluan
 *  sehingga link tetap terbuka. Penelan karena itu berbentuk token
 *  berumur 5 detik: interaksi sah berikutnya selalu diawali
 *  pointerdown yang membersihkannya, jadi umur panjang tidak menelan
 *  tap/klik sah. Click keyboard/AT (detail 0) tidak pernah ditelan.
 *  Jam mundur (now < armedAt) tetap ditelan: itu click sintetis yang
 *  sama, bukan interaksi baru. */
export function sliderSuppressClickArmed(
  detail: number, armedAt: number, now: number,
): boolean {
  if (detail <= 0 || armedAt <= 0) return false;
  const age = now - armedAt;
  return age >= -5000 && age <= 5000;
}

/** Batas slide mengikuti jari sebanding lebar kartu: cap tetap 160px
 *  membuat jari di tablet/pc lepas dari slide (jari jalan 300px, slide
 *  berhenti di 160px), dan di hp sempit 160px lebih dari separuh kartu. */
export function sliderDragCap(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return 160;
  return Math.max(96, Math.min(360, width * 0.45));
}

export type SliderDragLock = 'horizontal' | 'vertical' | null;

/** Kunci arah seretan dengan histeresis: sekali horizontal terkunci,
 *  goyangan vertikal kecil di tengah seretan tidak membuat offset
 *  snap ke 0 lalu balik (jitter); hanya belokan vertikal kuat yang
 *  mengambil alih jadi scroll. Berlaku sebaliknya untuk vertikal. */
export function sliderDirectionLock(dx: number, dy: number, current: SliderDragLock): SliderDragLock {
  const ax = Math.abs(dx); const ay = Math.abs(dy);
  if (current === 'horizontal') return ay > 48 && ay > ax * 2 ? 'vertical' : 'horizontal';
  if (current === 'vertical') return ax > 48 && ax > ay * 2 ? 'horizontal' : 'vertical';
  if (ax > 12 && ax > ay * 1.2) return 'horizontal';
  if (ay > 12 && ay > ax * 1.2) return 'vertical';
  return null;
}

/** Offset track mengikuti jari sesuai kunci arah dan lebar kartu. */
export function sliderDragOffset(dx: number, dy: number, width: number, lock: SliderDragLock): number {
  if (lock === 'vertical') return 0;
  if (lock !== 'horizontal' && !(Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy))) return 0;
  const cap = sliderDragCap(width);
  return Math.max(-cap, Math.min(cap, dx));
}

/** Target slide untuk tombol panah/Home/End; null = tombol bukan navigasi slider. */
export function sliderKeyTarget(key: string, current: number, count: number): number | null {
  if (count < 2) return null;
  switch (key) {
    case 'ArrowRight': return (current + 1) % count;
    case 'ArrowLeft': return ((current - 1) % count + count) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}


/** Teks banner dari payload rusak: hanya string, karakter format/bidi
 *  dibuang, dipotong per code point agar aria-label tidak raksasa. */
export function bannerText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const clean = value.normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '')
    .replace(/\s+/g, ' ').trim();
  return [...clean].slice(0, max).join('');
}

/** active longgar admin/API: "false"/0/"nonaktif" benar mati, bukan truthy. */
export function bannerActive(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === 'string') {
    return ['true', '1', 'ya', 'aktif', 'on', 'yes'].includes(
      value.normalize('NFKC').replace(/[\u200B-\u200F\uFEFF]/g, '').trim().toLowerCase());
  }
  return false;
}

/** Link eksternal banner hanya https publik: host privat/localhost,
 *  kredensial tertanam, backslash/kontrol ditolak (selaras server). */
export function bannerExternalLinkOk(link: string): boolean {
  if (!/^https:\/\//i.test(link) || link.length > 2048 || /[\s\\\u0000-\u001F\u007F]/.test(link)) return false;
  try {
    const u = new URL(link);
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (!host.includes('.') || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return false;
    const m = host.match(/^172\.(\d+)\./);
    if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return false;
    if (host.startsWith('[') || host.includes(':')) return false;
    return true;
  } catch { return false; }
}

/** Normalisasi daftar banner payload/preview: baris null/rusak dilewati
 *  per baris (satu baris korup tidak mengosongkan slider), id duplikat
 *  pertama menang, placement/color kapital dikenali, order rusak di
 *  belakang, maks 12 banner. */
export function normalizeBanners(raw: unknown): HomeBanner[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: HomeBanner[] = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    const r = row as Record<string, unknown>;
    const title = bannerText(r.title, 160);
    if (!title || !/[\p{L}\p{N}]/u.test(title)) continue;
    const id = bannerText(r.id, 80) || `banner-${out.length + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const placementRaw = bannerText(r.placement, 20).toLowerCase();
    const placement: BannerPlacement = placementRaw === 'landing' || placementRaw === 'dashboard'
      ? placementRaw : 'both';
    const colorRaw = bannerText(r.color, 20).toLowerCase() as BannerColor;
    const orderNum = typeof r.order === 'number' ? r.order
      : typeof r.order === 'string' && /^[+-]?\d+(\.\d+)?$/.test(r.order.trim()) ? Number(r.order) : NaN;
    out.push({
      id, title,
      text: bannerText(r.text, 400),
      ctaLabel: bannerText(r.ctaLabel, 60),
      titleEn: bannerText(r.titleEn, 160) || undefined,
      textEn: bannerText(r.textEn, 400) || undefined,
      ctaLabelEn: bannerText(r.ctaLabelEn, 60) || undefined,
      link: typeof r.link === 'string' ? r.link.trim() : '',
      color: colorRaw in COLOR_CLASSES ? colorRaw : 'biru',
      placement,
      active: bannerActive(r.active),
      order: Number.isFinite(orderNum) ? orderNum : 999,
    });
    if (out.length >= 12) break;
  }
  return out;
}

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
    lang === 'en' && !location.pathname.startsWith('/admin') && typeof enText === 'string' && enText.trim() ? enText : tr(idText);
  const [banners, setBanners] = useState<HomeBanner[]>(() => normalizeBanners(previewBanners ?? []));
  const [, setDictTick] = useState(0);
  useEffect(() => {
    const onDict = () => setDictTick((v) => v + 1);
    window.addEventListener('portaluang-dict-loaded', onDict);
    return () => window.removeEventListener('portaluang-dict-loaded', onDict);
  }, []);
  const [index, setIndex] = useState(0);
  /* Pause hover dan fokus dipisah: mouse keluar tidak boleh menjalankan
     autoplay lagi selagi fokus keyboard masih di dalam slider (link kartu
     slide aktif akan unmount dan fokus hilang ke body). */
  const [hoverPaused, setHoverPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  /* Sentuhan menahan banner (baca/swipe lambat): autoplay tidak boleh
     mengganti slide di bawah jari, swipe lambat >5 detik dulu lompat
     dobel karena indeks sudah berganti autoplay sebelum touchend. */
  const [touchPaused, setTouchPaused] = useState(false);
  const paused = hoverPaused || focusPaused || touchPaused;
  const [announce, setAnnounce] = useState('');
  const touchStart = useRef<{ x: number; y: number; t: number } | null>(null);
  /* Slide mengikuti jari saat swipe agar terasa responsif di hp/tablet.
     Offset ditulis langsung ke DOM track (bukan state): setState tiap
     touchmove me-render ulang seluruh slider dan terasa patah di hp
     kelas bawah. State hanya boolean menyeret untuk mematikan transisi. */
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragLock = useRef<SliderDragLock>(null);
  /* Sampel posisi terakhir untuk kecepatan lepas (jentik akhir / jentik
     balik berubah pikiran). */
  const touchSamples = useRef<{ x: number; t: number }[]>([]);
  /* Puncak geseran selama sentuhan: seret ragu jauh lalu kembali ke titik
     awal posisi lepasnya kecil, tapi bukan tap — click-nya tetap ditelan. */
  const touchPeak = useRef({ dx: 0, dy: 0 });
  /* Lintasan total + jarak puncak Euclidean + posisi move terakhir:
     goyangan bolak-balik kecil dan drag diagonal tetap seretan walau
     puncak per sumbu ≤16px dan lepas kembali ke titik awal. */
  const touchPath = useRef({ length: 0, peakDistance: 0, lastX: 0, lastY: 0 });
  /* Seretan dibatalkan jari kedua: click susulan baru mungkin muncul
     sesudah SEMUA jari lepas, bisa lama sesudah jari kedua menyentuh,
     jadi penelan click di-arm ulang di touchend terakhir. */
  const touchCancelledDrag = useRef(false);
  const resetTouchPath = useCallback((x = 0, y = 0) => {
    touchPath.current = { length: 0, peakDistance: 0, lastX: x, lastY: y };
  }, []);
  const applyDragOffset = useCallback((offset: number, index: number) => {
    if (trackRef.current) {
      trackRef.current.style.transform = `translateX(calc(-${index * 100}% + ${offset}px))`;
    }
  }, []);
  /* Snap-back beranimasi: offset imperatif direset sesudah transisi aktif
     lagi (frame berikutnya), bukan sebelum render — dulu offset di-nol-kan
     selagi transition-none masih terpasang sehingga slide melompat kasar
     kembali, dan swipe sukses melompat dulu ke slide lama baru bergeser. */
  const snapRaf = useRef(0);
  const latestIndex = useRef(0);
  const snapBack = useCallback(() => {
    cancelAnimationFrame(snapRaf.current);
    snapRaf.current = requestAnimationFrame(() => applyDragOffset(0, latestIndex.current));
  }, [applyDragOffset]);
  /* Klik sesudah swipe harus ditelan: tanpa ini sentuh-geser di atas link
     kartu mengganti slide lalu click-nya tetap membuka link banner. */
  const suppressClickArmedAt = useRef(0);
  const armSuppressClick = useCallback(() => { suppressClickArmedAt.current = Date.now(); }, []);
  const dotRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const cardLinkRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const chevronRefs = useRef<(HTMLButtonElement | null)[]>([]);
  /* Jenis elemen fokus terakhir, agar penyelamat fokus mengembalikan user
     ke jenis kontrol yang sama (link kartu tetap link, bukan jadi dot). */
  const focusKind = useRef<'dot' | 'card' | 'chevron' | 'section'>('section');
  const sectionRef = useRef<HTMLElement | null>(null);
  const hintId = useId();
  /* Fokus keyboard pernah di dalam slider; dipakai menyelamatkan fokus bila
     elemen fokus unmount karena jumlah banner menyusut (realtime admin). */
  const hadFocusInside = useRef(false);
  const announceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (announceTimer.current) clearTimeout(announceTimer.current); cancelAnimationFrame(snapRaf.current); }, []);
  /* Klik di luar slider melepas penanda fokus. Blur dengan relatedTarget
     null TIDAK melepasnya: blur yang sama persis terjadi saat elemen fokus
     di-unmount (banner menyusut), dan penanda itu yang menyelamatkan fokus. */
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (sectionRef.current && !sectionRef.current.contains(e.target as Node)) {
        hadFocusInside.current = false;
        setFocusPaused(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, []);

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    if (previewBanners) return;
    const seq = ++loadSeq.current;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      let res: Response;
      try {
        res = await fetch(`/api/banners?placement=${placement}`, { cache: 'no-store', signal: ctrl.signal });
      } finally { clearTimeout(timer); }
      const data = await res.json().catch(() => null);
      /* success:"false" string truthy tidak boleh dipercaya; respons
         lama yang tiba belakangan tidak menimpa yang lebih baru. */
      if (seq !== loadSeq.current) return;
      if (!res.ok || data?.success !== true || !Array.isArray(data.banners)) throw new Error('banner');
      const next = normalizeBanners(data.banners);
      setBanners((prev) => JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
    } catch {
      if (seq !== loadSeq.current) return;
      setBanners((prev) => (prev.length ? prev : FALLBACK_BANNERS));
    }
  }, [placement, previewBanners]);

  useEffect(() => {
    if (previewBanners) { setBanners(normalizeBanners(previewBanners)); return; }
    load();
    // Realtime ringan 60 detik (head) + fokus/tab aktif: perubahan admin tampil tanpa reload.
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60000); // head: realtime ringan 60 detik, beban server kecil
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
  latestIndex.current = safeIndex;

  useEffect(() => { if (index !== safeIndex) setIndex(safeIndex); }, [index, safeIndex]);

  /* Penyelamat fokus: dot/link yang sedang fokus unmount saat banner
     menyusut jadi 1 atau slide aktif berganti tanpa link (realtime admin),
     fokus jatuh ke body dan Tab mulai lagi dari atas halaman. Kembalikan
     fokus ke dot/link slide aktif, atau section bila tidak ada keduanya.
     Hanya bila fokus memang hilang ke body — tidak mencuri fokus user yang
     sudah pindah ke elemen lain. */
  const visibleKey = visible.map((b) => `${b.id}|${b.link}`).join(',');
  useEffect(() => {
    /* Banner habis: section unmount, mouseleave/blur tidak pernah jalan,
       pause hover/fokus bisa nyangkut dan autoplay mati selamanya saat
       banner kembali. Bersihkan di sini. */
    if (!count) { setHoverPaused(false); setFocusPaused(false); setTouchPaused(false); setDragging(false); dragLock.current = null; touchSamples.current = []; touchStart.current = null; touchPeak.current = { dx: 0, dy: 0 }; resetTouchPath(); touchCancelledDrag.current = false; suppressClickArmedAt.current = 0; cancelAnimationFrame(snapRaf.current); return; }
    if (!hadFocusInside.current) return;
    const rescue = () => {
      const active = document.activeElement as HTMLElement | null;
      const section = sectionRef.current;
      if (!section) return;
      if (active && active !== document.body) {
        if (!section.contains(active)) return; // fokus sudah pindah keluar
        /* Swipe saat fokus keyboard di dot: dot lama tetap di DOM tapi
           jadi tidak aktif (tabIndex -1). Pindahkan ke dot slide aktif
           agar roving tabindex dan posisi Tab tetap masuk akal. Fokus
           mouse tidak diganggu. */
        const dotIndex = active.getAttribute('data-banner-dot-index');
        if (dotIndex !== null && Number(dotIndex) !== safeIndex && focusPaused) {
          dotRefs.current[safeIndex]?.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
        }
        /* Chevron fokus lalu viewport menyusut ke mobile (hidden):
           elemen fokus tersembunyi, fokus efektif hilang. */
        if (active === section || active.offsetParent !== null) return;
      }
      const byKind = focusKind.current === 'card'
        ? [cardLinkRefs.current[safeIndex], dotRefs.current[safeIndex]]
        : focusKind.current === 'chevron'
          ? [chevronRefs.current[0], chevronRefs.current[1], cardLinkRefs.current[safeIndex], dotRefs.current[safeIndex]]
          : [dotRefs.current[safeIndex], cardLinkRefs.current[safeIndex]];
      /* Kandidat tersembunyi (chevron di mobile) dilewati: focus() ke
         display:none tidak melakukan apa-apa dan fokus tetap hilang. */
      const target = byKind.find((el) => el && el.offsetParent !== null) ?? section;
      target?.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
      // Fokus hasil penyelamatan adalah fokus keyboard: autoplay berhenti.
      setFocusPaused(true);
    };
    rescue();
    /* Resize/rotasi device bisa menyembunyikan chevron yang sedang fokus
       tanpa perubahan count/index; cek ulang sesudah resize. */
    window.addEventListener('resize', rescue);
    return () => window.removeEventListener('resize', rescue);
    // visibleKey: banner diganti realtime (jumlah sama) juga bisa
    // meng-unmount link kartu yang sedang fokus.
  }, [count, safeIndex, visibleKey, focusPaused]);

  useEffect(() => {
    if (count < 2 || paused) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => {
      // Tab tersembunyi: jangan ganti slide yang tidak dilihat user.
      if (document.visibilityState !== 'visible') return;
      setIndex((i) => (i + 1) % count);
    }, 5000);
    return () => clearInterval(timer);
    // index ikut dependensi: navigasi manual (panah/klik/swipe) mereset
    // hitungan 5 detik, slide tidak langsung loncat sesudah user memilih.
  }, [count, paused, index]);

  if (!count) return null;

  const go = (next: number) => {
    const target = ((next % count) + count) % count;
    setIndex(target);
    // Umumkan hanya navigasi manual; autoplay tidak mengganggu screen reader.
    const banner = visible[target];
    if (banner) {
      const of = lang === 'en' && !location.pathname.startsWith('/admin') ? 'of' : 'dari';
      const text = `Banner ${target + 1} ${of} ${count}: ${trField(banner.title, banner.titleEn)}`;
      /* Kosongkan dulu lalu isi lagi: teks yang sama persis (Home di slide
         pertama, klik dot aktif) tetap diumumkan ulang, dan panah ditahan
         (key repeat) hanya mengumumkan slide terakhir, bukan spam. */
      if (announceTimer.current) clearTimeout(announceTimer.current);
      setAnnounce('');
      announceTimer.current = setTimeout(() => setAnnounce(text), 40);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!sliderKeyAllowed({
      altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey,
      isComposing: (e.nativeEvent as KeyboardEvent).isComposing,
      keyCode: e.keyCode, defaultPrevented: e.defaultPrevented,
    })) return;
    const target = sliderKeyTarget(e.key, safeIndex, count);
    if (target === null) return;
    const el = e.target as HTMLElement;
    // Jangan bajak panah dari isian teks/editor bila kelak ada di dalam slider
    // (contenteditable kosong/plaintext-only juga editor).
    if (el.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    e.preventDefault();
    // Navigasi keyboard = fokus keyboard: autoplay wajib berhenti.
    hadFocusInside.current = true;
    setFocusPaused(true);
    const fromDot = el.closest('[data-banner-dot]');
    const fromCard = el.closest('[data-banner-cardlink]');
    go(target);
    // Fokus mengikuti slide baru: dot lama/link kartu lama unmount atau
    // jadi tidak aktif, tanpa ini fokus jatuh ke body dan Tab mulai dari atas.
    if (fromDot || fromCard) {
      requestAnimationFrame(() => {
        /* Jangan curi fokus balik bila user sudah Tab/click keluar slider
           sebelum frame ini jalan. */
        const active = document.activeElement;
        const section = sectionRef.current;
        if (active && active !== document.body && section && !section.contains(active)) return;
        const focusOpts = { preventScroll: true, focusVisible: true } as FocusOptions;
        if (fromDot) { dotRefs.current[target]?.focus(focusOpts); return; }
        const link = cardLinkRefs.current[target];
        if (link) link.focus(focusOpts);
        else if (dotRefs.current[target]) dotRefs.current[target]?.focus(focusOpts);
        else sectionRef.current?.focus(focusOpts);
      });
    }
  };

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-roledescription="carousel"
      aria-label={tr('Info Portal Uang')}
      aria-describedby={count > 1 ? hintId : undefined}
      className={`relative touch-pan-y select-none rounded-3xl outline-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 ${className}`}
      onKeyDown={onKeyDown}
      onPointerDownCapture={(e) => {
        /* Pointerdown baru = interaksi sah berikutnya. Click sintetis
           sentuhan sebelumnya selalu tiba sebelum pointerdown baru,
           jadi penelan click yang masih tersisa adalah basi (mis.
           seret kembali ke awal lalu lepas di luar section sehingga
           click sintetis tidak pernah sampai sini) dan tidak boleh
           menelan tap/klik sah ini. */
        /* Tapi pointerdown jari kedua di tengah seretan / sesudah
           seretan dibatalkan BUKAN interaksi sah baru: membersihkan
           penelan di situ membuat click susulan membuka link. Hanya
           bersihkan bila tidak ada sentuhan aktif/dibatalkan. */
        if (e.isPrimary && e.button === 0 && !touchStart.current && !touchCancelledDrag.current) {
          suppressClickArmedAt.current = 0;
        }
      }}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onClickCapture={(e) => {
        /* Click bawaan sesudah swipe ditelan agar tidak membuka link.
           Hanya click pertama: tap sah user berikutnya (mis. langsung
           mengetuk CTA/dot sesudah swipe) tidak ikut tertelan:
           pointerdown tap itu membersihkan token basi duluan. */
        /* Click keyboard (Enter/Space, detail 0) bukan click sintetis
           sesudah sentuhan dan tidak boleh ikut tertelan. */
        if (sliderSuppressClickArmed(e.detail, suppressClickArmedAt.current, Date.now())) {
          suppressClickArmedAt.current = 0;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        /* Token yang terbukti kedaluwarsa dibersihkan sekarang juga:
           dibiarkan terpasang, jam yang nanti mundur kembali ke
           jendelanya bisa menghidupkan token basi itu. Token segar
           tidak disentuh (click keyboard detail 0 tidak membatalkan
           penelanan click sintetis berikutnya). */
        if (suppressClickArmedAt.current > 0
          && Math.abs(Date.now() - suppressClickArmedAt.current) > 5000) {
          suppressClickArmedAt.current = 0;
        }
        /* Klik mouse/sentuh sungguhan (detail > 0) pada dot/chevron:
           fokusnya fokus pointer, autoplay tidak boleh berhenti
           selamanya sesudah pointer pergi. Enter/Space keyboard
           menghasilkan click detail 0 dan tidak melepas pause.
           Pointerdown saja tidak cukup: swipe sentuh yang dimulai saat
           fokus keyboard di dalam tidak boleh menjalankan autoplay. */
        if (e.detail > 0) setFocusPaused(false);
      }}
      onFocus={(e) => {
        hadFocusInside.current = true;
        const el = e.target as HTMLElement;
        focusKind.current = el.closest('[data-banner-dot]') ? 'dot'
          : el.closest('[data-banner-cardlink]') ? 'card'
          : el.closest('[data-banner-chevron]') ? 'chevron' : 'section';
        let keyboardFocus = false;
        try { keyboardFocus = el.matches(':focus-visible'); } catch { keyboardFocus = true; }
        if (keyboardFocus) setFocusPaused(true);
      }}
      onBlur={(e) => {
        const related = e.relatedTarget as Node | null;
        if (!e.currentTarget.contains(related)) {
          setFocusPaused(false);
          // relatedTarget null bisa berarti elemen fokus baru di-unmount;
          // penanda fokus dibiarkan untuk penyelamat fokus di atas.
          if (related) hadFocusInside.current = false;
        }
      }}
      onTouchStart={(e) => {
        cancelAnimationFrame(snapRaf.current);
        if (e.touches.length !== 1) {
          /* Jari kedua di tengah seretan (percobaan pinch di atas link):
             batalkan swipe, dan click sesudah lepas tidak boleh membuka
             link bila jari pertama sudah menyeret >16px. */
          if (sliderShouldSuppressClick(0, 0, 0, touchPeak.current.dx, touchPeak.current.dy,
            touchPath.current.length, touchPath.current.peakDistance)) {
            armSuppressClick();
            touchCancelledDrag.current = true;
          }
          touchStart.current = null; dragLock.current = null; touchSamples.current = [];
          touchPeak.current = { dx: 0, dy: 0 }; resetTouchPath();
          setDragging(false); snapBack();
        } else {
          touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
          dragLock.current = null;
          touchSamples.current = [{ x: e.touches[0].clientX, t: Date.now() }];
          touchPeak.current = { dx: 0, dy: 0 };
          resetTouchPath(e.touches[0].clientX, e.touches[0].clientY);
          touchCancelledDrag.current = false;
        }
        setTouchPaused(true);
      }}
      onTouchMove={(e) => {
        const start = touchStart.current;
        if (!start || e.touches.length !== 1) return;
        const dx = e.touches[0].clientX - start.x;
        const dy = e.touches[0].clientY - start.y;
        if (Math.abs(dx) > Math.abs(touchPeak.current.dx)) touchPeak.current.dx = dx;
        if (Math.abs(dy) > Math.abs(touchPeak.current.dy)) touchPeak.current.dy = dy;
        touchPath.current.length += Math.hypot(
          e.touches[0].clientX - touchPath.current.lastX,
          e.touches[0].clientY - touchPath.current.lastY,
        );
        touchPath.current.lastX = e.touches[0].clientX;
        touchPath.current.lastY = e.touches[0].clientY;
        touchPath.current.peakDistance = Math.max(
          touchPath.current.peakDistance, Math.hypot(dx, dy),
        );
        /* Banner tunggal tidak bergeser, tapi puncak geseran tetap dicatat:
           seret ragu di atas link banner tunggal lalu lepas bukan tap dan
           tidak boleh membuka link (tap sungguhan tetap membuka). */
        if (count < 2) return;
        const now = Date.now();
        touchSamples.current = [...touchSamples.current.filter((s) => now - s.t <= 120),
          { x: e.touches[0].clientX, t: now }];
        const prevLock = dragLock.current;
        dragLock.current = sliderDirectionLock(dx, dy, dragLock.current);
        /* Kunci vertikal = scroll halaman (touch-pan-y menyerahkannya
           ke browser): slide tidak ikut bergeser. Kunci horizontal:
           slide mengikuti jari sebanding lebar kartu, tanpa jitter
           saat goyangan vertikal kecil di tengah seretan. */
        const width = sectionRef.current?.clientWidth ?? 0;
        const offset = sliderDragOffset(dx, dy, width, dragLock.current);
        if (offset !== 0) { cancelAnimationFrame(snapRaf.current); setDragging(true); applyDragOffset(offset, safeIndex); }
        else if (prevLock === 'horizontal' && dragLock.current === 'vertical') {
          /* Belokan kuat jadi scroll di tengah seretan: slide kembali
             beranimasi, bukan melompat kasar ke posisi semula. */
          setDragging(false); snapBack();
        }
      }}
      onTouchCancel={() => {
        /* Gesture dibatalkan browser sesudah menyeret: click susulan
           (bila ada) tidak boleh membuka link di bawah jari. */
        if (sliderShouldSuppressClick(0, 0, 0, touchPeak.current.dx, touchPeak.current.dy,
          touchPath.current.length, touchPath.current.peakDistance)) {
          armSuppressClick();
        }
        touchStart.current = null; dragLock.current = null; touchSamples.current = [];
        touchPeak.current = { dx: 0, dy: 0 }; resetTouchPath(); touchCancelledDrag.current = false;
        setDragging(false); snapBack(); setTouchPaused(false);
      }}
      onTouchEnd={(e) => {
        const start = touchStart.current;
        const end = e.changedTouches[0];
        const peak = touchPeak.current;
        const path = { ...touchPath.current };
        touchStart.current = null;
        dragLock.current = null;
        touchPeak.current = { dx: 0, dy: 0 };
        resetTouchPath();
        setDragging(false);
        // Jari lain masih menempel: tetap tahan autoplay sampai lepas semua.
        if (e.touches.length === 0) setTouchPaused(false);
        if (!start || !end) {
          touchSamples.current = [];
          /* Semua jari lepas sesudah seretan dibatalkan jari kedua:
             arm ulang penelan click dari touchend terakhir agar umur
             token dihitung dari lepasnya jari terakhir. */
          if (e.touches.length === 0 && touchCancelledDrag.current) {
            armSuppressClick();
            touchCancelledDrag.current = false;
          }
          snapBack(); return;
        }
        const dx = end.clientX - start.x;
        const dy = end.clientY - start.y;
        /* Kecepatan lepas dari sampel ≤120ms terakhir. */
        const now = Date.now();
        const oldest = touchSamples.current.find((s) => now - s.t <= 120);
        touchSamples.current = [];
        const releaseVelocityX = oldest && now > oldest.t
          ? (end.clientX - oldest.x) / (now - oldest.t) : 0;
        const step = sliderSwipeDecision(dx, dy, now - start.t, count, releaseVelocityX);
        /* Geser >16px yang tidak jadi swipe (ragu/berubah pikiran) juga
           tidak boleh membuka link/dot di bawah jari saat lepas — termasuk
           seret jauh lalu kembali ke dekat titik awal: posisi lepasnya
           kecil, tapi puncak geserannya membuktikan itu bukan tap. */
        if (sliderShouldSuppressClick(step, dx, dy, peak.dx, peak.dy,
          path.length + Math.hypot(end.clientX - path.lastX, end.clientY - path.lastY),
          Math.max(path.peakDistance, Math.hypot(dx, dy)))) {
          armSuppressClick();
        }
        if (step) {
          /* Jangan nol-kan offset dulu: render go() memasang transform
             slide tujuan + transisi dalam commit yang sama, jadi slide
             beranimasi mulus dari posisi jari, bukan melompat balik dulu. */
          go(safeIndex + step);
        } else {
          snapBack();
        }
      }}
    >
      {count > 1 && (
        <span id={hintId} className="sr-only">
          {lang === 'en' && !location.pathname.startsWith('/admin')
            ? 'Use the left and right arrow keys to change banner.'
            : 'Gunakan tombol panah kiri dan kanan untuk mengganti banner.'}
        </span>
      )}
      <span aria-live="polite" className="sr-only">{announce}</span>
      {/* Wrapper relatif khusus kartu: chevron top-1/2 selalu di tengah
          kartu berapa pun tingginya di hp/tablet/pc, bukan top tetap
          52px yang meleset saat teks membungkus lebih tinggi. */}
      <div className="relative">
      <div className="overflow-hidden rounded-3xl shadow-[0_6px_24px_rgba(15,23,42,0.10)]">
        <div
          ref={trackRef}
          className={`flex ease-out motion-reduce:transition-none ${dragging ? 'transition-none' : 'transition-transform duration-500'}`}
          style={{ transform: `translateX(calc(-${safeIndex * 100}% + 0px))` }}
        >
          {visible.map((banner, i) => {
            const isExternal = bannerExternalLinkOk(banner.link);
            // Link internal banner dari admin yang route-nya tidak ada
            // tidak ditampilkan, agar user tidak kena link rusak.
            const linkOk = isExternal || (!/^https?:\/\//i.test(banner.link) && isValidInternalRoute(banner.link));
            const cta = banner.link && linkOk && banner.ctaLabel ? (
              <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-bold text-slate-900 shadow-sm">
                {trField(banner.ctaLabel, banner.ctaLabelEn)} <ArrowRight className="h-3.5 w-3.5" />
              </span>
            ) : null;
            const cardLink = banner.link && linkOk && !previewBanners && i === safeIndex ? (
              isExternal ? (
                <a
                  ref={(el) => { cardLinkRefs.current[i] = el; }}
                  data-banner-cardlink
                  draggable={false}
                  aria-describedby={count > 1 ? hintId : undefined}
                  href={banner.link} target="_blank" rel="noopener noreferrer"
                  aria-label={`${trField(banner.title, banner.titleEn)}: ${trField(banner.ctaLabel || 'Buka', banner.ctaLabelEn)}`}
                  className="absolute inset-0 z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
                />
              ) : (
                <Link
                  ref={(el) => { cardLinkRefs.current[i] = el; }}
                  data-banner-cardlink
                  draggable={false}
                  aria-describedby={count > 1 ? hintId : undefined}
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
                className={`relative min-h-[112px] w-full shrink-0 overflow-hidden bg-gradient-to-br px-4 py-4 text-white sm:min-h-[120px] ${count > 1 ? 'sm:px-16' : 'sm:px-6'} ${COLOR_CLASSES[banner.color] || COLOR_CLASSES.biru}`}
              >
                {cardLink}
                <div aria-hidden className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/15" />
                <div aria-hidden className="pointer-events-none absolute -bottom-12 right-16 h-24 w-24 rounded-full bg-white/10" />
                <div className="relative flex items-center gap-3 sm:gap-4">
                  <div className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/20 min-[380px]:flex">
                    <Megaphone className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-sm font-extrabold tracking-tight sm:text-base">{trField(banner.title, banner.titleEn)}</h2>
                    {banner.text && (
                      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-white/90 sm:text-sm">{trField(banner.text, banner.textEn)}</p>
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
          <button
            ref={(el) => { chevronRefs.current[0] = el; }}
            data-banner-chevron
            type="button" aria-label={tr('Banner sebelumnya')} aria-describedby={hintId} onClick={() => go(safeIndex - 1)}
            className="absolute left-2 top-1/2 z-20 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/20 text-white backdrop-blur transition hover:bg-black/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:flex"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            ref={(el) => { chevronRefs.current[1] = el; }}
            data-banner-chevron
            type="button" aria-label={tr('Banner berikutnya')} aria-describedby={hintId} onClick={() => go(safeIndex + 1)}
            className="absolute right-2 top-1/2 z-20 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/20 text-white backdrop-blur transition hover:bg-black/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:flex"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </>
      )}
      </div>

      {count > 1 && (
        <>
          <div className="mt-1.5 flex items-center justify-center gap-1">
            {visible.map((banner, i) => (
              <button
                key={banner.id}
                ref={(el) => { dotRefs.current[i] = el; }}
                data-banner-dot
                data-banner-dot-index={i}
                type="button"
                tabIndex={i === safeIndex ? 0 : -1}
                aria-label={`Banner ${i + 1}: ${trField(banner.title, banner.titleEn)}`}
                aria-current={i === safeIndex}
                aria-describedby={hintId}
                onClick={() => go(i)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
              >
                <span className={`h-2 rounded-full transition-all ${i === safeIndex ? 'w-7 bg-[#1D4ED8]' : 'w-2 bg-slate-400'}`} />
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
};
